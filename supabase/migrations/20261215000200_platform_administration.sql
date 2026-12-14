-- =============================================================================
-- MDS ERP Production — Migration 1.2: platform administration
--
-- Platform administrators are a separate population from merchants. Their
-- privileges come from platform roles (Super Administrator, Payment, Merchant,
-- Support administrators + custom roles) and EVERY platform permission check
-- requires a multi-factor session (JWT aal = aal2).
--
-- Platform administrators get NO access to merchant accounting data: none of
-- the tenant RLS policies mention platform roles. Admin RPCs return account,
-- subscription and payment information only.
--
-- Bootstrap: the first Super Administrator is created by the database owner
-- (see ADMIN_GUIDE.md). No RPC lets a user grant itself platform access.
-- =============================================================================

create table public.platform_permissions (
  code        text primary key check (code ~ '^platform(\.[a-z_]+)+$'),
  description text not null,
  sort_order  integer not null default 0
);

insert into public.platform_permissions (code, description, sort_order) values
  ('platform.dashboard.view',              'View the administration dashboard',                10),
  ('platform.merchants.view',              'View merchant accounts and subscription status',   20),
  ('platform.merchants.manage',            'Activate, suspend and restore merchant accounts',  21),
  ('platform.subscriptions.manage',        'Change plans and extend subscriptions',            22),
  ('platform.payments.view',               'View payment requests, evidence and history',      30),
  ('platform.payments.review',             'Approve or reject payment requests',               31),
  ('platform.plans.manage',                'Manage subscription plans',                        40),
  ('platform.payment_methods.manage',      'Manage payment methods',                           41),
  ('platform.support.manage',              'Handle support tickets',                           50),
  ('platform.reports.view',                'View platform revenue and subscription reports',   60),
  ('platform.audit.view',                  'View the platform audit log',                      70),
  ('platform.security.view',               'View security events',                             71),
  ('platform.settings.manage',             'Manage platform settings',                         80),
  ('platform.admins.manage',               'Manage platform administrators',                   90),
  ('platform.roles.manage',                'Manage administrative roles and permissions',      91);

create table public.platform_roles (
  id          uuid primary key default gen_random_uuid(),
  key         text not null unique check (key ~ '^[a-z0-9_]{2,50}$'),
  name        text not null check (char_length(btrim(name)) between 2 and 100),
  description text check (description is null or char_length(description) <= 500),
  is_system   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create trigger platform_roles_updated_at before update on public.platform_roles
  for each row execute function private.set_updated_at();

create table public.platform_role_permissions (
  role_id         uuid not null references public.platform_roles (id) on delete cascade,
  permission_code text not null references public.platform_permissions (code),
  primary key (role_id, permission_code)
);

-- System roles. super_admin implicitly holds every platform permission.
insert into public.platform_roles (key, name, description, is_system) values
  ('super_admin',    'Super Administrator',    'Full control of the platform',                               true),
  ('payment_admin',  'Payment Administrator',  'Reviews payment requests and manages renewals',              true),
  ('merchant_admin', 'Merchant Administrator', 'Manages merchant accounts, suspensions and support requests', true),
  ('support_admin',  'Support Administrator',  'Customer support and merchant assistance',                   true);

insert into public.platform_role_permissions (role_id, permission_code)
select r.id, p.code
  from public.platform_roles r
  join public.platform_permissions p on
       (r.key = 'payment_admin'  and p.code in ('platform.dashboard.view','platform.merchants.view','platform.payments.view',
                                                'platform.payments.review','platform.subscriptions.manage'))
    or (r.key = 'merchant_admin' and p.code in ('platform.dashboard.view','platform.merchants.view','platform.merchants.manage',
                                                'platform.payments.view','platform.support.manage'))
    or (r.key = 'support_admin'  and p.code in ('platform.dashboard.view','platform.merchants.view','platform.support.manage'));

alter table public.platform_admins
  add column role_id    uuid references public.platform_roles (id),
  add column status     text not null default 'active' check (status in ('active','suspended')),
  add column created_by uuid references auth.users (id),
  add column updated_at timestamptz not null default now();
-- Pre-existing platform administrators (created by the database owner) keep
-- full control.
update public.platform_admins set role_id = (select id from public.platform_roles where key = 'super_admin') where role_id is null;
alter table public.platform_admins alter column role_id set not null;
create trigger platform_admins_updated_at before update on public.platform_admins
  for each row execute function private.set_updated_at();

-- -----------------------------------------------------------------------------
-- Platform audit log (append-only). Separate from the organisation audit log.
-- -----------------------------------------------------------------------------
create table public.platform_audit_logs (
  id              bigint generated always as identity primary key,
  category        text not null check (category in ('admin','merchant','payment','subscription','plan','settings','security','support')),
  action          text not null,
  actor_id        uuid,
  organization_id uuid,
  target_type     text,
  target_id       text,
  details         jsonb,
  created_at      timestamptz not null default now()
);
create index platform_audit_logs_created_idx on public.platform_audit_logs (created_at desc);
create index platform_audit_logs_org_idx on public.platform_audit_logs (organization_id, created_at desc);
create trigger platform_audit_logs_immutable before update or delete on public.platform_audit_logs
  for each row execute function private.forbid_mutation();
create trigger platform_audit_logs_no_truncate before truncate on public.platform_audit_logs
  for each statement execute function private.forbid_mutation();

create or replace function private.platform_audit(
  p_category text, p_action text, p_target_type text, p_target_id text,
  p_org uuid default null, p_details jsonb default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.platform_audit_logs (category, action, actor_id, organization_id, target_type, target_id, details)
  values (p_category, p_action, auth.uid(), p_org, p_target_type, p_target_id, private.redact(p_details));
end;
$$;

-- -----------------------------------------------------------------------------
-- Platform settings (support contacts, trial switch, receipt issuer).
-- -----------------------------------------------------------------------------
create table public.platform_settings (
  key        text primary key check (key in ('support_phone','support_whatsapp','support_email','support_hours',
                                             'trial_enabled','receipt_issuer_name','receipt_issuer_details')),
  value      jsonb not null,
  updated_by uuid references auth.users (id),
  updated_at timestamptz not null default now()
);
insert into public.platform_settings (key, value) values
  ('trial_enabled', 'true'::jsonb),
  ('receipt_issuer_name', '"MDS ERP Production"'::jsonb);

-- -----------------------------------------------------------------------------
-- Authorisation helpers
-- -----------------------------------------------------------------------------
create or replace function private.mfa_satisfied()
returns boolean
language sql
stable
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2';
$$;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid() and status = 'active');
$$;

create or replace function private.platform_role_key()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select r.key from public.platform_admins a join public.platform_roles r on r.id = a.role_id
   where a.user_id = auth.uid() and a.status = 'active';
$$;

-- Holds the permission AND the session is multi-factor (aal2).
create or replace function private.has_platform_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.mfa_satisfied() and exists (
    select 1
      from public.platform_admins a
      join public.platform_roles r on r.id = a.role_id
     where a.user_id = auth.uid()
       and a.status = 'active'
       and (r.key = 'super_admin'
            or exists (select 1 from public.platform_role_permissions rp
                        where rp.role_id = r.id and rp.permission_code = p_permission)));
$$;

create or replace function private.require_platform_permission(p_permission text)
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
  if not private.is_platform_admin() then
    perform private.raise_app_error('platform_admin_required');
  end if;
  if not private.mfa_satisfied() then
    perform private.raise_app_error('mfa_required');
  end if;
  if not private.has_platform_permission(p_permission) then
    perform private.raise_app_error('permission_denied', p_permission);
  end if;
end;
$$;

-- Permissions held by a platform role (super_admin = all).
create or replace function private.platform_role_permissions(p_role_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when (select key from public.platform_roles where id = p_role_id) = 'super_admin'
              then array(select code from public.platform_permissions order by code)
              else array(select permission_code from public.platform_role_permissions where role_id = p_role_id order by 1) end;
$$;

-- Non-super administrators may only grant roles whose permissions they hold.
create or replace function private.assert_can_grant_platform_role(p_role_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_missing text;
begin
  if private.platform_role_key() = 'super_admin' then
    return;
  end if;
  if (select key from public.platform_roles where id = p_role_id) = 'super_admin' then
    perform private.raise_app_error('permission_denied', 'super_admin');
  end if;
  select code into v_missing
    from unnest(private.platform_role_permissions(p_role_id)) code
   where not private.has_platform_permission(code)
   limit 1;
  if v_missing is not null then
    perform private.raise_app_error('permission_denied', v_missing);
  end if;
end;
$$;

-- -----------------------------------------------------------------------------
-- RLS: platform tables are read through RPCs; no direct client writes.
-- -----------------------------------------------------------------------------
alter table public.platform_permissions      enable row level security;
alter table public.platform_roles            enable row level security;
alter table public.platform_role_permissions enable row level security;
alter table public.platform_audit_logs       enable row level security;
alter table public.platform_settings         enable row level security;

revoke all on public.platform_permissions, public.platform_roles, public.platform_role_permissions,
              public.platform_audit_logs, public.platform_settings, public.platform_admins
  from anon, authenticated;

-- An administrator may read their own admin row (unchanged policy from 0200).
grant select on public.platform_admins to authenticated;

-- -----------------------------------------------------------------------------
-- RPCs
-- -----------------------------------------------------------------------------
-- Who am I on the platform? Works without aal2 so the UI can ask for MFA.
create or replace function public.admin_me()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_admin public.platform_admins;
  v_role  public.platform_roles;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  select * into v_admin from public.platform_admins where user_id = auth.uid() and status = 'active';
  if v_admin.user_id is null then
    return jsonb_build_object('is_admin', false);
  end if;
  select * into v_role from public.platform_roles where id = v_admin.role_id;
  return jsonb_build_object(
    'is_admin', true,
    'role_key', v_role.key,
    'role_name', v_role.name,
    'mfa_satisfied', private.mfa_satisfied(),
    'permissions', to_jsonb(private.platform_role_permissions(v_role.id)));
end;
$$;

create or replace function public.admin_list_admins()
returns table (user_id uuid, full_name text, phone text, email text, role_id uuid, role_key text, role_name text,
               status text, created_at timestamptz, last_sign_in_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_permission('platform.admins.manage');
  return query
    select a.user_id, p.full_name, private.e164(u.phone), u.email::text, r.id, r.key, r.name, a.status, a.created_at, u.last_sign_in_at
      from public.platform_admins a
      join public.platform_roles r on r.id = a.role_id
      join auth.users u on u.id = a.user_id
      left join public.profiles p on p.id = a.user_id
     order by a.created_at;
end;
$$;

-- Adds an EXISTING user (looked up by verified phone or e-mail) as an administrator.
create or replace function public.admin_add_admin(p_identifier text, p_role_key text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user uuid;
  v_role uuid;
  v_id   text := btrim(coalesce(p_identifier, ''));
begin
  perform private.require_platform_permission('platform.admins.manage');
  if position('@' in v_id) > 0 then
    select id into v_user from auth.users where lower(email) = lower(v_id) and email_confirmed_at is not null;
  else
    select id into v_user from auth.users where private.e164(phone) = private.e164(v_id) and phone_confirmed_at is not null;
  end if;
  if v_user is null then
    perform private.raise_app_error('user_not_found');
  end if;
  if v_user = auth.uid() then
    perform private.raise_app_error('cannot_modify_self');
  end if;
  select id into v_role from public.platform_roles where key = p_role_key;
  if v_role is null then
    perform private.raise_app_error('role_not_found');
  end if;
  perform private.assert_can_grant_platform_role(v_role);
  if exists (select 1 from public.platform_admins where user_id = v_user) then
    perform private.raise_app_error('already_member');
  end if;
  insert into public.platform_admins (user_id, role_id, created_by) values (v_user, v_role, auth.uid());
  perform private.platform_audit('security', 'admin.add', 'platform_admin', v_user::text, null,
                                 jsonb_build_object('role', p_role_key));
  return v_user;
end;
$$;

create or replace function public.admin_update_admin(p_user uuid, p_role_key text, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_admin    public.platform_admins;
  v_old_role text;
  v_role     uuid;
begin
  perform private.require_platform_permission('platform.admins.manage');
  if p_user = auth.uid() then
    perform private.raise_app_error('cannot_modify_self');
  end if;
  select * into v_admin from public.platform_admins where user_id = p_user for update;
  if v_admin.user_id is null then
    perform private.raise_app_error('user_not_found');
  end if;
  select key into v_old_role from public.platform_roles where id = v_admin.role_id;
  if v_old_role = 'super_admin' and private.platform_role_key() <> 'super_admin' then
    perform private.raise_app_error('permission_denied', 'super_admin');
  end if;
  if p_status not in ('active','suspended') then
    perform private.raise_app_error('invalid_status');
  end if;
  select id into v_role from public.platform_roles where key = p_role_key;
  if v_role is null then
    perform private.raise_app_error('role_not_found');
  end if;
  perform private.assert_can_grant_platform_role(v_role);

  update public.platform_admins set role_id = v_role, status = p_status where user_id = p_user;

  -- At least one active Super Administrator must remain.
  if not exists (select 1 from public.platform_admins a join public.platform_roles r on r.id = a.role_id
                  where r.key = 'super_admin' and a.status = 'active') then
    perform private.raise_app_error('last_super_admin');
  end if;
  perform private.platform_audit('security', 'admin.update', 'platform_admin', p_user::text, null,
                                 jsonb_build_object('role', p_role_key, 'status', p_status, 'previous_role', v_old_role,
                                                    'previous_status', v_admin.status));
end;
$$;

create or replace function public.admin_remove_admin(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text;
begin
  perform private.require_platform_permission('platform.admins.manage');
  if p_user = auth.uid() then
    perform private.raise_app_error('cannot_modify_self');
  end if;
  select r.key into v_role from public.platform_admins a join public.platform_roles r on r.id = a.role_id where a.user_id = p_user;
  if v_role is null then
    perform private.raise_app_error('user_not_found');
  end if;
  if v_role = 'super_admin' and private.platform_role_key() <> 'super_admin' then
    perform private.raise_app_error('permission_denied', 'super_admin');
  end if;
  delete from public.platform_admins where user_id = p_user;
  if not exists (select 1 from public.platform_admins a join public.platform_roles r on r.id = a.role_id
                  where r.key = 'super_admin' and a.status = 'active') then
    perform private.raise_app_error('last_super_admin');
  end if;
  perform private.platform_audit('security', 'admin.remove', 'platform_admin', p_user::text, null,
                                 jsonb_build_object('role', v_role));
end;
$$;

create or replace function public.admin_list_roles()
returns table (id uuid, key text, name text, description text, is_system boolean, permissions text[], admin_count bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not (private.has_platform_permission('platform.admins.manage') or private.has_platform_permission('platform.roles.manage')) then
    perform private.require_platform_permission('platform.roles.manage');
  end if;
  return query
    select r.id, r.key, r.name, r.description, r.is_system, private.platform_role_permissions(r.id),
           (select count(*) from public.platform_admins a where a.role_id = r.id)
      from public.platform_roles r
     order by r.is_system desc, r.name;
end;
$$;

create or replace function public.admin_list_platform_permissions()
returns table (code text, description text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_platform_admin() then
    perform private.raise_app_error('platform_admin_required');
  end if;
  return query select p.code, p.description from public.platform_permissions p order by p.sort_order;
end;
$$;

create or replace function public.admin_save_role(p_id uuid, p_key text, p_name text, p_description text, p_permissions text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id    uuid := p_id;
  v_perm  text;
begin
  perform private.require_platform_permission('platform.roles.manage');
  if exists (select 1 from unnest(coalesce(p_permissions, '{}')) c
              where not exists (select 1 from public.platform_permissions where code = c)) then
    perform private.raise_app_error('invalid_permission');
  end if;
  -- Nobody may create a role carrying permissions they do not hold.
  if private.platform_role_key() <> 'super_admin' then
    foreach v_perm in array coalesce(p_permissions, '{}') loop
      if not private.has_platform_permission(v_perm) then
        perform private.raise_app_error('permission_denied', v_perm);
      end if;
    end loop;
  end if;
  if v_id is null then
    insert into public.platform_roles (key, name, description)
    values (lower(btrim(p_key)), btrim(p_name), nullif(btrim(p_description), ''))
    returning id into v_id;
  else
    if (select is_system from public.platform_roles where id = v_id) is not false then
      perform private.raise_app_error('system_role_immutable');
    end if;
    update public.platform_roles set name = btrim(p_name), description = nullif(btrim(p_description), '') where id = v_id;
    delete from public.platform_role_permissions where role_id = v_id;
  end if;
  insert into public.platform_role_permissions (role_id, permission_code)
  select v_id, c from unnest(coalesce(p_permissions, '{}')) c on conflict do nothing;
  perform private.platform_audit('security', case when p_id is null then 'role.create' else 'role.update' end,
                                 'platform_role', v_id::text, null, jsonb_build_object('permissions', p_permissions));
  return v_id;
end;
$$;

create or replace function public.admin_delete_role(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_permission('platform.roles.manage');
  if (select is_system from public.platform_roles where id = p_id) is not false then
    perform private.raise_app_error('system_role_immutable');
  end if;
  if exists (select 1 from public.platform_admins where role_id = p_id) then
    perform private.raise_app_error('role_in_use');
  end if;
  delete from public.platform_roles where id = p_id;
  perform private.platform_audit('security', 'role.delete', 'platform_role', p_id::text);
end;
$$;

create or replace function public.admin_get_settings()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_platform_permission('platform.settings.manage');
  return coalesce((select jsonb_object_agg(key, value) from public.platform_settings), '{}'::jsonb);
end;
$$;

create or replace function public.admin_update_settings(p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_val jsonb;
begin
  perform private.require_platform_permission('platform.settings.manage');
  for v_key, v_val in select * from jsonb_each(coalesce(p, '{}'::jsonb)) loop
    if v_key not in ('support_phone','support_whatsapp','support_email','support_hours','trial_enabled',
                     'receipt_issuer_name','receipt_issuer_details') then
      perform private.raise_app_error('invalid_setting', v_key);
    end if;
    if v_key = 'trial_enabled' and jsonb_typeof(v_val) <> 'boolean' then
      perform private.raise_app_error('invalid_setting', v_key);
    end if;
    if v_key <> 'trial_enabled' and (jsonb_typeof(v_val) not in ('string','null') or char_length(v_val #>> '{}') > 500) then
      perform private.raise_app_error('invalid_setting', v_key);
    end if;
    if jsonb_typeof(v_val) = 'null' or v_val #>> '{}' = '' then
      delete from public.platform_settings where key = v_key;
    else
      insert into public.platform_settings (key, value, updated_by, updated_at) values (v_key, v_val, auth.uid(), now())
      on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
    end if;
  end loop;
  perform private.platform_audit('settings', 'settings.update', 'platform_settings', null, null, p);
end;
$$;

-- Public subset shown to merchants (support contacts, trial availability).
create or replace function public.get_platform_public_info()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb)
    from public.platform_settings
   where key in ('support_phone','support_whatsapp','support_email','support_hours','trial_enabled',
                 'receipt_issuer_name','receipt_issuer_details');
$$;

create or replace function public.admin_audit_log(p_category text default null, p_organization uuid default null,
                                                  p_limit integer default 50, p_offset integer default 0)
returns table (id bigint, category text, action text, actor_id uuid, actor_name text, organization_id uuid,
               organization_name text, target_type text, target_id text, details jsonb, created_at timestamptz, total bigint)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_category = 'security' then
    if not (private.has_platform_permission('platform.security.view') or private.has_platform_permission('platform.audit.view')) then
      perform private.require_platform_permission('platform.security.view');
    end if;
  else
    perform private.require_platform_permission('platform.audit.view');
  end if;
  return query
    select l.id, l.category, l.action, l.actor_id, p.full_name, l.organization_id, o.name, l.target_type, l.target_id,
           l.details, l.created_at, count(*) over ()
      from public.platform_audit_logs l
      left join public.profiles p on p.id = l.actor_id
      left join public.organizations o on o.id = l.organization_id
     where (p_category is null or l.category = p_category)
       and (p_organization is null or l.organization_id = p_organization)
     order by l.created_at desc, l.id desc
     limit least(greatest(coalesce(p_limit, 50), 1), 200) offset greatest(coalesce(p_offset, 0), 0);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_platform_admin(), private.has_platform_permission(text), private.mfa_satisfied()
  to authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.admin_me()', 'public.admin_list_admins()', 'public.admin_add_admin(text, text)',
    'public.admin_update_admin(uuid, text, text)', 'public.admin_remove_admin(uuid)', 'public.admin_list_roles()',
    'public.admin_list_platform_permissions()', 'public.admin_save_role(uuid, text, text, text, text[])',
    'public.admin_delete_role(uuid)', 'public.admin_get_settings()', 'public.admin_update_settings(jsonb)',
    'public.get_platform_public_info()', 'public.admin_audit_log(text, uuid, integer, integer)']
  loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end
$$;
