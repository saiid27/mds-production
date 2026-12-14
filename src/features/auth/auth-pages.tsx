import { PostLoginRedirect } from './admin-landing-guard'
import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate, useSearchParams } from 'react-router'
import { useTranslation } from 'react-i18next'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { CreditCard, Gift } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input, NativeSelect } from '@/components/ui/input'
import { Checkbox } from '@/components/ui/tabs-switch'
import { Alert } from '@/components/ui/states'
import { FormField } from '@/components/forms/form-field'
import { PhoneInput } from '@/components/forms/phone-input'
import { requireSupabase } from '@/lib/supabase'
import { env } from '@/lib/env'
import { errorCode, errorMessage } from '@/lib/errors'
import { DEFAULT_COUNTRY, toE164 } from '@/lib/phone'
import { cn } from '@/lib/utils'
import { LANGUAGES } from '@/i18n'
import { AuthShell } from './auth-shell'
import { safeNext } from './safe-next'
import { useAuth } from './auth-context'
import { OtpForm } from './otp-form'
import {
  emailLoginSchema, emailSchema, loginSchema, phoneOnlySchema, registerSchema, resetSchema,
  type EmailLoginValues, type LoginValues, type PhoneOnlyValues, type RegisterValues, type ResetValues,
} from './schemas'
import { FullPageSpinner } from '@/features/common/guards'

/** Phone verification state travels in router state, never in the URL. */
interface VerifyState {
  phone: string
  next?: string
}

// ---------------------------------------------------------------------------
// Sign in (phone + password)
// ---------------------------------------------------------------------------
export function LoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { country: DEFAULT_COUNTRY, phone: '', password: '' } })
  const next = safeNext(params.get('next'))

  if (user) return <PostLoginRedirect to={next} />

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null)
    const phone = toE164(values.phone, values.country)!
    const auth = requireSupabase().auth
    const { error: err } = await auth.signInWithPassword({ phone, password: values.password })
    if (err) {
      const code = errorCode(err)
      if (code === 'phone_not_confirmed') {
        // Same account, unverified phone: send a fresh code and verify it.
        const { error: resendErr } = await auth.resend({ type: 'sms', phone })
        if (resendErr) return setError(errorMessage(resendErr, t))
        navigate('/verify-phone', { state: { phone, next } satisfies VerifyState })
        return
      }
      setError(code === 'unknown' ? t('errors:invalid_credentials') : errorMessage(err, t))
      return
    }
    navigate(next, { replace: true })
  })

  const fe = form.formState.errors
  return (
    <AuthShell
      title={t('auth:login.title')}
      subtitle={t('auth:login.subtitle_phone')}
      footer={
        <div className="space-y-2">
          <p>{t('auth:login.no_account')} <Link to="/register" className="font-medium text-foreground underline">{t('auth:register.title')}</Link></p>
          <p><Link to="/login/email" className="text-xs underline-offset-4 hover:underline">{t('auth:login.email_link')}</Link></p>
        </div>
      }
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert variant="error">{error}</Alert>}
        <FormField label={t('auth:fields.phone')} htmlFor="phone" error={fe.phone && t(fe.phone.message!)}>
          <Controller
            control={form.control}
            name="country"
            render={({ field }) => (
              <PhoneInput id="phone" country={field.value} onCountryChange={field.onChange} autoComplete="tel" {...form.register('phone')} />
            )}
          />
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

// ---------------------------------------------------------------------------
// Existing e-mail accounts (created before phone authentication) and
// platform administrators keep e-mail sign-in.
// ---------------------------------------------------------------------------
export function EmailLoginPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<EmailLoginValues>({ resolver: zodResolver(emailLoginSchema), defaultValues: { email: '', password: '' } })
  const next = safeNext(params.get('next'))
  if (user) return <PostLoginRedirect to={next} />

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
      title={t('auth:login.email_title')}
      subtitle={t('auth:login.email_subtitle')}
      footer={<Link to="/login" className="underline">{t('auth:login.phone_link')}</Link>}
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
          <Link to="/forgot-password/email" className="text-sm text-muted-foreground underline-offset-4 hover:underline">{t('auth:login.forgot')}</Link>
        </div>
        <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{t('auth:login.submit')}</Button>
      </form>
    </AuthShell>
  )
}

// ---------------------------------------------------------------------------
// Registration (phone + password, choice of free trial or paid subscription)
// ---------------------------------------------------------------------------
export function RegisterPage() {
  const { t, i18n } = useTranslation()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { user } = useAuth()
  const [error, setError] = useState<string | null>(null)
  const form = useForm<RegisterValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: {
      full_name: '', business_name: '', country: DEFAULT_COUNTRY, phone: '', password: '', confirm: '',
      preferred_language: (i18n.resolvedLanguage as 'ar' | 'fr' | 'en') ?? 'fr',
      signup_intent: params.get('plan') === 'paid' ? 'paid' : 'trial',
      accept_terms: false as unknown as true,
    },
  })
  const acceptTerms = useWatch({ control: form.control, name: 'accept_terms' })
  const intent = useWatch({ control: form.control, name: 'signup_intent' })
  if (user) return <PostLoginRedirect to={safeNext(params.get('next'))} />

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null)
    const phone = toE164(v.phone, v.country)!
    const { data, error: err } = await requireSupabase().auth.signUp({
      phone,
      password: v.password,
      options: {
        channel: 'sms',
        // Informational only: the database trusts the verified auth phone,
        // never these values, for identity or access decisions.
        data: {
          full_name: v.full_name,
          business_name: v.business_name,
          preferred_language: v.preferred_language,
          signup_intent: v.signup_intent,
          terms_accepted: true,
        },
      },
    })
    if (err) {
      setError(errorMessage(err, t))
      return
    }
    void i18n.changeLanguage(v.preferred_language)
    // When the project auto-confirms phones a session exists already.
    if (data.session) navigate('/onboarding', { replace: true })
    else navigate('/verify-phone', { state: { phone, next: '/onboarding' } satisfies VerifyState })
  })

  const fe = form.formState.errors
  const msg = (m?: string) => (m ? t(m) : undefined)
  const options = [
    { value: 'trial' as const, icon: Gift, title: t('auth:register.option_trial'), text: t('auth:register.option_trial_text') },
    { value: 'paid' as const, icon: CreditCard, title: t('auth:register.option_paid'), text: t('auth:register.option_paid_text') },
  ]
  return (
    <AuthShell
      title={t('auth:register.title')}
      subtitle={t('auth:register.subtitle_phone')}
      footer={<>{t('auth:register.have_account')} <Link to="/login" className="font-medium text-foreground underline">{t('auth:login.title')}</Link></>}
    >
      <form onSubmit={onSubmit} className="space-y-4" noValidate>
        {error && <Alert variant="error">{error}</Alert>}
        <fieldset className="grid gap-3 sm:grid-cols-2">
          <legend className="mb-2 text-sm font-medium">{t('auth:register.option_title')}</legend>
          {options.map((o) => (
            <label
              key={o.value}
              className={cn(
                'flex cursor-pointer flex-col gap-1 rounded-lg border p-3 text-sm transition-colors',
                intent === o.value ? 'border-primary bg-primary/5 ring-1 ring-primary dark:border-secondary dark:ring-secondary' : 'hover:bg-muted',
              )}
            >
              <span className="flex items-center gap-2 font-semibold">
                <input type="radio" value={o.value} className="accent-primary" {...form.register('signup_intent')} />
                <o.icon className="size-4" aria-hidden /> {o.title}
              </span>
              <span className="text-xs text-muted-foreground">{o.text}</span>
            </label>
          ))}
        </fieldset>
        <FormField label={t('auth:fields.full_name')} htmlFor="full_name" error={msg(fe.full_name?.message)} required>
          <Input autoComplete="name" {...form.register('full_name')} />
        </FormField>
        <FormField label={t('auth:fields.business_name')} htmlFor="business_name" error={msg(fe.business_name?.message)} required>
          <Input autoComplete="organization" {...form.register('business_name')} />
        </FormField>
        <FormField label={t('auth:fields.phone')} htmlFor="phone" error={msg(fe.phone?.message)} hint={t('auth:register.phone_hint')} required>
          <Controller
            control={form.control}
            name="country"
            render={({ field }) => <PhoneInput id="phone" country={field.value} onCountryChange={field.onChange} {...form.register('phone')} />}
          />
        </FormField>
        <FormField label={t('auth:fields.language')} htmlFor="preferred_language">
          <NativeSelect {...form.register('preferred_language')}>
            {LANGUAGES.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </NativeSelect>
        </FormField>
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

// ---------------------------------------------------------------------------
// SMS verification after sign-up (or when signing in with an unverified phone)
// ---------------------------------------------------------------------------
export function VerifyPhonePage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const location = useLocation()
  const state = location.state as VerifyState | null
  if (!state?.phone) return <Navigate to="/login" replace />
  const next = safeNext(state.next ?? '/onboarding')
  const auth = () => requireSupabase().auth
  return (
    <AuthShell title={t('auth:otp.title')} subtitle={t('auth:otp.subtitle')} footer={<Link to="/login" className="underline">{t('auth:forgot.back')}</Link>}>
      <OtpForm
        phone={state.phone}
        onVerify={async (code) => {
          const { error } = await auth().verifyOtp({ phone: state.phone, token: code, type: 'sms' })
          if (error) throw error
          navigate(next, { replace: true })
        }}
        onResend={async () => {
          const { error } = await auth().resend({ type: 'sms', phone: state.phone })
          if (error) throw error
        }}
      />
    </AuthShell>
  )
}

// ---------------------------------------------------------------------------
// Password recovery by SMS code (no e-mail involved)
// ---------------------------------------------------------------------------
export function ForgotPasswordPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [phone, setPhone] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const form = useForm<PhoneOnlyValues>({ resolver: zodResolver(phoneOnlySchema), defaultValues: { country: DEFAULT_COUNTRY, phone: '' } })
  const auth = () => requireSupabase().auth

  const sendCode = async (e164: string) => {
    const { error: err } = await auth().signInWithOtp({ phone: e164, options: { shouldCreateUser: false } })
    // Unknown numbers get the same response (no account enumeration); only
    // delivery/rate-limit problems are surfaced.
    if (err && ['sms_unavailable', 'rate_limited'].includes(errorCode(err))) throw err
  }

  const onSubmit = form.handleSubmit(async (v) => {
    setError(null)
    const e164 = toE164(v.phone, v.country)!
    try {
      await sendCode(e164)
      setPhone(e164)
    } catch (e) {
      setError(errorMessage(e, t))
    }
  })

  return (
    <AuthShell title={t('auth:forgot.title')} subtitle={t('auth:forgot.subtitle_phone')} footer={<Link to="/login" className="underline">{t('auth:forgot.back')}</Link>}>
      {phone ? (
        <div className="space-y-4">
          <Alert variant="info">{t('auth:forgot.sent_phone')}</Alert>
          <OtpForm
            phone={phone}
            onVerify={async (code) => {
              const { error: err } = await auth().verifyOtp({ phone, token: code, type: 'sms' })
              if (err) throw err
              navigate('/auth/reset-password', { replace: true })
            }}
            onResend={() => sendCode(phone)}
          />
        </div>
      ) : (
        <form onSubmit={onSubmit} className="space-y-4" noValidate>
          {error && <Alert variant="error">{error}</Alert>}
          <FormField label={t('auth:fields.phone')} htmlFor="phone" error={form.formState.errors.phone && t(form.formState.errors.phone.message!)}>
            <Controller
              control={form.control}
              name="country"
              render={({ field }) => <PhoneInput id="phone" country={field.value} onCountryChange={field.onChange} {...form.register('phone')} />}
            />
          </FormField>
          <Button type="submit" className="w-full" loading={form.formState.isSubmitting}>{t('auth:forgot.submit_phone')}</Button>
        </form>
      )}
    </AuthShell>
  )
}

/** Legacy e-mail accounts only (see EmailLoginPage). */
export function EmailForgotPasswordPage() {
  const { t } = useTranslation()
  const [sent, setSent] = useState(false)
  const form = useForm<{ email: string }>({ resolver: zodResolver(z.object({ email: emailSchema })), defaultValues: { email: '' } })
  const onSubmit = form.handleSubmit(async ({ email }) => {
    // Same response whether or not the address exists (no account enumeration).
    await requireSupabase().auth.resetPasswordForEmail(email, { redirectTo: `${env.appUrl}/auth/reset-password` })
    setSent(true)
  })
  return (
    <AuthShell title={t('auth:forgot.title')} subtitle={t('auth:forgot.subtitle')} footer={<Link to="/login/email" className="underline">{t('auth:forgot.back')}</Link>}>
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
  if (user) return <PostLoginRedirect to={safeNext(params.get('next'))} />
  if (loading || !timedOut) return <FullPageSpinner />
  return (
    <AuthShell title={t('auth:callback.failed_title')}>
      <Alert variant="error">{params.get('error_description') ?? t('auth:callback.failed_text')}</Alert>
      <Button asChild className="mt-4 w-full"><Link to="/login">{t('auth:login.title')}</Link></Button>
    </AuthShell>
  )
}
