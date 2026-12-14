-- =============================================================================
-- MDS ERP Production — Migration 0600: financial reporting functions
--   * aggregation happens in PostgreSQL; the browser receives summarised rows
--   * only POSTED entries are reported, in the organisation base currency
--   * all statements derive from the same journal lines, so they reconcile
--     with the general ledger by construction (verified by tests)
-- =============================================================================

create index if not exists journal_entries_posted_idx
  on public.journal_entries (organization_id, entry_date) where status = 'posted';

-- Posted lines in a date window (inclusive), optional branch filter.
create or replace function private.posted_lines(p_org uuid, p_from date, p_to date, p_branch uuid default null,
                                                p_exclude_closing boolean default false)
returns table (account_id uuid, base_debit numeric, base_credit numeric, entry_id uuid, entry_date date,
               cost_center_id uuid, branch_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select l.account_id, l.base_debit, l.base_credit, e.id, e.entry_date, l.cost_center_id, l.branch_id
    from public.journal_entries e
    join public.journal_entry_lines l on l.journal_entry_id = e.id
   where e.organization_id = p_org
     and e.status = 'posted'
     and (p_from is null or e.entry_date >= p_from)
     and (p_to   is null or e.entry_date <= p_to)
     and (p_branch is null or l.branch_id = p_branch)
     and (not p_exclude_closing or e.entry_type <> 'closing');
$$;

-- -----------------------------------------------------------------------------
-- Trial balance
-- -----------------------------------------------------------------------------
create or replace function public.report_trial_balance(p_org uuid, p_from date, p_to date, p_branch uuid default null,
                                                       p_exclude_closing boolean default false)
returns table (account_id uuid, code text, name text, name_translations jsonb, account_type public.account_type,
               account_subtype text, opening_debit numeric, opening_credit numeric, period_debit numeric,
               period_credit numeric, closing_debit numeric, closing_credit numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission(p_org, 'reports.view');
  if p_from is null or p_to is null or p_from > p_to then
    perform private.raise_app_error('invalid_date_range');
  end if;
  return query
  with opening as (
    select pl.account_id, sum(pl.base_debit) - sum(pl.base_credit) as net
      from private.posted_lines(p_org, null, p_from - 1, p_branch) pl group by pl.account_id),
  movement as (
    select pl.account_id, sum(pl.base_debit) as d, sum(pl.base_credit) as c
      from private.posted_lines(p_org, p_from, p_to, p_branch, p_exclude_closing) pl group by pl.account_id),
  combined as (
    select a.id, a.code, a.name, a.name_translations, a.account_type, a.account_subtype,
           coalesce(o.net, 0) as o_net, coalesce(m.d, 0) as m_d, coalesce(m.c, 0) as m_c
      from public.accounts a
      left join opening o  on o.account_id = a.id
      left join movement m on m.account_id = a.id
     where a.organization_id = p_org and (o.account_id is not null or m.account_id is not null))
  select c.id, c.code, c.name, c.name_translations, c.account_type, c.account_subtype,
         greatest(c.o_net, 0), greatest(-c.o_net, 0),
         c.m_d, c.m_c,
         greatest(c.o_net + c.m_d - c.m_c, 0), greatest(-(c.o_net + c.m_d - c.m_c), 0)
    from combined c
   order by c.code;
end;
$$;

-- -----------------------------------------------------------------------------
-- General ledger / account statement (paginated, running balance computed
-- across the whole range so later pages remain correct).
-- -----------------------------------------------------------------------------
create or replace function public.report_general_ledger(p_org uuid, p_account uuid, p_from date, p_to date,
                                                        p_branch uuid default null, p_limit integer default 200,
                                                        p_offset integer default 0)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_account public.accounts;
  v_opening numeric;
  v_rows    jsonb;
  v_total   integer;
  v_sum_d   numeric;
  v_sum_c   numeric;
  v_sign    integer;
begin
  perform private.require_permission(p_org, 'reports.view');
  select * into v_account from public.accounts where id = p_account and organization_id = p_org;
  if v_account.id is null then
    perform private.raise_app_error('account_not_found');
  end if;
  if p_from is null or p_to is null or p_from > p_to then
    perform private.raise_app_error('invalid_date_range');
  end if;
  -- Natural balance sign: debit-normal for assets/expenses, credit-normal otherwise.
  v_sign := case when v_account.account_type in ('asset','expense') then 1 else -1 end;

  select coalesce(sum(base_debit) - sum(base_credit), 0) into v_opening
    from private.posted_lines(p_org, null, p_from - 1, p_branch) where account_id = p_account;

  select count(*), coalesce(sum(base_debit), 0), coalesce(sum(base_credit), 0) into v_total, v_sum_d, v_sum_c
    from private.posted_lines(p_org, p_from, p_to, p_branch) where account_id = p_account;

  select coalesce(jsonb_agg(r order by r.rn), '[]'::jsonb) into v_rows from (
    select row_number() over w as rn,
           e.id as entry_id, e.entry_number, e.entry_date, e.entry_type, e.description as entry_description,
           l.description, l.debit, l.credit, e.currency_code, l.base_debit, l.base_credit, l.branch_id,
           v_sign * (v_opening + sum(l.base_debit - l.base_credit) over w) as running_balance
      from public.journal_entry_lines l
      join public.journal_entries e on e.id = l.journal_entry_id
     where l.account_id = p_account and e.organization_id = p_org and e.status = 'posted'
       and e.entry_date between p_from and p_to
       and (p_branch is null or l.branch_id = p_branch)
    window w as (order by e.entry_date, e.posted_at, e.entry_number, l.line_number
                 rows between unbounded preceding and current row)
    order by e.entry_date, e.posted_at, e.entry_number, l.line_number
    offset greatest(p_offset, 0) limit least(greatest(p_limit, 1), 1000)) r;

  return jsonb_build_object(
    'account', jsonb_build_object('id', v_account.id, 'code', v_account.code, 'name', v_account.name,
                                  'name_translations', v_account.name_translations, 'account_type', v_account.account_type),
    'opening_balance', v_sign * v_opening,
    'total_debit', v_sum_d,
    'total_credit', v_sum_c,
    'closing_balance', v_sign * (v_opening + v_sum_d - v_sum_c),
    'total_count', v_total,
    'lines', v_rows);
end;
$$;

-- -----------------------------------------------------------------------------
-- Income statement (closing entries excluded so year-end periods stay meaningful)
-- amount is in natural sign: revenue = credit - debit, expense = debit - credit.
-- -----------------------------------------------------------------------------
create or replace function public.report_income_statement(p_org uuid, p_from date, p_to date, p_branch uuid default null,
                                                          p_cost_center uuid default null)
returns table (account_id uuid, code text, name text, name_translations jsonb, account_type public.account_type,
               account_subtype text, amount numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission(p_org, 'reports.view');
  if p_from is null or p_to is null or p_from > p_to then
    perform private.raise_app_error('invalid_date_range');
  end if;
  return query
    select a.id, a.code, a.name, a.name_translations, a.account_type, a.account_subtype,
           case when a.account_type = 'revenue' then sum(pl.base_credit) - sum(pl.base_debit)
                else sum(pl.base_debit) - sum(pl.base_credit) end
      from private.posted_lines(p_org, p_from, p_to, p_branch, true) pl
      join public.accounts a on a.id = pl.account_id
     where a.account_type in ('revenue','expense')
       and (p_cost_center is null or pl.cost_center_id = p_cost_center)
     group by a.id
    having sum(pl.base_debit) <> 0 or sum(pl.base_credit) <> 0
     order by a.code;
end;
$$;

-- -----------------------------------------------------------------------------
-- Balance sheet at a date. Unclosed results (all revenue/expense balances
-- since inception) appear as a synthetic "current earnings" equity line, so
-- Assets = Liabilities + Equity holds by construction.
-- -----------------------------------------------------------------------------
create or replace function public.report_balance_sheet(p_org uuid, p_as_of date, p_branch uuid default null)
returns table (account_id uuid, code text, name text, name_translations jsonb, account_type public.account_type,
               account_subtype text, balance numeric)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission(p_org, 'reports.view');
  if p_as_of is null then
    perform private.raise_app_error('invalid_date_range');
  end if;
  return query
  with bal as (
    select pl.account_id, sum(pl.base_debit) - sum(pl.base_credit) as net
      from private.posted_lines(p_org, null, p_as_of, p_branch) pl group by pl.account_id)
  select a.id, a.code, a.name, a.name_translations, a.account_type, a.account_subtype,
         case when a.account_type = 'asset' then b.net else -b.net end
    from bal b join public.accounts a on a.id = b.account_id
   where a.account_type in ('asset','liability','equity') and b.net <> 0
  union all
  select null::uuid, null::text, 'current_earnings', '{}'::jsonb, 'equity'::public.account_type, 'current_earnings',
         coalesce(-sum(b.net), 0)
    from bal b join public.accounts a on a.id = b.account_id
   where a.account_type in ('revenue','expense')
  order by 5, 2 nulls last;
end;
$$;

-- -----------------------------------------------------------------------------
-- Dashboard summary (single round-trip, aggregated server-side).
-- -----------------------------------------------------------------------------
create or replace function public.dashboard_summary(p_org uuid, p_from date, p_to date, p_branch uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_pl      jsonb;
  v_bs      jsonb;
  v_monthly jsonb;
  v_expdist jsonb;
  v_pending integer;
  v_recent  jsonb;
  v_has     boolean;
begin
  perform private.require_permission(p_org, 'reports.view');
  if p_from is null or p_to is null or p_from > p_to then
    perform private.raise_app_error('invalid_date_range');
  end if;

  select exists (select 1 from public.journal_entries where organization_id = p_org and status = 'posted') into v_has;

  select jsonb_build_object(
           'revenue',        coalesce(sum(case when a.account_type = 'revenue' and a.account_subtype = 'operating_revenue' then pl.base_credit - pl.base_debit end), 0),
           'other_income',   coalesce(sum(case when a.account_subtype = 'other_income' then pl.base_credit - pl.base_debit end), 0),
           'cost_of_sales',  coalesce(sum(case when a.account_subtype = 'cost_of_sales' then pl.base_debit - pl.base_credit end), 0),
           'operating_expenses', coalesce(sum(case when a.account_subtype in ('operating_expense','depreciation_expense') then pl.base_debit - pl.base_credit end), 0),
           'other_expenses', coalesce(sum(case when a.account_subtype = 'other_expense' then pl.base_debit - pl.base_credit end), 0))
    into v_pl
    from private.posted_lines(p_org, p_from, p_to, p_branch, true) pl
    join public.accounts a on a.id = pl.account_id
   where a.account_type in ('revenue','expense');

  select jsonb_build_object(
           'cash',        coalesce(sum(case when a.account_subtype = 'cash' then pl.base_debit - pl.base_credit end), 0),
           'bank',        coalesce(sum(case when a.account_subtype = 'bank' then pl.base_debit - pl.base_credit end), 0),
           'receivables', coalesce(sum(case when a.account_subtype = 'receivable' then pl.base_debit - pl.base_credit end), 0),
           'payables',    coalesce(sum(case when a.account_subtype = 'payable' then pl.base_credit - pl.base_debit end), 0),
           'inventory',   coalesce(sum(case when a.account_subtype = 'inventory' then pl.base_debit - pl.base_credit end), 0),
           'tax_liabilities', coalesce(sum(case when a.account_subtype = 'tax_payable' then pl.base_credit - pl.base_debit end), 0),
           'total_assets',      coalesce(sum(case when a.account_type = 'asset' then pl.base_debit - pl.base_credit end), 0),
           'total_liabilities', coalesce(sum(case when a.account_type = 'liability' then pl.base_credit - pl.base_debit end), 0),
           'equity', coalesce(sum(case when a.account_type in ('equity','revenue','expense') then pl.base_credit - pl.base_debit end), 0))
    into v_bs
    from private.posted_lines(p_org, null, p_to, p_branch) pl
    join public.accounts a on a.id = pl.account_id;

  select coalesce(jsonb_agg(jsonb_build_object('month', m.month, 'revenue', m.revenue, 'expenses', m.expenses,
                                               'cash_in', m.cash_in, 'cash_out', m.cash_out) order by m.month), '[]'::jsonb)
    into v_monthly
    from (
      select to_char(date_trunc('month', pl.entry_date), 'YYYY-MM') as month,
             coalesce(sum(case when a.account_type = 'revenue' then pl.base_credit - pl.base_debit end), 0) as revenue,
             coalesce(sum(case when a.account_type = 'expense' then pl.base_debit - pl.base_credit end), 0) as expenses,
             coalesce(sum(case when a.account_subtype in ('cash','bank') then pl.base_debit end), 0) as cash_in,
             coalesce(sum(case when a.account_subtype in ('cash','bank') then pl.base_credit end), 0) as cash_out
        from private.posted_lines(p_org, p_from, p_to, p_branch, true) pl
        join public.accounts a on a.id = pl.account_id
       group by 1) m;

  select coalesce(jsonb_agg(x order by x.amount desc), '[]'::jsonb) into v_expdist from (
    select a.id as account_id, a.code, a.name, a.name_translations, sum(pl.base_debit - pl.base_credit) as amount
      from private.posted_lines(p_org, p_from, p_to, p_branch, true) pl
      join public.accounts a on a.id = pl.account_id
     where a.account_type = 'expense'
     group by a.id
    having sum(pl.base_debit - pl.base_credit) > 0
     order by amount desc
     limit 8) x;

  select count(*) into v_pending from public.journal_entries
   where organization_id = p_org and status in ('pending_approval','approved');

  select coalesce(jsonb_agg(r order by r.posted_at desc), '[]'::jsonb) into v_recent from (
    select id, entry_number, entry_date, description, base_total_debit as amount, entry_type, posted_at
      from public.journal_entries
     where organization_id = p_org and status = 'posted'
     order by posted_at desc limit 8) r;

  return jsonb_build_object('has_data', v_has, 'period', jsonb_build_object('from', p_from, 'to', p_to),
                            'profit_and_loss', v_pl, 'position', v_bs, 'monthly', v_monthly,
                            'expense_distribution', v_expdist, 'pending_approvals', v_pending,
                            'recent_entries', v_recent);
end;
$$;

-- -----------------------------------------------------------------------------
-- Integrity check (auditors / automated monitoring). Returns problems found;
-- an empty result means the ledger is internally consistent.
-- -----------------------------------------------------------------------------
create or replace function public.accounting_integrity_check(p_org uuid)
returns table (check_name text, entry_id uuid, detail text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.require_permission(p_org, 'reports.view');
  return query
    select 'unbalanced_posted_entry', e.id, format('debit=%s credit=%s', sum(l.base_debit), sum(l.base_credit))
      from public.journal_entries e join public.journal_entry_lines l on l.journal_entry_id = e.id
     where e.organization_id = p_org and e.status = 'posted'
     group by e.id having sum(l.base_debit) <> sum(l.base_credit) or sum(l.debit) <> sum(l.credit)
    union all
    select 'header_total_mismatch', e.id, format('header=%s lines=%s', e.base_total_debit, sum(l.base_debit))
      from public.journal_entries e join public.journal_entry_lines l on l.journal_entry_id = e.id
     where e.organization_id = p_org
     group by e.id having e.base_total_debit <> sum(l.base_debit) or e.base_total_credit <> sum(l.base_credit)
    union all
    select 'posted_outside_period', e.id, e.entry_date::text
      from public.journal_entries e join public.fiscal_periods p on p.id = e.fiscal_period_id
     where e.organization_id = p_org and e.status = 'posted' and e.entry_date not between p.start_date and p.end_date
    union all
    select 'trial_balance_unbalanced', null::uuid, format('debit=%s credit=%s', sum(l.base_debit), sum(l.base_credit))
      from public.journal_entries e join public.journal_entry_lines l on l.journal_entry_id = e.id
     where e.organization_id = p_org and e.status = 'posted'
    having sum(l.base_debit) <> sum(l.base_credit);
end;
$$;

revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_owner(uuid),
                          private.has_permission(uuid, text), private.has_branch_access(uuid, uuid),
                          private.is_platform_admin(), private.raise_app_error(text, text),
                          private.require_permission(uuid, text)
  to authenticated;

revoke execute on function
  public.report_trial_balance(uuid, date, date, uuid, boolean), public.report_general_ledger(uuid, uuid, date, date, uuid, integer, integer),
  public.report_income_statement(uuid, date, date, uuid, uuid), public.report_balance_sheet(uuid, date, uuid),
  public.dashboard_summary(uuid, date, date, uuid), public.accounting_integrity_check(uuid)
  from public, anon;
grant execute on function
  public.report_trial_balance(uuid, date, date, uuid, boolean), public.report_general_ledger(uuid, uuid, date, date, uuid, integer, integer),
  public.report_income_statement(uuid, date, date, uuid, uuid), public.report_balance_sheet(uuid, date, uuid),
  public.dashboard_summary(uuid, date, date, uuid), public.accounting_integrity_check(uuid)
  to authenticated;
