import { useAuth } from '../context/AuthContext'

// Not a login wall: guests are signed in automatically. This only waits for that to finish.
export default function RequireAuth({ children }) {
  const { user, loading, authError } = useAuth()
  if (loading) return <p className="note">Getting things ready…</p>
  if (!user) {
    return (
      <section className="narrow">
        <h1>Guest access isn't switched on yet</h1>
        <p>
          {authError || 'Could not start a guest session.'} In Supabase, open Authentication → Sign In / Providers and turn on
          <strong> Allow anonymous sign-ins</strong>, then reload this page.
        </p>
      </section>
    )
  }
  return children
}
