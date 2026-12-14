import { Link } from 'react-router'
import { toE164 } from '@/lib/phone'
import { PaymentMethodDetails } from '@/features/billing/payment-method-details'
import { billingKeys } from '@/features/billing/use-billing'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Spinner } from '@/components/ui/misc'
import { ErrorState } from '@/components/ui/states'
import { fetchAllPlans, fetchAllMethods, savePlan, savePaymentMethod, uploadPlatformAsset } from '@/services/admin'
import type { Plan, PaymentMethod } from '@/services/billing'
import { errorMessage } from '@/lib/errors'
import { useAdmin } from './admin-context'
import { AdminForbidden } from './admin-layout'

const emptyPlan = { id: '', code: '', name: '', description: '', billing_period: 'monthly', duration_months: 1, duration_days: null, price: '0', currency: 'MRU', max_users: null, sort_order: 0, is_active: false, name_translations: {}, features: [] }
const emptyMethod = { id: '', code: '', name: '', kind: 'mobile_money', recipient_name: '', recipient_phone: '', recipient_account: '', instructions: '', sort_order: 0, is_active: false, instructions_translations: {}, logo_path: null, qr_path: null }

function CatalogPage({ methods = false }: { methods?: boolean }) {
  const { t } = useTranslation()
  const { can } = useAdmin()
  const allowed = can(methods ? 'platform.payment_methods.manage' : 'platform.plans.manage')
  const client = useQueryClient()
  const kind = methods ? 'methods' : 'plans'
  const [draft, setDraft] = useState<Record<string, unknown> | null>(null)
  const [features, setFeatures] = useState('')
  const [uploading, setUploading] = useState(false)
  const query = useQuery<(Plan | PaymentMethod)[]>({ queryKey: ['admin', kind], queryFn: methods ? fetchAllMethods : fetchAllPlans, enabled: allowed })
  const save = useMutation({ mutationFn: () => {
    if (methods) {
      const phone = toE164(String(draft?.recipient_phone ?? ''))
      if (draft?.is_active && draft.kind === 'mobile_money' && !phone) throw new Error('invalid_phone')
      return savePaymentMethod({ ...draft, recipient_phone: phone || draft?.recipient_phone || null })
    }
    return savePlan({ ...draft, features: features.split('\n').map(s => s.trim()).filter(Boolean) })
  }, onSuccess: async () => { setDraft(null); await Promise.all([client.invalidateQueries({ queryKey: ['admin'] }), client.invalidateQueries({ queryKey: methods ? billingKeys.methods : billingKeys.plans })]); toast.success(t('admin:catalog.saved')) }, onError: e => toast.error(errorMessage(e, t)) })
  if (!allowed) return <AdminForbidden />
  const field = (key: string, type = 'text', required = false) => <label key={key} className="space-y-1 text-sm">{t(`admin:catalog.${key}`)}<Input type={type} value={String(draft?.[key] ?? '')} required={required} min={type === 'number' ? 0 : undefined} step={key === 'price' ? '0.01' : undefined} disabled={key === 'code' && Boolean(draft?.id)} onChange={e => setDraft({ ...draft, [key]: type === 'number' && key !== 'price' ? e.target.value === '' ? null : Number(e.target.value) : e.target.value })} /></label>
  return <div className="space-y-4"><PageHeader title={t(methods ? 'admin:catalog.methods' : 'admin:catalog.plans')} actions={<Button onClick={() => { setDraft({ ...(methods ? { ...emptyMethod, code: 'payment_' + crypto.randomUUID().slice(0, 8) } : emptyPlan) }); setFeatures('') }}>{t('admin:catalog.new')}</Button>} />
    {methods && <p className="text-sm text-muted-foreground">{t('admin:catalog.payment_setup_hint')}{' '}{can('platform.plans.manage') && <Link className="underline" to="/admin/plans">{t('admin:catalog.plans')}</Link>}</p>}
    {query.isLoading && <Spinner />}{query.error && <ErrorState title={t('common:error_title')} message={errorMessage(query.error, t)} />}
    {query.data?.map(row => <div key={row.id} className="flex items-center justify-between gap-3 rounded border p-3"><span>{row.name} · {row.code} · {t(row.is_active ? 'admin:catalog.active' : 'admin:catalog.inactive')}</span><Button variant="outline" onClick={() => { setDraft({ ...row }); setFeatures('features' in row ? row.features.join('\n') : '') }}>{t('admin:catalog.edit')}</Button></div>)}
    {draft && <form className="space-y-4 rounded border p-4" onSubmit={e => { e.preventDefault(); save.mutate() }}>
      <div className="grid gap-3 sm:grid-cols-2">{!methods && field('code', 'text', true)}{field('name', 'text', true)}
        {methods ? <>
          <label>{t('admin:catalog.kind')}<NativeSelect value={String(draft.kind)} onChange={e => setDraft({ ...draft, kind: e.target.value })}>{['mobile_money', 'bank_transfer', 'cash', 'other'].map(k => <option key={k} value={k}>{t(`admin:catalog.${k}`)}</option>)}</NativeSelect></label>
          {field('recipient_name', 'text', Boolean(draft.is_active) && ['mobile_money', 'bank_transfer'].includes(String(draft.kind)))}{field('recipient_phone', 'tel', Boolean(draft.is_active) && draft.kind === 'mobile_money')}{field('recipient_account', 'text', Boolean(draft.is_active) && draft.kind === 'bank_transfer')}
        </> : <>
          <label>{t('admin:catalog.billing_period')}<NativeSelect disabled={Boolean(draft.is_trial)} value={String(draft.billing_period)} onChange={e => setDraft({ ...draft, billing_period: e.target.value })}>{['monthly', 'quarterly', 'annual', 'custom', ...(draft.is_trial ? ['trial'] : [])].map(k => <option key={k} value={k}>{t(`admin:catalog.${k}`)}</option>)}</NativeSelect></label>
          {field('price', 'number', true)}{field('currency', 'text', true)}{field('max_users', 'number')}
          {(draft.billing_period === 'custom') && <>{field('duration_months', 'number')}{field('duration_days', 'number')}</>}
        </>}{field('sort_order', 'number')}</div>
      <label className="block">{t(methods ? 'admin:catalog.instructions' : 'admin:catalog.description')}<Textarea required={methods && Boolean(draft.is_active)} value={String(draft[methods ? 'instructions' : 'description'] ?? '')} maxLength={4000} onChange={e => setDraft({ ...draft, [methods ? 'instructions' : 'description']: e.target.value })} /></label>
      {methods && (['logo_path', 'qr_path'] as const).map(key => <label key={key} className="block">{t(`admin:catalog.${key}`)}
        <Input type="file" accept="image/png,image/jpeg,image/webp" disabled={uploading} onChange={e => {
          const file = e.target.files?.[0]
          if (!file) return
          setUploading(true)
          void uploadPlatformAsset(file).then(path => setDraft(current => current ? { ...current, [key]: path } : null)).catch(error => toast.error(errorMessage(error, t))).finally(() => setUploading(false))
        }} />
        {draft[key] ? <Button type="button" variant="ghost" disabled={uploading} onClick={() => setDraft({ ...draft, [key]: null })}>{t('admin:access.remove')}</Button> : null}
      </label>)}
      {!methods && <label className="block">{t('admin:catalog.features')}<Textarea value={features} onChange={e => setFeatures(e.target.value)} /></label>}
      {(['ar', 'fr', 'en'] as const).map(lang => {
        const key = methods ? 'instructions_translations' : 'name_translations'
        const values = draft[key] as Record<string, string> ?? {}
        return <label key={lang} className="block">{t('admin:catalog.translation')} ({lang})<Input dir={lang === 'ar' ? 'rtl' : 'ltr'} value={values[lang] ?? ''} onChange={e => setDraft({ ...draft, [key]: { ...values, [lang]: e.target.value } })} /></label>
      })}
      <label className="flex gap-2"><input type="checkbox" checked={Boolean(draft.is_active)} onChange={e => setDraft({ ...draft, is_active: e.target.checked })} />{t('admin:catalog.active')}</label>
      {methods && <section><h2 className="mb-2 font-semibold">{t('admin:catalog.preview')}</h2><PaymentMethodDetails method={{ ...draft, recipient_phone: toE164(String(draft.recipient_phone ?? '')) || draft.recipient_phone } as unknown as PaymentMethod} /></section>}
      <div className="flex gap-2"><Button type="submit" loading={save.isPending || uploading}>{t('common:save')}</Button><Button type="button" variant="outline" onClick={() => setDraft(null)}>{t('common:cancel')}</Button></div>
    </form>}
  </div>
}
export function PlansPage() { return <CatalogPage /> }
export function PaymentMethodsPage() { return <CatalogPage methods /> }
