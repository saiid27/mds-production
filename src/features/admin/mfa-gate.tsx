import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Alert } from '@/components/ui/states'
import { Spinner } from '@/components/ui/misc'
import { FormField } from '@/components/forms/form-field'
import { requireSupabase } from '@/lib/supabase'
import { errorMessage } from '@/lib/errors'

/**
 * Platform administration requires an aal2 session (TOTP). Enrolment and
 * verification are performed by Supabase Auth; the database refuses every
 * administrative call until the JWT carries aal2.
 */
export function MfaGate({ onVerified }: { onVerified: () => void }) {
  const { t } = useTranslation()
  const factors = useQuery({
    queryKey: ['mfa-factors'],
    queryFn: async () => {
      const { data, error } = await requireSupabase().auth.mfa.listFactors()
      if (error) throw error
      return data
    },
  })
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const verified = factors.data?.totp.find((f) => f.status === 'verified')
  const factorId = enroll?.id ?? verified?.id

  const startEnroll = async () => {
    setError(null)
    setBusy(true)
    try {
      const { data, error: e } = await requireSupabase().auth.mfa.enroll({ factorType: 'totp', friendlyName: `MDS ERP admin ${new Date().toISOString().slice(0, 10)}` })
      if (e) throw e
      setEnroll({ id: data.id, qr: data.totp.qr_code, secret: data.totp.secret })
    } catch (e) {
      setError(errorMessage(e, t))
    } finally {
      setBusy(false)
    }
  }
  const verify = async () => {
    if (!factorId) return
    setError(null)
    setBusy(true)
    try {
      const { error: e } = await requireSupabase().auth.mfa.challengeAndVerify({ factorId, code: code.trim() })
      if (e) throw e
      onVerified()
    } catch {
      setCode('')
      setError(t('app:settings.mfa_invalid_code'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-4">
      <Card className="w-full max-w-md">
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5" /> {t('admin:mfa.title')}</CardTitle>
          <CardDescription>{verified ? t('admin:mfa.challenge_text') : t('admin:mfa.enroll_text')}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {factors.isLoading && <Spinner />}
          {error && <Alert variant="error">{error}</Alert>}
          {!factors.isLoading && !verified && !enroll && <Button loading={busy} onClick={() => void startEnroll()}>{t('admin:mfa.enroll')}</Button>}
          {enroll && (
            <div className="space-y-2 text-center">
              <img src={enroll.qr} alt={t('admin:mfa.qr_alt')} className="mx-auto size-44 rounded bg-white p-2" />
              <p className="text-xs text-muted-foreground">{t('admin:mfa.secret')}: <code dir="ltr" className="break-all">{enroll.secret}</code></p>
            </div>
          )}
          {factorId && (
            <form onSubmit={(e) => { e.preventDefault(); void verify() }} className="space-y-3">
              <FormField label={t('admin:mfa.code')} htmlFor="totp">
                <Input id="totp" inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </FormField>
              <Button type="submit" className="w-full" loading={busy} disabled={code.length !== 6}>{t('admin:mfa.verify')}</Button>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
