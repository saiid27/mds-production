-- =============================================================================
-- MDS ERP Production — Migration 1.3: subscriptions, free trials, manual
-- payment verification, merchant management, support, platform reports.
--
-- Platform subscription revenue lives ONLY in these platform tables. It is
-- never written to any merchant ledger (journal_entries / journal_lines).
--
-- Access enforcement: private.has_permission() now also requires the
-- organisation to have an active trial or paid period. Without one, members
-- keep read-only access (*.view, reports.export) for data export/recovery and
-- the subscription permission; suspended organisations keep read-only access.
-- Every RLS policy, RPC and storage policy that calls has_permission() /
-- require_permission() is therefore subscription-aware. No data is deleted.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Catalogue: plans and payment methods
-- -----------------------------------------------------------------------------
create table public.subscription_plans (
  id                uuid primary key default gen_random_uuid(),
  code              text not null unique check (code ~ '^[a-z0-9_-]{2,40}$'),
  name              text not null check (char_length(btrim(name)) between 2 and 100),
  name_translations jsonb not null default '{}'::jsonb check (jsonb_typeof(name_translations) = 'object'),
  description       text check (description is null or char_length(description) <= 1000),
  billing_period    text not null check (billing_period in ('trial','monthly','quarterly','annual','custom')),
  duration_months   smallint check (duration_months between 1 and 60),
  duration_days     smallint check (duration_days between 1 and 3660),
  price             numeric(18,2) not null check (price >= 0),
  currency          char(3) not null references public.currencies (code),
  is_trial          boolean not null default false,
  is_active         boolean not null default true,
  max_users         integer check (max_users is null or max_users > 0),
  features          jsonb not null default '[]'::jsonb check (jsonb_typeof(features) = 'array'),
  sort_order        integer not null default 0,
  created_by        uuid references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint subscription_plans_one_duration check ((duration_months is null) <> (duration_days is null)),
  constraint subscription_plans_trial_free check (is_trial = (billing_period = 'trial') and (not is_trial or price = 0)),
  constraint subscription_plans_paid_price check (is_trial or price > 0),
  constraint subscription_plans_period_months check (
       (billing_period = 'monthly'   and duration_months = 1)
    or (billing_period = 'quarterly' and duration_months = 3)
    or (billing_period = 'annual'    and duration_months = 12)
    or billing_period in ('trial','custom'))
);
create unique index subscription_plans_one_active_trial on public.subscription_plans (is_trial) where is_trial and is_active;
create trigger subscription_plans_updated_at before update on public.subscription_plans
  for each row execute function private.set_updated_at();

-- The one-month free trial is a business rule; paid plans and prices are
-- configured by the Super Administrator (none are invented here).
insert into public.subscription_plans (code, name, name_translations, billing_period, duration_months, price, currency, is_trial, sort_order)
values ('free_trial', 'Free trial', '{"en":"Free trial","fr":"Essai gratuit","ar":"تجربة مجانية"}', 'trial', 1, 0, 'MRU', true, 0);

create table public.payment_methods (
  id                        uuid primary key default gen_random_uuid(),
  code                      text not null unique check (code ~ '^[a-z0-9_-]{2,40}$'),
  name                      text not null check (char_length(btrim(name)) between 2 and 100),
  kind                      text not null check (kind in ('mobile_money','bank_transfer','cash','other')),
  recipient_name            text check (recipient_name is null or char_length(recipient_name) <= 150),
  recipient_phone           text check (recipient_phone is null or recipient_phone ~ '^\+[1-9][0-9]{6,14}$'),
  recipient_account         text check (recipient_account is null or char_length(recipient_account) <= 100),
  instructions              text check (instructions is null or char_length(instructions) <= 2000),
  instructions_translations jsonb not null default '{}'::jsonb check (jsonb_typeof(instructions_translations) = 'object'),
  logo_path                 text check (logo_path is null or logo_path like 'payment-methods/%'),
  qr_path                   text check (qr_path is null or qr_path like 'payment-methods/%'),
  is_active                 boolean not null default false,
  sort_order                integer not null default 0,
  updated_by                uuid references auth.users (id),
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now()
);
create trigger payment_methods_updated_at before update on public.payment_methods
  for each row execute function private.set_updated_at();

-- Initial methods are INACTIVE and carry no recipient details: the Super
-- Administrator enters the real recipient information before activating them.
insert into public.payment_methods (code, name, kind, sort_order) values
  ('bankily',       'Bankily',       'mobile_money',  10),
  ('masrivi',       'Masrivi',       'mobile_money',  20),
  ('sedad',         'Sedad',         'mobile_money',  30),
  ('bank_transfer', 'Bank transfer', 'bank_transfer', 40),
  ('cash',          'Cash payment',  'cash',          50);

-- -----------------------------------------------------------------------------
-- Subscription state per organisation + immutable history
-- -----------------------------------------------------------------------------
create table public.organization_subscriptions (
  organization_id      uuid primary key references public.organizations (id) on delete restrict,
  plan_id              uuid references public.subscription_plans (id),
  current_period_start timestamptz,
  current_period_end   timestamptz,
  updated_at           timestamptz not null default now(),
  check (current_period_end is null or current_period_start is null or current_period_end > current_period_start)
);
create trigger organization_subscriptions_updated_at before update on public.organization_subscriptions
  for each row execute function private.set_updated_at();

create table public.subscription_periods (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete restrict,
  plan_id            uuid references public.subscription_plans (id),
  kind               text not null check (kind in ('trial','payment','extension')),
  starts_at          timestamptz not null,
  ends_at            timestamptz not null check (ends_at > starts_at),
  payment_request_id uuid unique,        -- one activation per approved payment
  reason             text,
  created_by         uuid references auth.users (id),
  created_at         timestamptz not null default now()
);
create index subscription_periods_org_idx on public.subscription_periods (organization_id, starts_at);

-- One free trial per organisation AND per verified phone number, ever.
create table public.free_trials (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null unique references public.organizations (id) on delete restrict,
  merchant_user_id uuid not null references auth.users (id),
  phone            text not null unique check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  plan_id          uuid not null references public.subscription_plans (id),
  starts_at        timestamptz not null,
  ends_at          timestamptz not null check (ends_at > starts_at),
  created_at       timestamptz not null default now()
);

create table public.account_suspensions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  action          text not null check (action in ('suspend','restore')),
  reason          text not null check (char_length(btrim(reason)) between 3 and 1000),
  actor_id        uuid not null references auth.users (id),
  created_at      timestamptz not null default now()
);

create table public.merchant_admin_notes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  author_id       uuid not null references auth.users (id),
  body            text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at      timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- Payment requests, receipts
-- -----------------------------------------------------------------------------
create table public.payment_requests (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references public.organizations (id) on delete restrict,
  submitted_by          uuid not null references auth.users (id),
  plan_id               uuid not null references public.subscription_plans (id),
  payment_method_id     uuid not null references public.payment_methods (id),
  amount                numeric(18,2) not null check (amount > 0),
  currency              char(3) not null references public.currencies (code),
  plan_price            numeric(18,2) not null,   -- snapshot: price asked when the request was created
  plan_currency         char(3) not null,
  transaction_reference text not null check (char_length(btrim(transaction_reference)) between 3 and 100),
  payment_date          date not null,
  sender_phone          text check (sender_phone is null or sender_phone ~ '^\+[1-9][0-9]{6,14}$'),
  notes                 text check (notes is null or char_length(notes) <= 1000),
  status                text not null default 'draft'
                        check (status in ('draft','pending','under_review','approved','rejected','cancelled')),
  evidence_path         text,
  evidence_mime         text,
  evidence_size         integer,
  previous_request_id   uuid references public.payment_requests (id),
  submitted_at          timestamptz,
  review_started_by     uuid references auth.users (id),
  review_started_at     timestamptz,
  decided_by            uuid references auth.users (id),
  decided_at            timestamptz,
  rejection_reason      text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  check (status = 'draft' or status = 'cancelled' or evidence_path is not null),
  check (status <> 'rejected' or rejection_reason is not null),
  check (status not in ('approved','rejected') or (decided_by is not null and decided_at is not null))
);
create index payment_requests_org_idx on public.payment_requests (organization_id, created_at desc);
create index payment_requests_status_idx on public.payment_requests (status, submitted_at);
-- The same transaction cannot be claimed twice.
create unique index payment_requests_reference_unique on public.payment_requests (payment_method_id, lower(btrim(transaction_reference)))
  where status in ('pending','under_review','approved');
create trigger payment_requests_updated_at before update on public.payment_requests
  for each row execute function private.set_updated_at();

-- Decided requests are kept unchanged for auditing.
create or replace function private.payment_requests_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    perform private.raise_app_error('immutable_record', 'payment_requests');
  end if;
  if old.status in ('approved','rejected','cancelled') then
    perform private.raise_app_error('payment_already_processed');
  end if;
  return new;
end;
$$;
create trigger payment_requests_guard before update or delete on public.payment_requests
  for each row execute function private.payment_requests_guard();

create table public.platform_sequences (
  doc_type   text not null check (doc_type ~ '^[a-z_]{2,40}$'),
  scope_year integer not null,
  next_value bigint not null default 1 check (next_value > 0),
  primary key (doc_type, scope_year)
);

create table public.subscription_receipts (
  id                 uuid primary key default gen_random_uuid(),
  receipt_number     text not null unique,
  organization_id    uuid not null references public.organizations (id) on delete restrict,
  payment_request_id uuid not null unique references public.payment_requests (id),
  plan_id            uuid not null references public.subscription_plans (id),
  plan_name          text not null,
  payment_method     text not null,
  amount             numeric(18,2) not null,
  currency           char(3) not null,
  period_start       timestamptz not null,
  period_end         timestamptz not null,
  issued_by          uuid not null references auth.users (id),
  issued_at          timestamptz not null default now()
);

create table public.merchant_notifications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  kind            text not null check (kind in ('payment_approved','payment_rejected','subscription_extended',
                                                'account_suspended','account_restored','support_reply','plan_changed')),
  payload         jsonb not null default '{}'::jsonb,
  read_at         timestamptz,
  created_at      timestamptz not null default now()
);
create index merchant_notifications_org_idx on public.merchant_notifications (organization_id, created_at desc);

-- -----------------------------------------------------------------------------
-- Support tickets
-- -----------------------------------------------------------------------------
create table public.support_tickets (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete restrict,
  opened_by       uuid not null references auth.users (id),
  subject         text not null check (char_length(btrim(subject)) between 3 and 200),
  category        text not null default 'other' check (category in ('account','billing','technical','other')),
  status          text not null default 'open' check (status in ('open','answered','closed')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  last_message_at timestamptz not null default now()
);
create index support_tickets_status_idx on public.support_tickets (status, last_message_at desc);
create trigger support_tickets_updated_at before update on public.support_tickets
  for each row execute function private.set_updated_at();

create table public.support_messages (
  id              uuid primary key default gen_random_uuid(),
  ticket_id       uuid not null references public.support_tickets (id) on delete restrict,
  organization_id uuid not null references public.organizations (id) on delete restrict,
  author_id       uuid not null references auth.users (id),
  is_staff        boolean not null default false,
  body            text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at      timestamptz not null default now()
);
create index support_messages_ticket_idx on public.support_messages (ticket_id, created_at);

-- Append-only history tables.
create trigger subscription_periods_immutable  before update or delete on public.subscription_periods  for each row execute function private.forbid_mutation();
create trigger free_trials_immutable           before update or delete on public.free_trials           for each row execute function private.forbid_mutation();
create trigger account_suspensions_immutable   before update or delete on public.account_suspensions  for each row execute function private.forbid_mutation();
create trigger merchant_admin_notes_immutable  before update or delete on public.merchant_admin_notes for each row execute function private.forbid_mutation();
create trigger subscription_receipts_immutable before update or delete on public.subscription_receipts for each row execute function private.forbid_mutation();
create trigger support_messages_immutable      before update or delete on public.support_messages     for each row execute function private.forbid_mutation();

create trigger payment_requests_tenant_immutable           before update on public.payment_requests           for each row execute function private.forbid_tenant_change();
create trigger organization_subscriptions_tenant_immutable before update on public.organization_subscriptions for each row execute function private.forbid_tenant_change();
create trigger support_tickets_tenant_immutable            before update on public.support_tickets            for each row execute function private.forbid_tenant_change();
create trigger merchant_notifications_tenant_immutable     before update on public.merchant_notifications     for each row execute function private.forbid_tenant_change();

-- =============================================================================
-- Access state and subscription-aware authorisation
-- =============================================================================
-- 'trial' | 'active' | 'expired' | 'none' | 'suspended' | 'archived'
create or replace function private.subscription_state(p_org uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when o.status = 'archived'  then 'archived'
    when o.status = 'suspended' then 'suspended'
    when s.current_period_end > now() then case when p.is_trial then 'trial' else 'active' end
    when s.current_period_end is not null then 'expired'
    else 'none'
  end
    from public.organizations o
    left join public.organization_subscriptions s on s.organization_id = o.id
    left join public.subscription_plans p on p.id = s.plan_id
   where o.id = p_org;
$$;

-- What an organisation may do in its current access state.
create or replace function private.subscription_allows(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case private.subscription_state(p_org)
    when 'active' then true
    when 'trial'  then true
    when 'archived' then false
    when 'suspended' then p_permission like '%.view' or p_permission = 'reports.export'
    else p_permission like '%.view' or p_permission in ('reports.export', 'subscriptions.manage')
  end;
$$;

-- Role-based permission WITHOUT the subscription gate (billing, support).
create or replace function private.has_role_permission(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
      join public.organizations o on o.id = m.organization_id and o.status <> 'archived'
     where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
       and (m.is_owner or exists (
             select 1 from public.member_roles mr
               join public.role_permissions rp on rp.role_id = mr.role_id
              where mr.member_id = m.id and rp.permission_code = p_permission)));
$$;

-- Effective permission = role permission AND subscription allows it.
create or replace function private.has_permission(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_role_permission(p_org, p_permission) and private.subscription_allows(p_org, p_permission);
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
  if not private.has_role_permission(p_org, p_permission) then
    perform private.raise_app_error('permission_denied', p_permission);
  end if;
  if not private.subscription_allows(p_org, p_permission) then
    if private.subscription_state(p_org) = 'suspended' then
      perform private.raise_app_error('account_suspended');
    end if;
    perform private.raise_app_error('subscription_inactive');
  end if;
end;
$$;

-- Billing/support actions: role permission only (reachable while restricted).
create or replace function private.require_billing_access(p_org uuid)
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
  if not private.has_role_permission(p_org, 'subscriptions.manage') then
    perform private.raise_app_error('permission_denied', 'subscriptions.manage');
  end if;
end;
$$;

-- Effective permissions now reflect the subscription state.
create or replace function public.my_permissions(p_org uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not private.is_member(p_org) then '{}'::text[]
    else array(
      select p.code from public.permissions p
       where private.has_permission(p_org, p.code)
       order by p.code)
  end;
$$;

create or replace function private.platform_next_number(p_doc_type text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year  integer := extract(year from now())::integer;
  v_value bigint;
begin
  insert into public.platform_sequences (doc_type, scope_year) values (p_doc_type, v_year) on conflict do nothing;
  update public.platform_sequences set next_value = next_value + 1
   where doc_type = p_doc_type and scope_year = v_year
  returning next_value - 1 into v_value;
  return 'RCP-' || v_year || '-' || lpad(v_value::text, 6, '0');
end;
$$;

create or replace function private.plan_interval(p public.subscription_plans)
returns interval
language sql
immutable
set search_path = ''
as $$
  select make_interval(months => coalesce(p.duration_months, 0), days => coalesce(p.duration_days, 0));
$$;

create or replace function private.notify_merchant(p_org uuid, p_kind text, p_payload jsonb default '{}'::jsonb)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.merchant_notifications (organization_id, kind, payload) values (p_org, p_kind, coalesce(p_payload, '{}'::jsonb));
$$;

-- =============================================================================
-- RLS
-- =============================================================================
alter table public.subscription_plans          enable row level security;
alter table public.payment_methods             enable row level security;
alter table public.organization_subscriptions  enable row level security;
alter table public.subscription_periods        enable row level security;
alter table public.free_trials                 enable row level security;
alter table public.account_suspensions         enable row level security;
alter table public.merchant_admin_notes        enable row level security;
alter table public.payment_requests            enable row level security;
alter table public.platform_sequences          enable row level security;
alter table public.subscription_receipts       enable row level security;
alter table public.merchant_notifications      enable row level security;
alter table public.support_tickets             enable row level security;
alter table public.support_messages            enable row level security;

revoke all on public.subscription_plans, public.payment_methods, public.organization_subscriptions,
              public.subscription_periods, public.free_trials, public.account_suspensions, public.merchant_admin_notes,
              public.payment_requests, public.platform_sequences, public.subscription_receipts,
              public.merchant_notifications, public.support_tickets, public.support_messages
  from anon, authenticated;

-- Read-only access for clients; every write goes through the RPCs below.
grant select on public.subscription_plans, public.payment_methods, public.organization_subscriptions,
                public.subscription_periods, public.free_trials, public.payment_requests,
                public.subscription_receipts, public.merchant_notifications, public.support_tickets,
                public.support_messages
  to authenticated;

create policy subscription_plans_read on public.subscription_plans for select to authenticated
  using (is_active or private.has_platform_permission('platform.plans.manage'));
create policy payment_methods_read on public.payment_methods for select to authenticated
  using (is_active or private.has_platform_permission('platform.payment_methods.manage'));
create policy organization_subscriptions_read on public.organization_subscriptions for select to authenticated
  using (private.is_member(organization_id));
create policy subscription_periods_read on public.subscription_periods for select to authenticated
  using (private.has_role_permission(organization_id, 'subscriptions.manage'));
create policy free_trials_read on public.free_trials for select to authenticated
  using (private.is_member(organization_id));
create policy payment_requests_read on public.payment_requests for select to authenticated
  using (private.has_role_permission(organization_id, 'subscriptions.manage')
         or private.has_platform_permission('platform.payments.view'));
create policy subscription_receipts_read on public.subscription_receipts for select to authenticated
  using (private.has_role_permission(organization_id, 'subscriptions.manage')
         or private.has_platform_permission('platform.payments.view'));
create policy merchant_notifications_read on public.merchant_notifications for select to authenticated
  using (private.has_role_permission(organization_id, 'subscriptions.manage'));
create policy support_tickets_read on public.support_tickets for select to authenticated
  using (private.is_member(organization_id)
         and (opened_by = (select auth.uid()) or private.has_role_permission(organization_id, 'subscriptions.manage')));
create policy support_messages_read on public.support_messages for select to authenticated
  using (exists (select 1 from public.support_tickets t
                  where t.id = ticket_id and private.is_member(t.organization_id)
                    and (t.opened_by = (select auth.uid()) or private.has_role_permission(t.organization_id, 'subscriptions.manage'))));

-- =============================================================================
-- Merchant RPCs
-- =============================================================================
create or replace function public.get_billing_overview(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sub   public.organization_subscriptions;
  v_plan  public.subscription_plans;
  v_trial public.free_trials;
  v_state text;
  v_phone text := private.current_verified_phone();
  v_trial_enabled boolean := coalesce((select (value)::text::boolean from public.platform_settings where key = 'trial_enabled'), false);
begin
  if not private.is_member(p_org) then
    perform private.raise_app_error('not_a_member');
  end if;
  v_state := private.subscription_state(p_org);
  select * into v_sub from public.organization_subscriptions where organization_id = p_org;
  select * into v_plan from public.subscription_plans where id = v_sub.plan_id;
  select * into v_trial from public.free_trials where organization_id = p_org;
  return jsonb_build_object(
    'state', v_state,
    'plan', case when v_plan.id is null then null
                 else jsonb_build_object('id', v_plan.id, 'code', v_plan.code, 'name', v_plan.name,
                                         'name_translations', v_plan.name_translations, 'is_trial', v_plan.is_trial) end,
    'period_start', v_sub.current_period_start,
    'period_end', v_sub.current_period_end,
    'trial', case when v_trial.id is null then null
                  else jsonb_build_object('starts_at', v_trial.starts_at, 'ends_at', v_trial.ends_at) end,
    'is_owner', private.is_owner(p_org),
    'can_manage', private.has_role_permission(p_org, 'subscriptions.manage'),
    'phone_verified', v_phone is not null,
    'trial_eligible',
       v_trial_enabled
       and v_trial.id is null
       and v_state not in ('suspended','archived')
       and not exists (select 1 from public.subscription_periods where organization_id = p_org)
       and exists (select 1 from public.subscription_plans where is_trial and is_active)
       and (v_phone is null or not exists (select 1 from public.free_trials where phone = v_phone)),
    'open_requests', (select count(*) from public.payment_requests
                       where organization_id = p_org and status in ('pending','under_review')),
    'unread_notifications', case when private.has_role_permission(p_org, 'subscriptions.manage')
                                 then (select count(*) from public.merchant_notifications where organization_id = p_org and read_at is null)
                                 else 0 end,
    'support', public.get_platform_public_info());
end;
$$;

create or replace function public.start_free_trial(p_org uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan  public.subscription_plans;
  v_phone text;
  v_start timestamptz := now();
  v_end   timestamptz;
  v_state text;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  if not private.is_owner(p_org) then
    perform private.raise_app_error('owner_required');
  end if;
  v_state := private.subscription_state(p_org);
  if v_state = 'suspended' then
    perform private.raise_app_error('account_suspended');
  end if;
  if not coalesce((select (value)::text::boolean from public.platform_settings where key = 'trial_enabled'), false) then
    perform private.raise_app_error('trial_unavailable');
  end if;
  select * into v_plan from public.subscription_plans where is_trial and is_active;
  if v_plan.id is null then
    perform private.raise_app_error('trial_unavailable');
  end if;
  v_phone := private.current_verified_phone();
  if v_phone is null then
    perform private.raise_app_error('phone_verification_required');
  end if;

  -- Serialise concurrent attempts for this organisation.
  insert into public.organization_subscriptions (organization_id) values (p_org) on conflict do nothing;
  perform 1 from public.organization_subscriptions where organization_id = p_org for update;

  if exists (select 1 from public.free_trials where organization_id = p_org or phone = v_phone) then
    perform private.raise_app_error('trial_already_used');
  end if;
  if exists (select 1 from public.subscription_periods where organization_id = p_org) then
    perform private.raise_app_error('trial_not_eligible');
  end if;

  v_end := v_start + private.plan_interval(v_plan);
  begin
    insert into public.free_trials (organization_id, merchant_user_id, phone, plan_id, starts_at, ends_at)
    values (p_org, auth.uid(), v_phone, v_plan.id, v_start, v_end);
  exception when unique_violation then
    perform private.raise_app_error('trial_already_used');
  end;
  insert into public.subscription_periods (organization_id, plan_id, kind, starts_at, ends_at, created_by)
  values (p_org, v_plan.id, 'trial', v_start, v_end, auth.uid());
  update public.organization_subscriptions
     set plan_id = v_plan.id, current_period_start = v_start, current_period_end = v_end
   where organization_id = p_org;

  perform private.write_audit(p_org, 'subscription.trial_started', 'free_trials', p_org::text, null,
                              jsonb_build_object('starts_at', v_start, 'ends_at', v_end));
  perform private.platform_audit('subscription', 'trial.start', 'organization', p_org::text, p_org,
                                 jsonb_build_object('ends_at', v_end));
  return jsonb_build_object('starts_at', v_start, 'ends_at', v_end);
end;
$$;

create or replace function public.create_payment_request(
  p_org uuid, p_plan uuid, p_method uuid, p_amount numeric, p_currency text, p_reference text,
  p_payment_date date, p_sender_phone text default null, p_notes text default null, p_previous uuid default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_plan   public.subscription_plans;
  v_method public.payment_methods;
  v_phone  text := private.e164(p_sender_phone);
  v_ref    text := btrim(coalesce(p_reference, ''));
  v_id     uuid;
begin
  perform private.require_billing_access(p_org);
  if private.subscription_state(p_org) = 'archived' then
    perform private.raise_app_error('not_a_member');
  end if;
  select * into v_plan from public.subscription_plans where id = p_plan and is_active and not is_trial;
  if v_plan.id is null then
    perform private.raise_app_error('plan_not_available');
  end if;
  select * into v_method from public.payment_methods where id = p_method and is_active;
  if v_method.id is null then
    perform private.raise_app_error('payment_method_not_available');
  end if;
  if upper(coalesce(p_currency, '')) <> v_plan.currency then
    perform private.raise_app_error('payment_currency_mismatch', v_plan.currency);
  end if;
  if p_amount is null or round(p_amount, 2) <> p_amount or p_amount <> v_plan.price then
    perform private.raise_app_error('payment_amount_mismatch', v_plan.price::text);
  end if;
  if char_length(v_ref) < 3 or char_length(v_ref) > 100 then
    perform private.raise_app_error('transaction_reference_required');
  end if;
  if p_payment_date is null or p_payment_date > current_date + 1 or p_payment_date < current_date - 90 then
    perform private.raise_app_error('payment_date_invalid');
  end if;
  if v_method.kind = 'mobile_money' and v_phone is null then
    perform private.raise_app_error('sender_phone_required');
  end if;
  if v_phone is not null and v_phone !~ '^\+[1-9][0-9]{6,14}$' then
    perform private.raise_app_error('invalid_phone');
  end if;
  if exists (select 1 from public.payment_requests where payment_method_id = p_method
               and lower(btrim(transaction_reference)) = lower(v_ref)
               and status in ('pending','under_review','approved')) then
    perform private.raise_app_error('duplicate_transaction_reference');
  end if;
  if (select count(*) from public.payment_requests where organization_id = p_org
        and status in ('draft','pending','under_review')) >= 5 then
    perform private.raise_app_error('too_many_pending_requests');
  end if;
  if p_previous is not null and not exists (select 1 from public.payment_requests
                                             where id = p_previous and organization_id = p_org and status = 'rejected') then
    perform private.raise_app_error('payment_request_not_found');
  end if;

  insert into public.payment_requests (organization_id, submitted_by, plan_id, payment_method_id, amount, currency,
                                       plan_price, plan_currency, transaction_reference, payment_date, sender_phone,
                                       notes, previous_request_id)
  values (p_org, auth.uid(), v_plan.id, v_method.id, p_amount, v_plan.currency, v_plan.price, v_plan.currency, v_ref,
          p_payment_date, v_phone, nullif(btrim(p_notes), ''), p_previous)
  returning id into v_id;
  return v_id;
end;
$$;

-- Evidence is uploaded to storage (payment-evidence/<org>/<request>/<file>)
-- BEFORE submission; the database validates the reference and the object.
create or replace function public.submit_payment_request(p_id uuid, p_evidence_path text, p_mime text, p_size integer)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req    public.payment_requests;
  v_exists boolean;
begin
  select * into v_req from public.payment_requests where id = p_id for update;
  if v_req.id is null then
    perform private.raise_app_error('payment_request_not_found');
  end if;
  perform private.require_billing_access(v_req.organization_id);
  if v_req.status <> 'draft' then
    perform private.raise_app_error('payment_already_processed');
  end if;
  if p_evidence_path is null
     or p_evidence_path not like v_req.organization_id::text || '/' || v_req.id::text || '/%'
     or p_evidence_path ~ '(\.\.|//|\\)'
     or coalesce(p_mime, '') not in ('image/jpeg','image/png','image/webp','application/pdf')
     or p_size is null or p_size < 1 or p_size > 5242880 then
    perform private.raise_app_error('invalid_evidence_file');
  end if;
  if to_regclass('storage.objects') is not null then
    execute 'select exists (select 1 from storage.objects where bucket_id = $1 and name = $2)'
      into v_exists using 'payment-evidence', p_evidence_path;
    if not v_exists then
      perform private.raise_app_error('evidence_missing');
    end if;
  end if;
  update public.payment_requests
     set status = 'pending', evidence_path = p_evidence_path, evidence_mime = p_mime, evidence_size = p_size,
         submitted_at = now()
   where id = p_id;
  perform private.write_audit(v_req.organization_id, 'subscription.payment_submitted', 'payment_requests', p_id::text, null,
                              jsonb_build_object('amount', v_req.amount, 'currency', v_req.currency, 'reference', v_req.transaction_reference));
  perform private.platform_audit('payment', 'payment.submit', 'payment_request', p_id::text, v_req.organization_id,
                                 jsonb_build_object('amount', v_req.amount, 'currency', v_req.currency));
end;
$$;

create or replace function public.cancel_payment_request(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.payment_requests;
begin
  select * into v_req from public.payment_requests where id = p_id for update;
  if v_req.id is null then
    perform private.raise_app_error('payment_request_not_found');
  end if;
  perform private.require_billing_access(v_req.organization_id);
  if v_req.status not in ('draft','pending') then
    perform private.raise_app_error('payment_already_processed');
  end if;
  update public.payment_requests set status = 'cancelled' where id = p_id;
  perform private.write_audit(v_req.organization_id, 'subscription.payment_cancelled', 'payment_requests', p_id::text);
end;
$$;

create or replace function public.mark_notifications_read(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_billing_access(p_org);
  update public.merchant_notifications set read_at = now() where organization_id = p_org and read_at is null;
end;
$$;

-- Support: any active member may open a ticket for their organisation.
create or replace function public.create_support_ticket(p_org uuid, p_subject text, p_category text, p_body text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  if not private.is_member(p_org) then
    perform private.raise_app_error('not_a_member');
  end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then
    perform private.raise_app_error('message_required');
  end if;
  if (select count(*) from public.support_tickets where organization_id = p_org and status <> 'closed') >= 20 then
    perform private.raise_app_error('too_many_open_tickets');
  end if;
  insert into public.support_tickets (organization_id, opened_by, subject, category)
  values (p_org, auth.uid(), btrim(p_subject), coalesce(nullif(p_category, ''), 'other'))
  returning id into v_id;
  insert into public.support_messages (ticket_id, organization_id, author_id, body)
  values (v_id, p_org, auth.uid(), btrim(p_body));
  return v_id;
end;
$$;

create or replace function public.add_support_message(p_ticket uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
begin
  select * into v_t from public.support_tickets where id = p_ticket for update;
  if v_t.id is null or not private.is_member(v_t.organization_id)
     or not (v_t.opened_by = auth.uid() or private.has_role_permission(v_t.organization_id, 'subscriptions.manage')) then
    perform private.raise_app_error('ticket_not_found');
  end if;
  if v_t.status = 'closed' then
    perform private.raise_app_error('ticket_closed');
  end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then
    perform private.raise_app_error('message_required');
  end if;
  insert into public.support_messages (ticket_id, organization_id, author_id, body)
  values (p_ticket, v_t.organization_id, auth.uid(), btrim(p_body));
  update public.support_tickets set status = 'open', last_message_at = now() where id = p_ticket;
end;
$$;

-- =============================================================================
-- Administrator RPCs — payments
-- =============================================================================
create or replace function public.admin_start_payment_review(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.payment_requests;
begin
  perform private.require_platform_permission('platform.payments.review');
  select * into v_req from public.payment_requests where id = p_id for update;
  if v_req.id is null then
    perform private.raise_app_error('payment_request_not_found');
  end if;
  if v_req.status <> 'pending' then
    perform private.raise_app_error('payment_already_processed');
  end if;
  update public.payment_requests set status = 'under_review', review_started_by = auth.uid(), review_started_at = now()
   where id = p_id;
  perform private.platform_audit('payment', 'payment.review_started', 'payment_request', p_id::text, v_req.organization_id);
end;
$$;

-- Atomic approval: validates, extends/renews the subscription, issues the
-- receipt, notifies the merchant and writes both audit trails — or nothing.
create or replace function public.admin_approve_payment(p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req     public.payment_requests;
  v_plan    public.subscription_plans;
  v_sub     public.organization_subscriptions;
  v_method  text;
  v_start   timestamptz;
  v_end     timestamptz;
  v_number  text;
begin
  perform private.require_platform_permission('platform.payments.review');
  select * into v_req from public.payment_requests where id = p_id for update;
  if v_req.id is null then
    perform private.raise_app_error('payment_request_not_found');
  end if;
  if v_req.status not in ('pending','under_review') then
    perform private.raise_app_error('payment_already_processed');
  end if;
  -- An administrator never approves a payment of an organisation they belong to.
  if exists (select 1 from public.organization_members where organization_id = v_req.organization_id and user_id = auth.uid()) then
    perform private.raise_app_error('self_approval_forbidden');
  end if;
  select * into v_plan from public.subscription_plans where id = v_req.plan_id;
  if v_plan.is_trial or v_req.amount <> v_req.plan_price or v_req.currency <> v_req.plan_currency then
    perform private.raise_app_error('payment_amount_mismatch', v_req.plan_price::text);
  end if;

  insert into public.organization_subscriptions (organization_id) values (v_req.organization_id) on conflict do nothing;
  select * into v_sub from public.organization_subscriptions where organization_id = v_req.organization_id for update;

  -- Renewal rule: an active (or trial) period is extended from its end date,
  -- so no remaining day is lost; an expired one restarts at approval time.
  v_start := case when v_sub.current_period_end > now() then v_sub.current_period_end else now() end;
  v_end   := v_start + private.plan_interval(v_plan);

  insert into public.subscription_periods (organization_id, plan_id, kind, starts_at, ends_at, payment_request_id, created_by)
  values (v_req.organization_id, v_plan.id, 'payment', v_start, v_end, v_req.id, auth.uid());

  update public.organization_subscriptions
     set plan_id = v_plan.id,
         current_period_start = case when v_sub.current_period_end > now() then coalesce(v_sub.current_period_start, v_start) else v_start end,
         current_period_end = v_end
   where organization_id = v_req.organization_id;

  select name into v_method from public.payment_methods where id = v_req.payment_method_id;
  v_number := private.platform_next_number('subscription_receipt');
  insert into public.subscription_receipts (receipt_number, organization_id, payment_request_id, plan_id, plan_name, payment_method,
                                            amount, currency, period_start, period_end, issued_by)
  values (v_number, v_req.organization_id, v_req.id, v_plan.id, v_plan.name, v_method, v_req.amount, v_req.currency,
          v_start, v_end, auth.uid());

  update public.payment_requests set status = 'approved', decided_by = auth.uid(), decided_at = now() where id = p_id;

  perform private.notify_merchant(v_req.organization_id, 'payment_approved',
          jsonb_build_object('payment_request_id', p_id, 'receipt_number', v_number, 'period_end', v_end));
  perform private.write_audit(v_req.organization_id, 'subscription.payment_approved', 'payment_requests', p_id::text, null,
          jsonb_build_object('receipt_number', v_number, 'period_start', v_start, 'period_end', v_end));
  perform private.platform_audit('payment', 'payment.approve', 'payment_request', p_id::text, v_req.organization_id,
          jsonb_build_object('amount', v_req.amount, 'currency', v_req.currency, 'receipt_number', v_number,
                             'period_start', v_start, 'period_end', v_end));
  return jsonb_build_object('receipt_number', v_number, 'period_start', v_start, 'period_end', v_end);
end;
$$;

create or replace function public.admin_reject_payment(p_id uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_req public.payment_requests;
begin
  perform private.require_platform_permission('platform.payments.review');
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    perform private.raise_app_error('rejection_reason_required');
  end if;
  select * into v_req from public.payment_requests where id = p_id for update;
  if v_req.id is null then
    perform private.raise_app_error('payment_request_not_found');
  end if;
  if v_req.status not in ('pending','under_review') then
    perform private.raise_app_error('payment_already_processed');
  end if;
  if exists (select 1 from public.organization_members where organization_id = v_req.organization_id and user_id = auth.uid()) then
    perform private.raise_app_error('self_approval_forbidden');
  end if;
  -- The subscription is NOT touched.
  update public.payment_requests
     set status = 'rejected', decided_by = auth.uid(), decided_at = now(), rejection_reason = btrim(p_reason)
   where id = p_id;
  perform private.notify_merchant(v_req.organization_id, 'payment_rejected',
          jsonb_build_object('payment_request_id', p_id, 'reason', btrim(p_reason)));
  perform private.write_audit(v_req.organization_id, 'subscription.payment_rejected', 'payment_requests', p_id::text, null,
          jsonb_build_object('reason', btrim(p_reason)));
  perform private.platform_audit('payment', 'payment.reject', 'payment_request', p_id::text, v_req.organization_id,
          jsonb_build_object('reason', btrim(p_reason)));
end;
$$;

create or replace function public.admin_list_payment_requests(p_status text default null, p_search text default null,
                                                              p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, organization_id uuid, organization_name text, merchant_name text, merchant_phone text,
               plan_name text, method_name text, amount numeric, currency text, transaction_reference text,
               payment_date date, status text, submitted_at timestamptz, decided_at timestamptz, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  perform private.require_platform_permission('platform.payments.view');
  return query
    select r.id, r.organization_id, o.name, p.full_name, private.e164(u.phone), pl.name, pm.name, r.amount, r.currency::text,
           r.transaction_reference, r.payment_date, r.status, r.submitted_at, r.decided_at, count(*) over ()
      from public.payment_requests r
      join public.organizations o on o.id = r.organization_id
      join public.subscription_plans pl on pl.id = r.plan_id
      join public.payment_methods pm on pm.id = r.payment_method_id
      left join public.profiles p on p.id = r.submitted_by
      left join auth.users u on u.id = r.submitted_by
     where r.status <> 'draft'
       and (p_status is null or r.status = p_status or (p_status = 'open' and r.status in ('pending','under_review')))
       and (v_q is null or o.name ilike '%' || v_q || '%' or p.full_name ilike '%' || v_q || '%'
            or u.phone like '%' || regexp_replace(v_q, '[^0-9]', '', 'g') || '%' and regexp_replace(v_q, '[^0-9]', '', 'g') <> ''
            or r.transaction_reference ilike '%' || v_q || '%')
     order by case when r.status in ('pending','under_review') then 0 else 1 end, r.submitted_at
     limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.admin_get_payment_request(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_req public.payment_requests;
begin
  perform private.require_platform_permission('platform.payments.view');
  select * into v_req from public.payment_requests where id = p_id and status <> 'draft';
  if v_req.id is null then
    perform private.raise_app_error('payment_request_not_found');
  end if;
  return jsonb_build_object(
    'request', to_jsonb(v_req),
    'organization', (select jsonb_build_object('id', o.id, 'name', o.name, 'status', o.status, 'created_at', o.created_at)
                       from public.organizations o where o.id = v_req.organization_id),
    'merchant', (select jsonb_build_object('full_name', p.full_name, 'phone', private.e164(u.phone), 'email', u.email)
                   from auth.users u left join public.profiles p on p.id = u.id where u.id = v_req.submitted_by),
    'plan', (select to_jsonb(pl) from public.subscription_plans pl where pl.id = v_req.plan_id),
    'method', (select jsonb_build_object('id', m.id, 'name', m.name, 'kind', m.kind) from public.payment_methods m where m.id = v_req.payment_method_id),
    'subscription', jsonb_build_object(
        'state', private.subscription_state(v_req.organization_id),
        'period_end', (select current_period_end from public.organization_subscriptions where organization_id = v_req.organization_id)),
    'receipt', (select to_jsonb(r) from public.subscription_receipts r where r.payment_request_id = v_req.id),
    'reviewer', (select full_name from public.profiles where id = coalesce(v_req.decided_by, v_req.review_started_by)),
    'history', coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'amount', h.amount, 'currency', h.currency, 'status', h.status,
                                                             'submitted_at', h.submitted_at, 'decided_at', h.decided_at,
                                                             'plan', (select name from public.subscription_plans where id = h.plan_id),
                                                             'rejection_reason', h.rejection_reason) order by h.created_at desc)
                           from public.payment_requests h
                          where h.organization_id = v_req.organization_id and h.id <> v_req.id and h.status <> 'draft'), '[]'::jsonb));
end;
$$;

-- =============================================================================
-- Administrator RPCs — merchants & subscriptions
-- =============================================================================
create or replace function public.admin_extend_subscription(p_org uuid, p_days integer, p_reason text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub   public.organization_subscriptions;
  v_start timestamptz;
  v_end   timestamptz;
begin
  perform private.require_platform_permission('platform.subscriptions.manage');
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    perform private.raise_app_error('reason_required');
  end if;
  if p_days is null or p_days < 1 or p_days > 366 then
    perform private.raise_app_error('invalid_extension');
  end if;
  if not exists (select 1 from public.organizations where id = p_org and status <> 'archived') then
    perform private.raise_app_error('organization_not_found');
  end if;
  insert into public.organization_subscriptions (organization_id) values (p_org) on conflict do nothing;
  select * into v_sub from public.organization_subscriptions where organization_id = p_org for update;
  v_start := greatest(coalesce(v_sub.current_period_end, now()), now());
  v_end := v_start + make_interval(days => p_days);
  insert into public.subscription_periods (organization_id, plan_id, kind, starts_at, ends_at, reason, created_by)
  values (p_org, v_sub.plan_id, 'extension', v_start, v_end, btrim(p_reason), auth.uid());
  update public.organization_subscriptions
     set current_period_start = case when v_sub.current_period_end > now() then coalesce(v_sub.current_period_start, v_start) else v_start end,
         current_period_end = v_end
   where organization_id = p_org;
  perform private.notify_merchant(p_org, 'subscription_extended', jsonb_build_object('days', p_days, 'period_end', v_end));
  perform private.write_audit(p_org, 'subscription.extended', 'organization_subscriptions', p_org::text, null,
                              jsonb_build_object('days', p_days, 'period_end', v_end, 'reason', btrim(p_reason)));
  perform private.platform_audit('subscription', 'subscription.extend', 'organization', p_org::text, p_org,
                                 jsonb_build_object('days', p_days, 'period_end', v_end, 'reason', btrim(p_reason)));
  return v_end;
end;
$$;

create or replace function public.admin_change_plan(p_org uuid, p_plan uuid, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old uuid;
begin
  perform private.require_platform_permission('platform.subscriptions.manage');
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    perform private.raise_app_error('reason_required');
  end if;
  if not exists (select 1 from public.subscription_plans where id = p_plan and not is_trial) then
    perform private.raise_app_error('plan_not_available');
  end if;
  if not exists (select 1 from public.organizations where id = p_org and status <> 'archived') then
    perform private.raise_app_error('organization_not_found');
  end if;
  insert into public.organization_subscriptions (organization_id) values (p_org) on conflict do nothing;
  select plan_id into v_old from public.organization_subscriptions where organization_id = p_org for update;
  -- Dates are unchanged: a plan change never adds or removes paid time.
  update public.organization_subscriptions set plan_id = p_plan where organization_id = p_org;
  perform private.notify_merchant(p_org, 'plan_changed', jsonb_build_object('plan_id', p_plan));
  perform private.write_audit(p_org, 'subscription.plan_changed', 'organization_subscriptions', p_org::text,
                              jsonb_build_object('plan_id', v_old), jsonb_build_object('plan_id', p_plan, 'reason', btrim(p_reason)));
  perform private.platform_audit('subscription', 'subscription.change_plan', 'organization', p_org::text, p_org,
                                 jsonb_build_object('from', v_old, 'to', p_plan, 'reason', btrim(p_reason)));
end;
$$;

create or replace function public.admin_set_merchant_status(p_org uuid, p_status text, p_reason text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  perform private.require_platform_permission('platform.merchants.manage');
  if p_status not in ('active','suspended') then
    perform private.raise_app_error('invalid_status');
  end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 5 then
    perform private.raise_app_error('reason_required');
  end if;
  select status into v_old from public.organizations where id = p_org for update;
  if v_old is null or v_old = 'archived' then
    perform private.raise_app_error('organization_not_found');
  end if;
  if v_old = p_status then
    perform private.raise_app_error('invalid_status');
  end if;
  update public.organizations set status = p_status where id = p_org;
  insert into public.account_suspensions (organization_id, action, reason, actor_id)
  values (p_org, case when p_status = 'suspended' then 'suspend' else 'restore' end, btrim(p_reason), auth.uid());
  perform private.notify_merchant(p_org, case when p_status = 'suspended' then 'account_suspended' else 'account_restored' end,
                                  jsonb_build_object('reason', btrim(p_reason)));
  perform private.platform_audit('security', case when p_status = 'suspended' then 'merchant.suspend' else 'merchant.restore' end,
                                 'organization', p_org::text, p_org, jsonb_build_object('reason', btrim(p_reason)));
end;
$$;

create or replace function public.admin_add_merchant_note(p_org uuid, p_body text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not (private.has_platform_permission('platform.merchants.manage') or private.has_platform_permission('platform.support.manage')) then
    perform private.require_platform_permission('platform.merchants.manage');
  end if;
  if char_length(btrim(coalesce(p_body, ''))) = 0 then
    perform private.raise_app_error('message_required');
  end if;
  insert into public.merchant_admin_notes (organization_id, author_id, body) values (p_org, auth.uid(), btrim(p_body));
  perform private.platform_audit('merchant', 'merchant.note', 'organization', p_org::text, p_org);
end;
$$;

-- "Merchant account" = an organisation and its owner. No accounting data.
create or replace function public.admin_list_merchants(
  p_search text default null, p_state text default null, p_plan uuid default null,
  p_registered_from date default null, p_registered_to date default null,
  p_expires_from date default null, p_expires_to date default null,
  p_limit integer default 50, p_offset integer default 0)
returns table (organization_id uuid, organization_name text, owner_id uuid, owner_name text, owner_phone text,
               state text, plan_name text, period_end timestamptz, registered_at timestamptz,
               open_requests bigint, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_q      text := nullif(btrim(coalesce(p_search, '')), '');
  v_digits text := regexp_replace(coalesce(p_search, ''), '[^0-9]', '', 'g');
begin
  perform private.require_platform_permission('platform.merchants.view');
  return query
    with m as (
      select o.id, o.name, o.created_at, ow.user_id as owner_id, pr.full_name as owner_name, private.e164(u.phone) as owner_phone,
             private.subscription_state(o.id) as state, pl.name as plan_name, pl.id as plan_id, s.current_period_end
        from public.organizations o
        left join lateral (select mm.user_id from public.organization_members mm
                            where mm.organization_id = o.id and mm.is_owner order by mm.created_at limit 1) ow on true
        left join public.profiles pr on pr.id = ow.user_id
        left join auth.users u on u.id = ow.user_id
        left join public.organization_subscriptions s on s.organization_id = o.id
        left join public.subscription_plans pl on pl.id = s.plan_id
       where o.status <> 'archived')
    select m.id, m.name, m.owner_id, m.owner_name, m.owner_phone, m.state, m.plan_name, m.current_period_end, m.created_at,
           (select count(*) from public.payment_requests r where r.organization_id = m.id and r.status in ('pending','under_review')),
           count(*) over ()
      from m
     where (v_q is null or m.name ilike '%' || v_q || '%' or m.owner_name ilike '%' || v_q || '%'
            or (v_digits <> '' and m.owner_phone like '%' || v_digits || '%'))
       and (p_state is null or m.state = p_state)
       and (p_plan is null or m.plan_id = p_plan)
       and (p_registered_from is null or m.created_at >= p_registered_from)
       and (p_registered_to is null or m.created_at < p_registered_to + 1)
       and (p_expires_from is null or m.current_period_end >= p_expires_from)
       and (p_expires_to is null or m.current_period_end < p_expires_to + 1)
     order by m.created_at desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.admin_get_merchant(p_org uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org public.organizations;
begin
  perform private.require_platform_permission('platform.merchants.view');
  select * into v_org from public.organizations where id = p_org;
  if v_org.id is null then
    perform private.raise_app_error('organization_not_found');
  end if;
  return jsonb_build_object(
    'organization', jsonb_build_object('id', v_org.id, 'name', v_org.name, 'legal_name', v_org.legal_name, 'status', v_org.status,
                                       'country_code', v_org.country_code, 'city', v_org.city, 'industry', v_org.industry,
                                       'created_at', v_org.created_at),
    'state', private.subscription_state(p_org),
    'subscription', (select jsonb_build_object('plan_id', s.plan_id, 'plan_name', pl.name, 'period_start', s.current_period_start,
                                               'period_end', s.current_period_end)
                       from public.organization_subscriptions s left join public.subscription_plans pl on pl.id = s.plan_id
                      where s.organization_id = p_org),
    'owners', coalesce((select jsonb_agg(jsonb_build_object('user_id', u.id, 'full_name', p.full_name, 'phone', private.e164(u.phone),
                                                            'phone_verified', u.phone_confirmed_at is not null, 'email', u.email,
                                                            'registered_at', u.created_at, 'last_sign_in_at', u.last_sign_in_at))
                          from public.organization_members m join auth.users u on u.id = m.user_id
                          left join public.profiles p on p.id = u.id
                         where m.organization_id = p_org and m.is_owner), '[]'::jsonb),
    'member_count', (select count(*) from public.organization_members where organization_id = p_org and status = 'active'),
    'other_organizations', coalesce((select jsonb_agg(distinct jsonb_build_object('id', o2.id, 'name', o2.name))
                                       from public.organization_members m
                                       join public.organization_members m2 on m2.user_id = m.user_id and m2.is_owner
                                       join public.organizations o2 on o2.id = m2.organization_id
                                      where m.organization_id = p_org and m.is_owner and o2.id <> p_org), '[]'::jsonb),
    'periods', coalesce((select jsonb_agg(jsonb_build_object('kind', sp.kind, 'plan', pl.name, 'starts_at', sp.starts_at,
                                                             'ends_at', sp.ends_at, 'reason', sp.reason, 'created_at', sp.created_at)
                                          order by sp.starts_at desc)
                           from public.subscription_periods sp left join public.subscription_plans pl on pl.id = sp.plan_id
                          where sp.organization_id = p_org), '[]'::jsonb),
    'trial', (select jsonb_build_object('starts_at', t.starts_at, 'ends_at', t.ends_at, 'phone', t.phone)
                from public.free_trials t where t.organization_id = p_org),
    'payments', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'amount', r.amount, 'currency', r.currency, 'status', r.status,
                                                              'plan', pl.name, 'submitted_at', r.submitted_at, 'decided_at', r.decided_at)
                                           order by r.created_at desc)
                            from public.payment_requests r join public.subscription_plans pl on pl.id = r.plan_id
                           where r.organization_id = p_org and r.status <> 'draft'), '[]'::jsonb),
    'suspensions', coalesce((select jsonb_agg(jsonb_build_object('action', a.action, 'reason', a.reason, 'created_at', a.created_at,
                                                                 'actor', p.full_name) order by a.created_at desc)
                               from public.account_suspensions a left join public.profiles p on p.id = a.actor_id
                              where a.organization_id = p_org), '[]'::jsonb),
    'notes', coalesce((select jsonb_agg(jsonb_build_object('body', n.body, 'created_at', n.created_at, 'author', p.full_name)
                                        order by n.created_at desc)
                         from public.merchant_admin_notes n left join public.profiles p on p.id = n.author_id
                        where n.organization_id = p_org), '[]'::jsonb),
    'tickets', coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'subject', t.subject, 'status', t.status,
                                                             'last_message_at', t.last_message_at) order by t.last_message_at desc)
                           from public.support_tickets t where t.organization_id = p_org), '[]'::jsonb));
end;
$$;

-- =============================================================================
-- Administrator RPCs — plans & payment methods
-- =============================================================================
create or replace function public.admin_save_plan(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_period text := p ->> 'billing_period';
  v_months smallint;
  v_days   smallint;
begin
  perform private.require_platform_permission('platform.plans.manage');
  if v_period not in ('monthly','quarterly','annual','custom','trial') then
    perform private.raise_app_error('invalid_plan');
  end if;
  v_months := case v_period when 'monthly' then 1 when 'quarterly' then 3 when 'annual' then 12
                            else nullif(p ->> 'duration_months', '')::smallint end;
  v_days := case when v_period in ('monthly','quarterly','annual') then null else nullif(p ->> 'duration_days', '')::smallint end;
  if v_period = 'trial' and (v_id is null or not (select is_trial from public.subscription_plans where id = v_id)) then
    perform private.raise_app_error('invalid_plan');
  end if;
  begin
    if v_id is null then
      insert into public.subscription_plans (code, name, name_translations, description, billing_period, duration_months, duration_days,
                                             price, currency, is_trial, is_active, max_users, features, sort_order, created_by)
      values (lower(btrim(p ->> 'code')), btrim(p ->> 'name'), coalesce(p -> 'name_translations', '{}'::jsonb),
              nullif(btrim(p ->> 'description'), ''), v_period, v_months, v_days,
              (p ->> 'price')::numeric(18,2), upper(p ->> 'currency'), false,
              coalesce((p ->> 'is_active')::boolean, true), nullif(p ->> 'max_users', '')::integer,
              coalesce(p -> 'features', '[]'::jsonb), coalesce((p ->> 'sort_order')::integer, 0), auth.uid())
      returning id into v_id;
    else
      -- Existing receipts and pending requests keep their own price snapshots.
      update public.subscription_plans
         set name = btrim(p ->> 'name'), name_translations = coalesce(p -> 'name_translations', name_translations),
             description = nullif(btrim(p ->> 'description'), ''),
             billing_period = case when is_trial then billing_period else v_period end,
             duration_months = v_months, duration_days = v_days,
             price = case when is_trial then 0 else (p ->> 'price')::numeric(18,2) end,
             currency = upper(p ->> 'currency'),
             is_active = coalesce((p ->> 'is_active')::boolean, is_active),
             max_users = nullif(p ->> 'max_users', '')::integer,
             features = coalesce(p -> 'features', features),
             sort_order = coalesce((p ->> 'sort_order')::integer, sort_order)
       where id = v_id;
      if not found then
        perform private.raise_app_error('invalid_plan');
      end if;
    end if;
  exception
    when check_violation or not_null_violation or invalid_text_representation or foreign_key_violation then
      perform private.raise_app_error('invalid_plan');
    when unique_violation then
      perform private.raise_app_error('duplicate_value');
  end;
  perform private.platform_audit('plan', 'plan.save', 'subscription_plan', v_id::text, null, p);
  return v_id;
end;
$$;

create or replace function public.admin_save_payment_method(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_kind   text := p ->> 'kind';
  v_active boolean := coalesce((p ->> 'is_active')::boolean, false);
  v_phone  text := private.e164(p ->> 'recipient_phone');
begin
  perform private.require_platform_permission('platform.payment_methods.manage');
  -- An active method must tell merchants where to pay.
  if v_active and (
       (v_kind = 'mobile_money' and (v_phone is null or nullif(btrim(p ->> 'recipient_name'), '') is null))
    or (v_kind = 'bank_transfer' and (nullif(btrim(p ->> 'recipient_account'), '') is null or nullif(btrim(p ->> 'recipient_name'), '') is null))
    or nullif(btrim(p ->> 'instructions'), '') is null) then
    perform private.raise_app_error('payment_method_incomplete');
  end if;
  begin
    if v_id is null then
      insert into public.payment_methods (code, name, kind, recipient_name, recipient_phone, recipient_account, instructions,
                                          instructions_translations, logo_path, qr_path, is_active, sort_order, updated_by)
      values (lower(btrim(p ->> 'code')), btrim(p ->> 'name'), v_kind, nullif(btrim(p ->> 'recipient_name'), ''), v_phone,
              nullif(btrim(p ->> 'recipient_account'), ''), nullif(btrim(p ->> 'instructions'), ''),
              coalesce(p -> 'instructions_translations', '{}'::jsonb), nullif(p ->> 'logo_path', ''), nullif(p ->> 'qr_path', ''),
              v_active, coalesce((p ->> 'sort_order')::integer, 0), auth.uid())
      returning id into v_id;
    else
      update public.payment_methods
         set name = btrim(p ->> 'name'), kind = v_kind, recipient_name = nullif(btrim(p ->> 'recipient_name'), ''),
             recipient_phone = v_phone, recipient_account = nullif(btrim(p ->> 'recipient_account'), ''),
             instructions = nullif(btrim(p ->> 'instructions'), ''),
             instructions_translations = coalesce(p -> 'instructions_translations', instructions_translations),
             logo_path = nullif(p ->> 'logo_path', ''), qr_path = nullif(p ->> 'qr_path', ''),
             is_active = v_active, sort_order = coalesce((p ->> 'sort_order')::integer, sort_order), updated_by = auth.uid()
       where id = v_id;
      if not found then
        perform private.raise_app_error('invalid_payment_method');
      end if;
    end if;
  exception
    when check_violation or not_null_violation then
      perform private.raise_app_error('invalid_payment_method');
    when unique_violation then
      perform private.raise_app_error('duplicate_value');
  end;
  perform private.platform_audit('settings', 'payment_method.save', 'payment_method', v_id::text, null,
                                 p - 'instructions_translations');
  return v_id;
end;
$$;

-- =============================================================================
-- Administrator RPCs — support
-- =============================================================================
create or replace function public.admin_list_tickets(p_status text default null, p_limit integer default 50, p_offset integer default 0)
returns table (id uuid, organization_id uuid, organization_name text, subject text, category text, status text,
               opened_by_name text, created_at timestamptz, last_message_at timestamptz, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_permission('platform.support.manage');
  return query
    select t.id, t.organization_id, o.name, t.subject, t.category, t.status, p.full_name, t.created_at, t.last_message_at,
           count(*) over ()
      from public.support_tickets t
      join public.organizations o on o.id = t.organization_id
      left join public.profiles p on p.id = t.opened_by
     where p_status is null or t.status = p_status
     order by case t.status when 'open' then 0 when 'answered' then 1 else 2 end, t.last_message_at desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

create or replace function public.admin_get_ticket(p_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_permission('platform.support.manage');
  if not exists (select 1 from public.support_tickets where id = p_id) then
    perform private.raise_app_error('ticket_not_found');
  end if;
  return (select jsonb_build_object(
            'ticket', to_jsonb(t) || jsonb_build_object('organization_name', o.name,
                         'opened_by_name', p.full_name, 'opened_by_phone', private.e164(u.phone)),
            'messages', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'is_staff', m.is_staff,
                                                                      'author', pa.full_name, 'created_at', m.created_at)
                                                   order by m.created_at)
                                    from public.support_messages m left join public.profiles pa on pa.id = m.author_id
                                   where m.ticket_id = t.id), '[]'::jsonb))
            from public.support_tickets t
            join public.organizations o on o.id = t.organization_id
            left join public.profiles p on p.id = t.opened_by
            left join auth.users u on u.id = t.opened_by
           where t.id = p_id);
end;
$$;

create or replace function public.admin_reply_ticket(p_id uuid, p_body text, p_close boolean default false)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_t public.support_tickets;
begin
  perform private.require_platform_permission('platform.support.manage');
  select * into v_t from public.support_tickets where id = p_id for update;
  if v_t.id is null then
    perform private.raise_app_error('ticket_not_found');
  end if;
  if nullif(btrim(coalesce(p_body, '')), '') is not null then
    insert into public.support_messages (ticket_id, organization_id, author_id, is_staff, body)
    values (p_id, v_t.organization_id, auth.uid(), true, btrim(p_body));
    perform private.notify_merchant(v_t.organization_id, 'support_reply', jsonb_build_object('ticket_id', p_id, 'subject', v_t.subject));
  elsif not p_close then
    perform private.raise_app_error('message_required');
  end if;
  update public.support_tickets
     set status = case when p_close then 'closed' else 'answered' end, last_message_at = now()
   where id = p_id;
  perform private.platform_audit('support', case when p_close then 'ticket.close' else 'ticket.reply' end,
                                 'support_ticket', p_id::text, v_t.organization_id);
end;
$$;

-- =============================================================================
-- Platform dashboard & reports (computed from real records only)
-- =============================================================================
create or replace function public.admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_states jsonb;
begin
  perform private.require_platform_permission('platform.dashboard.view');
  select coalesce(jsonb_object_agg(state, n), '{}'::jsonb) into v_states
    from (select private.subscription_state(id) as state, count(*) as n
            from public.organizations where status <> 'archived' group by 1) s;
  return jsonb_build_object(
    'merchants_total', (select count(*) from public.organizations where status <> 'archived'),
    'states', v_states,
    'new_registrations_30d', (select count(*) from public.organizations where created_at >= now() - interval '30 days'),
    'payments', (select jsonb_build_object(
                   'pending', count(*) filter (where status in ('pending','under_review')),
                   'approved', count(*) filter (where status = 'approved'),
                   'rejected', count(*) filter (where status = 'rejected'))
                   from public.payment_requests),
    'revenue', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'total', total, 'this_month', this_month) order by currency)
                           from (select currency, sum(amount) as total,
                                        sum(amount) filter (where decided_at >= date_trunc('month', now())) as this_month
                                   from public.payment_requests where status = 'approved' group by currency) r), '[]'::jsonb),
    'upcoming_expirations', coalesce((select jsonb_agg(jsonb_build_object('organization_id', o.id, 'name', o.name,
                                                                          'period_end', s.current_period_end,
                                                                          'state', private.subscription_state(o.id))
                                                       order by s.current_period_end)
                                        from public.organization_subscriptions s join public.organizations o on o.id = s.organization_id
                                       where s.current_period_end between now() and now() + interval '7 days'
                                         and o.status = 'active'), '[]'::jsonb),
    'recent_registrations', coalesce((select jsonb_agg(x order by x ->> 'created_at' desc) from (
                                        select jsonb_build_object('organization_id', o.id, 'name', o.name, 'created_at', o.created_at,
                                                                  'state', private.subscription_state(o.id)) as x
                                          from public.organizations o where o.status <> 'archived'
                                         order by o.created_at desc limit 8) r), '[]'::jsonb));
end;
$$;

create or replace function public.admin_platform_report(p_from date, p_to date)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_from timestamptz := p_from::timestamptz;
  v_to   timestamptz := (p_to + 1)::timestamptz;
begin
  perform private.require_platform_permission('platform.reports.view');
  if p_from is null or p_to is null or p_to < p_from then
    perform private.raise_app_error('invalid_date_range');
  end if;
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    -- Collections: approved payments decided within the range.
    'collections', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'count', n, 'total', total) order by currency)
                               from (select currency, count(*) n, sum(amount) total from public.payment_requests
                                      where status = 'approved' and decided_at >= v_from and decided_at < v_to group by currency) x), '[]'::jsonb),
    'by_month', coalesce((select jsonb_agg(jsonb_build_object('month', x.month, 'currency', currency, 'count', n, 'total', total)
                                           order by x.month, currency)
                            from (select to_char(date_trunc('month', decided_at), 'YYYY-MM') as month, currency, count(*) n, sum(amount) total
                                    from public.payment_requests where status = 'approved' and decided_at >= v_from and decided_at < v_to
                                   group by 1, 2) x), '[]'::jsonb),
    'by_plan', coalesce((select jsonb_agg(jsonb_build_object('plan', plan, 'currency', currency, 'count', n, 'total', total)
                                          order by total desc)
                           from (select pl.name plan, r.currency, count(*) n, sum(r.amount) total
                                   from public.payment_requests r join public.subscription_plans pl on pl.id = r.plan_id
                                  where r.status = 'approved' and r.decided_at >= v_from and r.decided_at < v_to
                                  group by 1, 2) x), '[]'::jsonb),
    'by_method', coalesce((select jsonb_agg(jsonb_build_object('method', method, 'currency', currency, 'count', n, 'total', total)
                                            order by total desc)
                             from (select pm.name method, r.currency, count(*) n, sum(r.amount) total
                                     from public.payment_requests r join public.payment_methods pm on pm.id = r.payment_method_id
                                    where r.status = 'approved' and r.decided_at >= v_from and r.decided_at < v_to
                                    group by 1, 2) x), '[]'::jsonb),
    -- MRR today: each paid period covering "now" contributes amount / months.
    'mrr', coalesce((select jsonb_agg(jsonb_build_object('currency', currency, 'mrr', round(total, 2)) order by currency)
                       from (select rc.currency, sum(rc.amount / greatest(coalesce(pl.duration_months::numeric, pl.duration_days / 30.4375), 0.0001)) total
                               from public.subscription_periods sp
                               join public.subscription_receipts rc on rc.payment_request_id = sp.payment_request_id
                               join public.subscription_plans pl on pl.id = sp.plan_id
                              where sp.kind = 'payment' and sp.starts_at <= now() and sp.ends_at > now()
                              group by rc.currency) x), '[]'::jsonb),
    'active_paid', (select count(*) from public.organizations o where private.subscription_state(o.id) = 'active'),
    'active_trials', (select count(*) from public.organizations o where private.subscription_state(o.id) = 'trial'),
    'expired', (select count(*) from public.organizations o where private.subscription_state(o.id) = 'expired'),
    -- Renewal: paid periods that ended in the range and were followed by another paid period.
    'renewals', (select jsonb_build_object('ended', count(*),
                          'renewed', count(*) filter (where exists (select 1 from public.subscription_periods q
                                                                     where q.organization_id = sp.organization_id and q.kind = 'payment'
                                                                       and q.starts_at > sp.starts_at)))
                   from public.subscription_periods sp
                  where sp.kind = 'payment' and sp.ends_at >= v_from and sp.ends_at < least(v_to, now())),
    -- Conversion: trials started in the range that later received an approved payment.
    'conversions', (select jsonb_build_object('trials', count(*),
                            'converted', count(*) filter (where exists (select 1 from public.subscription_periods q
                                                                         where q.organization_id = t.organization_id and q.kind = 'payment')))
                      from public.free_trials t where t.starts_at >= v_from and t.starts_at < v_to));
end;
$$;

-- =============================================================================
-- Storage: payment evidence (private) and platform assets (logos / QR codes)
-- =============================================================================
do $migration$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'storage schema not present: skipping billing storage policies';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('payment-evidence', 'payment-evidence', false, 5242880,
          array['image/jpeg','image/png','image/webp','application/pdf'])
  on conflict (id) do nothing;
  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('platform-assets', 'platform-assets', false, 1048576, array['image/jpeg','image/png','image/webp'])
  on conflict (id) do nothing;

  -- <org>/<request>/<file>: only for the merchant's own DRAFT request.
  execute $p$
    create policy payment_evidence_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'payment-evidence'
                  and exists (select 1 from public.payment_requests r
                               where r.id::text = (storage.foldername(name))[2]
                                 and r.organization_id::text = (storage.foldername(name))[1]
                                 and r.status = 'draft'
                                 and r.submitted_by = (select auth.uid())
                                 and private.has_role_permission(r.organization_id, 'subscriptions.manage')))
  $p$;
  execute $p$
    create policy payment_evidence_read on storage.objects for select to authenticated
      using (bucket_id = 'payment-evidence'
             and exists (select 1 from public.payment_requests r
                          where r.id::text = (storage.foldername(name))[2]
                            and r.organization_id::text = (storage.foldername(name))[1]
                            and (private.has_role_permission(r.organization_id, 'subscriptions.manage')
                                 or private.has_platform_permission('platform.payments.view'))))
  $p$;
  -- No update/delete policy: submitted evidence is preserved.

  execute $p$
    create policy platform_assets_read on storage.objects for select to authenticated
      using (bucket_id = 'platform-assets')
  $p$;
  execute $p$
    create policy platform_assets_write on storage.objects for insert to authenticated
      with check (bucket_id = 'platform-assets' and private.has_platform_permission('platform.payment_methods.manage'))
  $p$;
  execute $p$
    create policy platform_assets_update on storage.objects for update to authenticated
      using (bucket_id = 'platform-assets' and private.has_platform_permission('platform.payment_methods.manage'))
  $p$;
  execute $p$
    create policy platform_assets_delete on storage.objects for delete to authenticated
      using (bucket_id = 'platform-assets' and private.has_platform_permission('platform.payment_methods.manage'))
  $p$;
end;
$migration$;

-- =============================================================================
-- Privileges
-- =============================================================================
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_owner(uuid),
                          private.has_permission(uuid, text), private.has_role_permission(uuid, text),
                          private.has_branch_access(uuid, uuid), private.subscription_state(uuid),
                          private.subscription_allows(uuid, text),
                          private.is_platform_admin(), private.has_platform_permission(text), private.mfa_satisfied(),
                          private.raise_app_error(text, text), private.require_permission(uuid, text)
  to authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.my_permissions(uuid)', 'public.get_billing_overview(uuid)', 'public.start_free_trial(uuid)',
    'public.create_payment_request(uuid, uuid, uuid, numeric, text, text, date, text, text, uuid)',
    'public.submit_payment_request(uuid, text, text, integer)', 'public.cancel_payment_request(uuid)',
    'public.mark_notifications_read(uuid)', 'public.create_support_ticket(uuid, text, text, text)',
    'public.add_support_message(uuid, text)',
    'public.admin_start_payment_review(uuid)', 'public.admin_approve_payment(uuid)', 'public.admin_reject_payment(uuid, text)',
    'public.admin_list_payment_requests(text, text, integer, integer)', 'public.admin_get_payment_request(uuid)',
    'public.admin_extend_subscription(uuid, integer, text)', 'public.admin_change_plan(uuid, uuid, text)',
    'public.admin_set_merchant_status(uuid, text, text)', 'public.admin_add_merchant_note(uuid, text)',
    'public.admin_list_merchants(text, text, uuid, date, date, date, date, integer, integer)', 'public.admin_get_merchant(uuid)',
    'public.admin_save_plan(jsonb)', 'public.admin_save_payment_method(jsonb)',
    'public.admin_list_tickets(text, integer, integer)', 'public.admin_get_ticket(uuid)',
    'public.admin_reply_ticket(uuid, text, boolean)', 'public.admin_dashboard_stats()',
    'public.admin_platform_report(date, date)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$$;
