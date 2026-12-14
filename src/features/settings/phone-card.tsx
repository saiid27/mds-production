import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import type { CountryCode } from 'libphonenumber-js'
import { Smartphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert } from '@/components/ui/states'
import { FormField } from '@/components/forms/form-field'
import { PhoneInput } from '@/components/forms/phone-input'
import { useAuth } from '@/features/auth/auth-context'
import { OtpForm } from '@/features/auth/otp-form'
import { requireSupabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'
import { DEFAULT_COUNTRY, formatPhone, toE164 } from '@/lib/phone'

/**
 * Adds or changes the account's phone number through Supabase Auth
 * (`phone_change` OTP). The profile copy is synchronised by a database
 * trigger from the verified auth record only.
 */
export function PhoneCard() {
  const { t } = useTranslation()
  const { user } = useAuth()
  const queryClient = useQueryClient()
  const [country, setCountry] = useState<CountryCode>(DEFAULT_COUNTRY)
  const [input, setInput] = useState('')
  const [pending, setPending] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const current = user?.phone ? `+${user.phone.replace(/^\+/, '')}` : null
  const verified = Boolean(current && user?.phone_confirmed_at)

  const send = async (phone: string) => {
    const { error: e } = await requireSupabase().auth.updateUser({ phone })
    if (e) throw e
  }
  const request = async () => {
    setError(null)
    const phone = toE164(input, country)
    if (!phone) return setError(t('common:validation.phone'))
    setSending(true)
    try {
      await send(phone)
      setPending(phone)
    } catch (e) {
      setError(errorMessage(e, t))
    } finally {
      setSending(false)
    }
  }
  const verify = async (code: string) => {
    const { error: e } = await requireSupabase().auth.verifyOtp({ phone: pending!, token: code, type: 'phone_change' })
    if (e) throw e
    setPending(null)
    setInput('')
    toast.success(t('app:settings.phone_verified'))
    await requireSupabase().auth.refreshSession()
    await queryClient.invalidateQueries()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Smartphone className="size-4" /> {t('app:settings.phone_title')}</CardTitle>
        <CardDescription>{t('app:settings.phone_text')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="flex flex-wrap items-center gap-2 text-sm">
          <span dir="ltr" className="font-medium">{current ? formatPhone(current) : t('app:settings.phone_none')}</span>
          {current && <Badge variant={verified ? 'success' : 'warning'}>{verified ? t('app:settings.phone_is_verified') : t('app:settings.phone_unverified')}</Badge>}
        </p>
        {error && <Alert variant="error">{error}</Alert>}
        {pending ? (
          <div className="max-w-sm space-y-2">
            <OtpForm phone={pending} onVerify={verify} onResend={() => send(pending)} />
            <Button variant="ghost" size="sm" onClick={() => setPending(null)}>{t('common:cancel')}</Button>
          </div>
        ) : (
          <div className="flex max-w-lg flex-col gap-2 sm:flex-row sm:items-end">
            <FormField label={current ? t('app:settings.phone_new') : t('auth:fields.phone')} htmlFor="new_phone" className="flex-1">
              <PhoneInput id="new_phone" country={country} onCountryChange={setCountry} value={input} onChange={(e) => setInput(e.target.value)} />
            </FormField>
            <Button loading={sending} disabled={!input.trim()} onClick={() => void request()}>{t('app:settings.phone_send_code')}</Button>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
