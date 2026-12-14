# Business update acceptance checklist

Local verification is recorded in CHECKPOINT_BUSINESS_UPDATE.md. Before enabling
this update on a hosted project, apply the migrations to staging and exercise:

1. Phone signup, real SMS confirmation, password sign-in, recovery and phone change.
2. Employee phone invitation, incorrect phone, revoked token and accepted token reuse.
3. Trial ending one calendar month after activation, repeat trial denial, expiry
   restriction and preserved financial data.
4. Real evidence upload/download with two separate organizations and Storage RLS.
5. Manual approval/rejection, concurrent approval/retry, renewal and receipt.
6. Four administrator roles, allowed authorized access at aal1, merchant self-approval denial,
   super-admin protection, custom role escalation denial, suspension/restoration.
7. Session revocation with two browsers and actual hosted Auth refresh tokens.
8. Reports by currency/date, audit immutability and support threads.
9. Print 58/80 mm and A4/A5 on actual Windows/macOS devices, Arabic, reprints,
   offline printer, denied permissions and bridge rejection of unauthorized origins.
10. Confirm failed/retried printing never changes financial document counts.

These are outstanding integration checks, not claimed passes. Provider setup,
physical devices and production deployment are not replaced by local fixtures.
Phase 3 commercial management and Phase 4 inventory/POS remain separate roadmap
work and must pass their own accounting and RLS acceptance tests before release.
