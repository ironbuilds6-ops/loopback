import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { DEVICE_TYPES } from '../lib/constants'

const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0)
const label = (k) => DEVICE_TYPES[k] || k || 'unknown'

export default function Evaluation() {
  const [s, setS] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.rpc('get_eval_summary').then(({ data, error }) => { if (error) setError(error.message); else setS(data) })
  }, [])

  if (error) return <p className="error" role="alert">{error}</p>
  if (!s) return <p className="note">Loading…</p>

  const scans = Number(s.scans)
  return (
    <section>
      <h1>How reliable is the AI?</h1>
      <p className="lede">
        Every scan shows the AI's answer and lets the person correct it. This page measures how often the answer was kept, and whether higher confidence really means fewer mistakes.
      </p>

      {scans === 0 ? (
        <p className="empty">No scans yet. Scan a few devices and review them to see results here.</p>
      ) : (
        <>
          <dl className="stats">
            <div><dt>Scans reviewed</dt><dd>{scans}</dd></div>
            <div><dt>Device type kept</dt><dd>{pct(Number(s.type_kept), scans)}% <small>({Number(s.type_kept)} of {scans})</small></dd></div>
            <div><dt>Condition kept</dt><dd>{pct(Number(s.condition_kept), scans)}% <small>({Number(s.condition_kept)} of {scans})</small></dd></div>
          </dl>

          <section className="block">
            <h2>Does confidence mean anything?</h2>
            <p>If confidence is trustworthy, the high-confidence band should be kept far more often than the low one.</p>
            <table className="eval-table">
              <thead><tr><th>AI confidence</th><th>Scans</th><th>Type kept</th><th></th></tr></thead>
              <tbody>
                {s.by_confidence.map((b) => (
                  <tr key={b.band}>
                    <td>{b.band}</td>
                    <td>{b.scans}</td>
                    <td>{pct(b.kept, b.scans)}%</td>
                    <td><span className="bar-track"><span className="bar-fill recycle top" style={{ width: `${pct(b.kept, b.scans)}%` }} /></span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="block">
            <h2>Most common mistakes</h2>
            {s.common_mistakes.length === 0 ? (
              <p>No device types have been corrected yet.</p>
            ) : (
              <ul className="factors">
                {s.common_mistakes.map((m, i) => (
                  <li key={i}>AI said <strong>{label(m.predicted)}</strong>, corrected to <strong>{label(m.corrected_to)}</strong> ({m.count}×)</li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}

      <section className="block">
        <h2>How to read this</h2>
        <p className="fine">
          "Kept" means the person did not change that field after reviewing and saving. It is a proxy for accuracy, not a labeled benchmark: people can miss mistakes, and corrections only count once saved.
          Small samples are noisy. The numbers update live as more devices are scanned.
        </p>
      </section>
    </section>
  )
}
