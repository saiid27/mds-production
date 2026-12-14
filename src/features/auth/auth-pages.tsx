import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { MailCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/tabs-switch'
import { Alert } from '@/components/ui/states'
import { FormField } from '@/components/forms/form-field'
import { requireSupabase } from '@/lib/supabase'
import { env } from '@/lib/env'
import { errorMessage } from '@/lib/errors'
import { LANGUAGES } from '@/i18n'
import { AuthShell } from './auth-shell'
import { safeNext } from './safe-next'
import { useAuth } from './auth-context'
import { emailSchema, loginSchema, registerSchema, resetSchema, type LoginValues, type RegisterValues, type ResetValues } from './schemas'
import { FullPageSpinner } from '@/features/common/guards'


export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } })
  const next = safeNext(params.get('next'))

  if (user) return <Navigate to={next} replace />

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null)
    const { error: err } = await requireSupabase().auth.signInWithPassword(values)
    if (err) {
      setError(err.message.includes('Email not confirmed') ? t('auth:login.not_confirmed') : t('auth:login.invalid'))
      return
    }
    navigate(next, { replace: true })
  })

  const fe = form.formState.errors
  return (
    <AuthShell
      title={t('auth:login.title')}
      subtitle={t('auth:login.subtitle')}
      footer={<>{t('auth:login.no_account')} <Link to="/register" className="font-medium text-foreground underline">{t('auth:register.title')}</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert variant="error">{error}</Alert>}
        <FormField label={t('auth:fields.email')} htmlFor="email" error={fe.email && t(fe.email.message!)}>
          <Input type="email" autoComplete="email" {...form.register('email')} />
        </FormField>
        <FormField label={t('auth:fields.password')} htmlFor="password" error={fe.password && t(fe.password.message!)}>
          <Input type="password" autoComplete="current-password" {...form.register('password')} />
        </FormField>
        <div className="flex justify-end">
          <Link to="/forgot-password" className="text-sm text-muted-foreground underline-offset-4 hover:underline">{t('auth:login.forgot')}</Link>
        </div>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{t('auth:login.submit')}</Button>
      </form>
    </AuthShell>
  )
}

export function RegisterPage() {
  const { t, i18n } = useTranslation()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const [sentTo, setSentTo] = useState<string | null>(null)
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      full_name: '', email: params.get('email') ?? '', phone: '', password: '', confirm: '',
      preferred_language: (i18n.resolvedLanguage as 'ar' | 'fr' | 'en') ?? 'fr',
      accept_terms: false as unknown as true,
    },
  })
  const acceptTerms = useWatch({ control: form.control, name: 'accept_terms' })
  if (user) return <Navigate to={safeNext(params.get('next'))} replace />

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null)
    const next = safeNext(params.get('next'))
    const { error: err } = await requireSupabase().auth.signUp({
      email: v.email,
      password: v.password,
      options: {
        emailRedirectTo: `${env.appUrl}/auth/callback?next=${encodeURIComponent(next)}`,
        data: { full_name: v.full_name, phone: v.phone || null, preferred_language: v.preferred_language },
      },
    })
    if (err) {
      setError(errorMessage(err, t))
      return
    }
    void i18n.changeLanguage(v.preferred_language)
    setSentTo(v.email)
  })

  if (sentTo) {
    return (
      <AuthShell title={t('auth:register.check_email_title')}>
        <div className="flex flex-col items-center gap-3 text-center">
          <MailCheck className="size-10 text-secondary" />
          <p className="text-sm text-muted-foreground">{t('auth:register.check_email_text', { email: sentTo })}</p>
          <Button asChild variant="outline"><Link to="/login">{t('auth:login.title')}</Link></Button>
        </div>
      </AuthShell>
    )
  }

  const fe = form.formState.errors
  const msg = (m?: string) => (m ? t(m) : undefined)
  return (
    <AuthShell
      title={t('auth:register.title')}
      subtitle={t('auth:register.subtitle')}
      footer={<>{t('auth:register.have_account')} <Link to="/login" className="font-medium text-foreground underline">{t('auth:login.title')}</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert variant="error">{error}</Alert>}
        <FormField label={t('auth:fields.full_name')} htmlFor="full_name" error={msg(fe.full_name?.message)} required>
          <Input autoComplete="name" {...form.register('full_name')} />
        </FormField>
        <FormField label={t('auth:fields.email')} htmlFor="email" error={msg(fe.email?.message)} required>
          <Input type="email" autoComplete="email" {...form.register('email')} />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label={t('auth:fields.phone')} htmlFor="phone" error={msg(fe.phone?.message)}>
            <Input type="tel" autoComplete="tel" dir="ltr" placeholder="+222" {...form.register('phone')} />
          </FormField>
          <FormField label={t('auth:fields.language')} htmlFor="preferred_language">
            <NativeSelect {...form.register('preferred_language')}>
              {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
            </NativeSelect>
          </FormField>
        </div>
        <FormField label={t('auth:fields.password')} htmlFor="password" error={msg(fe.password?.message)} hint={t('auth:validation.password_hint')} required>
          <Input type="password" autoComplete="new-password" {...form.register('password')} />
        </FormField>
        <FormField label={t('auth:fields.confirm_password')} htmlFor="confirm" error={msg(fe.confirm?.message)} required>
          <Input type="password" autoComplete="new-password" {...form.register('confirm')} />
        </FormField>
        <div className="flex items-start gap-2">
          <Checkbox
            id="accept_terms"
            checked={acceptTerms === true}
            onCheckedChange={(c) => form.setValue('accept_terms', (c === true) as true, { shouldValidate: true })}
          />
          <label htmlFor="accept_terms" className="text-sm text-muted-foreground">
            {t('auth:register.accept_prefix')} <Link to="/terms" className="underline">{t('marketing:nav.terms')}</Link> · <Link to="/privacy" className="underline">{t('marketing:nav.privacy')}</Link>
          </label>
        </div>
        {fe.accept_terms && <p className="text-xs text-destructive">{t(fe.accept_terms.message!)}</p>}
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{t('auth:register.submit')}</Button>
      </form>
    </AuthShell>
  )
}

export function ForgotPasswordPage() {
  const { t } = useTranslation()
  const [sent, setSent] = useState(false)
  const form = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: emailSchema })), defaultValues: { email: '' } })
  const onSubmit = form.handleSubmit(async ({ email }) => {
    // Same response whether or not the address exists (no account enumeration).
    await requireSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${env.appUrl}/auth/reset-password` })
    setSent(true)
  })
  return (
    <AuthShell title={t('auth:forgot.title')} subtitle={t('auth:forgot.subtitle')} footer={<Link to="/login" className="underline">{t('auth:forgot.back')}</Link>}>
      {sent ? (
        <Alert variant="success">{t('auth:forgot.sent')}</Alert>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          <FormField label={t('auth:fields.email')} htmlFor="email" error={form.formState.errors.email && t(form.formState.errors.email.message!)}>
            <Input type="email" autoComplete="email" {...form.register('email')} />
          </FormField>
          <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{t('auth:forgot.submit')}</Button>
        </form>
      )}
    </AuthShell>
  )
}

export function ResetPasswordPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { user, loading } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<ResetValues>({ resolver: zodResolver(resetSchema), defaultValues: { password: '', confirm: '' } })
  if (loading) return <FullPageSpinner />
  if (!user) {
    return (
      <AuthShell title={t('auth:reset.title')}>
        <Alert variant="error">{t('auth:reset.invalid_link')}</Alert>
        <Button asChild variant="outline" className="mt-4 w-full"><Link to="/forgot-password">{t('auth:forgot.title')}</Link></Button>
      </AuthShell>
    )
  }
  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null)
    const { error: err } = await requireSupabase().auth.updateUser({ password })
    if (err) return setError(errorMessage(err, t))
    navigate('/app', { replace: true })
  })
  const fe = form.formState.errors
  return (
    <AuthShell title={t('auth:reset.title')} subtitle={t('auth:reset.subtitle')}>
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert variant="error">{error}</Alert>}
        <FormField label={t('auth:fields.new_password')} htmlFor="password" error={fe.password && t(fe.password.message!)} hint={t('auth:validation.password_hint')}>
          <Input type="password" autoComplete="new-password" {...form.register('password')} />
        </FormField>
        <FormField label={t('auth:fields.confirm_password')} htmlFor="confirm" error={fe.confirm && t(fe.confirm.message!)}>
          <Input type="password" autoComplete="new-password" {...form.register('confirm')} />
        </FormField>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{t('auth:reset.submit')}</Button>
      </form>
    </AuthShell>
  )
}

/** Landing page for e-mail confirmation links (PKCE code exchange is automatic). */
export function AuthCallbackPage() {
  const { t } = useTranslation()
  const { user, loading } = useAuth()
  const [params] = useSearchParams()
  const [timedOut, setTimedOut] = useState(false)
  useEffect(() => {
    const id = setTimeout(() => setTimedOut(true), 8000)
    return () => clearTimeout(id)
  }, [])
  if (user) return <Navigate to={safeNext(params.get('next'))} replace />
  if (loading || !timedOut) return <FullPageSpinner />
  return (
    <AuthShell title={t('auth:callback.failed_title')}>
      <Alert variant="error">{params.get('error_description') ?? t('auth:callback.failed_text')}</Alert>
      <Button asChild className="mt-4 w-full"><Link to="/login">{t('auth:login.title')}</Link></Button>
    </AuthShell>
  )
}
