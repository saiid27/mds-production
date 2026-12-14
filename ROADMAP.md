# Roadmap

Status legend: ✅ done · 🟡 partial · ⏳ planned. Details in
[IMPLEMENTATION_STATUS.md](IMPLEMENTATION_STATUS.md).

| Phase | Scope | Status |
| --- | --- | --- |
| 1 | Foundation: project setup, design system, i18n (ar/fr/en, RTL), Supabase Auth, organizations, branches, onboarding, RBAC (roles, permissions, invitations), RLS, audit log, public website, PWA shell | ✅ (see partial items) |
| 2 | Accounting engine: chart of accounts, journal entries with approval workflow, posting, reversal, fiscal years and periods, year-end close, multi-currency, idempotency, core reports, dashboard, automated tests | ✅ core / 🟡 extras |
| 3 | Sales & customers (quotes, invoices, credit notes, receipts), purchases & suppliers, expenses, treasury (cash/bank accounts, transfers); sub-ledgers posting to control accounts; aged balances | 🟡 Cash sales and paid stock receipts operational; credit/sub-ledgers/quotes remain pending |
| 4 | Inventory (items, warehouses, movements, valuation), point of sale (offline-tolerant sales queue with server reconciliation) | 🟡 Weighted-average stock and online POS operational; FIFO/transfers/offline remain pending |
| 5 | Banking (statement import, reconciliation), taxes (configurable rates and reports, validated with local professionals), budgets, fixed assets and depreciation, projects | ⏳ |
| 6 | HR and payroll | ⏳ |
| 7 | Industry packs: manufacturing, restaurant, pharmacy, healthcare, distribution, construction, education, transportation, non-profit | ⏳ |
| 8 | MDS AI (Edge Function; explanations and suggestions, never autonomous posting), documents and attachments, notifications | ⏳ |
| 9 | Subscriptions and billing, platform administration, performance hardening, professional security and accounting validation, production launch | 🟡 Business-update code implemented locally; hosted validation and launch pending |

Within phase 2, still to do: cash-flow statement, realised/unrealised FX
differences, recurring entries, attachments on entries, XLSX/PDF file export.
