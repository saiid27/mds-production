-- =============================================================================
-- MDS ERP Production — Migration 1.1: phone-number identity
--
-- Merchants register and sign in with a phone number and password through
-- Supabase Auth's NATIVE phone provider (auth.users.phone). No passwords, OTP
-- codes or fake e-mail addresses are stored in public tables.
--
--   * profiles.phone mirrors the VERIFIED auth phone (E.164, '+' prefix) and is
--     no longer client-writable; profiles.phone_verified_at mirrors
--     auth.users.phone_confirmed_at.
--   * Invitations can target a phone number (verified on acceptance).
--   * Existing e-mail accounts are untouched: they keep signing in with e-mail
--     and may attach a phone number through Supabase Auth (phone_change OTP).
-- =============================================================================

alter table public.profiles
  add column phone_verified_at timestamptz,
  add column terms_accepted_at timestamptz,
  add column signup_intent     text check (signup_intent is null or signup_intent in ('trial','paid'));

-- Supabase stores auth.users.phone as digits without '+'. Canonical form here
-- is E.164 with '+'.
create or replace function private.e164(p_phone text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_phone is null or regexp_replace(p_phone, '[^0-9]', '', 'g') = '' then null
    else '+' || regexp_replace(p_phone, '[^0-9]', '', 'g')
  end;
$$;

-- Verified phone of the caller (null when the phone is not confirmed).
create or replace function private.current_verified_phone()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.e164(u.phone)
    from auth.users u
   where u.id = auth.uid() and u.phone_confirmed_at is not null;
$$;

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_meta   jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  v_lang   text  := coalesce(v_meta ->> 'preferred_language', 'fr');
  v_intent text  := v_meta ->> 'signup_intent';
begin
  insert into public.profiles (id, full_name, phone, phone_verified_at, preferred_language, terms_accepted_at, signup_intent)
  values (
    new.id,
    left(coalesce(v_meta ->> 'full_name', ''), 200),
    -- Only the auth phone is trusted; metadata phone is ignored.
    private.e164(new.phone),
    case when new.phone is not null then new.phone_confirmed_at end,
    case when v_lang in ('ar','fr','en') then v_lang else 'fr' end,
    case when v_meta ->> 'terms_accepted' = 'true' then now() end,
    case when v_intent in ('trial','paid') then v_intent end
  );
  return new;
end;
$$;

-- Keep the profile in step with phone verification / phone changes.
create or replace function private.handle_user_phone_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.profiles
     set phone             = private.e164(new.phone),
         phone_verified_at = case when new.phone is not null then new.phone_confirmed_at end
   where id = new.id;
  return new;
end;
$$;

create trigger on_auth_user_phone_changed
  after update of phone, phone_confirmed_at on auth.users
  for each row
  when (old.phone is distinct from new.phone or old.phone_confirmed_at is distinct from new.phone_confirmed_at)
  execute function private.handle_user_phone_change();

-- Backfill existing profiles from auth (development accounts are preserved).
update public.profiles p
   set phone = coalesce(private.e164(u.phone), p.phone),
       phone_verified_at = case when u.phone is not null then u.phone_confirmed_at end
  from auth.users u
 where u.id = p.id;

-- The phone number is an authentication identifier: it changes only through
-- Supabase Auth (OTP-verified), never through a profile update.
revoke update on public.profiles from authenticated;
grant update (full_name, preferred_language, avatar_path, last_organization_id) on public.profiles to authenticated;

-- -----------------------------------------------------------------------------
-- Invitations by phone number
-- -----------------------------------------------------------------------------
alter table public.invitations
  alter column email drop not null,
  add column phone text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  add constraint invitations_contact_required check (email is not null or phone is not null);
create unique index invitations_pending_phone_unique on public.invitations (organization_id, phone)
  where status = 'pending' and phone is not null;
grant select (phone) on public.invitations to authenticated;

create or replace function public.invite_member_by_phone(p_org uuid, p_phone text, p_role_id uuid, p_branch_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_id    uuid;
  v_phone text := private.e164(p_phone);
begin
  perform private.require_permission(p_org, 'org.members.manage');
  if v_phone is null or v_phone !~ '^\+[1-9][0-9]{6,14}$' then
    perform private.raise_app_error('invalid_phone');
  end if;
  if not exists (select 1 from public.roles where id = p_role_id and organization_id = p_org) then
    perform private.raise_app_error('role_not_found');
  end if;
  perform private.assert_can_grant_role(p_org, p_role_id);
  if exists (select 1 from public.organization_members m join auth.users u on u.id = m.user_id
              where m.organization_id = p_org and private.e164(u.phone) = v_phone) then
    perform private.raise_app_error('already_member');
  end if;
  update public.invitations set status = 'revoked'
   where organization_id = p_org and phone = v_phone and status = 'pending';
  insert into public.invitations (organization_id, phone, role_id, branch_id, token_hash, invited_by)
  values (p_org, v_phone, p_role_id, p_branch_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), auth.uid())
  returning id into v_id;
  perform private.write_audit(p_org, 'member.invite', 'invitations', v_id::text, null,
                              jsonb_build_object('phone', v_phone, 'role_id', p_role_id, 'branch_id', p_branch_id));
  return jsonb_build_object('invitation_id', v_id, 'token', v_token);
end;
$$;

create or replace function public.get_invitation(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  select * into v_inv from public.invitations
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if v_inv.id is null or v_inv.status <> 'pending' or v_inv.expires_at < now() then
    perform private.raise_app_error('invitation_invalid');
  end if;
  return jsonb_build_object(
    'organization_name', (select name from public.organizations where id = v_inv.organization_id),
    'role_key',          (select key from public.roles where id = v_inv.role_id),
    'role_name',         (select name from public.roles where id = v_inv.role_id),
    'email',             v_inv.email,
    'phone',             v_inv.phone,
    'expires_at',        v_inv.expires_at);
end;
$$;

-- E-mail invitations match the account e-mail; phone invitations match the
-- caller's VERIFIED phone number.
create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv    public.invitations;
  v_email  text;
  v_member uuid;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  select * into v_inv from public.invitations
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
   for update;
  if v_inv.id is null or v_inv.status <> 'pending' then
    perform private.raise_app_error('invitation_invalid');
  end if;
  if v_inv.expires_at < now() then
    update public.invitations set status = 'expired' where id = v_inv.id;
    perform private.raise_app_error('invitation_expired');
  end if;
  if v_inv.phone is not null then
    if private.current_verified_phone() is distinct from v_inv.phone then
      perform private.raise_app_error('invitation_phone_mismatch');
    end if;
  else
    select lower(email) into v_email from auth.users where id = auth.uid();
    if v_email is distinct from lower(v_inv.email) then
      perform private.raise_app_error('invitation_email_mismatch');
    end if;
  end if;

  insert into public.organization_members (organization_id, user_id, invited_by)
  values (v_inv.organization_id, auth.uid(), v_inv.invited_by)
  on conflict (organization_id, user_id) do update set status = 'active'
  returning id into v_member;
  insert into public.member_roles (organization_id, member_id, role_id, branch_id)
  values (v_inv.organization_id, v_member, v_inv.role_id, v_inv.branch_id)
  on conflict do nothing;
  update public.invitations set status = 'accepted', accepted_by = auth.uid() where id = v_inv.id;
  update public.profiles set last_organization_id = v_inv.organization_id where id = auth.uid();
  return v_inv.organization_id;
end;
$$;

-- Members list now carries the phone number as well.
drop function public.list_members(uuid);
create function public.list_members(p_org uuid)
returns table (member_id uuid, user_id uuid, email text, phone text, full_name text, is_owner boolean, status text,
               job_title text, created_at timestamptz, roles jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_member(p_org) then
    perform private.raise_app_error('not_a_member');
  end if;
  return query
    select m.id, m.user_id, u.email::text, private.e164(u.phone), p.full_name, m.is_owner, m.status, m.job_title, m.created_at,
           coalesce((select jsonb_agg(jsonb_build_object('role_id', r.id, 'key', r.key, 'name', r.name, 'branch_id', mr.branch_id))
                       from public.member_roles mr join public.roles r on r.id = mr.role_id
                      where mr.member_id = m.id), '[]'::jsonb)
      from public.organization_members m
      join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id
     where m.organization_id = p_org
     order by m.is_owner desc, m.created_at;
end;
$$;

revoke execute on all functions in schema private from public, anon;
revoke execute on function public.invite_member_by_phone(uuid, text, uuid, uuid), public.list_members(uuid) from public, anon;
grant execute on function public.invite_member_by_phone(uuid, text, uuid, uuid), public.list_members(uuid) to authenticated;
-- Helpers referenced by RLS policies / invoked as the calling role.
grant execute on function private.is_member(uuid), private.is_owner(uuid),
                          private.has_permission(uuid, text), private.has_branch_access(uuid, uuid),
                          private.is_platform_admin(), private.raise_app_error(text, text),
                          private.require_permission(uuid, text)
  to authenticated;
