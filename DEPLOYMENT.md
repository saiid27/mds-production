# Deployment

> Deploying to production requires explicit authorisation from the project
> owner and should follow a professional accounting and security review.
> Nothing in this repository deploys automatically.

## 1. Supabase project

1. Create a Supabase project (region close to users). Note the project URL and
   the **publishable (anon) key**. Keep the service-role key out of the frontend
   and out of Git.
2. Link and push the schema with the Supabase CLI:
   ```bash
   supabase login
   supabase link --project-ref <ref>
   supabase db push              # applies supabase/migrations in order
   ```
3. Auth settings (Dashboard → Authentication), mirroring `supabase/config.toml`:
   * Site URL = the production URL; redirect URLs: `<url>/auth/callback`,
     `<url>/auth/reset-password`.
   * E-mail confirmations **on**; secure password change **on**; minimum
     password length 10 with upper/lower/digits.
   * MFA (TOTP) enabled.
   * Configure a production SMTP provider (Supabase's default sender is
     rate-limited and meant for testing).
4. Storage: the `organization-files` bucket and its policies are created by
   migration `…000700_storage` when the `storage` schema exists. Verify that the
   bucket is **private**.
5. Generate types (optional): `npm run db:types` against the linked project.

## 2. Vercel

1. Import the repository; framework **Vite**; build `npm run build`; output `dist`.
2. Environment variables (Production and Preview):

   | Variable | Value |
   | --- | --- |
   | `VITE_SUPABASE_URL` | `https://<ref>.supabase.co` |
   | `VITE_SUPABASE_PUBLISHABLE_KEY` | publishable/anon key |
   | `VITE_APP_URL` | production URL |
   | `VITE_APP_NAME` | `MDS ERP Production` |
   | `VITE_DEFAULT_LANGUAGE` | `fr` (or `ar` / `en`) |
   | `VITE_DEFAULT_CURRENCY` | `MRU` |
   | `VITE_CONTACT_EMAIL` | public contact address (optional) |

   Never add private keys with a `VITE_` prefix — they would be shipped to every browser.
3. `vercel.json` provides SPA rewrites and security headers (CSP, HSTS,
   X-Frame-Options, COOP, Referrer-Policy, Permissions-Policy) and caching
   (`/assets/*` immutable, `sw.js` no-cache). If you use a custom Supabase domain,
   add it to `connect-src` and `img-src` in the CSP.
4. Source maps are not published. Set `BUILD_SOURCEMAP=true` only if you upload
   hidden source maps to an error tracker in a separate step.

## 3. Release checklist

- [ ] `npm run check` and `npm run test:e2e` green; CI green
- [ ] Migrations reviewed; database backup / PITR enabled on the Supabase project
- [ ] `supabase db push` applied to staging first and smoke-tested (sign-up, organization creation, journal post, reports)
- [ ] Storage policies verified on the real instance (upload logo, cross-tenant access denied)
- [ ] Auth e-mail templates translated and SMTP configured
- [ ] Legal pages (privacy, terms) reviewed by counsel — they are drafts
- [ ] Pricing confirmed — currently provisional, no payment processing exists
- [ ] Professional accounting review of templates, engine and reports
- [ ] Security review / penetration test
- [ ] Monitoring and alerting configured

## 4. Rollback

Frontend: redeploy the previous Vercel deployment. Database: migrations are
forward-only; write a new corrective migration. Never edit or delete posted
accounting data — use reversals.

## Business update rollout

Local changes in this update have not been pushed, deployed or applied to hosted
Supabase. First use a staging project and follow BUSINESS_UPDATE_ACCEPTANCE.md.
Review Auth schema access for the session-revocation migration before applying it.
Configure Phone Auth and a real SMS provider in Supabase (PHONE_AUTHENTICATION.md);
the repository keeps SMS signup disabled until provider selection/configuration.
Do not publish production test OTPs. Confirm redirect URLs for the intended domain.

Vercel needs public Supabase URL/key at build time. Printing bridge TLS material
and pairing tokens belong only on the workstation, never in Vercel or Git. The
bridge is installed separately and not deployed as a Vercel function.
