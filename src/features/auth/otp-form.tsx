import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Alert } from '@/components/ui/states'
import { FormField } from '@/components/forms/form-field'
import { errorMessage } from '@/lib/errors'
import { maskPhone } from '@/lib/phone'
import { otpSchema, type OtpValues } from './schemas'

/** Seconds before another code may be requested (server limits still apply). */
export const RESEND_COOLDOWN_SECONDS = 60
/** Wrong codes accepted before a new code must be requested. */
export const MAX_OTP_ATTEMPTS = 5

/** Countdown that survives re-renders; `start()` restarts it. */
function useCooldown(seconds: number, startActive = true) {
  const [until, setUntil] = useState(() => (startActive ? Date.now() + seconds * 1000 : 0))
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (until <= Date.now()) return
    const id = setInterval(() => setNow(Date.now()), 500)
    return () => clearInterval(id)
  }, [until])
  const remaining = Math.max(0, Math.ceil((until - now) / 1000))
  return { remaining, start: () => { setUntil(Date.now() + seconds * 1000); setNow(Date.now()) } }
}

interface OtpFormProps {
  phone: string
  onVerify: (code: string) => Promise<void>
  onResend: () => Promise<void>
}

/**
 * SMS code entry. Codes are verified by Supabase Auth only (never stored or
 * compared in the browser); the attempt counter and cooldown are UX guards on
 * top of the server-side rate limits.
 */
export function OtpForm({ phone, onVerify, onResend }: OtpFormProps) {
  const { t } = useTranslation()
  const cooldown = useCooldown(RESEND_COOLDOWN_SECONDS)
  const [attempts, setAttempts] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [resending, setResending] = useState(false)
  const form = useForm<OtpValues>({ resolver: zodResolver(otpSchema), defaultValues: { code: '' } })
  const locked = attempts >= MAX_OTP_ATTEMPTS

  const submit = form.handleSubmit(async ({ code }) => {
    setError(null)
    setInfo(null)
    try {
      await onVerify(code)
    } catch (e) {
      setAttempts((a) => a + 1)
      form.reset({ code: '' })
      setError(errorMessage(e, t))
    }
  })

  const resend = async () => {
    setError(null)
    setResending(true)
    try {
      await onResend()
      setAttempts(0)
      cooldown.start()
      setInfo(t('auth:otp.resent'))
    } catch (e) {
      setError(errorMessage(e, t))
    } finally {
      setResending(false)
    }
  }

  const fe = form.formState.errors
  return (
    <form onSubmit={submit} className="space-y-4" noValidate>
      <p className="text-sm text-muted-foreground">{t('auth:otp.sent_to', { phone: maskPhone(phone) })}</p>
      {error && <Alert variant="error">{error}</Alert>}
      {info && <Alert variant="success">{info}</Alert>}
      {locked && <Alert variant="warning">{t('auth:otp.too_many_attempts')}</Alert>}
      <FormField label={t('auth:otp.code')} htmlFor="code" error={fe.code && t(fe.code.message!)}>
        <Input
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          dir="ltr"
          className="text-center text-lg tracking-[0.5em]"
          disabled={locked}
          {...form.register('code')}
        />
      </FormField>
      <Button type="submit" className="w-full" disabled={locked} loading={form.formState.isSubmitting}>{t('auth:otp.verify')}</Button>
      <div className="text-center text-sm">
        {cooldown.remaining > 0 ? (
          <span className="text-muted-foreground">{t('auth:otp.resend_in', { seconds: cooldown.remaining })}</span>
        ) : (
          <Button type="button" variant="link" loading={resending} onClick={() => void resend()}>{t('auth:otp.resend')}</Button>
        )}
      </div>
    </form>
  )
}
