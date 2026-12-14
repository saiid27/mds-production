import arAccounting from '@/locales/ar/accounting.json'
import arApp from '@/locales/ar/app.json'
import arAuth from '@/locales/ar/auth.json'
import arCommon from '@/locales/ar/common.json'
import arErrors from '@/locales/ar/errors.json'
import arMarketing from '@/locales/ar/marketing.json'
import arReports from '@/locales/ar/reports.json'
import enAccounting from '@/locales/en/accounting.json'
import enApp from '@/locales/en/app.json'
import enAuth from '@/locales/en/auth.json'
import enCommon from '@/locales/en/common.json'
import enErrors from '@/locales/en/errors.json'
import enMarketing from '@/locales/en/marketing.json'
import enReports from '@/locales/en/reports.json'
import frAccounting from '@/locales/fr/accounting.json'
import frApp from '@/locales/fr/app.json'
import frAuth from '@/locales/fr/auth.json'
import frCommon from '@/locales/fr/common.json'
import frErrors from '@/locales/fr/errors.json'
import frMarketing from '@/locales/fr/marketing.json'
import frReports from '@/locales/fr/reports.json'

export const NAMESPACES = ['common', 'marketing', 'auth', 'app', 'accounting', 'reports', 'errors'] as const

export const resources = {
  en: { common: enCommon, marketing: enMarketing, auth: enAuth, app: enApp, accounting: enAccounting, reports: enReports, errors: enErrors },
  fr: { common: frCommon, marketing: frMarketing, auth: frAuth, app: frApp, accounting: frAccounting, reports: frReports, errors: frErrors },
  ar: { common: arCommon, marketing: arMarketing, auth: arAuth, app: arApp, accounting: arAccounting, reports: arReports, errors: arErrors },
} as const
