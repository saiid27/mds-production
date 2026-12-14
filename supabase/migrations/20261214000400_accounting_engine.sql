-- =============================================================================
-- MDS ERP Production — Migration 0400: double-entry accounting engine
--
-- Every function below:
--   * is SECURITY DEFINER with an empty search_path (fully-qualified names),
--   * authenticates the caller through auth.uid() (never a client-supplied id),
--   * checks organisation membership + the specific permission,
--   * recalculates every amount server-side (client totals are ignored),
--   * runs inside the caller's single transaction (atomic).
-- See ACCOUNTING_ENGINE.md for the business rules.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Internal helpers
-- -----------------------------------------------------------------------------
create or replace function private.currency_decimals(p_code char(3))
returns smallint
language sql
stable
set search_path = ''
as $$
  select decimal_places from public.currencies where code = p_code;
$$;

-- Rate converting 1 unit of p_currency into the organisation base currency.
-- MRU/MRO use the statutory fixed ratio 1 MRU = 10 MRO.
create or replace function private.resolve_exchange_rate(p_org uuid, p_currency char(3), p_date date)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_base char(3);
  v_rate numeric;
begin
  select base_currency into v_base from public.organizations where id = p_org;
  if p_currency = v_base then
    return 1;
  elsif p_currency = 'MRO' and v_base = 'MRU' then
    return 0.1;
  elsif p_currency = 'MRU' and v_base = 'MRO' then
    return 10;
  end if;
  select rate into v_rate
    from public.exchange_rates
   where organization_id = p_org and currency_code = p_currency and rate_date <= p_date
   order by rate_date desc
   limit 1;
  return v_rate; -- null when no rate is recorded
end;
$$;

create or replace function private.find_open_period(p_org uuid, p_date date, p_allow_closed boolean default false)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_period public.fiscal_periods;
  v_year_status text;
begin
  select p.* into v_period
    from public.fiscal_periods p
   where p.organization_id = p_org and p_date between p.start_date and p.end_date
   limit 1;
  if v_period.id is null then
    perform private.raise_app_error('no_fiscal_period', p_date::text);
  end if;
  select status into v_year_status from public.fiscal_years where id = v_period.fiscal_year_id;
  if not p_allow_closed and (v_period.status <> 'open' or v_year_status <> 'open') then
    perform private.raise_app_error('fiscal_period_closed', v_period.name);
  end if;
  return v_period.id;
end;
$$;

-- Idempotency: returns the stored response when the key was already used for
-- the same request, raises when reused for a different request.
create or replace function private.idempotency_lookup(p_org uuid, p_key text, p_operation text, p_request jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.idempotency_keys;
  v_hash text := encode(extensions.digest(coalesce(p_request::text, ''), 'sha256'), 'hex');
begin
  if p_key is null then
    return null;
  end if;
  -- Serialise concurrent requests carrying the same key.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || ':' || p_key, 0));
  select * into v_row from public.idempotency_keys where organization_id = p_org and idempotency_key = p_key;
  if v_row.idempotency_key is null then
    return null;
  end if;
  if v_row.operation <> p_operation or v_row.request_hash <> v_hash then
    perform private.raise_app_error('idempotency_key_reused');
  end if;
  return coalesce(v_row.response, '{}'::jsonb) || jsonb_build_object('idempotent_replay', true);
end;
$$;

create or replace function private.idempotency_store(p_org uuid, p_key text, p_operation text, p_request jsonb, p_response jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_key is null then
    return;
  end if;
  insert into public.idempotency_keys (organization_id, idempotency_key, operation, request_hash, response, created_by)
  values (p_org, p_key, p_operation, encode(extensions.digest(coalesce(p_request::text, ''), 'sha256'), 'hex'), p_response, auth.uid());
end;
$$;

-- Recomputes header totals from lines (single source of truth = lines).
create or replace function private.refresh_journal_totals(p_entry uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.journal_entries e
     set total_debit       = coalesce(t.d, 0),
         total_credit      = coalesce(t.c, 0),
         base_total_debit  = coalesce(t.bd, 0),
         base_total_credit = coalesce(t.bc, 0)
    from (select sum(debit) d, sum(credit) c, sum(base_debit) bd, sum(base_credit) bc
            from public.journal_entry_lines where journal_entry_id = p_entry) t
   where e.id = p_entry;
end;
$$;

-- Validates that an entry can be posted. Raises on the first violation.
create or replace function private.validate_journal_for_posting(p_entry public.journal_entries)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count       integer;
  v_d numeric; v_c numeric; v_bd numeric; v_bc numeric;
  v_bad_account text;
begin
  select count(*), coalesce(sum(debit),0), coalesce(sum(credit),0), coalesce(sum(base_debit),0), coalesce(sum(base_credit),0)
    into v_count, v_d, v_c, v_bd, v_bc
    from public.journal_entry_lines where journal_entry_id = p_entry.id;

  if v_count < 2 then
    perform private.raise_app_error('journal_min_two_lines');
  end if;
  if v_d <> v_c then
    perform private.raise_app_error('journal_unbalanced', format('debit=%s credit=%s', v_d, v_c));
  end if;
  if v_bd <> v_bc then
    perform private.raise_app_error('journal_unbalanced_base', format('debit=%s credit=%s', v_bd, v_bc));
  end if;
  if v_d = 0 then
    perform private.raise_app_error('journal_zero_amount');
  end if;

  select a.code into v_bad_account
    from public.journal_entry_lines l join public.accounts a on a.id = l.account_id
   where l.journal_entry_id = p_entry.id
     and (not a.is_postable
          -- inactive accounts may still be closed out or reversed
          or (not a.is_active and p_entry.entry_type not in ('closing','reversal')))
   limit 1;
  if v_bad_account is not null then
    perform private.raise_app_error('account_not_postable', v_bad_account);
  end if;

  select a.code into v_bad_account
    from public.journal_entry_lines l join public.accounts a on a.id = l.account_id
   where l.journal_entry_id = p_entry.id and a.currency_code is not null and a.currency_code <> p_entry.currency_code
   limit 1;
  if v_bad_account is not null then
    perform private.raise_app_error('account_currency_mismatch', v_bad_account);
  end if;

  -- Control accounts (AR, AP, inventory) are fed exclusively by sub-ledgers.
  if p_entry.entry_type in ('manual','opening','adjustment','accrual') then
    select a.code into v_bad_account
      from public.journal_entry_lines l join public.accounts a on a.id = l.account_id
     where l.journal_entry_id = p_entry.id and a.is_control
     limit 1;
    if v_bad_account is not null then
      perform private.raise_app_error('control_account_manual_posting', v_bad_account);
    end if;
  end if;
end;
$$;

-- Core posting routine. Caller is responsible for permission checks.
create or replace function private.post_entry(p_entry_id uuid, p_allow_closed_period boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry  public.journal_entries;
  v_period uuid;
  v_prefix text;
  v_seq    bigint;
  v_number text;
begin
  select * into v_entry from public.journal_entries where id = p_entry_id for update;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  if v_entry.status = 'posted' then
    return jsonb_build_object('id', v_entry.id, 'entry_number', v_entry.entry_number, 'status', 'posted', 'already_posted', true);
  end if;

  perform private.validate_journal_for_posting(v_entry);
  v_period := private.find_open_period(v_entry.organization_id, v_entry.entry_date, p_allow_closed_period);

  select journal_number_prefix into v_prefix from public.organization_settings where organization_id = v_entry.organization_id;
  v_seq := private.next_document_number(v_entry.organization_id, 'journal_entry', extract(year from v_entry.entry_date)::integer);
  v_number := format('%s-%s-%s', coalesce(v_prefix, 'JE'), extract(year from v_entry.entry_date)::integer, lpad(v_seq::text, 6, '0'));

  update public.journal_entries
     set status = 'posted',
         entry_number = v_number,
         fiscal_period_id = v_period,
         posted_by = auth.uid(),
         posted_at = now()
   where id = v_entry.id;

  perform private.write_audit(v_entry.organization_id, 'journal.post', 'journal_entries', v_entry.id::text, null,
          jsonb_build_object('entry_number', v_number, 'entry_date', v_entry.entry_date,
                             'total', v_entry.total_debit, 'currency', v_entry.currency_code));

  return jsonb_build_object('id', v_entry.id, 'entry_number', v_number, 'status', 'posted', 'already_posted', false);
end;
$$;

-- Inserts lines for a draft entry from a JSON array and recomputes amounts.
-- Base amounts are rounded per line; a residual rounding difference (only
-- possible for foreign-currency entries balanced in transaction currency) is
-- absorbed by the largest line on the lighter side, bounded by one minor unit
-- per line. See ACCOUNTING_ENGINE.md §Rounding.
create or replace function private.write_journal_lines(p_entry public.journal_entries, p_lines jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_line      jsonb;
  v_n         integer := 0;
  v_debit     numeric;
  v_credit    numeric;
  v_dec       smallint := private.currency_decimals(p_entry.currency_code);
  v_base_cur  char(3);
  v_base_dec  smallint;
  v_branch    uuid;
  v_diff      numeric;
  v_target    uuid;
  v_minor     numeric;
begin
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' then
    perform private.raise_app_error('journal_lines_required');
  end if;
  if jsonb_array_length(p_lines) > 500 then
    perform private.raise_app_error('journal_too_many_lines');
  end if;

  select base_currency into v_base_cur from public.organizations where id = p_entry.organization_id;
  v_base_dec := private.currency_decimals(v_base_cur);
  v_minor := power(10::numeric, -v_base_dec);

  delete from public.journal_entry_lines where journal_entry_id = p_entry.id;

  for v_line in select * from jsonb_array_elements(p_lines) loop
    v_n := v_n + 1;
    begin
      v_debit  := coalesce(nullif(v_line ->> 'debit', '')::numeric, 0);
      v_credit := coalesce(nullif(v_line ->> 'credit', '')::numeric, 0);
    exception when others then
      perform private.raise_app_error('invalid_amount', format('line %s', v_n));
    end;
    if v_debit < 0 or v_credit < 0 then
      perform private.raise_app_error('negative_amount', format('line %s', v_n));
    end if;
    if (v_debit > 0) = (v_credit > 0) then
      perform private.raise_app_error('line_debit_xor_credit', format('line %s', v_n));
    end if;
    if round(v_debit, v_dec) <> v_debit or round(v_credit, v_dec) <> v_credit then
      perform private.raise_app_error('amount_precision', format('line %s: max %s decimals', v_n, v_dec));
    end if;
    if v_debit >= 1e15 or v_credit >= 1e15 then
      perform private.raise_app_error('amount_too_large', format('line %s', v_n));
    end if;

    if nullif(v_line ->> 'account_id', '') is null then
      perform private.raise_app_error('account_required', format('line %s', v_n));
    end if;
    v_branch := coalesce(nullif(v_line ->> 'branch_id', '')::uuid, p_entry.branch_id);
    if not private.has_branch_access(p_entry.organization_id, v_branch) then
      perform private.raise_app_error('branch_access_denied', format('line %s', v_n));
    end if;

    -- Composite FKs guarantee every referenced record belongs to this org.
    insert into public.journal_entry_lines (
      organization_id, journal_entry_id, line_number, account_id, description,
      debit, credit, base_debit, base_credit, branch_id, cost_center_id, department_id)
    values (
      p_entry.organization_id, p_entry.id, v_n, (v_line ->> 'account_id')::uuid,
      nullif(left(v_line ->> 'description', 300), ''),
      v_debit, v_credit,
      round(v_debit * p_entry.exchange_rate, v_base_dec),
      round(v_credit * p_entry.exchange_rate, v_base_dec),
      v_branch,
      nullif(v_line ->> 'cost_center_id', '')::uuid,
      nullif(v_line ->> 'department_id', '')::uuid);
  end loop;

  -- Rounding residual for foreign-currency entries that balance in transaction currency.
  if p_entry.exchange_rate <> 1 then
    select sum(base_debit) - sum(base_credit) into v_diff
      from public.journal_entry_lines
     where journal_entry_id = p_entry.id
    having sum(debit) = sum(credit);
    if v_diff is not null and v_diff <> 0 and abs(v_diff) <= v_minor * v_n then
      if v_diff > 0 then
        select id into v_target from public.journal_entry_lines
         where journal_entry_id = p_entry.id and base_credit > 0 order by base_credit desc, line_number limit 1;
        update public.journal_entry_lines set base_credit = base_credit + v_diff where id = v_target;
      else
        select id into v_target from public.journal_entry_lines
         where journal_entry_id = p_entry.id and base_debit > 0 order by base_debit desc, line_number limit 1;
        update public.journal_entry_lines set base_debit = base_debit - v_diff where id = v_target;
      end if;
    end if;
  end if;

  perform private.refresh_journal_totals(p_entry.id);
end;
$$;

-- =============================================================================
-- Public RPCs
-- =============================================================================

-- Create or update a DRAFT journal entry.
-- p_entry: { id?, organization_id, entry_date, description, reference?, entry_type?,
--            currency_code?, exchange_rate?, branch_id?, lines: [ {account_id, debit, credit,
--            description?, branch_id?, cost_center_id?, department_id?} ] }
create or replace function public.save_journal_entry(p_entry jsonb, p_idempotency_key text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org      uuid := (p_entry ->> 'organization_id')::uuid;
  v_id       uuid := nullif(p_entry ->> 'id', '')::uuid;
  v_entry    public.journal_entries;
  v_type     public.journal_entry_type := coalesce(nullif(p_entry ->> 'entry_type', ''), 'manual')::public.journal_entry_type;
  v_date     date := (p_entry ->> 'entry_date')::date;
  v_currency char(3);
  v_rate     numeric;
  v_branch   uuid := nullif(p_entry ->> 'branch_id', '')::uuid;
  v_base     char(3);
  v_replay   jsonb;
  v_result   jsonb;
begin
  if v_org is null then
    perform private.raise_app_error('organization_required');
  end if;
  perform private.require_permission(v_org, 'accounting.journal.create');

  v_replay := private.idempotency_lookup(v_org, p_idempotency_key, 'save_journal_entry', p_entry);
  if v_replay is not null then
    return v_replay;
  end if;

  if v_type not in ('manual','opening','adjustment','accrual') then
    perform private.raise_app_error('journal_type_not_allowed', v_type::text);
  end if;
  if v_date is null then
    perform private.raise_app_error('entry_date_required');
  end if;
  if not private.has_branch_access(v_org, v_branch) then
    perform private.raise_app_error('branch_access_denied');
  end if;

  select coalesce(nullif(p_entry ->> 'currency_code', ''), o.base_currency) into v_currency
    from public.organizations o where o.id = v_org;
  if not exists (select 1 from public.currencies where code = v_currency and is_active) then
    perform private.raise_app_error('invalid_currency', v_currency);
  end if;

  -- Base currency (rate 1) and the statutory MRU/MRO ratio can never be
  -- overridden. For other currencies an explicit positive rate supplied by the
  -- user is an accepted business input; otherwise the latest recorded rate
  -- on or before the entry date is used.
  select base_currency into v_base from public.organizations where id = v_org;
  if v_currency = v_base or (v_currency in ('MRU','MRO') and v_base in ('MRU','MRO')) then
    v_rate := private.resolve_exchange_rate(v_org, v_currency, v_date);
  else
    v_rate := nullif(p_entry ->> 'exchange_rate', '')::numeric;
    if v_rate is not null and (v_rate <= 0 or v_rate >= 1e9) then
      perform private.raise_app_error('exchange_rate_invalid', v_currency);
    end if;
    v_rate := coalesce(v_rate, private.resolve_exchange_rate(v_org, v_currency, v_date));
    if v_rate is null then
      perform private.raise_app_error('exchange_rate_missing', v_currency);
    end if;
  end if;

  if v_id is null then
    insert into public.journal_entries (organization_id, branch_id, entry_date, entry_type, description, reference,
                                        currency_code, exchange_rate, created_by)
    values (v_org, v_branch, v_date, v_type, btrim(p_entry ->> 'description'), nullif(btrim(p_entry ->> 'reference'), ''),
            v_currency, v_rate, auth.uid())
    returning * into v_entry;
  else
    select * into v_entry from public.journal_entries where id = v_id and organization_id = v_org for update;
    if v_entry.id is null then
      perform private.raise_app_error('journal_not_found');
    end if;
    if v_entry.status <> 'draft' then
      perform private.raise_app_error('journal_not_editable');
    end if;
    update public.journal_entries
       set branch_id = v_branch, entry_date = v_date, entry_type = v_type,
           description = btrim(p_entry ->> 'description'), reference = nullif(btrim(p_entry ->> 'reference'), ''),
           currency_code = v_currency, exchange_rate = v_rate, rejection_reason = null
     where id = v_id
    returning * into v_entry;
  end if;

  perform private.write_journal_lines(v_entry, p_entry -> 'lines');
  select * into v_entry from public.journal_entries where id = v_entry.id;

  v_result := jsonb_build_object(
    'id', v_entry.id, 'status', v_entry.status,
    'total_debit', v_entry.total_debit, 'total_credit', v_entry.total_credit,
    'base_total_debit', v_entry.base_total_debit, 'base_total_credit', v_entry.base_total_credit,
    'exchange_rate', v_entry.exchange_rate,
    'balanced', v_entry.total_debit = v_entry.total_credit and v_entry.total_debit > 0);

  perform private.idempotency_store(v_org, p_idempotency_key, 'save_journal_entry', p_entry, v_result);
  perform private.write_audit(v_org, case when v_id is null then 'journal.create' else 'journal.update' end,
                              'journal_entries', v_entry.id::text, null, v_result);
  return v_result;
end;
$$;

create or replace function public.delete_journal_draft(p_entry_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.journal_entries;
begin
  select * into v_entry from public.journal_entries where id = p_entry_id for update;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  perform private.require_permission(v_entry.organization_id, 'accounting.journal.create');
  if v_entry.status <> 'draft' then
    perform private.raise_app_error('journal_not_deletable');
  end if;
  delete from public.journal_entry_lines where journal_entry_id = v_entry.id;
  delete from public.journal_entries where id = v_entry.id;
  perform private.write_audit(v_entry.organization_id, 'journal.delete_draft', 'journal_entries', v_entry.id::text,
                              to_jsonb(v_entry), null);
end;
$$;

-- Maker: draft -> pending_approval
create or replace function public.submit_journal_entry(p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.journal_entries;
begin
  select * into v_entry from public.journal_entries where id = p_entry_id for update;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  perform private.require_permission(v_entry.organization_id, 'accounting.journal.create');
  if v_entry.status <> 'draft' then
    perform private.raise_app_error('journal_invalid_transition');
  end if;
  perform private.validate_journal_for_posting(v_entry);
  update public.journal_entries
     set status = 'pending_approval', submitted_by = auth.uid(), submitted_at = now()
   where id = v_entry.id;
  perform private.write_audit(v_entry.organization_id, 'journal.submit', 'journal_entries', v_entry.id::text);
  return jsonb_build_object('id', v_entry.id, 'status', 'pending_approval');
end;
$$;

-- Checker: pending_approval -> approved (segregation of duties enforced).
create or replace function public.approve_journal_entry(p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.journal_entries;
  v_self  boolean;
begin
  select * into v_entry from public.journal_entries where id = p_entry_id for update;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  perform private.require_permission(v_entry.organization_id, 'accounting.journal.approve');
  if v_entry.status <> 'pending_approval' then
    perform private.raise_app_error('journal_invalid_transition');
  end if;
  select allow_self_approval into v_self from public.organization_settings where organization_id = v_entry.organization_id;
  if not coalesce(v_self, false) and auth.uid() in (v_entry.created_by, v_entry.submitted_by) then
    perform private.raise_app_error('self_approval_forbidden');
  end if;
  update public.journal_entries set status = 'approved', approved_by = auth.uid(), approved_at = now()
   where id = v_entry.id;
  perform private.write_audit(v_entry.organization_id, 'journal.approve', 'journal_entries', v_entry.id::text);
  return jsonb_build_object('id', v_entry.id, 'status', 'approved');
end;
$$;

create or replace function public.reject_journal_entry(p_entry_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.journal_entries;
begin
  select * into v_entry from public.journal_entries where id = p_entry_id for update;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  perform private.require_permission(v_entry.organization_id, 'accounting.journal.approve');
  if v_entry.status not in ('pending_approval','approved') then
    perform private.raise_app_error('journal_invalid_transition');
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    perform private.raise_app_error('rejection_reason_required');
  end if;
  update public.journal_entries
     set status = 'draft', rejection_reason = left(btrim(p_reason), 500),
         submitted_by = null, submitted_at = null, approved_by = null, approved_at = null
   where id = v_entry.id;
  perform private.write_audit(v_entry.organization_id, 'journal.reject', 'journal_entries', v_entry.id::text,
                              null, jsonb_build_object('reason', p_reason));
  return jsonb_build_object('id', v_entry.id, 'status', 'draft');
end;
$$;

-- Post: draft|approved -> posted. When the organisation requires approval,
-- only approved entries may be posted. Posting twice is a no-op (idempotent).
create or replace function public.post_journal_entry(p_entry_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry    public.journal_entries;
  v_required boolean;
begin
  select * into v_entry from public.journal_entries where id = p_entry_id for update;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  perform private.require_permission(v_entry.organization_id, 'accounting.journal.post');
  if not private.has_branch_access(v_entry.organization_id, v_entry.branch_id) then
    perform private.raise_app_error('branch_access_denied');
  end if;
  if v_entry.status = 'posted' then
    return jsonb_build_object('id', v_entry.id, 'entry_number', v_entry.entry_number, 'status', 'posted', 'already_posted', true);
  end if;
  select require_journal_approval into v_required from public.organization_settings where organization_id = v_entry.organization_id;
  if coalesce(v_required, false) and v_entry.status <> 'approved' then
    perform private.raise_app_error('approval_required');
  end if;
  if v_entry.status not in ('draft','approved') then
    perform private.raise_app_error('journal_invalid_transition');
  end if;
  return private.post_entry(v_entry.id);
end;
$$;

-- Reversal: creates and posts a mirror entry. Base amounts are mirrored
-- exactly (not re-converted) so the reversal nets the original to zero.
create or replace function public.reverse_journal_entry(p_entry_id uuid, p_reversal_date date, p_reason text,
                                                        p_idempotency_key text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry   public.journal_entries;
  v_new     public.journal_entries;
  v_replay  jsonb;
  v_result  jsonb;
  v_request jsonb := jsonb_build_object('entry', p_entry_id, 'date', p_reversal_date, 'reason', p_reason);
begin
  select * into v_entry from public.journal_entries where id = p_entry_id for update;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  perform private.require_permission(v_entry.organization_id, 'accounting.journal.reverse');

  v_replay := private.idempotency_lookup(v_entry.organization_id, p_idempotency_key, 'reverse_journal_entry', v_request);
  if v_replay is not null then
    return v_replay;
  end if;

  if v_entry.status <> 'posted' then
    perform private.raise_app_error('journal_not_posted');
  end if;
  if v_entry.reversed_by_id is not null then
    perform private.raise_app_error('journal_already_reversed');
  end if;
  if v_entry.entry_type = 'closing' then
    perform private.raise_app_error('closing_entry_reverse_via_reopen');
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    perform private.raise_app_error('reversal_reason_required');
  end if;
  if p_reversal_date is null or p_reversal_date < v_entry.entry_date then
    perform private.raise_app_error('reversal_date_invalid');
  end if;
  if not private.has_branch_access(v_entry.organization_id, v_entry.branch_id) then
    perform private.raise_app_error('branch_access_denied');
  end if;

  insert into public.journal_entries (organization_id, branch_id, entry_date, entry_type, description, reference,
                                      source_type, source_id, currency_code, exchange_rate, reversal_of_id, created_by)
  values (v_entry.organization_id, v_entry.branch_id, p_reversal_date, 'reversal',
          left(format('Reversal of %s — %s', v_entry.entry_number, btrim(p_reason)), 500),
          v_entry.entry_number, v_entry.source_type, v_entry.source_id,
          v_entry.currency_code, v_entry.exchange_rate, v_entry.id, auth.uid())
  returning * into v_new;

  insert into public.journal_entry_lines (organization_id, journal_entry_id, line_number, account_id, description,
                                          debit, credit, base_debit, base_credit, branch_id, cost_center_id,
                                          department_id, project_id, partner_type, partner_id)
  select organization_id, v_new.id, line_number, account_id, description,
         credit, debit, base_credit, base_debit, branch_id, cost_center_id, department_id, project_id, partner_type, partner_id
    from public.journal_entry_lines where journal_entry_id = v_entry.id;

  perform private.refresh_journal_totals(v_new.id);
  v_result := private.post_entry(v_new.id);
  update public.journal_entries set reversed_by_id = v_new.id where id = v_entry.id;

  perform private.write_audit(v_entry.organization_id, 'journal.reverse', 'journal_entries', v_entry.id::text, null,
                              jsonb_build_object('reversal_id', v_new.id, 'reason', p_reason));
  v_result := v_result || jsonb_build_object('reversal_of', v_entry.id);
  perform private.idempotency_store(v_entry.organization_id, p_idempotency_key, 'reverse_journal_entry', v_request, v_result);
  return v_result;
end;
$$;

-- Duplicate any entry as a new draft (used for corrections and recurring work).
create or replace function public.duplicate_journal_entry(p_entry_id uuid, p_entry_date date default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_entry public.journal_entries;
  v_new   uuid;
begin
  select * into v_entry from public.journal_entries where id = p_entry_id;
  if v_entry.id is null then
    perform private.raise_app_error('journal_not_found');
  end if;
  perform private.require_permission(v_entry.organization_id, 'accounting.journal.create');
  if v_entry.entry_type not in ('manual','opening','adjustment','accrual') then
    perform private.raise_app_error('journal_type_not_allowed', v_entry.entry_type::text);
  end if;
  insert into public.journal_entries (organization_id, branch_id, entry_date, entry_type, description, reference,
                                      currency_code, exchange_rate, created_by)
  values (v_entry.organization_id, v_entry.branch_id, coalesce(p_entry_date, current_date), v_entry.entry_type,
          v_entry.description, v_entry.reference, v_entry.currency_code,
          coalesce(private.resolve_exchange_rate(v_entry.organization_id, v_entry.currency_code, coalesce(p_entry_date, current_date)), v_entry.exchange_rate),
          auth.uid())
  returning id into v_new;
  perform private.write_journal_lines(
    (select e from public.journal_entries e where e.id = v_new),
    (select jsonb_agg(jsonb_build_object('account_id', account_id, 'description', description, 'debit', debit, 'credit', credit,
                                         'branch_id', branch_id, 'cost_center_id', cost_center_id, 'department_id', department_id)
                      order by line_number)
       from public.journal_entry_lines where journal_entry_id = v_entry.id));
  perform private.write_audit(v_entry.organization_id, 'journal.duplicate', 'journal_entries', v_new::text, null,
                              jsonb_build_object('source', v_entry.id));
  return v_new;
end;
$$;

-- =============================================================================
-- Fiscal years & periods
-- =============================================================================
create or replace function private.create_fiscal_year_internal(p_org uuid, p_start date, p_end date, p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year   uuid;
  v_cursor date := p_start;
  v_n      integer := 0;
  v_pend   date;
begin
  insert into public.fiscal_years (organization_id, name, start_date, end_date)
  values (p_org, p_name, p_start, p_end)
  returning id into v_year;

  while v_cursor <= p_end loop
    v_n := v_n + 1;
    v_pend := least((date_trunc('month', v_cursor) + interval '1 month - 1 day')::date, p_end);
    insert into public.fiscal_periods (organization_id, fiscal_year_id, period_number, name, start_date, end_date)
    values (p_org, v_year, v_n, to_char(v_cursor, 'YYYY-MM'), v_cursor, v_pend);
    v_cursor := v_pend + 1;
  end loop;
  return v_year;
end;
$$;

create or replace function public.create_fiscal_year(p_org uuid, p_start date, p_end date default null, p_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_end  date := coalesce(p_end, (p_start + interval '1 year - 1 day')::date);
  v_year uuid;
begin
  perform private.require_permission(p_org, 'accounting.periods.manage');
  if p_start is null then
    perform private.raise_app_error('start_date_required');
  end if;
  perform pg_advisory_xact_lock(hashtextextended('fiscal_year:' || p_org::text, 0));
  v_year := private.create_fiscal_year_internal(p_org, p_start, v_end,
              coalesce(nullif(btrim(p_name), ''),
                       case when extract(year from p_start) = extract(year from v_end) then 'FY ' || extract(year from p_start)
                            else 'FY ' || extract(year from p_start) || '-' || extract(year from v_end) end));
  return v_year;
end;
$$;

create or replace function public.set_fiscal_period_status(p_period_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_period public.fiscal_periods;
  v_year   public.fiscal_years;
  v_open_drafts integer;
begin
  select * into v_period from public.fiscal_periods where id = p_period_id for update;
  if v_period.id is null then
    perform private.raise_app_error('period_not_found');
  end if;
  perform private.require_permission(v_period.organization_id, 'accounting.periods.manage');
  select * into v_year from public.fiscal_years where id = v_period.fiscal_year_id;
  if v_year.status = 'closed' then
    perform private.raise_app_error('fiscal_year_closed');
  end if;
  if p_status not in ('open','closed') then
    perform private.raise_app_error('invalid_status');
  end if;
  if p_status = 'closed' then
    select count(*) into v_open_drafts from public.journal_entries
     where organization_id = v_period.organization_id and status in ('pending_approval','approved')
       and entry_date between v_period.start_date and v_period.end_date;
    if v_open_drafts > 0 then
      perform private.raise_app_error('period_has_pending_entries', v_open_drafts::text);
    end if;
  end if;
  update public.fiscal_periods
     set status = p_status,
         closed_by = case when p_status = 'closed' then auth.uid() end,
         closed_at = case when p_status = 'closed' then now() end
   where id = v_period.id;
end;
$$;

-- Year-end closing: transfers the net balance of every revenue and expense
-- account to retained earnings through a posted 'closing' entry, then locks
-- all periods. Reopening reverses that entry.
create or replace function public.close_fiscal_year(p_year_id uuid, p_retained_earnings_account uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year     public.fiscal_years;
  v_base     char(3);
  v_re       public.accounts;
  v_entry    uuid;
  v_lines    jsonb;
  v_net      numeric;
  v_pending  integer;
begin
  select * into v_year from public.fiscal_years where id = p_year_id for update;
  if v_year.id is null then
    perform private.raise_app_error('fiscal_year_not_found');
  end if;
  perform private.require_permission(v_year.organization_id, 'accounting.periods.manage');
  if v_year.status = 'closed' then
    perform private.raise_app_error('fiscal_year_closed');
  end if;
  if exists (select 1 from public.fiscal_years
              where organization_id = v_year.organization_id and end_date < v_year.start_date and status = 'open') then
    perform private.raise_app_error('previous_year_open');
  end if;
  select count(*) into v_pending from public.journal_entries
   where organization_id = v_year.organization_id and status <> 'posted'
     and entry_date between v_year.start_date and v_year.end_date;
  if v_pending > 0 then
    perform private.raise_app_error('year_has_unposted_entries', v_pending::text);
  end if;

  select * into v_re from public.accounts
   where organization_id = v_year.organization_id
     and id = coalesce(p_retained_earnings_account,
                       (select retained_earnings_account_id from public.organization_settings where organization_id = v_year.organization_id));
  if v_re.id is null or v_re.account_subtype <> 'retained_earnings' or not v_re.is_postable or not v_re.is_active then
    perform private.raise_app_error('retained_earnings_account_required');
  end if;
  select base_currency into v_base from public.organizations where id = v_year.organization_id;

  -- One line per P&L account with a non-zero balance for the year, closing it to zero.
  with bal as (
    select l.account_id, sum(l.base_debit) - sum(l.base_credit) as net
      from public.journal_entry_lines l
      join public.journal_entries e on e.id = l.journal_entry_id
      join public.accounts a on a.id = l.account_id
     where e.organization_id = v_year.organization_id and e.status = 'posted'
       and e.entry_date between v_year.start_date and v_year.end_date
       and a.account_type in ('revenue','expense')
     group by l.account_id
    having sum(l.base_debit) - sum(l.base_credit) <> 0)
  select jsonb_agg(jsonb_build_object('account_id', account_id,
                                      'debit',  case when net < 0 then -net else 0 end,
                                      'credit', case when net > 0 then  net else 0 end)),
         coalesce(sum(net), 0)
    into v_lines, v_net
    from bal;

  if v_lines is not null then
    -- Net P&L to retained earnings: v_net > 0 means a net loss (debit balance).
    if v_net <> 0 then
      v_lines := v_lines || jsonb_build_array(jsonb_build_object('account_id', v_re.id,
                                      'debit',  case when v_net > 0 then v_net else 0 end,
                                      'credit', case when v_net < 0 then -v_net else 0 end));
    end if;
    insert into public.journal_entries (organization_id, entry_date, entry_type, description, currency_code, exchange_rate, created_by)
    values (v_year.organization_id, v_year.end_date, 'closing', 'Closing entry ' || v_year.name, v_base, 1, auth.uid())
    returning id into v_entry;
    perform private.write_journal_lines((select e from public.journal_entries e where e.id = v_entry), v_lines);
    perform private.post_entry(v_entry, true);
  end if;

  update public.fiscal_periods set status = 'closed', closed_by = auth.uid(), closed_at = now()
   where fiscal_year_id = v_year.id and status = 'open';
  update public.fiscal_years
     set status = 'closed', closing_entry_id = v_entry, closed_by = auth.uid(), closed_at = now()
   where id = v_year.id;

  perform private.write_audit(v_year.organization_id, 'fiscal_year.close', 'fiscal_years', v_year.id::text, null,
                              jsonb_build_object('closing_entry_id', v_entry, 'net_result', -v_net));
  return jsonb_build_object('fiscal_year_id', v_year.id, 'closing_entry_id', v_entry, 'net_result', -v_net);
end;
$$;

create or replace function public.reopen_fiscal_year(p_year_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_year    public.fiscal_years;
  v_closing public.journal_entries;
  v_rev     uuid;
begin
  select * into v_year from public.fiscal_years where id = p_year_id for update;
  if v_year.id is null then
    perform private.raise_app_error('fiscal_year_not_found');
  end if;
  perform private.require_permission(v_year.organization_id, 'accounting.periods.manage');
  if v_year.status <> 'closed' then
    perform private.raise_app_error('fiscal_year_not_closed');
  end if;
  if coalesce(btrim(p_reason), '') = '' then
    perform private.raise_app_error('reason_required');
  end if;
  if exists (select 1 from public.fiscal_years
              where organization_id = v_year.organization_id and start_date > v_year.end_date and status = 'closed') then
    perform private.raise_app_error('later_year_closed');
  end if;

  if v_year.closing_entry_id is not null then
    select * into v_closing from public.journal_entries where id = v_year.closing_entry_id;
    insert into public.journal_entries (organization_id, entry_date, entry_type, description, reference, currency_code,
                                        exchange_rate, reversal_of_id, created_by)
    values (v_year.organization_id, v_year.end_date, 'reversal',
            left('Reopening ' || v_year.name || ' — ' || btrim(p_reason), 500), v_closing.entry_number,
            v_closing.currency_code, 1, v_closing.id, auth.uid())
    returning id into v_rev;
    insert into public.journal_entry_lines (organization_id, journal_entry_id, line_number, account_id, debit, credit, base_debit, base_credit)
    select organization_id, v_rev, line_number, account_id, credit, debit, base_credit, base_debit
      from public.journal_entry_lines where journal_entry_id = v_closing.id;
    perform private.refresh_journal_totals(v_rev);
    perform private.post_entry(v_rev, true);
    update public.journal_entries set reversed_by_id = v_rev where id = v_closing.id;
  end if;

  update public.fiscal_years set status = 'open', closing_entry_id = null, closed_by = null, closed_at = null
   where id = v_year.id;
  update public.fiscal_periods set status = 'open', closed_by = null, closed_at = null
   where fiscal_year_id = v_year.id
     and id = (select id from public.fiscal_periods where fiscal_year_id = v_year.id order by period_number desc limit 1);

  perform private.write_audit(v_year.organization_id, 'fiscal_year.reopen', 'fiscal_years', v_year.id::text, null,
                              jsonb_build_object('reason', p_reason, 'reversal_entry_id', v_rev));
  return jsonb_build_object('fiscal_year_id', v_year.id, 'reversal_entry_id', v_rev);
end;
$$;

-- =============================================================================
-- Privileges: only the public RPCs are callable by authenticated users.
-- =============================================================================
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_owner(uuid),
                          private.has_permission(uuid, text), private.has_branch_access(uuid, uuid),
                          private.is_platform_admin(), private.raise_app_error(text, text),
                          private.require_permission(uuid, text)
  to authenticated;

revoke execute on function
  public.save_journal_entry(jsonb, text), public.delete_journal_draft(uuid), public.submit_journal_entry(uuid),
  public.approve_journal_entry(uuid), public.reject_journal_entry(uuid, text), public.post_journal_entry(uuid),
  public.reverse_journal_entry(uuid, date, text, text), public.duplicate_journal_entry(uuid, date),
  public.create_fiscal_year(uuid, date, date, text), public.set_fiscal_period_status(uuid, text),
  public.close_fiscal_year(uuid, uuid), public.reopen_fiscal_year(uuid, text)
  from public, anon;
grant execute on function
  public.save_journal_entry(jsonb, text), public.delete_journal_draft(uuid), public.submit_journal_entry(uuid),
  public.approve_journal_entry(uuid), public.reject_journal_entry(uuid, text), public.post_journal_entry(uuid),
  public.reverse_journal_entry(uuid, date, text, text), public.duplicate_journal_entry(uuid, date),
  public.create_fiscal_year(uuid, date, date, text), public.set_fiscal_period_status(uuid, text),
  public.close_fiscal_year(uuid, uuid), public.reopen_fiscal_year(uuid, text)
  to authenticated;
