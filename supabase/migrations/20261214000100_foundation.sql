-- =============================================================================
-- MDS ERP Production — Migration 0100: foundation
--   * `private` schema for internal helpers (never exposed through PostgREST)
--   * generic triggers (updated_at, immutability guards)
--   * reference catalogues: currencies, permissions
--   * protected audit log
-- =============================================================================

create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
-- RLS policies evaluate private helpers as the calling role, so authenticated
-- users need USAGE (but the schema is not exposed as an API).
grant usage on schema private to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Generic helpers
-- -----------------------------------------------------------------------------
create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- Raises a typed application error. Error codes are stable identifiers that
-- the frontend maps to translated messages (see src/lib/errors.ts).
create or replace function private.raise_app_error(p_code text, p_detail text default null)
returns void
language plpgsql
set search_path = ''
as $$
begin
  raise exception using
    errcode = 'P0001',
    message = p_code,
    detail  = coalesce(p_detail, p_code);
end;
$$;

-- -----------------------------------------------------------------------------
-- Currencies (global reference data)
-- -----------------------------------------------------------------------------
create table public.currencies (
  code           char(3)      primary key check (code ~ '^[A-Z]{3}$'),
  name_en        text         not null,
  name_fr        text         not null,
  name_ar        text         not null,
  symbol         text         not null,
  decimal_places smallint     not null default 2 check (decimal_places between 0 and 4),
  is_legacy      boolean      not null default false,
  is_active      boolean      not null default true,
  created_at     timestamptz  not null default now()
);

insert into public.currencies (code, name_en, name_fr, name_ar, symbol, decimal_places, is_legacy) values
  ('MRU', 'Mauritanian Ouguiya',          'Ouguiya mauritanien',          'أوقية موريتانية',         'UM',  2, false),
  ('MRO', 'Mauritanian Ouguiya (legacy)', 'Ouguiya mauritanien (ancien)', 'أوقية موريتانية (قديمة)', 'UM*', 2, true),
  ('USD', 'US Dollar',                    'Dollar américain',             'دولار أمريكي',            '$',   2, false),
  ('EUR', 'Euro',                         'Euro',                         'يورو',                    '€',   2, false),
  ('XOF', 'West African CFA franc',       'Franc CFA (BCEAO)',            'فرنك غرب أفريقي',         'CFA', 0, false),
  ('MAD', 'Moroccan Dirham',              'Dirham marocain',              'درهم مغربي',              'DH',  2, false),
  ('GBP', 'Pound Sterling',               'Livre sterling',               'جنيه إسترليني',           '£',   2, false);

alter table public.currencies enable row level security;
create policy currencies_read on public.currencies for select to authenticated using (true);
-- Reference data only: no client writes.
revoke insert, update, delete, truncate on public.currencies from anon, authenticated;
revoke all on public.currencies from anon;

-- -----------------------------------------------------------------------------
-- Permission catalogue (global). Roles are per organisation (see 0200).
-- -----------------------------------------------------------------------------
create table public.permissions (
  code        text primary key check (code ~ '^[a-z_]+(\.[a-z_]+)+$'),
  module      text not null,
  description text not null,
  sort_order  integer not null default 0
);

insert into public.permissions (code, module, description, sort_order) values
  -- organisation administration
  ('org.settings.manage',        'organization', 'Manage organisation settings',              10),
  ('org.members.manage',         'organization', 'Invite and manage members',                 11),
  ('org.roles.manage',           'organization', 'Manage roles and permissions',              12),
  ('org.branches.manage',        'organization', 'Manage branches and departments',           13),
  ('org.modules.manage',         'organization', 'Activate or deactivate modules',            14),
  ('subscriptions.manage',       'organization', 'Manage the subscription',                   15),
  ('audit.view',                 'organization', 'View the audit trail',                      16),
  -- accounting
  ('accounting.view',            'accounting',   'View chart of accounts and journals',       20),
  ('accounting.accounts.manage', 'accounting',   'Create and edit accounts',                  21),
  ('accounting.journal.create',  'accounting',   'Create and edit draft journal entries',     22),
  ('accounting.journal.approve', 'accounting',   'Approve journal entries',                   23),
  ('accounting.journal.post',    'accounting',   'Post journal entries',                      24),
  ('accounting.journal.reverse', 'accounting',   'Reverse posted journal entries',            25),
  ('accounting.periods.manage',  'accounting',   'Manage fiscal years and periods',           26),
  ('accounting.rates.manage',    'accounting',   'Manage exchange rates',                     27),
  ('reports.view',               'reports',      'View financial reports',                    30),
  ('reports.export',             'reports',      'Export financial reports',                  31),
  -- commercial (later phases; catalogue defined now so roles are stable)
  ('customers.view',             'sales',        'View customers',                            40),
  ('customers.manage',           'sales',        'Manage customers',                          41),
  ('sales.view',                 'sales',        'View sales documents',                      42),
  ('sales.manage',               'sales',        'Create and edit sales documents',           43),
  ('sales.approve',              'sales',        'Approve and post sales documents',          44),
  ('suppliers.view',             'purchases',    'View suppliers',                            50),
  ('suppliers.manage',           'purchases',    'Manage suppliers',                          51),
  ('purchases.view',             'purchases',    'View purchase documents',                   52),
  ('purchases.manage',           'purchases',    'Create and edit purchase documents',        53),
  ('purchases.approve',          'purchases',    'Approve and post purchase documents',       54),
  ('inventory.view',             'inventory',    'View inventory',                            60),
  ('inventory.manage',           'inventory',    'Manage products and stock',                 61),
  ('pos.use',                    'pos',          'Use the point of sale',                     70),
  ('pos.manage',                 'pos',          'Manage POS sessions and registers',         71),
  ('expenses.create',            'expenses',     'Create expenses',                           80),
  ('expenses.approve',           'expenses',     'Approve expenses',                          81),
  ('treasury.view',              'treasury',     'View cash and bank accounts',               90),
  ('treasury.manage',            'treasury',     'Record and reconcile cash and bank',        91),
  ('hr.view',                    'hr',           'View employees',                           100),
  ('hr.manage',                  'hr',           'Manage employees',                         101),
  ('hr.salaries.view',           'hr',           'View confidential salary data',            102),
  ('payroll.process',            'payroll',      'Prepare payroll',                          110),
  ('payroll.approve',            'payroll',      'Approve payroll',                          111),
  ('assets.manage',              'assets',       'Manage fixed assets',                      120),
  ('budgets.manage',             'budgets',      'Manage budgets',                           130),
  ('budgets.approve',            'budgets',      'Approve budgets',                          131),
  ('projects.manage',            'projects',     'Manage projects',                          140),
  ('documents.view',             'documents',    'View documents',                           150),
  ('documents.manage',           'documents',    'Upload and manage documents',              151),
  ('ai.use',                     'ai',           'Use the MDS AI assistant',                 160);

alter table public.permissions enable row level security;
create policy permissions_read on public.permissions for select to authenticated using (true);
revoke insert, update, delete, truncate on public.permissions from anon, authenticated;
revoke all on public.permissions from anon;

-- -----------------------------------------------------------------------------
-- Audit log — append-only. Rows are written exclusively by SECURITY DEFINER
-- functions/triggers; nobody (including table owner via API) may modify them.
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  organization_id uuid,
  actor_id        uuid,
  action          text        not null,
  target_table    text,
  target_id       text,
  old_values      jsonb,
  new_values      jsonb,
  context         jsonb,
  created_at      timestamptz not null default now()
);
create index audit_logs_org_created_idx on public.audit_logs (organization_id, created_at desc);
create index audit_logs_target_idx      on public.audit_logs (organization_id, target_table, target_id);

create or replace function private.forbid_mutation()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  perform private.raise_app_error('immutable_record', tg_table_name || ' rows cannot be modified or deleted');
  return null;
end;
$$;

create trigger audit_logs_immutable
  before update or delete on public.audit_logs
  for each row execute function private.forbid_mutation();
create trigger audit_logs_no_truncate
  before truncate on public.audit_logs
  for each statement execute function private.forbid_mutation();

alter table public.audit_logs enable row level security;
revoke all on public.audit_logs from anon, authenticated;
-- SELECT policy is created in 0200 once membership helpers exist.

-- Sensitive keys never written to the audit log.
create or replace function private.redact(p jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case when p is null then null
              else p - array['password','token','token_hash','secret','api_key','pin'] end;
$$;

create or replace function private.write_audit(
  p_org uuid, p_action text, p_table text, p_target text,
  p_old jsonb default null, p_new jsonb default null, p_context jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.audit_logs (organization_id, actor_id, action, target_table, target_id, old_values, new_values, context)
  values (p_org, auth.uid(), p_action, p_table, p_target, private.redact(p_old), private.redact(p_new), p_context);
end;
$$;

-- Generic row-change audit trigger for organisation-scoped tables.
create or replace function private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  v_new jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  v_org uuid  := coalesce((v_new ->> 'organization_id')::uuid, (v_old ->> 'organization_id')::uuid,
                          case when tg_table_name = 'organizations' then coalesce((v_new->>'id')::uuid, (v_old->>'id')::uuid) end);
begin
  if tg_op = 'UPDATE' and v_old - 'updated_at' = v_new - 'updated_at' then
    return new;
  end if;
  perform private.write_audit(v_org, lower(tg_op), tg_table_name,
                              coalesce(v_new ->> 'id', v_old ->> 'id'), v_old, v_new);
  return coalesce(new, old);
end;
$$;

revoke execute on all functions in schema private from public, anon;
