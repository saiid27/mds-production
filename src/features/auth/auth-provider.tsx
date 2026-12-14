import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/lib/supabase'
import { queryClient } from '@/lib/query-client'
import { clearDrafts } from '@/lib/offline-drafts'
import { AuthContext } from './auth-context'

/**
 * Session state comes exclusively from Supabase Auth. Nothing here trusts a
 * client-supplied identity: the backend derives the user from the JWT.
 */
export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [loading, setLoading] = useState(Boolean(supabase))

  useEffect(() => {
    if (!supabase) return
    let active = true
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return
      setSession(data.session)
      setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      setSession((prev) => {
        if (event === 'SIGNED_OUT' && prev?.user) {
          // Purge cached tenant data and local drafts of the departing user.
          queryClient.clear()
          void clearDrafts(prev.user.id)
        }
        return next
      })
    })
    return () => {
      active = false
      sub.subscription.unsubscribe()
    }
  }, [])

  const signOut = useCallback(async (scope: 'local' | 'global' = 'local') => {
    if (!supabase) return
    const userId = session?.user.id
    await supabase.auth.signOut({ scope })
    queryClient.clear()
    if (userId) await clearDrafts(userId)
  }, [session])

  const value = useMemo(() => ({ session, user: session?.user ?? null, loading, signOut }), [session, loading, signOut])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
