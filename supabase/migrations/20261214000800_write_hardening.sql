-- =============================================================================
-- Write-path hardening (found by supabase/tests/40_client_writes.test.sql)
--
-- 1. organization_id is immutable on every tenant table (defence in depth: a
--    member holding permissions in two organizations could otherwise move a
--    row from one tenant to another with a plain UPDATE).
-- 2. Direct client writes are limited to explicit column lists, so privileged
--    columns (organization_id on update, is_system, is_control,
--    is_headquarters, created_by, timestamps) are never client-writable.
-- 3. Exchange rates are written through a validated RPC instead of a table
--    upsert (PostgREST upserts rewrite every column, including the tenant key).
-- 4. The headquarters branch cannot be deactivated.
-- =============================================================================

-- 1. Tenant key immutability ---------------------------------------------------
create or replace function private.forbid_tenant_change()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.organization_id is distinct from old.organization_id then
    perform private.raise_app_error('immutable_record', tg_table_name || '.organization_id');
  end if;
  return new;
end
$$;

do $$
declare
  r record;
begin
  for r in
    select c.table_name
      from information_schema.columns c
      join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
     where c.table_schema = 'public'
       and c.column_name = 'organization_id'
       and t.table_type = 'BASE TABLE'
       and c.table_name <> 'audit_logs'          -- already fully immutable
  loop
    execute format(
      'create trigger %I before update on public.%I for each row execute function private.forbid_tenant_change()',
      r.table_name || '_tenant_immutable', r.table_name);
  end loop;
end
$$;

-- 2. Column-level write privileges for direct client writes ---------------------
revoke insert, update on public.accounts from authenticated;
grant insert (organization_id, code, name, name_translations, account_type, account_subtype, parent_id, description,
              is_postable, currency_code, is_active)
  on public.accounts to authenticated;
grant update (code, name, name_translations, account_subtype, parent_id, description, is_postable, currency_code, is_active)
  on public.accounts to authenticated;

revoke insert, update on public.cost_centers from authenticated;
grant insert (organization_id, code, name, parent_id, is_active) on public.cost_centers to authenticated;
grant update (code, name, parent_id, is_active) on public.cost_centers to authenticated;

revoke insert, update on public.departments from authenticated;
grant insert (organization_id, code, name, parent_id, is_active) on public.departments to authenticated;
grant update (code, name, parent_id, is_active) on public.departments to authenticated;

revoke insert, update on public.branches from authenticated;
grant insert (organization_id, code, name, city, address, phone, is_active) on public.branches to authenticated;
grant update (code, name, city, address, phone, is_active) on public.branches to authenticated;

revoke update on public.profiles from authenticated;
grant update (full_name, phone, preferred_language, avatar_path, last_organization_id) on public.profiles to authenticated;

-- 3. Exchange rates via RPC only ----------------------------------------------
revoke insert, update, delete on public.exchange_rates from authenticated;

create or replace function public.save_exchange_rate(p_org uuid, p_currency text, p_rate_date date, p_rate numeric)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_base public.organizations.base_currency%type;
  v_id   uuid;
begin
  perform private.require_permission(p_org, 'accounting.rates.manage');
  select base_currency into v_base from public.organizations where id = p_org;

  if p_currency is null or not exists (select 1 from public.currencies where code = p_currency and is_active) then
    perform private.raise_app_error('invalid_currency', p_currency);
  end if;
  -- The base currency and the fixed MRU/MRO pair never use recorded rates.
  if p_currency = v_base or (p_currency in ('MRU','MRO') and v_base in ('MRU','MRO')) then
    perform private.raise_app_error('exchange_rate_not_applicable', p_currency);
  end if;
  if p_rate_date is null then
    perform private.raise_app_error('rate_date_required');
  end if;
  if p_rate is null or p_rate <= 0 then
    perform private.raise_app_error('exchange_rate_invalid');
  end if;
  if p_rate <> round(p_rate, 10) or p_rate >= 10000000000 then
    perform private.raise_app_error('amount_precision', p_rate::text);
  end if;

  insert into public.exchange_rates as er (organization_id, currency_code, rate_date, rate, source, created_by)
  values (p_org, p_currency, p_rate_date, p_rate, 'manual', auth.uid())
  on conflict (organization_id, currency_code, rate_date)
  do update set rate = excluded.rate, source = excluded.source, created_by = excluded.created_by
  returning er.id into v_id;

  return v_id;  -- audited by the exchange_rates_audit trigger
end
$$;

revoke execute on function public.save_exchange_rate(uuid, text, date, numeric) from public, anon;
grant execute on function public.save_exchange_rate(uuid, text, date, numeric) to authenticated;

-- 4. Headquarters stays active --------------------------------------------------
create or replace function private.branches_guard()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.is_headquarters and not new.is_active then
    perform private.raise_app_error('headquarters_cannot_be_deactivated');
  end if;
  return new;
end
$$;

create trigger branches_guard before update on public.branches
  for each row execute function private.branches_guard();

-- 5. An organization's logo must live in its own storage folder -----------------
alter table public.organizations
  add constraint organizations_logo_path_own_folder
  check (logo_path is null or logo_path like id::text || '/branding/%');
