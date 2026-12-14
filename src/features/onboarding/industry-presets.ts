import type { Industry, ModuleCode } from '@/types/domain'

export interface IndustryPreset {
  coaTemplate: 'general' | 'commerce' | 'services' | 'manufacturing' | 'nonprofit'
  modules: ModuleCode[]
  /** Dashboard widgets emphasised for this industry. */
  widgets: string[]
}

export const INDUSTRIES: Industry[] = [
  'retail', 'supermarket', 'wholesale', 'distribution', 'restaurant', 'cafe', 'pharmacy', 'healthcare', 'clinic',
  'construction', 'transportation', 'education', 'services', 'freelancer', 'individual', 'nonprofit', 'manufacturing',
  'enterprise', 'other',
]

const COMMERCE: IndustryPreset = { coaTemplate: 'commerce', modules: ['sales', 'purchases', 'inventory', 'pos', 'expenses', 'treasury'], widgets: ['revenue', 'inventory', 'receivables'] }
const SERVICES: IndustryPreset = { coaTemplate: 'services', modules: ['sales', 'expenses', 'treasury'], widgets: ['revenue', 'receivables', 'cash'] }

export const INDUSTRY_PRESETS: Record<Industry, IndustryPreset> = {
  retail: COMMERCE,
  supermarket: COMMERCE,
  wholesale: { ...COMMERCE, modules: ['sales', 'purchases', 'inventory', 'expenses', 'treasury'] },
  distribution: { ...COMMERCE, modules: ['sales', 'purchases', 'inventory', 'expenses', 'treasury', 'distribution'] },
  restaurant: { ...COMMERCE, modules: ['sales', 'purchases', 'inventory', 'pos', 'expenses', 'treasury', 'restaurant'] },
  cafe: { ...COMMERCE, modules: ['sales', 'purchases', 'inventory', 'pos', 'expenses', 'treasury', 'restaurant'] },
  pharmacy: { ...COMMERCE, modules: ['sales', 'purchases', 'inventory', 'pos', 'expenses', 'treasury', 'pharmacy'] },
  healthcare: { ...SERVICES, modules: ['sales', 'expenses', 'treasury', 'inventory', 'hr', 'budgets', 'healthcare'] },
  clinic: { ...SERVICES, modules: ['sales', 'expenses', 'treasury', 'inventory', 'healthcare'] },
  construction: { coaTemplate: 'general', modules: ['sales', 'purchases', 'expenses', 'treasury', 'projects', 'assets', 'construction'], widgets: ['projects', 'cash'] },
  transportation: { coaTemplate: 'services', modules: ['sales', 'expenses', 'treasury', 'assets', 'transportation'], widgets: ['revenue', 'expenses'] },
  education: { coaTemplate: 'services', modules: ['sales', 'expenses', 'treasury', 'hr', 'payroll', 'budgets', 'education'], widgets: ['receivables', 'cash'] },
  services: SERVICES,
  freelancer: { coaTemplate: 'services', modules: ['sales', 'expenses'], widgets: ['revenue', 'cash'] },
  individual: { coaTemplate: 'services', modules: ['expenses'], widgets: ['cash'] },
  nonprofit: { coaTemplate: 'nonprofit', modules: ['expenses', 'treasury', 'budgets', 'projects', 'nonprofit'], widgets: ['cash', 'budgets'] },
  manufacturing: { coaTemplate: 'manufacturing', modules: ['sales', 'purchases', 'inventory', 'expenses', 'treasury', 'manufacturing'], widgets: ['inventory', 'revenue'] },
  enterprise: { coaTemplate: 'general', modules: ['sales', 'purchases', 'inventory', 'expenses', 'treasury', 'banking', 'hr', 'payroll', 'assets', 'budgets', 'projects', 'taxes', 'documents'], widgets: ['revenue', 'cash', 'receivables'] },
  other: { coaTemplate: 'general', modules: ['sales', 'expenses', 'treasury'], widgets: ['revenue', 'cash'] },
}

/** Modules offered at onboarding (accounting is always on). */
export const SELECTABLE_MODULES: ModuleCode[] = [
  'sales', 'purchases', 'inventory', 'pos', 'expenses', 'treasury', 'banking', 'hr', 'payroll', 'assets', 'projects',
  'budgets', 'manufacturing', 'taxes', 'documents', 'ai', 'restaurant', 'pharmacy', 'healthcare', 'distribution',
  'construction', 'education', 'transportation', 'nonprofit',
]

export const COA_TEMPLATES = ['general', 'commerce', 'services', 'manufacturing', 'nonprofit'] as const
export const BASE_CURRENCIES = ['MRU', 'USD', 'EUR', 'XOF', 'MAD', 'GBP'] as const
