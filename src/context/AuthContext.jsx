import { createContext, useContext, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const AuthContext = createContext(null)

// Guests are signed in anonymously and automatically, so nobody hits a login wall.
// One shared promise prevents React StrictMode from creating two guest users in dev.
let sessionPromise = null
function ensureSession() {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const { data } = await supabase.auth.getSession()
      if (data.session) return { session: data.session, error: '' }
      const { data: anon, error } = await supabase.auth.signInAnonymously()
      return { session: anon?.session ?? null, error: error?.message ?? '' }
    })()
  }
  return sessionPromise
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    let active = true
    ensureSession().then(({ session, error }) => {
      if (!active) return
      setSession(session)
      setAuthError(error)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'SIGNED_OUT') {
        // Back to a fresh guest session after a recycler signs out.
        sessionPromise = null
        setTimeout(() => ensureSession().then(({ session }) => setSession(session)), 0)
      }
    })
    return () => { active = false; sub.subscription.unsubscribe() }
  }, [])

  const userId = session?.user?.id
  useEffect(() => {
    if (!userId) { setProfile(null); return }
    supabase.from('profiles').select('display_name, role').eq('id', userId).maybeSingle()
      .then(({ data }) => setProfile(data))
  }, [userId])

  const value = {
    session,
    user: session?.user ?? null,
    isGuest: !!session?.user?.is_anonymous,
    profile,
    role: profile?.role ?? 'user',
    loading,
    authError,
    signOut: () => supabase.auth.signOut(),
  }
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
