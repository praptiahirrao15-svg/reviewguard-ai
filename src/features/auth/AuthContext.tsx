import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase, isSupabaseConfigured } from '../../lib/supabase'
import type { Profile } from '../../types'

type AuthContextValue = {
  user: User | null
  profile: Profile | null
  session: Session | null
  loading: boolean
  error: string | null
  refreshProfile: () => Promise<Profile | null>
  signOut: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  async function loadProfile(userId: string) {
    const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).single()
    if (error) {
      setError('Unable to load your account profile.')
      setProfile(null)
      return null
    }
    setError(null)
    setProfile(data as Profile)
    return data as Profile
  }

  useEffect(() => {
    let active = true
    if (!isSupabaseConfigured) {
      setError('Supabase is not configured.')
      setLoading(false)
      return
    }

    supabase.auth.getSession().then(async ({ data, error }) => {
      if (!active) return
      if (error) setError('Your session could not be restored. Please sign in again.')
      setSession(data.session)
      if (data.session) await loadProfile(data.session.user.id)
      if (active) setLoading(false)
    })

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!active) return
      setSession(nextSession)
      if (!nextSession) {
        setProfile(null)
        setLoading(false)
        if (event === 'SIGNED_OUT') setError(null)
        return
      }
      // Supabase advises returning from the auth callback before making another client request.
      window.setTimeout(() => {
        if (active) void loadProfile(nextSession.user.id).finally(() => active && setLoading(false))
      }, 0)
    })

    return () => {
      active = false
      subscription.unsubscribe()
    }
  }, [])

  return <AuthContext.Provider value={{
    user: session?.user ?? null,
    profile,
    session,
    loading,
    error,
    refreshProfile: () => session ? loadProfile(session.user.id) : Promise.resolve(null),
    signOut: async () => {
      await supabase.auth.signOut()
      setSession(null)
      setProfile(null)
    },
  }}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('AuthProvider missing')
  return value
}
