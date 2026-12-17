import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { QRCodeSVG } from 'qrcode.react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { DEVICE_TYPES, HAZARDS } from '../lib/constants'
import { DECISION_LABEL } from '../lib/decision'
import Trace from '../components/Trace'

const fmt = (iso) => (iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '')

export default function Receipt() {
  const { code } = useParams()
  const { user } = useAuth()
  const [r, setR] = useState(undefined)
  const [chain, setChain] = useState(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function load() {
    const [a, b] = await Promise.all([
      supabase.rpc('verify_receipt', { p_code: code }),
      supabase.rpc('verify_chain'),
    ])
    setR(a.error ? null : a.data)
    setChain(b.data)
  }
  useEffect(() => { load() }, [code]) // eslint-disable-line react-hooks/exhaustive-deps

  async function confirm() {
    setBusy(true); setError('')
    const { error } = await supabase.rpc('confirm_receipt', { p_code: code })
    if (error) setError(error.message.includes('not allowed') ? 'Only the recycler named on this receipt can confirm it.' : error.message)
    else await load()
    setBusy(false)
  }

  if (r === undefined) return <p className="note">Checking receipt…</p>
  if (r === null) {
    return (
      <section className="narrow">
        <h1>Receipt not found</h1>
        <p>No receipt matches <strong>{code}</strong>. Check the code and try again.</p>
        <Link to="/">Back to home</Link>
      </section>
    )
  }

  const received = r.status === 'received'
  const url = `${window.location.origin}/receipt/${r.receipt_code}`
  const many = (r.items?.length ?? 0) > 1
  const hazardList = [...new Set(r.items?.length ? r.items.flatMap((i) => i.hazards || []) : r.hazards || [])]

  return (
    <article className="narrow">
      <Trace current={received ? 4 : 3} />
      <h1>Receipt {r.receipt_code}</h1>
      <p className={`status ${received ? 'ok' : 'pending'}`}>
        {received ? `Received by the recycler on ${fmt(r.received_at)}` : 'Waiting for the recycler to confirm they received it'}
      </p>

      <div className="split">
        <QRCodeSVG value={url} size={148} bgColor="#FFFFFF" fgColor="#0F4C3A" level="M" marginSize={2} className="qr" />
        <dl className="facts">
          <dt>{many ? 'Items' : 'Device'}</dt>
          <dd>
            {many ? (
              <ul className="plain">
                {r.items.map((it, i) => (
                  <li key={i}>{[it.brand, DEVICE_TYPES[it.device_type]].filter(Boolean).join(' ')}{it.quantity > 1 ? ` ×${it.quantity}` : ''}</li>
                ))}
              </ul>
            ) : [r.brand, DEVICE_TYPES[r.device_type]].filter(Boolean).join(' ')}
          </dd>
          {!many && <><dt>Decision</dt><dd>{DECISION_LABEL[r.decision] || r.decision}</dd></>}
          <dt>Handed to</dt><dd>{r.recycler_name}{r.recycler_city ? `, ${r.recycler_city}` : ''}</dd>
          <dt>Authorization</dt>
          <dd>{r.authorization_ref || 'Not recorded'}{r.recycler_verified ? '' : ' (not yet checked)'}</dd>
          {r.collection_point && <><dt>Collected at</dt><dd>{r.collection_point}</dd></>}
          <dt>Created</dt><dd>{fmt(r.created_at)}</dd>
          {hazardList.length > 0 && <><dt>Hazards</dt><dd>{hazardList.map((h) => HAZARDS[h] || h).join(', ')}</dd></>}
        </dl>
      </div>

      {!received && user && (
        <div className="block">
          <button className="btn primary" onClick={confirm} disabled={busy}>{busy ? 'Confirming…' : 'Confirm received (recycler)'}</button>
          <p className="fine">Only the recycler named on this receipt can confirm it.</p>
        </div>
      )}
      {error && <p className="error" role="alert">{error}</p>}

      <section className="block">
        <h2>Tamper check</h2>
        {chain?.valid === true && <p className="okmsg">Chain verified: {chain.checked} receipt{chain.checked === 1 ? '' : 's'} linked, no edits detected.</p>}
        {chain?.valid === false && <p className="error">Chain broken at receipt {chain.broken_at}. A record was changed after it was issued.</p>}
        <p className="fine">Each receipt includes a fingerprint of the one before it, so changing any past record breaks the chain. This makes edits detectable. It does not replace audits of the recycler.</p>
        <details>
          <summary>Show fingerprints</summary>
          <p className="hash"><strong>This receipt:</strong> {r.receipt_hash}</p>
          <p className="hash"><strong>Previous receipt:</strong> {r.prev_hash}</p>
        </details>
      </section>
    </article>
  )
}
