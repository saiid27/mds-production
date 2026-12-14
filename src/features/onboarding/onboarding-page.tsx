import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQueryClient } from '@tanstack/react-query'
import { Check, ImagePlus } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert } from '@/components/ui/states'
import { Checkbox, Switch } from '@/components/ui/tabs-switch'
import { FormField } from '@/components/forms/form-field'
import { Logo } from '@/components/layout/logo'
import { LanguageSwitcher } from '@/components/layout/language-switcher'
import { useAuth } from '@/features/auth/auth-context'
import { useWorkspaceStore } from '@/stores/workspace-store'
import { createOrganization, MAX_LOGO_BYTES, uploadOrganizationLogo } from '@/services/organizations'
import { errorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { BASE_CURRENCIES, COA_TEMPLATES, INDUSTRIES, INDUSTRY_PRESETS, SELECTABLE_MODULES } from './industry-presets'
import type { Industry } from '@/types/domain'

const schema = z.object({
  name: z.string().trim().min(2, 'common:validation.required').max(200),
  legal_name: z.string().trim().max(250).optional(),
  industry: z.enum(INDUSTRIES as [Industry, ...Industry[]]),
  country_code: z.string().regex(/^[A-Z]{2}$/),
  city: z.string().trim().max(120).optional(),
  address: z.string().trim().max(500).optional(),
  phone: z.string().trim().regex(/^(\+?[0-9 ()-]{6,20})?$/, 'common:validation.phone').optional(),
  email: z.union([z.literal(''), z.string().trim().email('common:validation.email')]).optional(),
  tax_id: z.string().trim().max(60).optional(),
  registration_number: z.string().trim().max(60).optional(),
  base_currency: z.enum(BASE_CURRENCIES),
  fiscal_year_start_month: z.coerce.number().int().min(1).max(12),
  accounting_basis: z.enum(['accrual', 'cash']),
  coa_template: z.enum(COA_TEMPLATES),
  invoice_number_prefix: z.string().trim().regex(/^[A-Za-z0-9-]{1,10}$/, 'app:onboarding.validation.prefix'),
  require_journal_approval: z.boolean(),
  branch_name: z.string().trim().max(150).optional(),
  modules: z.array(z.string()),
})
type Values = z.infer<typeof schema>

const STEPS = ['organization', 'financial', 'modules'] as const
const STEP_FIELDS: Record<(typeof STEPS)[number], (keyof Values)[]> = {
  organization: ['name', 'legal_name', 'industry', 'country_code', 'city', 'address', 'phone', 'email', 'tax_id', 'registration_number'],
  financial: ['base_currency', 'fiscal_year_start_month', 'accounting_basis', 'coa_template', 'invoice_number_prefix', 'branch_name'],
  modules: ['modules'],
}

export function OnboardingPage() {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const setOrganization = useWorkspaceStore((s) => s.setOrganization)
  const [step, setStep] = useState(0)
  const [logo, setLogo] = useState<File | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [warning, setWarning] = useState<string | null>(null)

  const form = useForm<Values>({
    resolver: zodResolver(schema) as never,
    defaultValues: {
      // Business name entered at registration (informational metadata).
      name: typeof user?.user_metadata?.business_name === 'string' ? user.user_metadata.business_name.slice(0, 200) : '',
      industry: 'retail', country_code: 'MR', base_currency: 'MRU', fiscal_year_start_month: 1,
      accounting_basis: 'accrual', coa_template: 'commerce', invoice_number_prefix: 'INV', require_journal_approval: false,
      modules: INDUSTRY_PRESETS.retail.modules, email: '', phone: user?.phone ? `+${user.phone.replace(/^\+/, '')}` : '',
    },
  })
  const fe = form.formState.errors
  const msg = (m?: string) => (m ? t(m) : undefined)
  const [industry, modules, orgName, requireApproval] = useWatch({ control: form.control, name: ['industry', 'modules', 'name', 'require_journal_approval'] })

  const applyIndustry = (value: Industry) => {
    const preset = INDUSTRY_PRESETS[value]
    form.setValue('industry', value)
    form.setValue('coa_template', preset.coaTemplate)
    form.setValue('modules', preset.modules)
  }

  const next = async () => {
    const ok = await form.trigger(STEP_FIELDS[STEPS[step]!])
    if (ok) setStep((s) => s + 1)
  }

  const submit = form.handleSubmit(async (v) => {
    setError(null)
    try {
      const orgId = await createOrganization({
        ...v,
        email: v.email || undefined,
        default_language: i18n.resolvedLanguage ?? 'fr',
        invoice_number_prefix: v.invoice_number_prefix.toUpperCase(),
      })
      if (user) setOrganization(user.id, orgId)
      if (logo) {
        try {
          await uploadOrganizationLogo(orgId, logo)
        } catch {
          setWarning(t('app:onboarding.logo_failed'))
        }
      }
      await queryClient.invalidateQueries()
      // New organisations start without access: choose the free trial or a paid plan.
      navigate('/app/billing', { replace: true })
    } catch (e) {
      setError(errorMessage(e, t))
    }
  })

  return (
    <div className="min-h-dvh bg-background">
      <header className="flex items-center justify-between border-b bg-card px-4 py-3">
        <Logo />
        <LanguageSwitcher compact />
      </header>
      <div className="mx-auto max-w-3xl px-4 py-8">
        <h1 className="text-2xl font-bold">{t('app:onboarding.title')}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t('app:onboarding.subtitle')}</p>

        <ol className="my-6 flex items-center gap-2" aria-label={t('app:onboarding.progress')}>
          {[t('app:onboarding.steps.account'), ...STEPS.map((s) => t(`app:onboarding.steps.${s}`))].map((label, i) => {
            const done = i === 0 || i - 1 < step
            const current = i - 1 === step
            return (
              <li key={label} className="flex flex-1 items-center gap-2" aria-current={current ? 'step' : undefined}>
                <span className={cn('flex size-7 shrink-0 items-center justify-center rounded-full border text-xs font-semibold', done && !current && 'border-secondary bg-secondary text-secondary-foreground', current && 'border-primary bg-primary text-primary-foreground dark:border-secondary dark:bg-secondary dark:text-secondary-foreground')}>
                  {done && !current ? <Check className="size-3.5" /> : i + 1}
                </span>
                <span className={cn('hidden truncate text-xs sm:block', current ? 'font-semibold' : 'text-muted-foreground')}>{label}</span>
              </li>
            )
          })}
        </ol>

        {error && <Alert variant="error" className="mb-4">{error}</Alert>}
        {warning && <Alert variant="warning" className="mb-4">{warning}</Alert>}

        <form onSubmit={(e) => { e.preventDefault(); if (step === STEPS.length - 1) void submit(); else void next() }} noValidate>
          {STEPS[step] === 'organization' && (
            <Card>
              <CardHeader><CardTitle>{t('app:onboarding.steps.organization')}</CardTitle></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <FormField label={t('app:org.fields.name')} htmlFor="name" error={msg(fe.name?.message)} required className="sm:col-span-2">
                  <Input {...form.register('name')} />
                </FormField>
                <FormField label={t('app:org.fields.industry')} htmlFor="industry" hint={t('app:onboarding.industry_hint')} className="sm:col-span-2">
                  <NativeSelect value={industry} onChange={(e) => applyIndustry(e.target.value as Industry)}>
                    {INDUSTRIES.map((i) => <option key={i} value={i}>{t(`app:industries.${i}`)}</option>)}
                  </NativeSelect>
                </FormField>
                <FormField label={t('app:org.fields.legal_name')} htmlFor="legal_name"><Input {...form.register('legal_name')} /></FormField>
                <FormField label={t('app:org.fields.country')} htmlFor="country_code">
                  <NativeSelect {...form.register('country_code')}>
                    {['MR', 'SN', 'MA', 'ML', 'DZ', 'TN', 'FR', 'US'].map((c) => <option key={c} value={c}>{t(`app:countries.${c}`)}</option>)}
                  </NativeSelect>
                </FormField>
                <FormField label={t('app:org.fields.city')} htmlFor="city"><Input {...form.register('city')} /></FormField>
                <FormField label={t('app:org.fields.phone')} htmlFor="phone" error={msg(fe.phone?.message)}><Input type="tel" dir="ltr" {...form.register('phone')} /></FormField>
                <FormField label={t('app:org.fields.address')} htmlFor="address" className="sm:col-span-2"><Input {...form.register('address')} /></FormField>
                <FormField label={t('app:org.fields.email')} htmlFor="email" error={msg(fe.email?.message)}><Input type="email" {...form.register('email')} /></FormField>
                <FormField label={t('app:org.fields.tax_id')} htmlFor="tax_id"><Input dir="ltr" {...form.register('tax_id')} /></FormField>
                <FormField label={t('app:org.fields.registration_number')} htmlFor="registration_number"><Input dir="ltr" {...form.register('registration_number')} /></FormField>
                <FormField label={t('app:org.fields.logo')} htmlFor="logo" hint={t('app:onboarding.logo_hint')}>
                  <label className="flex h-9 cursor-pointer items-center gap-2 rounded-md border border-dashed px-3 text-sm text-muted-foreground hover:bg-muted">
                    <ImagePlus className="size-4" />
                    <span className="truncate">{logo?.name ?? t('app:onboarding.choose_file')}</span>
                    <input
                      id="logo"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="sr-only"
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null
                        if (f && f.size > MAX_LOGO_BYTES) { setWarning(t('errors:file_too_large')); return }
                        setLogo(f)
                      }}
                    />
                  </label>
                </FormField>
              </CardContent>
            </Card>
          )}

          {STEPS[step] === 'financial' && (
            <Card>
              <CardHeader><CardTitle>{t('app:onboarding.steps.financial')}</CardTitle></CardHeader>
              <CardContent className="grid gap-4 sm:grid-cols-2">
                <FormField label={t('app:org.fields.base_currency')} htmlFor="base_currency" hint={t('app:onboarding.currency_hint')}>
                  <NativeSelect {...form.register('base_currency')}>
                    {BASE_CURRENCIES.map((c) => <option key={c} value={c}>{c} — {t(`app:currencies.${c}`)}</option>)}
                  </NativeSelect>
                </FormField>
                <FormField label={t('app:org.fields.fiscal_year_start')} htmlFor="fiscal_year_start_month">
                  <NativeSelect {...form.register('fiscal_year_start_month')}>
                    {Array.from({ length: 12 }, (_, i) => (
                      <option key={i + 1} value={i + 1}>{new Intl.DateTimeFormat(i18n.resolvedLanguage, { month: 'long' }).format(new Date(2024, i, 1))}</option>
                    ))}
                  </NativeSelect>
                </FormField>
                <FormField label={t('app:org.fields.accounting_basis')} htmlFor="accounting_basis">
                  <NativeSelect {...form.register('accounting_basis')}>
                    <option value="accrual">{t('app:org.basis.accrual')}</option>
                    <option value="cash">{t('app:org.basis.cash')}</option>
                  </NativeSelect>
                </FormField>
                <FormField label={t('app:org.fields.coa_template')} htmlFor="coa_template" hint={t('app:onboarding.coa_hint')}>
                  <NativeSelect {...form.register('coa_template')}>
                    {COA_TEMPLATES.map((c) => <option key={c} value={c}>{t(`app:coa_templates.${c}`)}</option>)}
                  </NativeSelect>
                </FormField>
                <FormField label={t('app:org.fields.invoice_prefix')} htmlFor="invoice_number_prefix" error={msg(fe.invoice_number_prefix?.message)}>
                  <Input dir="ltr" className="uppercase" {...form.register('invoice_number_prefix')} />
                </FormField>
                <FormField label={t('app:org.fields.main_branch')} htmlFor="branch_name" hint={t('app:onboarding.branch_hint')}>
                  <Input placeholder={orgName} {...form.register('branch_name')} />
                </FormField>
                <div className="flex items-start justify-between gap-4 rounded-md border p-3 sm:col-span-2">
                  <div>
                    <p className="text-sm font-medium">{t('accounting:settings.require_approval')}</p>
                    <p className="text-xs text-muted-foreground">{t('accounting:settings.require_approval_hint')}</p>
                  </div>
                  <Switch checked={requireApproval} onCheckedChange={(v) => form.setValue('require_journal_approval', v)} aria-label={t('accounting:settings.require_approval')} />
                </div>
                <Alert variant="info" className="sm:col-span-2">{t('app:onboarding.tax_note')}</Alert>
              </CardContent>
            </Card>
          )}

          {STEPS[step] === 'modules' && (
            <Card>
              <CardHeader>
                <CardTitle>{t('app:onboarding.steps.modules')}</CardTitle>
                <p className="text-sm text-muted-foreground">{t('app:onboarding.modules_hint', { industry: t(`app:industries.${industry}`) })}</p>
              </CardHeader>
              <CardContent className="grid gap-2 sm:grid-cols-2">
                <div className="flex items-center gap-3 rounded-md border bg-muted/50 p-3">
                  <Checkbox checked disabled aria-label={t('app:modules.accounting')} />
                  <span className="text-sm font-medium">{t('app:modules.accounting')}</span>
                  <span className="ms-auto text-xs text-muted-foreground">{t('app:onboarding.always_on')}</span>
                </div>
                {SELECTABLE_MODULES.map((m) => {
                  const checked = modules.includes(m)
                  const recommended = INDUSTRY_PRESETS[industry].modules.includes(m)
                  return (
                    <label key={m} className="flex cursor-pointer items-center gap-3 rounded-md border p-3 hover:bg-muted/40">
                      <Checkbox
                        checked={checked}
                        onCheckedChange={(c) => form.setValue('modules', c ? [...modules, m] : modules.filter((x) => x !== m))}
                      />
                      <span className="text-sm">{t(`app:modules.${m}`)}</span>
                      {recommended && <span className="ms-auto text-xs font-medium text-secondary">{t('app:onboarding.recommended')}</span>}
                    </label>
                  )
                })}
              </CardContent>
            </Card>
          )}

          <div className="mt-6 flex justify-between">
            <Button type="button" variant="outline" disabled={step === 0} onClick={() => setStep((s) => s - 1)}>{t('common:back')}</Button>
            <Button type="submit" loading={form.formState.isSubmitting}>
              {step === STEPS.length - 1 ? t('app:onboarding.create') : t('common:next')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  )
}
