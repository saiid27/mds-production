import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { QrCode } from 'lucide-react'
import { signedUrl, type PaymentMethod } from '@/services/billing'
import { formatPhone } from '@/lib/phone'

export function PaymentMethodDetails({ method }: { method: PaymentMethod }) {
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

