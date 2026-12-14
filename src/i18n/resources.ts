import arCommerce from '@/locales/ar/commerce.json'
import frCommerce from '@/locales/fr/commerce.json'
import enCommerce from '@/locales/en/commerce.json'
import arAccounting from '@/locales/ar/accounting.json'
import arAdmin from '@/locales/ar/admin.json'
import arApp from '@/locales/ar/app.json'
import arAuth from '@/locales/ar/auth.json'
import arBilling from '@/locales/ar/billing.json'
import arCommon from '@/locales/ar/common.json'
import arErrors from '@/locales/ar/errors.json'
import arMarketing from '@/locales/ar/marketing.json'
import arPrinting from '@/locales/ar/printing.json'
import arReports from '@/locales/ar/reports.json'
import enAccounting from '@/locales/en/accounting.json'
import enAdmin from '@/locales/en/admin.json'
import enApp from '@/locales/en/app.json'
import enAuth from '@/locales/en/auth.json'
import enBilling from '@/locales/en/billing.json'
import enCommon from '@/locales/en/common.json'
import enErrors from '@/locales/en/errors.json'
import enMarketing from '@/locales/en/marketing.json'
import enPrinting from '@/locales/en/printing.json'
import enReports from '@/locales/en/reports.json'
import frAccounting from '@/locales/fr/accounting.json'
import frAdmin from '@/locales/fr/admin.json'
import frApp from '@/locales/fr/app.json'
import frAuth from '@/locales/fr/auth.json'
import frBilling from '@/locales/fr/billing.json'
import frCommon from '@/locales/fr/common.json'
import frErrors from '@/locales/fr/errors.json'
import frMarketing from '@/locales/fr/marketing.json'
import frPrinting from '@/locales/fr/printing.json'
import frReports from '@/locales/fr/reports.json'

export const NAMESPACES = ['common', 'marketing', 'auth', 'app', 'accounting', 'reports', 'errors', 'billing', 'admin', 'printing', 'commerce'] as const

export const resources = {
  en: { commerce: enCommerce, common: enCommon, marketing: enMarketing, auth: enAuth, app: enApp, accounting: enAccounting, reports: enReports, errors: enErrors, billing: enBilling, admin: enAdmin, printing: enPrinting },
  fr: { commerce: frCommerce, common: frCommon, marketing: frMarketing, auth: frAuth, app: frApp, accounting: frAccounting, reports: frReports, errors: frErrors, billing: frBilling, admin: frAdmin, printing: frPrinting },
  ar: { commerce: arCommerce, common: arCommon, marketing: arMarketing, auth: arAuth, app: arApp, accounting: arAccounting, reports: arReports, errors: arErrors, billing: arBilling, admin: arAdmin, printing: arPrinting },
} as const
