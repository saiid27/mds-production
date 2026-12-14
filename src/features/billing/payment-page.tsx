import { useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { CountryCode } from 'libphonenumber-js'
import { CheckCircle2, FileUp, QrCode } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, NativeSelect, Textarea } from '@/components/ui/input'
import { Alert, EmptyState } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { FormField } from '@/components/forms/form-field'
import { PhoneInput } from '@/components/forms/phone-input'
import { useWorkspace } from '@/features/organizations/workspace-context'
import {
  createPaymentRequest, planName, signedUrl, submitPaymentRequest, uploadEvidence, validateEvidenceFile, EVIDENCE_TYPES,
  type PaymentMethod,
} from '@/services/billing'
import { errorMessage } from '@/lib/errors'
import { formatMoney, isoDate } from '@/lib/format'
import { DEFAULT_COUNTRY, formatPhone, toE164 } from '@/lib/phone'
import { useBillingOverview, usePaymentMethods, usePlans } from './use-billing'

const schema = z
  .object({
    plan_id: z.string().min(1, 'common:validation.required'),
    method_id: z.string().min(1, 'common:validation.required'),
    reference: z.string().trim().min(3, 'billing:pay.reference_invalid').max(100, 'billing:pay.reference_invalid'),
    payment_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'common:validation.required'),
    country: z.custom<CountryCode>((v) => typeof v === 'string'),
    sender_phone: z.string().trim(),
    notes: z.string().max(1000).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.sender_phone && !toE164(v.sender_phone, v.country)) ctx.addIssue({ code: 'custom', path: ['sender_phone'], message: 'common:validation.phone' })
  })
type Values = z.infer<typeof schema>

function MethodDetails({ method }: { method: PaymentMethod }) {
  const { t, i18n } = useTranslation()
  const qr = useQuery({
    queryKey: ['platform-asset', method.qr_path],
    queryFn: () => signedUrl('platform-assets', method.qr_path!, 600),
    enabled: Boolean(method.qr_path),
    staleTime: 5 * 60_000,
  })
  return (
    <div className="grid gap-3 rounded-lg border bg-muted/40 p-3 text-sm sm:grid-cols-[1fr_auto]">
      <dl className="space-y-1">
        {method.recipient_name && <div><dt className="inline text-muted-foreground">{t('billing:methods.recipient')}: </dt><dd className="inline font-medium">{method.recipient_name}</dd></div>}
        {method.recipient_phone && <div><dt className="inline text-muted-foreground">{t('billing:methods.recipient_phone')}: </dt><dd className="inline font-medium" dir="ltr">{formatPhone(method.recipient_phone)}</dd></div>}
        {method.recipient_account && <div><dt className="inline text-muted-foreground">{t('billing:methods.recipient_account')}: </dt><dd className="inline font-mono" dir="ltr">{method.recipient_account}</dd></div>}
        {(method.instructions_translations?.[i18n.language] || method.instructions) && (
          <p className="whitespace-pre-wrap pt-1 text-muted-foreground">{method.instructions_translations?.[i18n.language] || method.instructions}</p>
        )}
      </dl>
      {method.qr_path && (qr.data ? <img src={qr.data} alt={t('billing:methods.qr_alt', { name: method.name })} className="size-32 rounded border bg-white object-contain" /> : <QrCode className="size-10 text-muted-foreground" />)}
    </div>
  )
}

/**
 * Manual payment: the merchant pays outside the application, then submits
 * the reference and proof. Nothing here confirms a payment: an administrator
 * verifies it, and access is granted only after that approval.
 */
export function PaymentPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const { organization } = useWorkspace()
  const [params] = useSearchParams()
  const queryClient = useQueryClient()
  const billing = useBillingOverview(organization.id)
  const plans = usePlans()
  const methods = usePaymentMethods()
  const fileRef = useRef<HTMLInputElement>(null)
  const [file, setFile] = useState<File | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  // A created draft is reused when the upload is retried (no duplicate requests).
  const [draft, setDraft] = useState<{ id: string; key: string } | null>(null)
  const [done, setDone] = useState(false)
  const correcting = params.get('correct')

  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      plan_id: params.get('plan') ?? '', method_id: '', reference: '', payment_date: isoDate(new Date()),
      country: DEFAULT_COUNTRY, sender_phone: '', notes: '',
    },
  })
  const planId = useWatch({ control: form.control, name: 'plan_id' })
  const methodId = useWatch({ control: form.control, name: 'method_id' })
  const plan = useMemo(() => plans.data?.find((p) => p.id === planId), [plans.data, planId])
  const method = useMemo(() => methods.data?.find((m) => m.id === methodId), [methods.data, methodId])

  if (billing.data && !billing.data.can_manage) return <Alert variant="info">{t('billing:not_manager')}</Alert>
  if (plans.isLoading || methods.isLoading) return <Spinner label={t('common:loading')} />

  if (done) {
    return (
      <Card className="mx-auto max-w-xl">
        <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
          <CheckCircle2 className="size-12 text-success" />
          <p className="text-lg font-semibold">{t('billing:pay.success')}</p>
          <p className="text-sm text-muted-foreground">{t('billing:pay.success_next')}</p>
          <Button asChild><Link to="/app/billing">{t('billing:pay.back')}</Link></Button>
        </CardContent>
      </Card>
    )
  }

  if ((plans.data ?? []).length === 0 || (methods.data ?? []).length === 0) {
    return <EmptyState icon={FileUp} title={t('billing:pay.unavailable_title')} description={t('billing:pay.unavailable_text')} action={<Button asChild variant="outline"><Link to="/app/support">{t('billing:required.support')}</Link></Button>} />
  }

  const onFile = (f: File | null) => {
    setFile(f)
    setFileError(f && validateEvidenceFile(f) ? t('errors:invalid_evidence_file') : null)
  }

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null)
    if (!plan || !method) return
    if (!file || validateEvidenceFile(file)) {
      setFileError(t('errors:invalid_evidence_file'))
      return
    }
    const senderPhone = v.sender_phone ? toE164(v.sender_phone, v.country) : null
    if (method.kind === 'mobile_money' && !senderPhone) {
      form.setError('sender_phone', { message: 'errors:sender_phone_required' })
      return
    }
    // The amount and currency are the plan's; the server re-validates both.
    const key = JSON.stringify([v.plan_id, v.method_id, v.reference.trim(), v.payment_date, senderPhone, v.notes])
    try {
      let id = draft?.key === key ? draft.id : null
      if (!id) {
        id = await createPaymentRequest({
          orgId: organization.id, planId: plan.id, methodId: method.id, amount: plan.price, currency: plan.currency,
          reference: v.reference.trim(), paymentDate: v.payment_date, senderPhone, notes: v.notes?.trim() || null, previousId: correcting,
        })
        setDraft({ id, key })
      }
      const path = await uploadEvidence(organization.id, id, file)
      await submitPaymentRequest(id, path, file)
      await queryClient.invalidateQueries({ queryKey: ['org', organization.id] })
      setDone(true)
    } catch (e) {
      setError(e instanceof Error && e.message === 'upload_failed' ? t('errors:upload_failed') : errorMessage(e, t))
    }
  })

  const fe = form.formState.errors
  const msg = (m?: string) => (m ? t(m) : undefined)
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title={correcting ? t('billing:pay.title_correct') : t('billing:pay.title')} description={t('billing:pay.subtitle')} />
      <Alert variant="info">{t('billing:pay.manual_notice')}</Alert>
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {error && <Alert variant="error">{error}</Alert>}
        <Card>
          <CardHeader><CardTitle>{t('billing:pay.step_plan')}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('billing:fields.plan')} htmlFor="plan_id" error={msg(fe.plan_id?.message)} required>
              <NativeSelect {...form.register('plan_id')}>
                <option value="">{t('common:select')}</option>
                {plans.data!.map((p) => <option key={p.id} value={p.id}>{`${planName(p, lang)} — ${formatMoney(p.price, p.currency, lang)}`}</option>)}
              </NativeSelect>
            </FormField>
            <FormField label={t('billing:fields.amount')} htmlFor="amount" hint={t('billing:pay.amount_hint')}>
              <Input readOnly value={plan ? formatMoney(plan.price, plan.currency, lang) : ''} className="bg-muted tabular-nums" />
            </FormField>
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{t('billing:pay.step_method')}</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            <FormField label={t('billing:fields.method')} htmlFor="method_id" error={msg(fe.method_id?.message)} required>
              <NativeSelect {...form.register('method_id')}>
                <option value="">{t('common:select')}</option>
                {methods.data!.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </NativeSelect>
            </FormField>
            {method && <MethodDetails method={method} />}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>{t('billing:pay.step_proof')}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <FormField label={t('billing:fields.reference')} htmlFor="reference" error={msg(fe.reference?.message)} required>
              <Input dir="ltr" autoComplete="off" {...form.register('reference')} />
            </FormField>
            <FormField label={t('billing:fields.payment_date')} htmlFor="payment_date" error={msg(fe.payment_date?.message)} required>
              <Input type="date" max={isoDate(new Date())} {...form.register('payment_date')} />
            </FormField>
            <FormField
              label={t('billing:fields.sender_phone')} htmlFor="sender_phone" error={msg(fe.sender_phone?.message)}
              required={method?.kind === 'mobile_money'} className="sm:col-span-2"
            >
              <Controller
                control={form.control}
                name="country"
                render={({ field }) => <PhoneInput id="sender_phone" country={field.value} onCountryChange={field.onChange} {...form.register('sender_phone')} />}
              />
            </FormField>
            <FormField label={t('billing:fields.proof')} htmlFor="proof" error={fileError ?? undefined} hint={t('billing:pay.proof_hint')} required className="sm:col-span-2">
              <Input
                ref={fileRef}
                type="file"
                accept={Object.keys(EVIDENCE_TYPES).join(',')}
                onChange={(e) => onFile(e.target.files?.[0] ?? null)}
              />
            </FormField>
            <FormField label={t('billing:fields.notes')} htmlFor="notes" className="sm:col-span-2">
              <Textarea rows={3} maxLength={1000} {...form.register('notes')} />
            </FormField>
          </CardContent>
        </Card>
        <div className="flex flex-wrap justify-end gap-2">
          <Button asChild variant="outline"><Link to="/app/billing">{t('common:cancel')}</Link></Button>
          <Button type="submit" loading={form.formState.isSubmitting}><FileUp /> {t('billing:pay.submit')}</Button>
        </div>
      </form>
    </div>
  )
}
