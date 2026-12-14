import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { env, isBackendConfigured } from './env'

/**
 * Browser Supabase client. Uses ONLY the publishable (anon) key; every
 * privileged operation is authorised server-side by RLS and SECURITY DEFINER
 * functions. `null` when the backend is not configured: features that need it
 * render a clear "backend not configured" state instead of faking data.
 */
export const supabase: SupabaseClient | null = isBackendConfigured
  ? createClient(env.supabaseUrl, env.supabaseKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
        flowType: 'pkce',
      },
    })
  : null

export class BackendNotConfiguredError extends Error {
  constructor() {
    super('backend_not_configured')
    this.name = 'BackendNotConfiguredError'
  }
}

export function requireSupabase(): SupabaseClient {
  if (!supabase) throw new BackendNotConfiguredError()
  return supabase
}
