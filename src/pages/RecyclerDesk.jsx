import { useCallback, useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { DEVICE_TYPES, HAZARDS } from '../lib/constants'

const fmt = (iso) => new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })

function RecyclerSection({ recycler }) {
  const nav = useNavigate()
  const [rows, setRows] = useState(null)
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase.from('handovers').select('receipt_code, status, created_at, received_at')
      .eq('recycler_id', recycler.id).order('created_at', { ascending: false }).limit(20)
    setRows(data || [])
  }, [recycler.id])
  useEffect(() => { load() }, [load])

  async function confirm(c) {
    setBusy(true); setError('')
    const { error } = await supabase.rpc('confirm_receipt', { p_code: c })
    if (error) setError(error.message); else await load()
    setBusy(false)
  }

  return (
    <section className="block">
      <h2>{recycler.name}</h2>
      <p className="fine">Recycler desk. Confirm what arrives at your facility.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (code.trim()) nav(`/receipt/${code.trim().toUpperCase()}`) }}>
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Receipt code, e.g. 3F9A12BC" autoCapitalize="characters" style={{ maxWidth: 260 }} />
        <button className="btn small" disabled={!code.trim()}>Open receipt</button>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {rows === null && <p className="note">Loading…</p>}
      {rows?.length === 0 && <p className="empty">No receipts addressed to you yet.</p>}
      <ul className="list">
        {rows?.map((r) => (
          <li key={r.receipt_code} className="desk-row">
            <Link to={`/receipt/${r.receipt_code}`}><strong>{r.receipt_code}</strong></Link>
            <span className="muted">{r.status === 'received' ? `Received ${fmt(r.received_at)}` : `Issued ${fmt(r.created_at)}`}</span>
            {r.status === 'pending' && <button className="btn primary small" disabled={busy} onClick={() => confirm(r.receipt_code)}>Confirm received</button>}
            {r.status === 'received' && <span className="chip recycle">Received</span>}
          </li>
        ))}
      </ul>
    </section>
  )
}

function PointSection({ point }) {
  const nav = useNavigate()
  const [stats, setStats] = useState(null)
  const [recyclers, setRecyclers] = useState([])
  const [recyclerId, setRecyclerId] = useState(point.recycler_id || '')
  const [code, setCode] = useState('')
  const [found, setFound] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [msg, setMsg] = useState('')

  const load = useCallback(async () => {
    const { data } = await supabase.rpc('nearest_collection_points', { p_lat: point.lat, p_lng: point.lng, p_limit: 25 })
    setStats((data || []).find((p) => p.id === point.id) || null)
  }, [point.id, point.lat, point.lng])
  useEffect(() => { load() }, [load])
  useEffect(() => {
    supabase.rpc('nearest_recyclers', { p_lat: point.lat, p_lng: point.lng, p_category: null, p_limit: 15 })
      .then(({ data }) => setRecyclers(data || []))
  }, [point.lat, point.lng])

  async function lookup(e) {
    e.preventDefault()
    setError(''); setMsg(''); setFound(null)
    const { data, error } = await supabase.rpc('collector_lookup', { p_code: code })
    if (error) setError(error.message)
    else if (!data) setError('No drop with that code at your collection point.')
    else setFound(data)
  }

  async function confirmDrop() {
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('collector_confirm', { p_code: code })
    setBusy(false)
    if (error) { setError(error.message); return }
    setFound(data); setMsg('Marked as received.'); load()
  }

  async function dispatch() {
    if (!recyclerId) { setError('Choose a recycler first.'); return }
    if (!window.confirm('Hand everything collected so far to this recycler under one receipt?')) return
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('dispatch_pool', { p_point_id: point.id, p_recycler_id: recyclerId })
    setBusy(false)
    if (error) { setError(error.message); return }
    nav(`/receipt/${data.receipt_code}`)
  }

  const collected = Number(stats?.collected_kg || 0)
  const pledged = Number(stats?.pledged_kg || 0)
  const target = Number(point.target_kg)
  const pct = Math.min(100, Math.round((collected / target) * 100))

  return (
    <section className="block">
      <h2>{point.name}</h2>
      <p className="fine">Collection point desk. Confirm drops, then send the pooled batch to a recycler.</p>
      <div className="pool-bar">
        <span className="bar-track"><span className="bar-fill recycle top" style={{ width: `${pct}%` }} /></span>
        <span className="fine">{collected.toFixed(1)} kg received, {pledged.toFixed(1)} kg promised, target {target.toFixed(0)} kg</span>
      </div>

      <h3>Confirm a drop</h3>
      <form className="row" onSubmit={lookup}>
        <input value={code} onChange={(e) => { setCode(e.target.value); setFound(null) }} placeholder="Drop code, e.g. A1B2C3" autoCapitalize="characters" style={{ maxWidth: 220 }} />
        <button className="btn small" disabled={!code.trim()}>Look up</button>
      </form>
      {found && (
        <div className="code-card">
          <ul className="plain">
            {found.items.map((it, i) => (
              <li key={i}>
                {[it.brand, DEVICE_TYPES[it.device_type]].filter(Boolean).join(' ')}{it.quantity > 1 ? ` ×${it.quantity}` : ''}
                {it.hazards?.length ? ` (${it.hazards.map((h) => HAZARDS[h] || h).join(', ')})` : ''}
                <span className="fine"> · {it.status}</span>
              </li>
            ))}
          </ul>
          {found.items.some((it) => it.status === 'pledged') && (
            <button className="btn primary" disabled={busy} onClick={confirmDrop}>Confirm items received</button>
          )}
        </div>
      )}

      <h3>Send to a recycler</h3>
      <div className="row">
        <select value={recyclerId} onChange={(e) => setRecyclerId(e.target.value)} style={{ maxWidth: 380 }}>
          <option value="">Choose a recycler…</option>
          {recyclers.map((r) => <option key={r.id} value={r.id}>{r.name} ({r.distance_km.toFixed(0)} km)</option>)}
        </select>
        <button className="btn primary" disabled={busy || collected <= 0 || !recyclerId} onClick={dispatch}>Dispatch collected items</button>
      </div>
      <p className="fine">The recycler gets one hash-chained receipt covering every collected item, and each contributor can see it on their item.</p>
      {msg && <p className="okmsg" role="status">{msg}</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  )
}

export default function RecyclerDesk() {
  const { user, isGuest } = useAuth()
  const [points, setPoints] = useState(null)
  const [recs, setRecs] = useState(null)

  useEffect(() => {
    if (!user || isGuest) return
    supabase.from('collection_points').select('*').eq('owner_id', user.id).then(({ data }) => setPoints(data || []))
    supabase.from('recyclers').select('id, name, city').eq('owner_id', user.id).then(({ data }) => setRecs(data || []))
  }, [user, isGuest])

  if (!user || isGuest) {
    return (
      <section className="narrow">
        <h1>Desk</h1>
        <p>This area is for registered recyclers and collection point hosts. <Link to="/login">Sign in</Link> with your desk account.</p>
      </section>
    )
  }
  if (points === null || recs === null) return <p className="note">Loading…</p>
  if (!points.length && !recs.length) {
    return (
      <section className="narrow">
        <h1>Desk</h1>
        <p>This account isn't linked to a recycler or a collection point yet. Ask the Loopback team to link it.</p>
      </section>
    )
  }
  return (
    <section>
      <h1>Desk</h1>
      {points.map((p) => <PointSection key={p.id} point={p} />)}
      {recs.map((r) => <RecyclerSection key={r.id} recycler={r} />)}
    </section>
  )
}
