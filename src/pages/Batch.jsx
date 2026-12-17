import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { DEVICE_TYPES, HAZARDS, DEFAULT_LOCATION } from '../lib/constants'
import { DECISION_LABEL } from '../lib/decision'
import RecyclerMap from '../components/RecyclerMap'
import PoolPanel, { FarNotice } from '../components/PoolPanel'
import Trace from '../components/Trace'

const itemName = (d) => [d.brand, DEVICE_TYPES[d.device_type] || 'Device'].filter(Boolean).join(' ')

export default function Batch() {
  const { scanId } = useParams()
  const nav = useNavigate()
  const [items, setItems] = useState(null)
  const [imgUrl, setImgUrl] = useState(null)
  const [checked, setChecked] = useState(new Set())
  const [loc, setLoc] = useState(DEFAULT_LOCATION)
  const [recyclers, setRecyclers] = useState([])
  const [recState, setRecState] = useState('loading')
  const [selected, setSelected] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      const { data, error } = await supabase.from('devices').select('*').eq('scan_id', scanId).order('created_at')
      if (cancelled) return
      if (error || !data?.length) { setError(error?.message || 'No items found for this photo.'); return }
      setItems(data)
      setChecked(new Set(data.filter((d) => d.decision === 'recycle' && d.status !== 'handed_over' && d.status !== 'pooled').map((d) => d.id)))
      if (data[0].image_path) {
        const { data: s } = await supabase.storage.from('device-images').createSignedUrl(data[0].image_path, 3600)
        if (!cancelled) setImgUrl(s?.signedUrl ?? null)
      }
    }
    load()
    return () => { cancelled = true }
  }, [scanId])

  useEffect(() => {
    let cancelled = false
    setRecState('loading')
    supabase.rpc('nearest_recyclers', { p_lat: loc.lat, p_lng: loc.lng, p_category: null, p_limit: 15 })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) { setRecState('error'); return }
        setRecyclers(data || []); setRecState('done')
      })
    return () => { cancelled = true }
  }, [loc.lat, loc.lng])

  const chosen = useMemo(() => (items || []).filter((d) => checked.has(d.id)), [items, checked])
  const totalQty = chosen.reduce((n, d) => n + (d.ai_output?.quantity ?? 1), 0)
  const totalKg = chosen.reduce((n, d) => n + Number(d.est_weight_kg || 0), 0)
  const neededTypes = useMemo(() => [...new Set(chosen.map((d) => d.device_type))], [chosen])
  const hazardSet = useMemo(() => [...new Set(chosen.flatMap((d) => d.hazards || []))], [chosen])

  // Only recyclers that list every selected device type
  const matching = useMemo(
    () => recyclers.filter((r) => neededTypes.every((t) => (r.accepted_categories || []).includes(t))).slice(0, 5),
    [recyclers, neededTypes],
  )

  const toggle = (id) => setChecked((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })

  async function remove(d) {
    if (!window.confirm(`Remove ${itemName(d)} from this scan?`)) return
    const { error } = await supabase.from('devices').delete().eq('id', d.id)
    if (error) { setError(error.message); return }
    setItems((list) => list.filter((x) => x.id !== d.id))
    setChecked((s) => { const n = new Set(s); n.delete(d.id); return n })
  }

  async function handOver(r) {
    if (!window.confirm(`Create one receipt for ${chosen.length} item${chosen.length === 1 ? '' : 's'} handed to ${r.name}?`)) return
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('create_handover_batch', { p_device_ids: chosen.map((d) => d.id), p_recycler_id: r.id })
    if (error) { setError(error.message); setBusy(false); return }
    nav(`/receipt/${data.receipt_code}`)
  }

  function useMyLocation() {
    if (!navigator.geolocation) { setError('This browser cannot share your location.'); return }
    navigator.geolocation.getCurrentPosition(
      (p) => setLoc({ lat: p.coords.latitude, lng: p.coords.longitude, label: 'Your location' }),
      () => setError('Location was blocked. Showing recyclers near Nashik instead.'),
      { timeout: 8000 },
    )
  }

  if (error && !items) return <p className="error" role="alert">{error}</p>
  if (!items) return <p className="note">Loading…</p>

  return (
    <article>
      <Trace current={1} />
      <h1>{items.length} kinds of item found</h1>
      <p className="lede">Check each item, then hand the ones you want recycled to one recycler with a single receipt.</p>

      {imgUrl && <img src={imgUrl} alt="Your scanned items" className="thumb wide" />}

      <section className="block">
        <h2>Items</h2>
        <ul className="list items">
          {items.map((d) => {
            const done = d.status === 'handed_over' || d.status === 'pooled'
            const qty = d.ai_output?.quantity ?? 1
            return (
              <li key={d.id}>
                <label className="check">
                  <input type="checkbox" checked={checked.has(d.id)} disabled={done} onChange={() => toggle(d.id)} />
                  <span className="list-main">
                    <strong>{itemName(d)}{qty > 1 ? ` ×${qty}` : ''}</strong>
                    <span className="fine">
                      {d.hazards?.length ? d.hazards.map((h) => HAZARDS[h] || h).join(', ') : 'No visible hazard'}
                      {' · '}about {Number(d.est_weight_kg || 0).toFixed(2)} kg
                    </span>
                  </span>
                </label>
                <span className="list-meta">
                  {done ? <span className="chip recycle">{d.status === 'pooled' ? 'In pooled pickup' : 'Handed over'}</span> : d.decision && <span className={`chip ${d.decision}`}>{DECISION_LABEL[d.decision]}</span>}
                  <Link to={`/device/${d.id}`}>Review</Link>
                  {!done && <button className="linkish" onClick={() => remove(d)}>Remove</button>}
                </span>
              </li>
            )
          })}
        </ul>
        <p className="fine">Items marked Repair or Resell are unticked. Tick them if you'd rather recycle those too.</p>
      </section>

      <section className="block">
        <h2>One receipt, one recycler</h2>
        {chosen.length === 0 ? (
          <p className="empty">Tick at least one item to see recyclers that can take it.</p>
        ) : (
          <>
            <p><strong>{chosen.length}</strong> kind{chosen.length === 1 ? '' : 's'} of item, <strong>{totalQty}</strong> piece{totalQty === 1 ? '' : 's'}, about <strong>{totalKg.toFixed(1)} kg</strong>.</p>
            {hazardSet.length > 0 && <p className="warn">Includes: {hazardSet.map((h) => HAZARDS[h] || h).join(', ')}. Keep these items separate and handle them carefully.</p>}
            <div className="row">
              <span className="muted">Searching near {loc.label}</span>
              <button className="btn small" onClick={useMyLocation}>Use my location</button>
            </div>
            {recState === 'loading' && <p className="note">Finding recyclers…</p>}
            {recState === 'error' && <p className="error" role="alert">Could not load recyclers. Try again in a moment.</p>}
            {recState === 'done' && matching.length === 0 && (
              <p className="empty">No recycler in the directory lists all of these item types. Untick an item, or hand items over one at a time from their Review pages.</p>
            )}
            {recState === 'done' && matching.length > 0 && (
              <>
                <RecyclerMap center={loc} recyclers={matching} selectedId={selected} onSelect={setSelected} />
                <p className="fine">Map pins are approximate. Always call ahead to confirm the recycler accepts your items before you travel.</p>
                <ul className="list recyclers">
                  {matching.map((r) => (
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

      {chosen.length > 0 && (
        <section className="block">
          <h2>Or skip the trip: pooled pickup</h2>
          <FarNotice km={matching[0]?.distance_km} kg={totalKg} />
          <PoolPanel deviceIds={chosen.map((d) => d.id)} loc={loc} onPledged={() => window.location.reload()} />
        </section>
      )}

      {error && <p className="error" role="alert">{error}</p>}
    </article>
  )
}
