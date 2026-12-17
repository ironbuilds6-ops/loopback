import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export const FAR_KM = 15

// Shown when the nearest authorized recycler is a long trip away.
export function FarNotice({ km, kg }) {
  if (km == null || !Number.isFinite(km) || km <= FAR_KM) return null
  const small = Number(kg) < 5
  return (
    <p className="warn">
      The nearest authorized recycler for this is about {Math.round(km)} km away{small ? `, and the load is only ${Number(kg).toFixed(1)} kg` : ''}.
      A trip that long rarely makes sense for a small load. A pooled pickup avoids it: drop the items at a nearby collection point, and a recycler collects once enough has built up.
    </p>
  )
}

const POOL_STEPS = {
  pledged: 'Waiting for you to bring it to the collection point.',
  collected: 'Received at the collection point. It will go to a recycler with the next pickup.',
  dispatched: 'Handed to a recycler from the collection point.',
}

// Where a person's pledged device stands.
export function PoolStatus({ pool }) {
  return (
    <div className="code-card">
      <p className="muted">Pooled pickup at {pool.point_name}{pool.point_city ? `, ${pool.point_city}` : ''}</p>
      {pool.status === 'pledged' && (
        <>
          <p className="fine">Your drop code</p>
          <p className="code">{pool.drop_code}</p>
        </>
      )}
      <p>{POOL_STEPS[pool.status] || pool.status}</p>
      {pool.receipt_code && <p><Link to={`/receipt/${pool.receipt_code}`}>Open the recycler receipt {pool.receipt_code}</Link></p>}
    </div>
  )
}

// Lists nearby collection points and lets a person pledge devices to one.
export default function PoolPanel({ deviceIds, loc, onPledged }) {
  const [points, setPoints] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)

  useEffect(() => {
    let cancelled = false
    supabase.rpc('nearest_collection_points', { p_lat: loc.lat, p_lng: loc.lng, p_limit: 5 })
      .then(({ data, error }) => {
        if (cancelled) return
        if (error) setError(error.message); else setPoints(data || [])
      })
    return () => { cancelled = true }
  }, [loc.lat, loc.lng])

  async function pledge(p) {
    if (!window.confirm(`Drop ${deviceIds.length} item${deviceIds.length === 1 ? '' : 's'} at ${p.name}?`)) return
    setBusy(true); setError('')
    const { data, error } = await supabase.rpc('pledge_to_point', { p_device_ids: deviceIds, p_point_id: p.id })
    setBusy(false)
    if (error) { setError(error.message); return }
    setResult({ ...data, point: p })
    onPledged?.(data)
  }

  if (result) {
    return (
      <div className="code-card">
        <p className="okmsg">Pledged to {result.point.name}.</p>
        <p className="fine">Your drop code</p>
        <p className="code">{result.drop_code}</p>
        <p>Bring {result.items === 1 ? 'the item' : `all ${result.items} items`} to the collection point and show this code. The collector confirms receipt, and you can follow progress on each item's page.</p>
      </div>
    )
  }

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      {points === null && !error && <p className="note">Finding collection points…</p>}
      {points?.length === 0 && <p className="empty">No collection points are set up yet.</p>}
      <ul className="list recyclers">
        {points?.map((p) => {
          const have = Number(p.collected_kg) + Number(p.pledged_kg)
          const pct = Math.min(100, Math.round((have / Number(p.target_kg)) * 100))
          return (
            <li key={p.id}>
              <div className="list-main">
                <strong>{p.name}{p.is_demo && <span className="chip demo">Demo</span>}</strong>
                <span className="muted">{p.description}</span>
                <span className="fine">{p.distance_km.toFixed(1)} km away{p.recycler_name ? ` · picked up by ${p.recycler_name}` : ''}</span>
                <span className="pool-bar">
                  <span className="bar-track"><span className="bar-fill recycle top" style={{ width: `${pct}%` }} /></span>
                  <span className="fine">{have.toFixed(1)} of {Number(p.target_kg).toFixed(0)} kg needed for the next pickup</span>
                </span>
              </div>
              <button className="btn primary small" disabled={busy || !deviceIds.length} onClick={() => pledge(p)}>Drop here</button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
