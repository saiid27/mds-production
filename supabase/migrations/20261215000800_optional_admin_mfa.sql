-- Explicit user-approved policy: admin MFA is optional. Active role, permission
-- and revoked-session checks remain mandatory for every administrative action.
create or replace function private.has_platform_permission(p_permission text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.session_allowed() and (exists (
    select 1
      from public.platform_admins a
      join public.platform_roles r on r.id = a.role_id
     where a.user_id = auth.uid()
       and a.status = 'active'
       and (r.key = 'super_admin'
            or exists (select 1 from public.platform_role_permissions rp
                        where rp.role_id = r.id and rp.permission_code = p_permission))));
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
  if not private.has_platform_permission(p_permission) then
    perform private.raise_app_error('permission_denied', p_permission);
  end if;
end;
$$;
