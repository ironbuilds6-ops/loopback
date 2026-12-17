import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { evaluate, DECISION_LABEL, DECISION_NEXT } from '../lib/decision'
import { DEVICE_TYPES, CONDITIONS, HAZARDS, HAZARD_ADVICE, DEFAULT_LOCATION } from '../lib/constants'
import ConfidenceBar from '../components/ConfidenceBar'
import RecyclerMap from '../components/RecyclerMap'
import PoolPanel, { FarNotice, PoolStatus } from '../components/PoolPanel'
import Trace from '../components/Trace'

const sameSet = (a = [], b = []) => [...a].sort().join('|') === [...b].sort().join('|')

export default function Device() {
  const { id } = useParams()
  const nav = useNavigate()
  const [device, setDevice] = useState(null)
  const [form, setForm] = useState(null)
  const [saved, setSaved] = useState(null)
  const [imgUrl, setImgUrl] = useState(null)
  const [handover, setHandover] = useState(null)
  const [siblings, setSiblings] = useState(0)
  const [pool, setPool] = useState(null)
  const [loc, setLoc] = useState(DEFAULT_LOCATION)
  const [recyclers, setRecyclers] = useState([])
  const [recState, setRecState] = useState('loading')
  const [anyCategory, setAnyCategory] = useState(false)
  const [selected, setSelected] = useState(null)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data, error } = await supabase.from('devices').select('*').eq('id', id).maybeSingle()
      if (cancelled) return
      if (error || !data) { setError(error?.message || 'Device not found.'); return }
      setDevice(data)
      const f = {
        device_type: data.device_type || 'other',
        brand: data.brand || '',
        model_guess: data.model_guess || '',
        condition: data.condition || 'unknown',
        hazards: data.hazards || [],
        age: data.ai_output?.age_estimate_years ?? '',
      }
      setForm(f); setSaved(f)
      if (data.image_path) {
        const { data: s } = await supabase.storage.from('device-images').createSignedUrl(data.image_path, 3600)
        if (!cancelled) setImgUrl(s?.signedUrl ?? null)
      }
      const { data: hi } = await supabase.from('handover_items').select('handovers(receipt_code, status, recycler_id)').eq('device_id', id)
      const active = (hi || []).map((r) => r.handovers).find((h) => h && h.status !== 'cancelled') || null
      if (!cancelled) setHandover(active)
      if (data.scan_id) {
        const { count } = await supabase.from('devices').select('id', { count: 'exact', head: true }).eq('scan_id', data.scan_id)
        if (!cancelled) setSiblings(count || 0)
      }
      const { data: ps } = await supabase.rpc('get_device_pool_status', { p_device_id: id })
      if (!cancelled) setPool(ps || null)
    }
    load()
    return () => { cancelled = true }
  }, [id])

  const ev = useMemo(() => form && evaluate({
    deviceType: form.device_type,
    condition: form.condition,
    ageYears: form.age === '' ? null : Number(form.age),
    hazards: form.hazards,
    weightKg: device?.est_weight_kg ?? 0.3,
    quantity: device?.ai_output?.quantity ?? 1,
  }), [form, device])

  const dirty = form && saved && JSON.stringify(form) !== JSON.stringify(saved)

  // Nearby recyclers
  useEffect(() => {
    if (!form) return
    let cancelled = false
    setRecState('loading')
    supabase.rpc('nearest_recyclers', {
      p_lat: loc.lat, p_lng: loc.lng, p_category: anyCategory ? null : form.device_type, p_limit: 5,
    }).then(({ data, error }) => {
      if (cancelled) return
      if (error) { setRecState('error'); return }
      setRecyclers(data || [])
      setRecState('done')
    })
    return () => { cancelled = true }
  }, [form?.device_type, loc.lat, loc.lng, anyCategory]) // eslint-disable-line react-hooks/exhaustive-deps

  const onSelect = useCallback((rid) => setSelected(rid), [])
  const refreshPool = useCallback(async () => {
    const { data } = await supabase.rpc('get_device_pool_status', { p_device_id: id })
    setPool(data || null)
  }, [id])

  const set = (k, v) => setForm((f) => ({ ...f, [k]: v }))
  const toggleHazard = (h) => set('hazards', form.hazards.includes(h) ? form.hazards.filter((x) => x !== h) : [...form.hazards, h])

  async function save() {
    const ai = device.ai_output || {}
    const corrections = {}
    if (form.device_type !== ai.device_type) corrections.device_type = { from: ai.device_type, to: form.device_type }
    if ((form.brand || null) !== (ai.brand || null)) corrections.brand = { from: ai.brand ?? null, to: form.brand || null }
    if ((form.model_guess || null) !== (ai.model_guess || null)) corrections.model_guess = { from: ai.model_guess ?? null, to: form.model_guess || null }
    if (form.condition !== ai.condition) corrections.condition = { from: ai.condition, to: form.condition }
    if (!sameSet(form.hazards, ai.hazards)) corrections.hazards = { from: ai.hazards, to: form.hazards }
    const { error } = await supabase.from('devices').update({
      device_type: form.device_type,
      brand: form.brand || null,
      model_guess: form.model_guess || null,
      condition: form.condition,
      hazards: form.hazards,
      decision: ev.decision,
      decision_score: ev.scores[ev.decision],
      decision_explanation: { factors: ev.factors, scores: ev.scores, safetyOverride: ev.safetyOverride },
      est_value_inr: ev.estValueInr,
      user_corrections: Object.keys(corrections).length ? corrections : null,
    }).eq('id', id)
    if (error) throw new Error(error.message)
    setSaved(form)
    setDevice((d) => ({ ...d, decision: ev.decision, est_value_inr: ev.estValueInr }))
  }

  async function onSave() {
    setBusy(true); setError(''); setMsg('')
    try { await save(); setMsg('Changes saved.') } catch (e) { setError(e.message) }
    setBusy(false)
  }

  async function handOver(recycler) {
    if (!window.confirm(`Create a receipt for handing this device to ${recycler.name}?`)) return
    setBusy(true); setError(''); setMsg('')
    try {
      if (dirty) await save()
      const { data, error } = await supabase.rpc('create_handover', { p_device_id: id, p_recycler_id: recycler.id })
      if (error) throw new Error(error.message)
      nav(`/receipt/${data.receipt_code}`)
    } catch (e) { setError(e.message); setBusy(false) }
  }

  function useMyLocation() {
    if (!navigator.geolocation) { setError('This browser cannot share your location.'); return }
    navigator.geolocation.getCurrentPosition(
      (p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'Your location' }),
      () => setError('Location was blocked. Showing recyclers near Nashik instead.'),
      { timeout: 8000 },
    )
  }

  if (error && !device) return <p className="error" role="alert">{error}</p>
  if (!device || !form || !ev) return <p className="note">Loading…</p>

  const ai = device.ai_output || {}
  const conf = ai.confidence || {}
  const lowConf = (conf.device_type ?? 1) < 0.6
  const step = handover ? 3 : 1
  const qty = ai.quantity ?? 1

  return (
    <article>
      <Trace current={step} />
      {siblings > 1 && <p><Link to={`/scan/${device.scan_id}`}>← All {siblings} items from this photo</Link></p>}
      <h1>{[form.brand, DEVICE_TYPES[form.device_type]].filter(Boolean).join(' ')}{qty > 1 && <span className="muted"> ×{qty}</span>}</h1>

      <div className="split">
        {imgUrl && <img src={imgUrl} alt="Your scanned device" className="thumb" />}
        <div>
          <div className={`verdict ${ev.decision}`}>
            <span className="verdict-label">Best next step</span>
            <span className="verdict-word">{DECISION_LABEL[ev.decision]}</span>
          </div>
          <p>{DECISION_NEXT[ev.decision]}</p>
          <p className="muted">
            Rough {ev.valueKind === 'material' ? 'recoverable material' : 'resale'} value: about ₹{ev.estValueInr.toLocaleString('en-IN')}.
            {' '}<span className="fine">Assumption-based estimate, not a quote.</span>
          </p>
        </div>
      </div>

      <section className="block">
        <h2>Why this decision</h2>
        <p className="fine">Each bar shows how strongly the factors below favor that option. It is not the chance the call is correct.</p>
        <div className="bars">
          {['repair', 'resell', 'recycle'].map((k) => (
            <div key={k} className="bar-row">
              <span>{DECISION_LABEL[k]}</span>
              <span className="bar-track"><span className={`bar-fill ${k} ${k === ev.decision ? 'top' : ''}`} style={{ width: `${ev.scores[k]}%` }} /></span>
              <span className="bar-pct">{ev.scores[k]}%</span>
            </div>
          ))}
        </div>
        <ul className="factors">
          {ev.factors.map((f, i) => <li key={i}><strong>{f.label}.</strong> {f.text}</li>)}
        </ul>
      </section>

      <section className="block">
        <h2>Check what the AI saw</h2>
        {lowConf && <p className="warn">The AI isn't sure about this one. Please check the type below.</p>}
        <div className="confs">
          <ConfidenceBar label="Device type" value={conf.device_type} />
          <ConfidenceBar label="Brand" value={conf.brand} />
          <ConfidenceBar label="Model" value={conf.model} />
          <ConfidenceBar label="Condition" value={conf.condition} />
        </div>
        {ai.reasoning && <p className="fine">AI note: {ai.reasoning}</p>}

        <div className="form-grid">
          <label>Device type
            <select value={form.device_type} onChange={(e) => set('device_type', e.target.value)} disabled={!!handover}>
              {Object.entries(DEVICE_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Condition
            <select value={form.condition} onChange={(e) => set('condition', e.target.value)} disabled={!!handover}>
              {Object.entries(CONDITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Brand
            <input value={form.brand} onChange={(e) => set('brand', e.target.value)} disabled={!!handover} />
          </label>
          <label>Model
            <input value={form.model_guess} onChange={(e) => set('model_guess', e.target.value)} disabled={!!handover} />
          </label>
          <label>Age in years
            <input type="number" min="0" max="40" value={form.age} onChange={(e) => set('age', e.target.value)} disabled={!!handover} />
          </label>
        </div>

        <fieldset className="hazards" disabled={!!handover}>
          <legend>Hazards present</legend>
          {Object.entries(HAZARDS).map(([k, v]) => (
            <label key={k} className="check">
              <input type="checkbox" checked={form.hazards.includes(k)} onChange={() => toggleHazard(k)} /> {v}
            </label>
          ))}
        </fieldset>
        {form.hazards.length > 0 && (
          <ul className="advice">
            {form.hazards.map((h) => <li key={h}><strong>{HAZARDS[h]}.</strong> {HAZARD_ADVICE[h]}</li>)}
          </ul>
        )}
        {!handover && (
          <button className="btn" onClick={onSave} disabled={!dirty || busy}>{dirty ? 'Save changes' : 'Saved'}</button>
        )}
      </section>

      <section className="block">
        <h2>{pool ? 'Pooled pickup' : 'Authorized drop-off points'}</h2>
        {pool ? (
          <PoolStatus pool={pool} />
        ) : handover ? (
          <p>You've already created a receipt for this device. <Link to={`/receipt/${handover.receipt_code}`}>Open receipt {handover.receipt_code}</Link></p>
        ) : (
          <>
            <div className="row">
              <span className="muted">Searching near {loc.label}</span>
              <button className="btn small" onClick={useMyLocation}>Use my location</button>
            </div>
            {recState === 'loading' && <p className="note">Finding recyclers…</p>}
            {recState === 'error' && <p className="error" role="alert">Could not load recyclers. Try again in a moment.</p>}
            {recState === 'done' && recyclers.length === 0 && (
              <p className="empty">
                {anyCategory
                  ? 'No recyclers have been added yet.'
                  : 'No recycler in the directory lists this device type yet.'}
                {!anyCategory && <> <button className="linkish" onClick={() => setAnyCategory(true)}>Show all recyclers</button></>}
              </p>
            )}
            {recState === 'done' && recyclers.length > 0 && (
              <>
                {anyCategory && <p className="warn">These recyclers don't list this device type. Call ahead to confirm they accept it.</p>}
                <RecyclerMap center={loc} recyclers={recyclers} selectedId={selected} onSelect={onSelect} />
                <p className="fine">Map pins are approximate. Always call ahead to confirm the recycler accepts your item before you travel.</p>
                <ul className="list recyclers">
                  {recyclers.map((r) => (
                    <li key={r.id} className={r.id === selected ? 'sel' : ''} onClick={() => setSelected(r.id)}>
                      <div className="list-main">
                        <strong>{r.name}</strong>
                        <span className="muted">{r.address || r.city}</span>
                        <span className="fine">
                          {r.distance_km.toFixed(1)} km away
                          {r.verified ? ' · Authorization checked' : ' · Authorization not yet checked'}
                          {r.authorization_ref ? ` · ${r.authorization_ref}` : ''}
                        </span>
                        {r.contact_phone && <a href={`tel:${r.contact_phone}`}>{r.contact_phone}</a>}
                      </div>
                      <button className="btn primary small" disabled={busy} onClick={(e) => { e.stopPropagation(); handOver(r) }}>Hand over here</button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </section>

      {!handover && !pool && (
        <section className="block">
          <h2>Or skip the trip: pooled pickup</h2>
          <FarNotice km={recyclers[0]?.distance_km} kg={Number(device.est_weight_kg || 0)} />
          <PoolPanel deviceIds={[id]} loc={loc} onPledged={refreshPool} />
        </section>
      )}

      {msg && <p className="okmsg" role="status">{msg}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </article>
  )
}
