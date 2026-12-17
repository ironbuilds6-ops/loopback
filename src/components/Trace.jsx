const STEPS = ['Scan', 'Decide', 'Drop off', 'Receipt']

// A routing trace: the journey of a device from photo to proof. `current` is the 0-based active step.
export default function Trace({ current = 0 }) {
  return (
    <ol className="trace" aria-label="Progress">
      {STEPS.map((s, i) => (
        <li key={s} className={i < current ? 'done' : i === current ? 'now' : ''} aria-current={i === current ? 'step' : undefined}>
          <span className="pad" />
          <span className="trace-label">{s}</span>
        </li>
      ))}
    </ol>
  )
}
