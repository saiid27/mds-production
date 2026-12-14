# Temporary mode: phone and password without SMS

The user requested disabling signup phone verification temporarily.
`supabase/config.toml` now enables phone signup with
`auth.sms.enable_confirmations = false`. The SMS provider remains disabled.
The existing registration flow already redirects an auto-confirmed session
straight to onboarding, without an OTP screen.

Hosted Supabase must separately enable Phone Auth and disable Confirm phone.
Repository configuration does not change hosted Auth settings. Hosted settings were applied and read back through the Management API:
`external_phone_enabled = true`, `sms_autoconfirm = true`. Phone/password signup
and login passed against the hosted Auth service without SMS.
Auto-confirmation does not prove ownership of the supplied phone number.
Trial and invitation checks still use server-controlled Auth identity; RLS,
backend authorization and administrator MFA are unchanged. Existing unconfirmed
accounts may require separate administrator action. Password recovery by SMS
and phone-number changes still require SMS delivery; no unauthenticated password
reset bypass was added.

To restore verification later, configure a real SMS provider and enable phone
confirmation in both hosted and local settings. The existing OTP screens remain.

Reference: https://supabase.com/docs/guides/auth/passwords

---

The following notes describe the verification-enabled flow for later restoration.

# Phone authentication

Merchant registration and sign-in use a phone number and password, without email.
Phone input defaults to Mauritania (+222); libphonenumber normalizes international
numbers to E.164. Auth is Supabase Auth, never a browser password database.

Registration sends an SMS code. `VerifyPhonePage` verifies it with Supabase.
Password recovery uses `signInWithOtp` with creation disabled, then verifies the
SMS before permitting a password update. Phone changes use Supabase Auth and
verified identity is mirrored into `profiles` by database triggers; editing
profile metadata cannot verify a phone number.

Employee invitations use `invite_member_by_phone`: a random token is returned
once, only its hash is stored, and acceptance requires the matching verified
phone. The administrator shares the link manually; there is no claim of automatic
invitation SMS delivery. Existing email accounts retain separate legacy routes.

## SMS setup required

No SMS provider credentials were supplied. `supabase/config.toml` deliberately
keeps phone signup and the example Twilio provider disabled, and requires phone
confirmation when enabled. There are no production test codes or bypasses.

For the hosted project, configure Authentication → Providers → Phone in Supabase:
choose a provider, enter its credentials in the dashboard, enable phone signup
and confirmation, and check Auth rate limits. Local TOML changes do not configure
the hosted project's Auth service. For local Twilio use `account_sid`,
`message_service_sid`, and `SUPABASE_AUTH_SMS_TWILIO_AUTH_TOKEN` from your private
environment; then enable the provider and signup. Never use VITE_ for these values.

Verify provider delivery permissions and funding for Mauritania and other target
countries. Test a real signup, wrong/expired codes, resend limits, password login,
recovery and phone change using a staging project. SMS delivery has not been tested.

References: [phone authentication](https://supabase.com/docs/guides/auth/phone-login),
[CLI configuration](https://supabase.com/docs/guides/local-development/cli/config).
