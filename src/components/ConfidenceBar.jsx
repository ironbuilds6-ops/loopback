export default function ConfidenceBar({ label, value }) {
  const pct = Math.round((value ?? 0) * 100)
  const level = pct >= 75 ? 'high' : pct >= 45 ? 'mid' : 'low'
  return (
    <div className="conf">
      <span className="conf-label">{label}</span>
      <span className="conf-track" role="img" aria-label={`${label} confidence ${pct} percent`}>
        <span className={`conf-fill ${level}`} style={{ width: `${pct}%` }} />
      </span>
      <span className="conf-pct">{pct}%</span>
    </div>
  )
}
