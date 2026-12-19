import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'

function HeroTrace() {
  return (
    <svg className="hero-trace" viewBox="0 0 360 130" role="img" aria-label="A route from scanning a device, to deciding, to dropping it off, to getting a receipt">
      <path className="draw" pathLength="1" d="M24 88 H120 V34 H228 V88 H336" fill="none" stroke="#D9A92B" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      {[[24, 88], [120, 34], [228, 88], [336, 88]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r="9" fill="#F3F6EF" stroke="#D9A92B" strokeWidth="4" />
      ))}
      <g className="hero-labels" fontSize="13" fill="#F3F6EF" textAnchor="middle">
        <text x="24" y="118">Scan</text>
        <text x="120" y="20">Decide</text>
        <text x="228" y="118">Drop off</text>
        <text x="336" y="118">Receipt</text>
      </g>
    </svg>
  )
}

export default function Landing() {
  const [s, setS] = useState(null)
  useEffect(() => { supabase.rpc('get_impact_summary').then(({ data }) => setS(data)) }, [])

  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <h1>Every dead device has a next stop.</h1>
          <p>Photograph a broken phone, charger, or laptop. Loopback tells you whether to repair, resell, or recycle it, finds an authorized drop-off, and gives you a receipt that proves it got there.</p>
          <div className="row">
            <Link className="btn gold" to="/scan">Scan a device</Link>
            <Link className="btn ghost" to="/impact">See the impact</Link>
          </div>
          <p className="hero-note">No dead device handy? <Link to="/scan">Try a sample photo</Link>.</p>
        </div>
        <HeroTrace />
      </section>

      <section className="why">
        <h2>The gap we're closing</h2>
        <p>
          India generated about 14 lakh tonnes of e-waste in FY26 according to data tabled in Parliament, and recycling is not keeping pace with growth.
          People don't know if a device is worth fixing, where an authorized recycler is, or whether what they hand over is recycled properly.
        </p>
        <ul className="three">
          <li><strong>Decide.</strong> A photo becomes a repair, resell, or recycle call, with the reasons shown.</li>
          <li><strong>Drop off.</strong> The nearest authorized recycler that accepts that device type.</li>
          <li><strong>Prove.</strong> A QR receipt the recycler confirms, linked into a tamper-evident chain.</li>
        </ul>
      </section>

      {s && (
        <section className="live">
          <p><strong>{Number(s.devices_scanned)}</strong> devices scanned · <strong>{Number(s.handovers_confirmed)}</strong> handovers confirmed by recyclers</p>
        </section>
      )}
    </>
  )
}
