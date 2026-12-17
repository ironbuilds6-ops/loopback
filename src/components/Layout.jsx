import { Link, NavLink, Outlet } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export function Logo({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#D9A92B" />
      <path d="M14 40h14V22h22" fill="none" stroke="#0F4C3A" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="14" cy="40" r="6" fill="#0F4C3A" />
      <circle cx="50" cy="22" r="6" fill="#F3F6EF" />
    </svg>
  )
}

export default function Layout() {
  const { user, isGuest, role, signOut } = useAuth()
  const hasDesk = !!user && !isGuest
  return (
    <div className="app">
      <header className="top">
        <Link to="/" className="brand"><Logo /><span>Loopback</span></Link>
        <nav aria-label="Main">
          <NavLink to="/scan">Scan</NavLink>
          <NavLink to="/devices">My scans</NavLink>
          <NavLink to="/impact">Impact</NavLink>
          <NavLink to="/evaluation">Evaluation</NavLink>
          {hasDesk && <NavLink to="/recycler">Desk</NavLink>}
        </nav>
      </header>
      <main><Outlet /></main>
      <footer className="foot">
        <p>Built for Arbiter Hacks V1, Rethinking Waste track. Value figures are assumption-based estimates.</p>
        <p>
          {user && !isGuest
            ? <button className="linkish" onClick={signOut}>Sign out</button>
            : <Link to="/login">Recycler sign-in</Link>}
        </p>
      </footer>
    </div>
  )
}
