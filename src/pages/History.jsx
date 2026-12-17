import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { DEVICE_TYPES } from '../lib/constants'
import { DECISION_LABEL } from '../lib/decision'

const STATUS = { identified: 'Identified', decided: 'Decided', handed_over: 'Handed over' }

export default function History() {
  const [rows, setRows] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    supabase.from('devices').select('id, device_type, brand, model_guess, decision, status, created_at')
      .order('created_at', { ascending: false })
      .then(({ data, error }) => { if (error) setError(error.message); else setRows(data) })
  }, [])

  return (
    <section>
      <h1>My devices</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {rows === null && !error && <p className="note">Loading…</p>}
      {rows?.length === 0 && (
        <p className="empty">Nothing scanned yet. <Link to="/scan">Scan your first device</Link>.</p>
      )}
      <ul className="list">
        {rows?.map((d) => (
          <li key={d.id}>
            <Link to={`/device/${d.id}`}>
              <span className="list-main">
                <strong>{[d.brand, DEVICE_TYPES[d.device_type] || 'Device'].filter(Boolean).join(' ')}</strong>
                {d.model_guess && <span className="muted"> {d.model_guess}</span>}
              </span>
              <span className="list-meta">
                {d.decision && <span className={`chip ${d.decision}`}>{DECISION_LABEL[d.decision]}</span>}
                <span className="muted">{STATUS[d.status]} · {new Date(d.created_at).toLocaleDateString('en-IN')}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
