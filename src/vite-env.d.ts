/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string
  readonly VITE_APP_NAME?: string
  readonly VITE_APP_URL?: string
  readonly VITE_DEFAULT_LANGUAGE?: string
  readonly VITE_DEFAULT_CURRENCY?: string
  readonly VITE_CONTACT_EMAIL?: string
}
