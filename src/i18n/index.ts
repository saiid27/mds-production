import i18n from 'i18next'
import LanguageDetector from 'i18next-browser-languagedetector'
import { initReactI18next } from 'react-i18next'
import { env } from '@/lib/env'
import { resources, NAMESPACES } from './resources'

export const LANGUAGES = [
  { code: 'fr', label: 'Français', dir: 'ltr' },
  { code: 'ar', label: 'العربية', dir: 'rtl' },
  { code: 'en', label: 'English', dir: 'ltr' },
] as const

export type LanguageCode = (typeof LANGUAGES)[number]['code']

export function languageDirection(lang: string): 'rtl' | 'ltr' {
  return lang.startsWith('ar') ? 'rtl' : 'ltr'
}

/** Keeps <html lang dir> in sync so RTL layout, fonts and printing follow the language. */
export function applyDocumentLanguage(lang: string) {
  if (typeof document === 'undefined') return
  document.documentElement.lang = lang
  document.documentElement.dir = languageDirection(lang)
}

void i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources,
    ns: NAMESPACES as unknown as string[],
    defaultNS: 'common',
    fallbackLng: env.defaultLanguage,
    supportedLngs: ['fr', 'ar', 'en'],
    nonExplicitSupportedLngs: true,
    load: 'languageOnly',
    interpolation: { escapeValue: false },
    detection: {
      order: ['localStorage', 'navigator', 'htmlTag'],
      lookupLocalStorage: 'mds-erp.language',
      caches: ['localStorage'],
    },
    returnNull: false,
  })

applyDocumentLanguage(i18n.resolvedLanguage ?? env.defaultLanguage)
i18n.on('languageChanged', applyDocumentLanguage)

export default i18n
