import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { toast } from 'sonner'
import { KeyRound, LogOut, ShieldCheck, Smartphone } from 'lucide-react'
import { PageHeader } from '@/components/layout/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input, NativeSelect } from '@/components/ui/input'
import { Alert } from '@/components/ui/states'
import { Badge } from '@/components/ui/badge'
import { ConfirmDialog } from '@/components/ui/dialog'
import { FormField } from '@/components/forms/form-field'
import { useAuth } from '@/features/auth/auth-context'
import { qk, useProfile } from '@/features/organizations/use-workspace'
import { resetSchema, type ResetValues } from '@/features/auth/schemas'
import { updateProfile } from '@/services/organizations'
import { requireSupabase } from '@/lib/supabase'
import { formatDateTime } from '@/lib/format'
import { errorMessage } from '@/lib/errors'
import { LANGUAGES } from '@/i18n'
import { PhoneCard } from './phone-card'
import { Link } from 'react-router'
import { Printer } from 'lucide-react'

function ProfileCard() {
  const { t, i18n } = useTranslation()
  const { user } = useAuth()
  const profile = useProfile()
  const queryClient = useQueryClient()
  const [values, setValues] = useState<{ full_name: string; preferred_language: 'ar' | 'fr' | 'en' } | null>(null)
  const current = values ?? { full_name: profile.data?.full_name ?? '', preferred_language: profile.data?.preferred_language ?? 'fr' }
  const save = useMutation({
    mutationFn: () => updateProfile(user!.id, current),
    onSuccess: async () => {
      toast.success(t('common:saved'))
      void i18n.changeLanguage(current.preferred_language)
      await queryClient.invalidateQueries({ queryKey: qk.profile(user!.id) })
      setValues(null)
    },
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  return (
    <Card>
      <CardHeader><CardTitle>{t('app:settings.profile')}</CardTitle></CardHeader>
      <CardContent className="grid gap-4 sm:grid-cols-2">
        <FormField label={t('auth:fields.full_name')} htmlFor="p_name"><Input value={current.full_name} onChange={(e) => setValues({ ...current, full_name: e.target.value })} /></FormField>
        {user?.email && <FormField label={t('auth:fields.email')} htmlFor="p_email"><Input dir="ltr" value={user.email} disabled /></FormField>}
        <FormField label={t('auth:fields.language')} htmlFor="p_lang">
          <NativeSelect value={current.preferred_language} onChange={(e) => setValues({ ...current, preferred_language: e.target.value as 'ar' | 'fr' | 'en' })}>
            {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </NativeSelect>
        </FormField>
        <div className="sm:col-span-2"><Button loading={save.isPending} onClick={() => save.mutate()}>{t('common:save')}</Button></div>
      </CardContent>
    </Card>
  )
}

function PasswordCard() {
  const { t } = useTranslation()
  const form = useForm<ResetValues>({ resolver: zodResolver(resetSchema), defaultValues: { password: '', confirm: '' } })
  const onSubmit = form.handleSubmit(async ({ password }) => {
    const { error } = await requireSupabase().auth.updateUser({ password })
    if (error) return toast.error(errorMessage(error, t))
    toast.success(t('app:settings.password_changed'))
    form.reset()
  })
  const fe = form.formState.errors
  return (
    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><KeyRound className="size-4" /> {t('app:settings.password')}</CardTitle></CardHeader>
      <CardContent>
        <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
          <FormField label={t('auth:fields.new_password')} htmlFor="np" error={fe.password && t(fe.password.message!)} hint={t('auth:validation.password_hint')}>
            <Input type="password" autoComplete="new-password" {...form.register('password')} />
          </FormField>
          <FormField label={t('auth:fields.confirm_password')} htmlFor="npc" error={fe.confirm && t(fe.confirm.message!)}>
            <Input type="password" autoComplete="new-password" {...form.register('confirm')} />
          </FormField>
          <div className="sm:col-span-2"><Button type="submit" loading={form.formState.isSubmitting}>{t('app:settings.change_password')}</Button></div>
        </form>
      </CardContent>
    </Card>
  )
}

/** TOTP multi-factor authentication through Supabase Auth MFA. */
function MfaCard() {
  const { t } = useTranslation()
  const queryClient = useQueryClient()
  const factors = useQuery({ queryKey: ['mfa-factors'], queryFn: async () => {
    const { data, error } = await requireSupabase().auth.mfa.listFactors()
    if (error) throw error
    return data
  } })
  const [enroll, setEnroll] = useState<{ id: string; qr: string; secret: string } | null>(null)
  const [code, setCode] = useState('')
  const verified = factors.data?.totp.filter((f) => f.status === 'verified') ?? []

  const start = useMutation({
    mutationFn: async () => {
      const { data, error } = await requireSupabase().auth.mfa.enroll({ factorType: 'totp', friendlyName: `MDS ERP ${new Date().toISOString().slice(0, 10)}` })
      if (error) throw error
      return data
    },
    onSuccess: (d) => setEnroll({ id: d.id, qr: d.totp.qr_code, secret: d.totp.secret }),
    onError: (e) => toast.error(errorMessage(e, t)),
  })
  const verify = useMutation({
    mutationFn: async () => {
      const { error } = await requireSupabase().auth.mfa.challengeAndVerify({ factorId: enroll!.id, code: code.trim() })
      if (error) throw error
    },
    onSuccess: async () => { toast.success(t('app:settings.mfa_enabled')); setEnroll(null); setCode(''); await queryClient.invalidateQueries({ queryKey: ['mfa-factors'] }) },
    onError: () => toast.error(t('app:settings.mfa_invalid_code')),
  })
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await requireSupabase().auth.mfa.unenroll({ factorId: id })
      if (error) throw error
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['mfa-factors'] }),
    onError: (e) => toast.error(errorMessage(e, t)),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Smartphone className="size-4" /> {t('app:settings.mfa')}</CardTitle>
        <CardDescription>{t('app:settings.mfa_hint')}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {verified.length > 0 ? (
          verified.map((f) => (
            <div key={f.id} className="flex items-center justify-between gap-2 rounded-md border p-3 text-sm">
              <span className="flex items-center gap-2"><ShieldCheck className="size-4 text-success" /> {f.friendly_name ?? 'TOTP'} <Badge variant="success">{t('app:settings.mfa_active')}</Badge></span>
              <Button variant="ghost" size="sm" onClick={() => remove.mutate(f.id)}>{t('app:settings.mfa_remove')}</Button>
            </div>
          ))
        ) : !enroll ? (
          <Button variant="outline" loading={start.isPending} onClick={() => start.mutate()}>{t('app:settings.mfa_enable')}</Button>
        ) : (
          <div className="grid gap-4 sm:grid-cols-[180px_1fr]">
            <img src={enroll.qr} alt={t('app:settings.mfa_qr')} className="size-44 rounded-md border bg-white p-2" />
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">{t('app:settings.mfa_scan')}</p>
              <code className="block break-all rounded bg-muted px-2 py-1 text-xs" dir="ltr">{enroll.secret}</code>
              <FormField label={t('app:settings.mfa_code')} htmlFor="mfa_code">
                <Input inputMode="numeric" autoComplete="one-time-code" maxLength={6} dir="ltr" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
              </FormField>
              <Button disabled={code.length !== 6} loading={verify.isPending} onClick={() => verify.mutate()}>{t('app:settings.mfa_verify')}</Button>
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  )
}

function SessionsCard() {
  const { t, i18n } = useTranslation()
  const { user, signOut } = useAuth()
  const navigate = useNavigate()
  const [confirm, setConfirm] = useState(false)
  return (
    <Card>
      <CardHeader><CardTitle>{t('app:settings.sessions')}</CardTitle></CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">{t('app:settings.last_sign_in', { date: formatDateTime(user?.last_sign_in_at, i18n.resolvedLanguage ?? 'fr') })}</p>
        <Button variant="outline" onClick={() => setConfirm(true)}><LogOut /> {t('app:settings.sign_out_all')}</Button>
        <Alert variant="info">{t('app:settings.login_activity_note')}</Alert>
      </CardContent>
      <ConfirmDialog open={confirm} onOpenChange={setConfirm} title={t('app:settings.sign_out_all')} description={t('app:settings.sign_out_all_text')}
        confirmLabel={t('auth:logout')} cancelLabel={t('common:cancel')} onConfirm={() => void signOut('global').then(() => navigate('/login'))} />
    </Card>
  )
}

export function SettingsPage() {
  const { t } = useTranslation()
  return (
    <div className="space-y-4">
      <PageHeader title={t('app:settings.title')} />
      <ProfileCard />
      <PhoneCard />
      <PasswordCard />
      <MfaCard />
      <SessionsCard />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Printer className="size-4" /> {t('printing:hardware_title')}</CardTitle>
          <CardDescription>{t('printing:hardware_text')}</CardDescription>
        </CardHeader>
        <CardContent><Button asChild variant="outline"><Link to="/app/settings/printers">{t('printing:open_printers')}</Link></Button></CardContent>
      </Card>
    </div>
  )
}
