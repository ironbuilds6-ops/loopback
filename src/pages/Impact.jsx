import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { DECISION_LABEL } from '../lib/decision'

const n = (v) => Number(v || 0)

export default function Impact() {
  const [s, setS] = useState(null)
  const [chain, setChain] = useState(null)
  const [points, setPoints] = useState([])
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.rpc('get_impact_summary').then(({ data, error }) => { if (error) setError(error.message); else setS(data) })
    supabase.rpc('verify_chain').then(({ data }) => setChain(data))
    supabase.rpc('nearest_collection_points', { p_lat: 19.9975, p_lng: 73.7898, p_limit: 10 }).then(({ data }) => setPoints(data || []))
  }, [])

  if (error) return <p className="error" role="alert">{error}</p>
  if (!s) return <p className="note">Loading…</p>

  const created = n(s.handovers_created)
  const confirmed = n(s.handovers_confirmed)
  const rate = created ? Math.round((confirmed / created) * 100) : 0
  const decided = ['repair', 'resell', 'recycle'].map((k) => [k, n(s.by_decision?.[k])])
  const maxDecided = Math.max(1, ...decided.map(([, v]) => v))

  return (
    <section>
      <h1>Impact so far</h1>
      <p className="lede">
        The metric: of the devices scanned, how many were routed to an authorized drop-off, and how many of those handovers the recycler confirmed.
      </p>

      <dl className="stats">
        <div><dt>Devices scanned</dt><dd>{n(s.devices_scanned)}</dd></div>
        <div><dt>Handovers created</dt><dd>{created}</dd></div>
        <div><dt>Confirmed by recyclers</dt><dd>{confirmed} <small>({rate}%)</small></dd></div>
        <div><dt>Estimated kg routed</dt><dd>{n(s.est_kg_routed).toFixed(1)}</dd></div>
        <div><dt>Estimated kg confirmed</dt><dd>{n(s.est_kg_confirmed).toFixed(1)}</dd></div>
        <div><dt>Hazardous items routed safely</dt><dd>{n(s.hazardous_items_routed)}</dd></div>
      </dl>
      {n(s.sample_scans) > 0 && <p className="fine">{n(s.sample_scans)} of the scans above used the built-in sample photos.</p>}

      <section className="block">
        <h2>What the triage recommended</h2>
        <div className="bars">
          {decided.map(([k, v]) => (
            <div key={k} className="bar-row">
              <span>{DECISION_LABEL[k]}</span>
              <span className="bar-track"><span className={`bar-fill ${k}`} style={{ width: `${(v / maxDecided) * 100}%` }} /></span>
              <span className="bar-pct">{v}</span>
            </div>
          ))}
        </div>
      </section>

      {points.length > 0 && (
        <section className="block">
          <h2>Pooled pickups</h2>
          <p className="fine">Small loads are collected locally and sent to a recycler together, so nobody makes a long trip for one charger.</p>
          <div className="bars">
            {points.map((p) => {
              const have = Number(p.collected_kg) + Number(p.pledged_kg)
              return (
                <div key={p.id} className="pool-row">
                  <span>{p.name}</span>
                  <span className="bar-track"><span className="bar-fill recycle top" style={{ width: `${Math.min(100, (have / Number(p.target_kg)) * 100)}%` }} /></span>
                  <span className="bar-pct">{have.toFixed(1)}/{Number(p.target_kg).toFixed(0)} kg</span>
                </div>
              )
            })}
          </div>
        </section>
      )}

      <section className="block">
        <h2>Integrity</h2>
        {chain?.valid === true && <p className="okmsg">Receipt chain verified across {chain.checked} receipt{chain.checked === 1 ? '' : 's'}.</p>}
        {chain?.valid === false && <p className="error">Receipt chain broken at {chain.broken_at}.</p>}
        <p className="fine">Weights are rough typical values for each device type, not measured. Early numbers come from demo and pilot use.</p>
      </section>
    </section>
  )
}
