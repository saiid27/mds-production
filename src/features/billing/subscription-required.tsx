import { Link } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Download, LifeBuoy, Lock, RefreshCw, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert } from '@/components/ui/states'
import { planName, type BillingOverview } from '@/services/billing'
import { formatDate, formatMoney } from '@/lib/format'
import { formatPhone } from '@/lib/phone'
import { useProfile } from '@/features/organizations/use-workspace'
import { useWorkspace } from '@/features/organizations/workspace-context'
import { AccessStateBadge } from './status'
import { usePaymentMethods, usePlans } from './use-billing'

/**
 * Shown instead of operational screens when the organisation has no active
 * trial or subscription, or is suspended. Data is never deleted; the database
 * enforces the same restriction independently of this screen.
 */
export function SubscriptionRequired({ billing }: { billing: BillingOverview }) {
  const { t, i18n } = useTranslation()
  const { organization } = useWorkspace()
  const profile = useProfile()
  const plans = usePlans()
  const methods = usePaymentMethods()
  const lang = i18n.language
  const suspended = billing.state === 'suspended'
  const support = billing.support ?? {}

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <Card>
        <CardHeader className="flex-row items-start gap-4">
          <div className="flex size-11 shrink-0 items-center justify-center rounded-full bg-warning/15 text-amber-700 dark:text-warning">
            <Lock className="size-5" aria-hidden />
          </div>
          <div className="min-w-0 space-y-1">
            <CardTitle className="text-xl">{suspended ? t('billing:required.suspended_title') : t('billing:required.title')}</CardTitle>
            <p className="text-sm text-muted-foreground">{suspended ? t('billing:required.suspended_text') : t('billing:required.text')}</p>
          </div>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
            <div><dt className="text-muted-foreground">{t('billing:fields.merchant')}</dt><dd className="font-medium">{profile.data?.full_name || '—'}</dd></div>
            <div><dt className="text-muted-foreground">{t('billing:fields.organization')}</dt><dd className="font-medium">{organization.name}</dd></div>
            <div><dt className="text-muted-foreground">{t('billing:fields.status')}</dt><dd><AccessStateBadge state={billing.state} /></dd></div>
            <div><dt className="text-muted-foreground">{t('billing:fields.expires_at')}</dt><dd className="font-medium">{billing.period_end ? formatDate(billing.period_end, lang) : '—'}</dd></div>
          </dl>
          <Alert variant="info" className="mt-4">{t('billing:required.data_safe')}</Alert>
          <div className="mt-4 flex flex-wrap gap-2">
            {billing.can_manage && !suspended && (
              <>
                <Button asChild><Link to="/app/billing"><RefreshCw /> {t('billing:required.renew')}</Link></Button>
                <Button asChild variant="secondary"><Link to="/app/billing/pay"><Upload /> {t('billing:required.upload_proof')}</Link></Button>
              </>
            )}
            <Button asChild variant="outline"><Link to="/app/reports"><Download /> {t('billing:required.export')}</Link></Button>
            <Button asChild variant="outline"><Link to="/app/support"><LifeBuoy /> {t('billing:required.support')}</Link></Button>
          </div>
          {!billing.can_manage && <p className="mt-3 text-xs text-muted-foreground">{t('billing:required.ask_owner')}</p>}
        </CardContent>
      </Card>

      {!suspended && (
        <div className="grid gap-5 lg:grid-cols-2">
          <Card>
            <CardHeader><CardTitle>{t('billing:plans.title')}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(plans.data ?? []).length === 0 && <p className="text-muted-foreground">{t('billing:plans.none')}</p>}
              {(plans.data ?? []).map((p) => (
                <div key={p.id} className="flex items-center justify-between gap-3 rounded-md border p-2.5">
                  <span className="font-medium">{planName(p, lang)}</span>
                  <span className="tabular-nums">{formatMoney(p.price, p.currency, lang)}</span>
                </div>
              ))}
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>{t('billing:methods.title')}</CardTitle></CardHeader>
            <CardContent className="space-y-2 text-sm">
              {(methods.data ?? []).length === 0 && <p className="text-muted-foreground">{t('billing:methods.none')}</p>}
              {(methods.data ?? []).map((m) => (
                <div key={m.id} className="rounded-md border p-2.5">
                  <p className="font-medium">{m.name}</p>
                  <p className="text-xs text-muted-foreground">{m.instructions_translations?.[lang] || m.instructions}</p>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      <Card>
        <CardHeader><CardTitle>{t('billing:support.title')}</CardTitle></CardHeader>
        <CardContent className="grid gap-2 text-sm sm:grid-cols-2">
          {support.support_phone && <p>{t('billing:support.phone')}: <span dir="ltr">{formatPhone(support.support_phone)}</span></p>}
          {support.support_whatsapp && <p>{t('billing:support.whatsapp')}: <span dir="ltr">{formatPhone(support.support_whatsapp)}</span></p>}
          {support.support_email && <p>{t('billing:support.email')}: <span dir="ltr">{support.support_email}</span></p>}
          {support.support_hours && <p>{t('billing:support.hours')}: {support.support_hours}</p>}
          {!support.support_phone && !support.support_whatsapp && !support.support_email && (
            <p className="text-muted-foreground">{t('billing:support.use_tickets')}</p>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
