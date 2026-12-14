-- =============================================================================
-- Financial reports reconcile with the ledger — fixture with known results.
--
--   Opening   Dr Bank 100,000.00          Cr Capital 100,000.00
--   Sale      Dr Cash  25,000.00          Cr Service revenue 25,000.00
--   Rent      Dr Rent   8,000.00          Cr Bank 8,000.00
--   Salaries  Dr Salaries 12,000.00       Cr Bank 12,000.00
--   Misc      Dr Cash     500.00          Cr Misc income 500.00
--   Draft (NOT posted) Dr Rent 999.00     Cr Cash 999.00   -> must be ignored
--
--   Expected: revenue 25,000 | other income 500 | expenses 20,000
--             net profit 5,500 | cash 25,500 | bank 80,000
--             assets 105,500 = equity 100,000 + current earnings 5,500
-- =============================================================================
\set owner '''0ddd0000-0000-4000-8000-000000000001'''
select tests.create_user(:owner::uuid, 'reports@example.test');
select tests.login(:owner::uuid);
select public.create_organization('{"name":"Delta Consulting","industry":"services","base_currency":"MRU","coa_template":"services"}'::jsonb) as org \gset
select tests.grant_access(:'org'::uuid);

select id as cash     from public.accounts where organization_id = :'org' and code = '1110' \gset
select id as bank     from public.accounts where organization_id = :'org' and code = '1120' \gset
select id as capital  from public.accounts where organization_id = :'org' and code = '3100' \gset
select id as revenue  from public.accounts where organization_id = :'org' and code = '4200' \gset
select id as rent     from public.accounts where organization_id = :'org' and code = '6200' \gset
select id as salaries from public.accounts where organization_id = :'org' and code = '6100' \gset
select id as misc     from public.accounts where organization_id = :'org' and code = '7200' \gset
select id as fy       from public.fiscal_years where organization_id = :'org' \gset
select start_date as y0, end_date as y1 from public.fiscal_years where id = :'fy' \gset

create function pg_temp.post(p_org uuid, p_date date, p_desc text, p_dr uuid, p_cr uuid, p_amount numeric, p_type text default 'manual')
returns uuid language plpgsql as $$
declare v_id uuid;
begin
  v_id := (public.save_journal_entry(jsonb_build_object('organization_id', p_org, 'entry_date', p_date, 'description', p_desc, 'entry_type', p_type,
             'lines', jsonb_build_array(jsonb_build_object('account_id', p_dr, 'debit', p_amount),
                                        jsonb_build_object('account_id', p_cr, 'credit', p_amount)))) ->> 'id')::uuid;
  perform public.post_journal_entry(v_id);
  return v_id;
end $$;

select pg_temp.post(:'org', :'y0'::date + 1,  'Opening capital', :'bank', :'capital', 100000.00, 'opening');
select pg_temp.post(:'org', :'y0'::date + 20, 'Consulting fees', :'cash', :'revenue', 25000.00);
select pg_temp.post(:'org', :'y0'::date + 31, 'Office rent',     :'rent', :'bank', 8000.00);
select pg_temp.post(:'org', :'y0'::date + 40, 'Salaries',        :'salaries', :'bank', 12000.00);
select pg_temp.post(:'org', :'y0'::date + 50, 'Misc income',     :'cash', :'misc', 500.00);
select public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'y0'::date + 51, 'description', 'Draft only',
         'lines', jsonb_build_array(jsonb_build_object('account_id', :'rent', 'debit', 999), jsonb_build_object('account_id', :'cash', 'credit', 999))));

-- ---------------------------------------------------------------------------
-- Trial balance
-- ---------------------------------------------------------------------------
select tests.eq((select sum(closing_debit) from public.report_trial_balance(:'org', :'y0', :'y1')), 125500.00::numeric, 'TB total debits');
select tests.eq((select sum(closing_credit) from public.report_trial_balance(:'org', :'y0', :'y1')), 125500.00::numeric, 'TB total credits equal debits');
select tests.eq((select closing_debit from public.report_trial_balance(:'org', :'y0', :'y1') where code = '1120'), 80000.00::numeric, 'TB bank balance');
select tests.eq((select closing_debit from public.report_trial_balance(:'org', :'y0', :'y1') where code = '6200'), 8000.00::numeric, 'TB excludes drafts');
-- Opening/period split: period starting after the opening entry
select tests.eq((select opening_debit from public.report_trial_balance(:'org', :'y0'::date + 30, :'y1') where code = '1120'), 100000.00::numeric, 'TB opening balance carried');
select tests.eq((select period_credit from public.report_trial_balance(:'org', :'y0'::date + 30, :'y1') where code = '1120'), 20000.00::numeric, 'TB period movement');

-- ---------------------------------------------------------------------------
-- Income statement
-- ---------------------------------------------------------------------------
select tests.eq((select sum(amount) from public.report_income_statement(:'org', :'y0', :'y1') where account_type = 'revenue'), 25500.00::numeric, 'IS revenue incl. other income');
select tests.eq((select sum(amount) from public.report_income_statement(:'org', :'y0', :'y1') where account_type = 'expense'), 20000.00::numeric, 'IS expenses');
select tests.eq((select sum(case when account_type = 'revenue' then amount else -amount end) from public.report_income_statement(:'org', :'y0', :'y1')), 5500.00::numeric, 'IS net profit');

-- ---------------------------------------------------------------------------
-- Balance sheet: A = L + E
-- ---------------------------------------------------------------------------
select tests.eq((select sum(balance) from public.report_balance_sheet(:'org', :'y1') where account_type = 'asset'), 105500.00::numeric, 'BS total assets');
select tests.eq((select balance from public.report_balance_sheet(:'org', :'y1') where account_subtype = 'current_earnings'), 5500.00::numeric, 'BS current earnings = net profit');
select tests.eq((select sum(case when account_type = 'asset' then balance else -balance end) from public.report_balance_sheet(:'org', :'y1')), 0::numeric, 'BS balances (A - L - E = 0)');

-- ---------------------------------------------------------------------------
-- General ledger (running balance, pagination)
-- ---------------------------------------------------------------------------
select public.report_general_ledger(:'org', :'bank', :'y0', :'y1') as gl \gset
select tests.eq((:'gl'::jsonb ->> 'closing_balance')::numeric, 80000.00::numeric, 'GL bank closing balance');
select tests.eq((:'gl'::jsonb ->> 'total_count')::int, 3, 'GL bank line count');
select tests.eq((:'gl'::jsonb -> 'lines' -> 2 ->> 'running_balance')::numeric, 80000.00::numeric, 'GL running balance on last line');
select tests.eq((public.report_general_ledger(:'org', :'bank', :'y0', :'y1', null, 1, 2) -> 'lines' -> 0 ->> 'running_balance')::numeric, 80000.00::numeric, 'GL running balance correct on later page');
select tests.eq((public.report_general_ledger(:'org', :'revenue', :'y0', :'y1') ->> 'closing_balance')::numeric, 25000.00::numeric, 'GL revenue in natural (credit) sign');

-- ---------------------------------------------------------------------------
-- Dashboard summary
-- ---------------------------------------------------------------------------
select public.dashboard_summary(:'org', :'y0', :'y1') as dash \gset
select tests.eq((:'dash'::jsonb -> 'profit_and_loss' ->> 'revenue')::numeric, 25000.00::numeric, 'dashboard revenue');
select tests.eq((:'dash'::jsonb -> 'position' ->> 'cash')::numeric, 25500.00::numeric, 'dashboard cash');
select tests.eq((:'dash'::jsonb -> 'position' ->> 'bank')::numeric, 80000.00::numeric, 'dashboard bank');
select tests.eq((:'dash'::jsonb -> 'position' ->> 'equity')::numeric, 105500.00::numeric, 'dashboard equity incl. current earnings');
select tests.eq((:'dash'::jsonb ->> 'has_data')::boolean, true, 'dashboard has_data flag');

-- ---------------------------------------------------------------------------
-- Year-end closing and reopening
-- ---------------------------------------------------------------------------
select tests.throws(format('select public.close_fiscal_year(%L)', :'fy'), 'year_has_unposted_entries', 'cannot close a year with drafts');
select public.delete_journal_draft(id) from public.journal_entries where organization_id = :'org' and status = 'draft';
select public.close_fiscal_year(:'fy') as closing \gset
select tests.eq((:'closing'::jsonb ->> 'net_result')::numeric, 5500.00::numeric, 'closing transfers net result');
select tests.eq((select balance from public.report_balance_sheet(:'org', :'y1') where code = '3300'), 5500.00::numeric, 'retained earnings after closing');
select tests.eq((select balance from public.report_balance_sheet(:'org', :'y1') where account_subtype = 'current_earnings'), 0::numeric, 'current earnings zero after closing');
select tests.eq((select sum(case when account_type = 'revenue' then amount else -amount end) from public.report_income_statement(:'org', :'y0', :'y1')), 5500.00::numeric, 'IS unchanged by closing entry');
select tests.eq((select sum(case when account_type = 'asset' then balance else -balance end) from public.report_balance_sheet(:'org', :'y1')), 0::numeric, 'BS still balances after closing');
select tests.throws(format($$select pg_temp.post(%L, %L::date + 60, 'after close', %L, %L, 10)$$, :'org', :'y0', :'rent', :'cash'), 'fiscal_period_closed', 'closed year rejects postings');
select tests.throws(format('select public.reverse_journal_entry(%L, %L, ''x'')', (:'closing'::jsonb ->> 'closing_entry_id'), :'y1'), 'closing_entry_reverse_via_reopen', 'closing entry not directly reversible');

select public.reopen_fiscal_year(:'fy', 'Audit adjustment');
select tests.eq((select balance from public.report_balance_sheet(:'org', :'y1') where account_subtype = 'current_earnings'), 5500.00::numeric, 'reopen restores current earnings');
select tests.eq((select coalesce(sum(balance), 0) from public.report_balance_sheet(:'org', :'y1') where code = '3300'), 0::numeric, 'reopen clears retained earnings');
select tests.eq((select status from public.fiscal_years where id = :'fy'), 'open', 'year reopened');
select tests.eq((select count(*) from public.accounting_integrity_check(:'org'))::int, 0, 'ledger integrity after close/reopen');

-- Permission: a member without reports.view cannot run reports.
reset role;
\set noreports '''0eee0000-0000-4000-8000-000000000002'''
select tests.create_user(:noreports::uuid, 'cashier@example.test');
select tests.login(:owner::uuid);
select id as role_cashier from public.roles where organization_id = :'org' and key = 'cashier' \gset
select public.invite_member(:'org', 'cashier@example.test', :'role_cashier') ->> 'token' as tok \gset
reset role;
select tests.login(:noreports::uuid);
select public.accept_invitation(:'tok');
select tests.throws(format('select * from public.report_trial_balance(%L, %L, %L)', :'org', :'y0', :'y1'), 'permission_denied', 'cashier cannot read trial balance');
select tests.throws(format('select public.dashboard_summary(%L, %L, %L)', :'org', :'y0', :'y1'), 'permission_denied', 'cashier cannot read dashboard financials');
select tests.eq((select count(*) from public.journal_entries)::int, 0, 'cashier cannot read journals');
reset role;
