-- Revoke refresh sessions and immediately deny their existing JWTs in ERP RLS.
create table private.revoked_sessions (
  session_id uuid primary key,
  user_id uuid not null,
  revoked_at timestamptz not null default now()
);
revoke all on private.revoked_sessions from public, anon, authenticated;

create or replace function private.session_allowed()
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from private.revoked_sessions r
    where r.session_id::text = auth.jwt() ->> 'session_id' and r.user_id = auth.uid());
$$;
revoke all on function private.session_allowed() from public, anon;
grant execute on function private.session_allowed() to authenticated;

create or replace function private.is_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_allowed() and (exists (
    select 1
      from public.organization_members m
      join public.organizations o on o.id = m.organization_id
     where m.organization_id = p_org
       and m.user_id = auth.uid()
       and m.status = 'active'
       and o.status <> 'archived'));
$$;

create or replace function private.is_owner(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_allowed() and (exists (
    select 1 from public.organization_members m
     where m.organization_id = p_org and m.user_id = auth.uid()
       and m.status = 'active' and m.is_owner));
$$;

create or replace function private.has_role_permission(p_org uuid, p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_allowed() and (exists (
    select 1 from public.organization_members m
      join public.organizations o on o.id = m.organization_id and o.status <> 'archived'
     where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
       and (m.is_owner or exists (
             select 1 from public.member_roles mr
               join public.role_permissions rp on rp.role_id = mr.role_id
              where mr.member_id = m.id and rp.permission_code = p_permission))));
$$;

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_allowed() and (exists (select 1 from public.platform_admins where user_id = auth.uid() and status = 'active'));
$$;

create or replace function private.has_platform_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_allowed() and (private.mfa_satisfied() and exists (
    select 1
      from public.platform_admins a
      join public.platform_roles r on r.id = a.role_id
     where a.user_id = auth.uid()
       and a.status = 'active'
       and (r.key = 'super_admin'
            or exists (select 1 from public.platform_role_permissions rp
                        where rp.role_id = r.id and rp.permission_code = p_permission))));
$$;

create or replace function public.admin_revoke_merchant_sessions(p_org uuid, p_reason text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_count integer;
begin
  perform private.require_platform_permission('platform.merchants.manage');
  if char_length(btrim(coalesce(p_reason, ''))) < 3 or char_length(p_reason) > 500 then
    perform private.raise_app_error('reason_required');
  end if;
  if not exists(select 1 from public.organizations where id = p_org) then
    perform private.raise_app_error('organization_not_found');
  end if;
  -- Target merchant members only; platform administrators are managed separately.
  insert into private.revoked_sessions(session_id, user_id)
    select s.id, s.user_id from auth.sessions s
    where exists(select 1 from public.organization_members m
      where m.organization_id = p_org and m.user_id = s.user_id)
      and not exists(select 1 from public.platform_admins a where a.user_id = s.user_id)
    on conflict do nothing;
  get diagnostics v_count = row_count;
  delete from auth.refresh_tokens t using private.revoked_sessions r
    where t.session_id = r.session_id and exists(select 1 from public.organization_members m
      where m.organization_id = p_org and m.user_id = r.user_id);
  delete from auth.sessions s using private.revoked_sessions r
    where s.id = r.session_id and exists(select 1 from public.organization_members m
      where m.organization_id = p_org and m.user_id = r.user_id);
  perform private.platform_audit('security','merchant.sessions_revoked','organization',p_org::text,p_org,
    jsonb_build_object('reason', btrim(p_reason), 'session_count', v_count));
  return v_count;
end;
$$;
revoke all on function public.admin_revoke_merchant_sessions(uuid,text) from public, anon;
grant execute on function public.admin_revoke_merchant_sessions(uuid,text) to authenticated;
