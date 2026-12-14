-- =============================================================================
-- MDS ERP Production — Migration 0300: accounting schema
--   Composite (organization_id, id) foreign keys make cross-tenant references
--   structurally impossible. Posted records are protected by triggers, and
--   clients have NO direct write privileges on journal tables: every write goes
--   through the SECURITY DEFINER functions of migration 0400.
-- =============================================================================

create type public.account_type as enum ('asset','liability','equity','revenue','expense');
create type public.journal_status as enum ('draft','pending_approval','approved','posted');
create type public.journal_entry_type as enum
  ('manual','opening','adjustment','accrual','closing','reversal','system');

-- -----------------------------------------------------------------------------
-- Fiscal years & periods
-- -----------------------------------------------------------------------------
create table public.fiscal_years (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete restrict,
  name             text not null check (char_length(btrim(name)) between 1 and 50),
  start_date       date not null,
  end_date         date not null,
  status           text not null default 'open' check (status in ('open','closed')),
  closing_entry_id uuid,
  closed_by        uuid references auth.users (id),
  closed_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (end_date > start_date and end_date <= start_date + interval '18 months'),
  unique (organization_id, id),
  unique (organization_id, name)
);
create index fiscal_years_org_dates_idx on public.fiscal_years (organization_id, start_date, end_date);
create trigger fiscal_years_updated_at before update on public.fiscal_years
  for each row execute function private.set_updated_at();

create or replace function private.fiscal_year_no_overlap()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (select 1 from public.fiscal_years f
              where f.organization_id = new.organization_id and f.id <> new.id
                and daterange(f.start_date, f.end_date, '[]') && daterange(new.start_date, new.end_date, '[]')) then
    perform private.raise_app_error('fiscal_year_overlap');
  end if;
  return new;
end;
$$;
create trigger fiscal_years_no_overlap before insert or update of start_date, end_date on public.fiscal_years
  for each row execute function private.fiscal_year_no_overlap();

create table public.fiscal_periods (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  fiscal_year_id  uuid not null,
  period_number   smallint not null check (period_number between 1 and 18),
  name            text not null,
  start_date      date not null,
  end_date        date not null,
  status          text not null default 'open' check (status in ('open','closed')),
  closed_by       uuid references auth.users (id),
  closed_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  check (end_date >= start_date),
  unique (organization_id, id),
  unique (fiscal_year_id, period_number),
  foreign key (organization_id, fiscal_year_id) references public.fiscal_years (organization_id, id) on delete restrict
);
create index fiscal_periods_lookup_idx on public.fiscal_periods (organization_id, start_date, end_date);
create trigger fiscal_periods_updated_at before update on public.fiscal_periods
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Chart of accounts
-- -----------------------------------------------------------------------------
create table public.accounts (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete restrict,
  code              text not null check (code ~ '^[0-9A-Za-z.-]{1,20}$'),
  name              text not null check (char_length(btrim(name)) between 1 and 200),
  name_translations jsonb not null default '{}'::jsonb,
  account_type      public.account_type not null,
  account_subtype   text not null,
  parent_id         uuid,
  description       text check (description is null or char_length(description) <= 1000),
  is_postable       boolean not null default true,   -- false = header/group account
  is_control        boolean not null default false,  -- fed only by sub-ledgers
  currency_code     char(3) references public.currencies (code), -- null = any currency
  is_active         boolean not null default true,
  is_system         boolean not null default false,
  created_by        uuid default auth.uid() references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.accounts (organization_id, id) on delete restrict,
  check (parent_id is null or parent_id <> id),
  check (
    (account_type = 'asset'     and account_subtype in ('cash','bank','receivable','inventory','current_asset','fixed_asset','accumulated_depreciation','non_current_asset')) or
    (account_type = 'liability' and account_subtype in ('payable','tax_payable','current_liability','non_current_liability')) or
    (account_type = 'equity'    and account_subtype in ('equity','retained_earnings')) or
    (account_type = 'revenue'   and account_subtype in ('operating_revenue','other_income')) or
    (account_type = 'expense'   and account_subtype in ('cost_of_sales','operating_expense','depreciation_expense','other_expense'))
  )
);
create index accounts_org_type_idx   on public.accounts (organization_id, account_type);
create index accounts_org_parent_idx on public.accounts (organization_id, parent_id);
create trigger accounts_updated_at before update on public.accounts
  for each row execute function private.set_updated_at();

-- Hierarchy integrity: a parent must be a non-postable header of the same
-- account type, and cycles are rejected.
create or replace function private.accounts_validate()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent public.accounts;
  v_cursor uuid;
  v_depth  integer := 0;
begin
  if new.parent_id is not null then
    select * into v_parent from public.accounts where id = new.parent_id and organization_id = new.organization_id;
    if v_parent.is_postable then
      perform private.raise_app_error('account_parent_must_be_header');
    end if;
    if v_parent.account_type <> new.account_type then
      perform private.raise_app_error('account_parent_type_mismatch');
    end if;
    v_cursor := v_parent.parent_id;
    while v_cursor is not null loop
      if v_cursor = new.id then
        perform private.raise_app_error('account_hierarchy_cycle');
      end if;
      v_depth := v_depth + 1;
      if v_depth > 20 then
        perform private.raise_app_error('account_hierarchy_too_deep');
      end if;
      select parent_id into v_cursor from public.accounts where id = v_cursor;
    end loop;
  end if;

  if tg_op = 'UPDATE' then
    if old.is_system and (new.code <> old.code or new.account_type <> old.account_type
                          or new.account_subtype <> old.account_subtype or new.is_postable <> old.is_postable
                          or new.is_control <> old.is_control or not new.is_active) then
      perform private.raise_app_error('system_account_protected', old.code);
    end if;
    if exists (select 1 from public.journal_entry_lines l where l.account_id = new.id) then
      if new.account_type <> old.account_type then
        perform private.raise_app_error('account_type_locked');
      end if;
      if new.is_postable is distinct from old.is_postable and not new.is_postable then
        perform private.raise_app_error('account_has_transactions');
      end if;
    end if;
    if new.is_postable and exists (select 1 from public.accounts c where c.parent_id = new.id) then
      perform private.raise_app_error('account_has_children');
    end if;
    if new.name is distinct from old.name and new.name_translations = old.name_translations then
      -- User renamed the account: template translations no longer apply.
      new.name_translations := '{}'::jsonb;
    end if;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Cost centres (accounting dimension)
-- -----------------------------------------------------------------------------
create table public.cost_centers (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code            text not null check (code ~ '^[0-9A-Za-z_-]{1,20}$'),
  name            text not null check (char_length(btrim(name)) between 1 and 150),
  parent_id       uuid,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.cost_centers (organization_id, id)
);
create trigger cost_centers_updated_at before update on public.cost_centers
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Exchange rates: 1 unit of currency_code = rate units of the org base currency
-- -----------------------------------------------------------------------------
create table public.exchange_rates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  currency_code   char(3) not null references public.currencies (code),
  rate_date       date not null,
  rate            numeric(20,10) not null check (rate > 0),
  source          text not null default 'manual' check (char_length(source) <= 60),
  created_by      uuid default auth.uid() references auth.users (id),
  created_at      timestamptz not null default now(),
  unique (organization_id, currency_code, rate_date)
);
create index exchange_rates_lookup_idx on public.exchange_rates (organization_id, currency_code, rate_date desc);

-- -----------------------------------------------------------------------------
-- Journal entries
-- -----------------------------------------------------------------------------
create table public.journal_entries (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references public.organizations (id) on delete restrict,
  branch_id        uuid,
  entry_number     text,                      -- assigned atomically at posting
  entry_date       date not null,
  fiscal_period_id uuid,                      -- resolved at posting
  entry_type       public.journal_entry_type not null default 'manual',
  description      text not null check (char_length(btrim(description)) between 1 and 500),
  reference        text check (reference is null or char_length(reference) <= 100),
  source_type      text check (source_type is null or source_type ~ '^[a-z_]{2,40}$'),
  source_id        uuid,
  currency_code    char(3) not null references public.currencies (code),
  exchange_rate    numeric(20,10) not null default 1 check (exchange_rate > 0),
  total_debit      numeric(20,4) not null default 0,
  total_credit     numeric(20,4) not null default 0,
  base_total_debit  numeric(20,4) not null default 0,
  base_total_credit numeric(20,4) not null default 0,
  status           public.journal_status not null default 'draft',
  reversal_of_id   uuid,
  reversed_by_id   uuid,
  rejection_reason text,
  created_by       uuid references auth.users (id),
  submitted_by     uuid references auth.users (id),
  submitted_at     timestamptz,
  approved_by      uuid references auth.users (id),
  approved_at      timestamptz,
  posted_by        uuid references auth.users (id),
  posted_at        timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, entry_number),
  foreign key (organization_id, branch_id)        references public.branches (organization_id, id),
  foreign key (organization_id, fiscal_period_id) references public.fiscal_periods (organization_id, id),
  foreign key (organization_id, reversal_of_id)   references public.journal_entries (organization_id, id),
  foreign key (organization_id, reversed_by_id)   references public.journal_entries (organization_id, id),
  check (status <> 'posted' or (entry_number is not null and fiscal_period_id is not null and posted_at is not null
                                and total_debit = total_credit and base_total_debit = base_total_credit and total_debit > 0)),
  check (entry_type <> 'reversal' or reversal_of_id is not null)
);
create index journal_entries_org_date_idx   on public.journal_entries (organization_id, entry_date desc);
create index journal_entries_org_status_idx on public.journal_entries (organization_id, status);
create index journal_entries_source_idx     on public.journal_entries (organization_id, source_type, source_id) where source_id is not null;
create unique index journal_entries_one_reversal on public.journal_entries (reversal_of_id) where reversal_of_id is not null;

alter table public.fiscal_years
  add constraint fiscal_years_closing_entry_fk foreign key (organization_id, closing_entry_id)
  references public.journal_entries (organization_id, id);

create table public.journal_entry_lines (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null,
  journal_entry_id uuid not null,
  line_number      smallint not null check (line_number between 1 and 1000),
  account_id       uuid not null,
  description      text check (description is null or char_length(description) <= 300),
  debit            numeric(20,4) not null default 0 check (debit >= 0),
  credit           numeric(20,4) not null default 0 check (credit >= 0),
  base_debit       numeric(20,4) not null default 0 check (base_debit >= 0),
  base_credit      numeric(20,4) not null default 0 check (base_credit >= 0),
  branch_id        uuid,
  cost_center_id   uuid,
  department_id    uuid,
  project_id       uuid,           -- FK added with the projects module (phase 5)
  partner_type     text check (partner_type is null or partner_type in ('customer','supplier','employee')),
  partner_id       uuid,           -- sub-ledger link (phase 3)
  created_at       timestamptz not null default now(),
  check ((debit > 0 and credit = 0) or (credit > 0 and debit = 0)),
  check (not (base_debit > 0 and base_credit > 0)),
  unique (journal_entry_id, line_number),
  foreign key (organization_id, journal_entry_id) references public.journal_entries (organization_id, id) on delete restrict,
  foreign key (organization_id, account_id)       references public.accounts (organization_id, id) on delete restrict,
  foreign key (organization_id, branch_id)        references public.branches (organization_id, id),
  foreign key (organization_id, cost_center_id)   references public.cost_centers (organization_id, id),
  foreign key (organization_id, department_id)    references public.departments (organization_id, id)
);
create index journal_entry_lines_entry_idx   on public.journal_entry_lines (journal_entry_id);
create index journal_entry_lines_account_idx on public.journal_entry_lines (organization_id, account_id);
create index journal_entry_lines_branch_idx  on public.journal_entry_lines (organization_id, branch_id) where branch_id is not null;

create trigger accounts_validate before insert or update on public.accounts
  for each row execute function private.accounts_validate();

-- -----------------------------------------------------------------------------
-- Immutability guards
-- -----------------------------------------------------------------------------
create or replace function private.journal_entries_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    if old.status <> 'draft' then
      perform private.raise_app_error('journal_not_deletable');
    end if;
    return old;
  end if;

  if old.status = 'posted' then
    -- The only permitted change to a posted entry is linking its reversal.
    if old.reversed_by_id is null and new.reversed_by_id is not null
       and (to_jsonb(new) - array['reversed_by_id','updated_at']) = (to_jsonb(old) - array['reversed_by_id','updated_at']) then
      return new;
    end if;
    perform private.raise_app_error('journal_posted_immutable');
  end if;

  if new.status = 'posted' and old.status not in ('draft','approved') then
    perform private.raise_app_error('journal_invalid_transition');
  end if;
  return new;
end;
$$;

create trigger journal_entries_guard before update or delete on public.journal_entries
  for each row execute function private.journal_entries_guard();

create or replace function private.journal_lines_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_status public.journal_status;
begin
  select status into v_status from public.journal_entries
   where id = coalesce(new.journal_entry_id, old.journal_entry_id);
  if v_status is distinct from 'draft' then
    perform private.raise_app_error('journal_lines_locked');
  end if;
  return coalesce(new, old);
end;
$$;

create trigger journal_lines_guard before insert or update or delete on public.journal_entry_lines
  for each row execute function private.journal_lines_guard();

create trigger journal_entries_no_truncate before truncate on public.journal_entries
  for each statement execute function private.forbid_mutation();
create trigger journal_lines_no_truncate before truncate on public.journal_entry_lines
  for each statement execute function private.forbid_mutation();

-- Retained earnings account referenced by settings (same organisation).
alter table public.organization_settings
  add constraint organization_settings_retained_earnings_fk
  foreign key (organization_id, retained_earnings_account_id) references public.accounts (organization_id, id);

-- -----------------------------------------------------------------------------
-- RLS
-- -----------------------------------------------------------------------------
alter table public.fiscal_years        enable row level security;
alter table public.fiscal_periods      enable row level security;
alter table public.accounts            enable row level security;
alter table public.cost_centers        enable row level security;
alter table public.exchange_rates      enable row level security;
alter table public.journal_entries     enable row level security;
alter table public.journal_entry_lines enable row level security;

revoke all on public.fiscal_years, public.fiscal_periods, public.accounts, public.cost_centers,
              public.exchange_rates, public.journal_entries, public.journal_entry_lines from anon;

create policy fiscal_years_select on public.fiscal_years for select to authenticated
  using (private.is_member(organization_id));
create policy fiscal_periods_select on public.fiscal_periods for select to authenticated
  using (private.is_member(organization_id));
revoke insert, update, delete on public.fiscal_years, public.fiscal_periods from authenticated;

create policy accounts_select on public.accounts for select to authenticated
  using (private.is_member(organization_id));
create policy accounts_insert on public.accounts for insert to authenticated
  with check (private.has_permission(organization_id, 'accounting.accounts.manage') and not is_system);
create policy accounts_update on public.accounts for update to authenticated
  using (private.has_permission(organization_id, 'accounting.accounts.manage'))
  with check (private.has_permission(organization_id, 'accounting.accounts.manage'));
revoke delete, update on public.accounts from authenticated;
grant update (code, name, name_translations, account_subtype, parent_id, description, is_postable, currency_code, is_active)
  on public.accounts to authenticated;

create policy cost_centers_select on public.cost_centers for select to authenticated
  using (private.is_member(organization_id));
create policy cost_centers_insert on public.cost_centers for insert to authenticated
  with check (private.has_permission(organization_id, 'accounting.accounts.manage'));
create policy cost_centers_update on public.cost_centers for update to authenticated
  using (private.has_permission(organization_id, 'accounting.accounts.manage'))
  with check (private.has_permission(organization_id, 'accounting.accounts.manage'));
revoke delete on public.cost_centers from authenticated;

create policy exchange_rates_select on public.exchange_rates for select to authenticated
  using (private.is_member(organization_id));
create policy exchange_rates_insert on public.exchange_rates for insert to authenticated
  with check (private.has_permission(organization_id, 'accounting.rates.manage'));
create policy exchange_rates_update on public.exchange_rates for update to authenticated
  using (private.has_permission(organization_id, 'accounting.rates.manage'))
  with check (private.has_permission(organization_id, 'accounting.rates.manage'));
revoke delete on public.exchange_rates from authenticated;

-- Journals: read-only for clients holding accounting.view; ALL writes via RPC.
create policy journal_entries_select on public.journal_entries for select to authenticated
  using (private.has_permission(organization_id, 'accounting.view'));
create policy journal_entry_lines_select on public.journal_entry_lines for select to authenticated
  using (private.has_permission(organization_id, 'accounting.view'));
revoke insert, update, delete, truncate on public.journal_entries, public.journal_entry_lines from authenticated;

create trigger accounts_audit       after insert or update on public.accounts       for each row execute function private.audit_row_change();
create trigger exchange_rates_audit after insert or update on public.exchange_rates for each row execute function private.audit_row_change();
create trigger fiscal_periods_audit after update on public.fiscal_periods           for each row execute function private.audit_row_change();
create trigger fiscal_years_audit   after insert or update on public.fiscal_years   for each row execute function private.audit_row_change();

revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_owner(uuid),
                          private.has_permission(uuid, text), private.has_branch_access(uuid, uuid),
                          private.is_platform_admin(), private.raise_app_error(text, text),
                          private.require_permission(uuid, text)
  to authenticated;
