-- =============================================================================
-- MDS ERP Production — Migration 0200: identity, organisations, RBAC
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Profiles (1:1 with auth.users, created by trigger)
-- -----------------------------------------------------------------------------
create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  full_name          text        not null default '' check (char_length(full_name) <= 200),
  phone              text        check (phone is null or phone ~ '^\+?[0-9 ()-]{6,20}$'),
  preferred_language text        not null default 'fr' check (preferred_language in ('ar','fr','en')),
  avatar_path        text,
  last_organization_id uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create trigger profiles_updated_at before update on public.profiles
  for each row execute function private.set_updated_at();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_lang text := coalesce(new.raw_user_meta_data ->> 'preferred_language', 'fr');
begin
  insert into public.profiles (id, full_name, phone, preferred_language)
  values (
    new.id,
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 200),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    case when v_lang in ('ar','fr','en') then v_lang else 'fr' end
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

-- Platform administrators: a separate, explicit list. Being a platform admin
-- grants NO access to organisation financial data (see SECURITY.md).
create table public.platform_admins (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Organisations
-- -----------------------------------------------------------------------------
create type public.industry_type as enum (
  'retail','supermarket','wholesale','distribution','restaurant','cafe','pharmacy',
  'healthcare','clinic','construction','transportation','education','services',
  'freelancer','individual','nonprofit','manufacturing','enterprise','other');

create type public.accounting_basis as enum ('accrual','cash');

create table public.organizations (
  id                      uuid primary key default gen_random_uuid(),
  name                    text not null check (char_length(btrim(name)) between 2 and 200),
  legal_name              text check (legal_name is null or char_length(legal_name) <= 250),
  industry                public.industry_type not null default 'other',
  country_code            char(2) not null default 'MR' check (country_code ~ '^[A-Z]{2}$'),
  city                    text check (city is null or char_length(city) <= 120),
  address                 text check (address is null or char_length(address) <= 500),
  phone                   text check (phone is null or phone ~ '^\+?[0-9 ()-]{6,20}$'),
  email                   text check (email is null or email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  tax_id                  text check (tax_id is null or char_length(tax_id) <= 60),
  registration_number     text check (registration_number is null or char_length(registration_number) <= 60),
  logo_path               text,
  base_currency           char(3) not null references public.currencies (code),
  fiscal_year_start_month smallint not null default 1 check (fiscal_year_start_month between 1 and 12),
  accounting_basis        public.accounting_basis not null default 'accrual',
  default_language        text not null default 'fr' check (default_language in ('ar','fr','en')),
  is_demo                 boolean not null default false,
  status                  text not null default 'active' check (status in ('active','suspended','archived')),
  created_by              uuid references auth.users (id),
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create trigger organizations_updated_at before update on public.organizations
  for each row execute function private.set_updated_at();

create table public.organization_settings (
  organization_id               uuid primary key references public.organizations (id) on delete restrict,
  require_journal_approval      boolean not null default false,
  allow_self_approval           boolean not null default false,
  journal_number_prefix         text not null default 'JE' check (journal_number_prefix ~ '^[A-Z0-9-]{1,10}$'),
  invoice_number_prefix         text not null default 'INV' check (invoice_number_prefix ~ '^[A-Z0-9-]{1,10}$'),
  inventory_costing_method      text not null default 'weighted_average' check (inventory_costing_method in ('weighted_average','fifo')),
  coa_template                  text not null default 'general',
  opening_balance_date          date,
  retained_earnings_account_id  uuid,   -- FK added in 0300 (accounts)
  extra                         jsonb not null default '{}'::jsonb,
  updated_at                    timestamptz not null default now()
);
create trigger organization_settings_updated_at before update on public.organization_settings
  for each row execute function private.set_updated_at();

create table public.organization_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  user_id         uuid not null references auth.users (id) on delete cascade,
  is_owner        boolean not null default false,
  status          text not null default 'active' check (status in ('active','suspended')),
  job_title       text check (job_title is null or char_length(job_title) <= 120),
  invited_by      uuid references auth.users (id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, user_id),
  unique (organization_id, id)
);
create index organization_members_user_idx on public.organization_members (user_id) where status = 'active';
create trigger organization_members_updated_at before update on public.organization_members
  for each row execute function private.set_updated_at();

create table public.branches (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code            text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name            text not null check (char_length(btrim(name)) between 1 and 150),
  city            text,
  address         text,
  phone           text,
  is_headquarters boolean not null default false,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id)
);
create unique index branches_one_hq on public.branches (organization_id) where is_headquarters;
create trigger branches_updated_at before update on public.branches
  for each row execute function private.set_updated_at();

create table public.departments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  code            text not null check (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name            text not null check (char_length(btrim(name)) between 1 and 150),
  parent_id       uuid,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, code),
  unique (organization_id, id),
  foreign key (organization_id, parent_id) references public.departments (organization_id, id)
);
create trigger departments_updated_at before update on public.departments
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Roles & permissions (per organisation)
-- -----------------------------------------------------------------------------
create table public.roles (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  key             text not null check (key ~ '^[a-z0-9_]{2,50}$'),
  name            text not null check (char_length(btrim(name)) between 2 and 100),
  description     text,
  is_system       boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, key),
  unique (organization_id, id)
);
create trigger roles_updated_at before update on public.roles
  for each row execute function private.set_updated_at();

create table public.role_permissions (
  organization_id uuid not null,
  role_id         uuid not null,
  permission_code text not null references public.permissions (code),
  primary key (role_id, permission_code),
  foreign key (organization_id, role_id) references public.roles (organization_id, id) on delete cascade
);
create index role_permissions_org_idx on public.role_permissions (organization_id, permission_code);

create table public.member_roles (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  member_id       uuid not null,
  role_id         uuid not null,
  branch_id       uuid, -- null = all branches
  created_at      timestamptz not null default now(),
  foreign key (organization_id, member_id) references public.organization_members (organization_id, id) on delete cascade,
  foreign key (organization_id, role_id)   references public.roles (organization_id, id) on delete restrict,
  foreign key (organization_id, branch_id) references public.branches (organization_id, id) on delete restrict
);
create unique index member_roles_unique on public.member_roles (member_id, role_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid));
create index member_roles_org_member_idx on public.member_roles (organization_id, member_id);

create table public.invitations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  email           text not null check (email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role_id         uuid not null,
  branch_id       uuid,
  token_hash      text not null unique,
  status          text not null default 'pending' check (status in ('pending','accepted','revoked','expired')),
  invited_by      uuid not null references auth.users (id),
  accepted_by     uuid references auth.users (id),
  expires_at      timestamptz not null default now() + interval '7 days',
  created_at      timestamptz not null default now(),
  foreign key (organization_id, role_id)   references public.roles (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id)
);
create unique index invitations_pending_unique on public.invitations (organization_id, lower(email)) where status = 'pending';

-- Activated modules per organisation.
create table public.organization_modules (
  organization_id uuid not null references public.organizations (id) on delete restrict,
  module_code     text not null check (module_code in (
    'accounting','sales','purchases','inventory','pos','expenses','banking','treasury','hr','payroll',
    'assets','projects','budgets','manufacturing','taxes','documents','ai','restaurant','pharmacy',
    'healthcare','distribution','construction','education','transportation','nonprofit')),
  is_enabled      boolean not null default true,
  updated_by      uuid references auth.users (id),
  updated_at      timestamptz not null default now(),
  primary key (organization_id, module_code)
);

-- Concurrency-safe document numbering (one row per org/doc type/year).
create table public.document_sequences (
  organization_id uuid not null references public.organizations (id) on delete restrict,
  doc_type        text not null check (doc_type ~ '^[a-z_]{2,40}$'),
  scope_year      integer not null,
  next_value      bigint not null default 1 check (next_value > 0),
  primary key (organization_id, doc_type, scope_year)
);

-- Request idempotency for financial RPCs.
create table public.idempotency_keys (
  organization_id uuid not null references public.organizations (id) on delete restrict,
  idempotency_key text not null check (char_length(idempotency_key) between 8 and 100),
  operation       text not null,
  request_hash    text not null,
  response        jsonb,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  primary key (organization_id, idempotency_key)
);

-- =============================================================================
-- Authorisation helpers (SECURITY DEFINER: they read membership tables
-- without recursing into those tables' own RLS policies).
-- =============================================================================
create or replace function private.is_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id
     where m.organization_id = p_org
       and m.user_id = auth.uid()
       and m.status = 'active'
       and o.status <> 'archived');
$$;

create or replace function private.is_owner(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
     where m.organization_id = p_org and m.user_id = auth.uid()
       and m.status = 'active' and m.is_owner);
$$;

-- Owners implicitly hold every permission. Other members hold the union of
-- permissions of their roles (branch-scoped roles included).
create or replace function private.has_permission(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.is_owner(p_org) or exists (
    select 1
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id and o.status = 'active'
      join public.member_roles mr on mr.member_id = m.id
      join public.role_permissions rp on rp.role_id = mr.role_id
     where m.organization_id = p_org
       and m.user_id = auth.uid()
       and m.status = 'active'
       and rp.permission_code = p_permission);
$$;

-- Branch access: owners and members holding at least one org-wide role
-- (branch_id is null) may access every branch.
create or replace function private.has_branch_access(p_org uuid, p_branch uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_branch is null or private.is_owner(p_org) or exists (
    select 1
      from public.organization_members m
      join public.member_roles mr on mr.member_id = m.id
     where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
       and (mr.branch_id is null or mr.branch_id = p_branch));
$$;

create or replace function private.require_permission(p_org uuid, p_permission text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  if not private.is_member(p_org) then
    perform private.raise_app_error('not_a_member');
  end if;
  if not private.has_permission(p_org, p_permission) then
    perform private.raise_app_error('permission_denied', p_permission);
  end if;
end;
$$;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;

-- Gapless, concurrency-safe numbering: the UPDATE takes a row lock that is
-- held until the surrounding transaction commits or rolls back.
create or replace function private.next_document_number(p_org uuid, p_doc_type text, p_year integer)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_value bigint;
begin
  insert into public.document_sequences (organization_id, doc_type, scope_year, next_value)
  values (p_org, p_doc_type, p_year, 1)
  on conflict (organization_id, doc_type, scope_year) do nothing;

  update public.document_sequences
     set next_value = next_value + 1
   where organization_id = p_org and doc_type = p_doc_type and scope_year = p_year
  returning next_value - 1 into v_value;
  return v_value;
end;
$$;

-- =============================================================================
-- Row Level Security
-- =============================================================================
alter table public.profiles             enable row level security;
alter table public.platform_admins      enable row level security;
alter table public.organizations        enable row level security;
alter table public.organization_settings enable row level security;
alter table public.organization_members enable row level security;
alter table public.branches             enable row level security;
alter table public.departments          enable row level security;
alter table public.roles                enable row level security;
alter table public.role_permissions     enable row level security;
alter table public.member_roles         enable row level security;
alter table public.invitations          enable row level security;
alter table public.organization_modules enable row level security;
alter table public.document_sequences   enable row level security;
alter table public.idempotency_keys     enable row level security;

revoke all on public.profiles, public.platform_admins, public.organizations, public.organization_settings,
              public.organization_members, public.branches, public.departments, public.roles,
              public.role_permissions, public.member_roles, public.invitations, public.organization_modules,
              public.document_sequences, public.idempotency_keys
  from anon;

-- Profiles: a user sees their own profile and the profiles of people sharing
-- an organisation with them (needed to display member names).
create policy profiles_select on public.profiles for select to authenticated
  using (id = (select auth.uid()) or exists (
    select 1 from public.organization_members a
      join public.organization_members b on b.organization_id = a.organization_id
     where a.user_id = (select auth.uid()) and a.status = 'active' and b.user_id = profiles.id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));
revoke insert, delete on public.profiles from authenticated;

create policy platform_admins_self on public.platform_admins for select to authenticated
  using (user_id = (select auth.uid()));
revoke insert, update, delete on public.platform_admins from authenticated;

-- Organisations: created only through create_organization(); members read,
-- settings managers update a restricted column set.
create policy organizations_select on public.organizations for select to authenticated
  using (private.is_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (private.has_permission(id, 'org.settings.manage'))
  with check (private.has_permission(id, 'org.settings.manage'));
revoke insert, delete on public.organizations from authenticated;
revoke update on public.organizations from authenticated;
grant update (name, legal_name, industry, city, address, phone, email, tax_id, registration_number,
              logo_path, default_language)
  on public.organizations to authenticated;

create policy organization_settings_select on public.organization_settings for select to authenticated
  using (private.is_member(organization_id));
create policy organization_settings_update on public.organization_settings for update to authenticated
  using (private.has_permission(organization_id, 'org.settings.manage'))
  with check (private.has_permission(organization_id, 'org.settings.manage'));
revoke insert, delete, update on public.organization_settings from authenticated;
grant update (require_journal_approval, allow_self_approval, journal_number_prefix, invoice_number_prefix, extra)
  on public.organization_settings to authenticated;

create policy organization_members_select on public.organization_members for select to authenticated
  using (private.is_member(organization_id));
-- Membership changes go through RPCs (invite/accept/update/remove).
revoke insert, update, delete on public.organization_members from authenticated;

create policy branches_select on public.branches for select to authenticated
  using (private.is_member(organization_id));
create policy branches_insert on public.branches for insert to authenticated
  with check (private.has_permission(organization_id, 'org.branches.manage'));
create policy branches_update on public.branches for update to authenticated
  using (private.has_permission(organization_id, 'org.branches.manage'))
  with check (private.has_permission(organization_id, 'org.branches.manage'));
revoke delete on public.branches from authenticated;

create policy departments_select on public.departments for select to authenticated
  using (private.is_member(organization_id));
create policy departments_insert on public.departments for insert to authenticated
  with check (private.has_permission(organization_id, 'org.branches.manage'));
create policy departments_update on public.departments for update to authenticated
  using (private.has_permission(organization_id, 'org.branches.manage'))
  with check (private.has_permission(organization_id, 'org.branches.manage'));
revoke delete on public.departments from authenticated;

create policy roles_select on public.roles for select to authenticated
  using (private.is_member(organization_id));
revoke insert, update, delete on public.roles from authenticated;

create policy role_permissions_select on public.role_permissions for select to authenticated
  using (private.is_member(organization_id));
revoke insert, update, delete on public.role_permissions from authenticated;

create policy member_roles_select on public.member_roles for select to authenticated
  using (private.is_member(organization_id));
revoke insert, update, delete on public.member_roles from authenticated;

create policy invitations_select on public.invitations for select to authenticated
  using (private.has_permission(organization_id, 'org.members.manage'));
-- token_hash is never readable by clients: column allow-list instead of table grant.
revoke all on public.invitations from authenticated;
grant select (id, organization_id, email, role_id, branch_id, status, invited_by, accepted_by, expires_at, created_at)
  on public.invitations to authenticated;

create policy organization_modules_select on public.organization_modules for select to authenticated
  using (private.is_member(organization_id));
revoke insert, update, delete on public.organization_modules from authenticated;

-- Internal tables: no direct client access at all.
revoke all on public.document_sequences, public.idempotency_keys from authenticated;

create policy audit_logs_select on public.audit_logs for select to authenticated
  using (organization_id is not null and private.has_permission(organization_id, 'audit.view'));
grant select on public.audit_logs to authenticated;

-- Audit triggers on administrative tables.
create trigger organizations_audit        after insert or update on public.organizations        for each row execute function private.audit_row_change();
create trigger organization_settings_audit after update on public.organization_settings         for each row execute function private.audit_row_change();
create trigger organization_members_audit after insert or update or delete on public.organization_members for each row execute function private.audit_row_change();
create trigger branches_audit             after insert or update on public.branches             for each row execute function private.audit_row_change();
create trigger roles_audit                after insert or update or delete on public.roles      for each row execute function private.audit_row_change();
create trigger role_permissions_audit     after insert or delete on public.role_permissions     for each row execute function private.audit_row_change();
create trigger member_roles_audit         after insert or delete on public.member_roles         for each row execute function private.audit_row_change();
create trigger organization_modules_audit after insert or update on public.organization_modules for each row execute function private.audit_row_change();

-- Execute rights on helpers that RLS policies call as the invoking role.
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_owner(uuid),
                          private.has_permission(uuid, text), private.has_branch_access(uuid, uuid),
                          private.is_platform_admin(), private.raise_app_error(text, text),
                          private.require_permission(uuid, text)
  to authenticated;
