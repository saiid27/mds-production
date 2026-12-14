/**
 * Centralised, validated access to public (VITE_*) configuration.
 * Private credentials never live here: they are Supabase secrets.
 */
const raw = import.meta.env

function clean(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export const env = {
  supabaseUrl: clean(raw.VITE_SUPABASE_URL),
  supabaseKey: clean(raw.VITE_SUPABASE_PUBLISHABLE_KEY),
  appName: clean(raw.VITE_APP_NAME) || 'MDS ERP Production',
  appUrl: clean(raw.VITE_APP_URL) || (typeof window !== 'undefined' ? window.location.origin : ''),
  defaultLanguage: (['ar', 'fr', 'en'].includes(clean(raw.VITE_DEFAULT_LANGUAGE)) ? clean(raw.VITE_DEFAULT_LANGUAGE) : 'fr') as
    | 'ar'
    | 'fr'
    | 'en',
  defaultCurrency: clean(raw.VITE_DEFAULT_CURRENCY) || 'MRU',
  contactEmail: clean(raw.VITE_CONTACT_EMAIL),
} as const

/** True when the Supabase backend is configured for this build. */
export const isBackendConfigured = Boolean(env.supabaseUrl && env.supabaseKey)
