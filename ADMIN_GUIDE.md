# Administrator guide

The design and security model is described in
[PLATFORM_ADMINISTRATION.md](PLATFORM_ADMINISTRATION.md). This guide covers
day-to-day operation of the platform console at `/admin`.

## First super administrator (one-time bootstrap)

The application has no public bootstrap endpoint. An authorized database owner
assigns the role to an **existing, verified** Auth user, from a trusted SQL
session (Supabase SQL editor or `psql` as the database owner):

```sql
-- Replace the phone (E.164 without '+', as stored by Supabase Auth).
insert into public.platform_admins (user_id, role_id)
select u.id, r.id
  from auth.users u
  join public.platform_roles r on r.key = 'super_admin'
 where u.phone = '222XXXXXXXX' and u.phone_confirmed_at is not null;
```

Then sign in, open `/admin`, enrol a TOTP authenticator and verify a code.
Every administrative call is refused until the session is at MFA level `aal2`.
Further administrators are added from **Administrators** (by verified phone or
e-mail); nobody can change their own role or status, and the last active super
administrator cannot be demoted or removed.

## Roles

| Role | Typical use |
| --- | --- |
| Super administrator | All platform permissions, administrators, roles, settings |
| Payment administrator | Review payment requests and evidence, approve or reject |
| Merchant administrator | Merchant search, profiles, suspension/restoration, extensions, notes |
| Support administrator | Support tickets and read access needed to answer them |

Custom roles are built from the 15 platform permissions under **Roles**. A
role cannot grant permissions its creator does not hold; system roles are
immutable.

## Daily tasks

- **Payments** — work the *open* queue (pending and under review). See
  [PAYMENT_VERIFICATION.md](PAYMENT_VERIFICATION.md).
- **Merchants** — search by name, phone, organization, plan, status,
  registration or expiry dates. Extend, change plan, suspend, restore and revoke
  sessions each require a written reason and are recorded in the audit log.
- **Plans and payment methods** — paid plans are not seeded; create them before
  merchants can pay. Payment methods are seeded inactive with no recipient
  details; an active method must have recipient details and instructions.
- **Support** — reply to or close merchant tickets.
- **Reports** — collections per currency, by month, plan and method; MRR;
  renewal and trial conversion. Figures come only from approved records and are
  never summed across currencies.
- **Settings** — public support contacts, trial availability, receipt issuer.

Administrators never edit merchant accounting data; subscription control is
separate from merchant ledgers.
