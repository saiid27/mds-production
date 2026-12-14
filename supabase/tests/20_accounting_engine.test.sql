-- =============================================================================
-- Accounting engine: posting rules, immutability, idempotency, approvals,
-- reversals, periods, multi-currency and rounding.
-- =============================================================================
\set owner    '''0aaa0000-0000-4000-8000-000000000001'''
\set clerk    '''0bbb0000-0000-4000-8000-000000000002'''
\set checker  '''0ccc0000-0000-4000-8000-000000000003'''

select tests.create_user(:owner::uuid,   'owner@example.test');
select tests.create_user(:clerk::uuid,   'clerk@example.test');
select tests.create_user(:checker::uuid, 'checker@example.test');

select tests.login(:owner::uuid);
select public.create_organization('{"name":"Gamma Trading","industry":"wholesale","base_currency":"MRU","coa_template":"general","fiscal_year_start_month":1}'::jsonb) as org \gset
reset role;

select id as cash    from public.accounts where organization_id = :'org' and code = '1110' \gset
select id as bank    from public.accounts where organization_id = :'org' and code = '1120' \gset
select id as ar      from public.accounts where organization_id = :'org' and code = '1200' \gset
select id as capital from public.accounts where organization_id = :'org' and code = '3100' \gset
select id as sales   from public.accounts where organization_id = :'org' and code = '4200' \gset
select id as rent    from public.accounts where organization_id = :'org' and code = '6200' \gset
select id as header  from public.accounts where organization_id = :'org' and code = '11'   \gset
select date_trunc('year', current_date)::date as y0 \gset
select (date_trunc('year', current_date) + interval '14 days')::date as d_jan15 \gset
select (date_trunc('year', current_date) + interval '45 days')::date as d_feb15 \gset

-- ---------------------------------------------------------------------------
-- 1. Balanced entry posts; numbering assigned at posting
-- ---------------------------------------------------------------------------
select tests.login(:owner::uuid);
select (public.save_journal_entry(jsonb_build_object(
          'organization_id', :'org', 'entry_date', :'d_jan15', 'description', 'Capital contribution', 'entry_type', 'opening',
          'lines', jsonb_build_array(
             jsonb_build_object('account_id', :'bank', 'debit', '100000.00'),
             jsonb_build_object('account_id', :'capital', 'credit', '100000.00')))) ->> 'id') as je1 \gset
select tests.eq((select status::text from public.journal_entries where id = :'je1'), 'draft', 'saved as draft');
select tests.ok((select entry_number is null from public.journal_entries where id = :'je1'), 'drafts have no number');
select public.post_journal_entry(:'je1') ->> 'entry_number' as je1_number \gset
select tests.eq(:'je1_number', 'JE-' || extract(year from current_date) || '-000001', 'first posted number');
select tests.eq((select base_total_debit from public.journal_entries where id = :'je1'), 100000.0000::numeric, 'base totals computed server-side');

-- ---------------------------------------------------------------------------
-- 2. Duplicate posting is a no-op
-- ---------------------------------------------------------------------------
select tests.eq((public.post_journal_entry(:'je1') ->> 'already_posted')::boolean, true, 'second post is idempotent');
select tests.eq((select count(*) from public.journal_entries where status = 'posted' and organization_id = :'org')::int, 1, 'still one posted entry');

-- ---------------------------------------------------------------------------
-- 3. Unbalanced / invalid entries are rejected
-- ---------------------------------------------------------------------------
select (public.save_journal_entry(jsonb_build_object(
          'organization_id', :'org', 'entry_date', :'d_jan15', 'description', 'Unbalanced',
          'lines', jsonb_build_array(
             jsonb_build_object('account_id', :'cash', 'debit', '100.00'),
             jsonb_build_object('account_id', :'sales', 'credit', '99.99')))) ->> 'id') as je_unbal \gset
select tests.eq((select total_debit - total_credit from public.journal_entries where id = :'je_unbal'), 0.0100::numeric, 'unbalanced draft may be saved');
select tests.throws(format('select public.post_journal_entry(%L)', :'je_unbal'), 'journal_unbalanced', 'unbalanced entry cannot be posted');
select tests.throws(format('select public.submit_journal_entry(%L)', :'je_unbal'), 'journal_unbalanced', 'unbalanced entry cannot be submitted');
select public.delete_journal_draft(:'je_unbal');
select tests.eq((select count(*) from public.journal_entries where id = :'je_unbal')::int, 0, 'draft deleted');

select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', %L, 'description', 'x',
          'lines', jsonb_build_array(jsonb_build_object('account_id', %L, 'debit', '10', 'credit', '10'))))$$, :'org', :'d_jan15', :'cash'),
          'line_debit_xor_credit', 'line cannot have both debit and credit');
select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', %L, 'description', 'x',
          'lines', jsonb_build_array(jsonb_build_object('account_id', %L, 'debit', '-5'))))$$, :'org', :'d_jan15', :'cash'),
          'negative_amount', 'negative amounts rejected');
select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', %L, 'description', 'x',
          'lines', jsonb_build_array(jsonb_build_object('account_id', %L, 'debit', '10.123'), jsonb_build_object('account_id', %L, 'credit', '10.123'))))$$,
          :'org', :'d_jan15', :'cash', :'sales'),
          'amount_precision', 'MRU amounts limited to 2 decimals');
select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', %L, 'description', 'x',
          'lines', jsonb_build_array(jsonb_build_object('account_id', %L, 'debit', '10'), jsonb_build_object('account_id', %L, 'credit', '10'))))$$,
          :'org', :'d_jan15', gen_random_uuid(), :'sales'),
          '23503', 'unknown account rejected');

-- Header (non-postable) account
select (public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'d_jan15', 'description', 'header',
          'lines', jsonb_build_array(jsonb_build_object('account_id', :'header', 'debit', '10'), jsonb_build_object('account_id', :'sales', 'credit', '10')))) ->> 'id') as je_hdr \gset
select tests.throws(format('select public.post_journal_entry(%L)', :'je_hdr'), 'account_not_postable', 'header accounts cannot be posted to');
select public.delete_journal_draft(:'je_hdr');

-- Control account (AR) through a manual entry
select (public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'d_jan15', 'description', 'manual AR',
          'lines', jsonb_build_array(jsonb_build_object('account_id', :'ar', 'debit', '10'), jsonb_build_object('account_id', :'sales', 'credit', '10')))) ->> 'id') as je_ar \gset
select tests.throws(format('select public.post_journal_entry(%L)', :'je_ar'), 'control_account_manual_posting', 'control accounts are sub-ledger only');
select public.delete_journal_draft(:'je_ar');

select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', %L, 'description', 'x', 'entry_type', 'closing', 'lines', '[]'::jsonb))$$, :'org', :'d_jan15'),
          'journal_type_not_allowed', 'clients cannot create closing entries');

-- ---------------------------------------------------------------------------
-- 4. Posted entries are immutable (even for the database owner)
-- ---------------------------------------------------------------------------
reset role;
select tests.throws(format($$update public.journal_entries set description = 'tampered' where id = %L$$, :'je1'), 'journal_posted_immutable', 'posted header immutable');
select tests.throws(format($$update public.journal_entries set status = 'draft' where id = %L$$, :'je1'), 'journal_posted_immutable', 'posted status cannot be reverted');
select tests.throws(format($$delete from public.journal_entries where id = %L$$, :'je1'), 'journal_not_deletable', 'posted entry cannot be deleted');
select tests.throws(format($$update public.journal_entry_lines set debit = 1 where journal_entry_id = %L$$, :'je1'), 'journal_lines_locked', 'posted lines immutable');
select tests.throws(format($$delete from public.journal_entry_lines where journal_entry_id = %L$$, :'je1'), 'journal_lines_locked', 'posted lines cannot be deleted');
select tests.throws('truncate public.journal_entry_lines', 'immutable_record', 'journal lines cannot be truncated');
select tests.login(:owner::uuid);
select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('id', %L, 'organization_id', %L, 'entry_date', %L, 'description', 'edit',
          'lines', jsonb_build_array(jsonb_build_object('account_id', %L, 'debit', '1'), jsonb_build_object('account_id', %L, 'credit', '1'))))$$,
          :'je1', :'org', :'d_jan15', :'cash', :'sales'),
          'journal_not_editable', 'posted entries cannot be re-saved');

-- ---------------------------------------------------------------------------
-- 5. Idempotency keys
-- ---------------------------------------------------------------------------
select jsonb_build_object('organization_id', :'org', 'entry_date', :'d_jan15', 'description', 'Cash sale',
         'lines', jsonb_build_array(jsonb_build_object('account_id', :'cash', 'debit', '2500.50'),
                                    jsonb_build_object('account_id', :'sales', 'credit', '2500.50'))) as sale_payload \gset
select public.save_journal_entry(:'sale_payload'::jsonb, 'idem-key-0001') ->> 'id' as je_sale \gset
select tests.eq(public.save_journal_entry(:'sale_payload'::jsonb, 'idem-key-0001') ->> 'id', :'je_sale', 'replayed request returns the same entry');
select tests.eq((select count(*) from public.journal_entries where description = 'Cash sale')::int, 1, 'no duplicate entry created on replay');
select tests.throws(format($$select public.save_journal_entry(%L::jsonb || '{"description":"Different"}'::jsonb, 'idem-key-0001')$$, :'sale_payload'),
          'idempotency_key_reused', 'key reuse with a different payload rejected');
select public.post_journal_entry(:'je_sale');

-- ---------------------------------------------------------------------------
-- 6. Reversal
-- ---------------------------------------------------------------------------
select tests.throws(format($$select public.reverse_journal_entry(%L, %L, '')$$, :'je_sale', :'d_feb15'), 'reversal_reason_required', 'reversal needs a reason');
select tests.throws(format($$select public.reverse_journal_entry(%L, %L::date - 30, 'early')$$, :'je_sale', :'d_jan15'), 'reversal_date_invalid', 'reversal cannot predate original');
select public.reverse_journal_entry(:'je_sale', :'d_feb15', 'Customer cancelled', 'idem-rev-0001') ->> 'id' as je_rev \gset
select tests.eq(public.reverse_journal_entry(:'je_sale', :'d_feb15', 'Customer cancelled', 'idem-rev-0001') ->> 'id', :'je_rev', 'reversal replay is idempotent');
select tests.throws(format($$select public.reverse_journal_entry(%L, %L, 'again')$$, :'je_sale', :'d_feb15'), 'journal_already_reversed', 'cannot reverse twice');
select tests.eq((select reversed_by_id::text from public.journal_entries where id = :'je_sale'), :'je_rev', 'original linked to reversal');
select tests.eq((select sum(l.base_debit - l.base_credit) from public.journal_entry_lines l where l.account_id = :'cash'), 0::numeric, 'reversal nets the cash account to zero');
select tests.eq((select entry_type::text from public.journal_entries where id = :'je_rev'), 'reversal', 'reversal entry typed');

-- ---------------------------------------------------------------------------
-- 7. Periods: posting into a closed period is rejected
-- ---------------------------------------------------------------------------
select id as jan_period from public.fiscal_periods where organization_id = :'org' and :'d_jan15'::date between start_date and end_date \gset
select public.set_fiscal_period_status(:'jan_period', 'closed');
select (public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'d_jan15', 'description', 'late',
          'lines', jsonb_build_array(jsonb_build_object('account_id', :'rent', 'debit', '50'), jsonb_build_object('account_id', :'cash', 'credit', '50')))) ->> 'id') as je_late \gset
select tests.throws(format('select public.post_journal_entry(%L)', :'je_late'), 'fiscal_period_closed', 'closed period rejects posting');
select tests.throws(format($$select public.reverse_journal_entry(%L, %L, 'into closed')$$, :'je1', :'d_jan15'), 'fiscal_period_closed', 'reversal into closed period rejected');
select public.set_fiscal_period_status(:'jan_period', 'open');
select tests.eq((public.post_journal_entry(:'je_late') ->> 'status'), 'posted', 'posting succeeds after reopening');
select (public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', (:'y0'::date - 400), 'description', 'no period',
          'lines', jsonb_build_array(jsonb_build_object('account_id', :'rent', 'debit', '50'), jsonb_build_object('account_id', :'cash', 'credit', '50')))) ->> 'id') as je_np \gset
select tests.throws(format('select public.post_journal_entry(%L)', :'je_np'), 'no_fiscal_period', 'dates outside any fiscal year rejected');
select public.delete_journal_draft(:'je_np');

-- ---------------------------------------------------------------------------
-- 8. Maker-checker approval and segregation of duties
-- ---------------------------------------------------------------------------
select public.update_accounting_settings(:'org', '{"require_journal_approval": true}'::jsonb);
select id as role_acc from public.roles where organization_id = :'org' and key = 'accountant' \gset
select id as role_fm  from public.roles where organization_id = :'org' and key = 'financial_manager' \gset
select public.invite_member(:'org', 'clerk@example.test', :'role_acc') ->> 'token' as tok1 \gset
select public.invite_member(:'org', 'checker@example.test', :'role_fm') ->> 'token' as tok2 \gset
reset role;
select tests.login(:clerk::uuid);   select public.accept_invitation(:'tok1');
reset role;
select tests.login(:checker::uuid); select public.accept_invitation(:'tok2');
reset role;

select tests.login(:clerk::uuid);
select (public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'d_feb15', 'description', 'Rent February',
          'lines', jsonb_build_array(jsonb_build_object('account_id', :'rent', 'debit', '8000'), jsonb_build_object('account_id', :'bank', 'credit', '8000')))) ->> 'id') as je_mc \gset
select tests.throws(format('select public.post_journal_entry(%L)', :'je_mc'), 'approval_required', 'approval required before posting');
select public.submit_journal_entry(:'je_mc');
select tests.throws(format('select public.approve_journal_entry(%L)', :'je_mc'), 'permission_denied', 'accountant cannot approve');
reset role;

select tests.login(:checker::uuid);
select public.reject_journal_entry(:'je_mc', 'Attach the lease');
select tests.eq((select status::text from public.journal_entries where id = :'je_mc'), 'draft', 'rejected entry returns to draft');
reset role;
select tests.login(:clerk::uuid);
select public.submit_journal_entry(:'je_mc');
reset role;
select tests.login(:checker::uuid);
select public.approve_journal_entry(:'je_mc');
select tests.eq((public.post_journal_entry(:'je_mc') ->> 'status'), 'posted', 'approved entry posted by checker');
select tests.ok((select approved_by = :checker::uuid and created_by = :clerk::uuid from public.journal_entries where id = :'je_mc'), 'maker and checker recorded');

-- Checker cannot approve their own entry.
select (public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'d_feb15', 'description', 'Self',
          'lines', jsonb_build_array(jsonb_build_object('account_id', :'rent', 'debit', '10'), jsonb_build_object('account_id', :'bank', 'credit', '10')))) ->> 'id') as je_self \gset
select public.submit_journal_entry(:'je_self');
select tests.throws(format('select public.approve_journal_entry(%L)', :'je_self'), 'self_approval_forbidden', 'self-approval forbidden');
reset role;

-- Accountant cannot reverse or manage periods.
select tests.login(:clerk::uuid);
select tests.throws(format($$select public.reverse_journal_entry(%L, %L, 'x')$$, :'je_mc', :'d_feb15'), 'permission_denied', 'accountant cannot reverse');
select tests.throws(format($$select public.set_fiscal_period_status(%L, 'closed')$$, :'jan_period'), 'permission_denied', 'accountant cannot close periods');
reset role;
select tests.login(:owner::uuid);
select public.update_accounting_settings(:'org', '{"require_journal_approval": false}'::jsonb);
select public.reject_journal_entry(:'je_self', 'cleanup');
select public.delete_journal_draft(:'je_self');

-- ---------------------------------------------------------------------------
-- 9. Multi-currency & rounding
-- ---------------------------------------------------------------------------
insert into public.exchange_rates (organization_id, currency_code, rate_date, rate) values (:'org', 'USD', :'y0', 3.3333333333);
select public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'d_feb15', 'description', 'USD sale', 'currency_code', 'USD',
          'lines', jsonb_build_array(
             jsonb_build_object('account_id', :'bank', 'debit', '1.00'),
             jsonb_build_object('account_id', :'bank', 'debit', '1.00'),
             jsonb_build_object('account_id', :'bank', 'debit', '1.00'),
             jsonb_build_object('account_id', :'sales', 'credit', '3.00')))) as usd \gset
select tests.eq((:'usd'::jsonb ->> 'exchange_rate')::numeric, 3.3333333333, 'recorded USD rate applied');
select tests.eq((:'usd'::jsonb ->> 'base_total_debit')::numeric, (:'usd'::jsonb ->> 'base_total_credit')::numeric, 'rounding residual absorbed: base balanced');
select tests.eq((:'usd'::jsonb ->> 'base_total_credit')::numeric, 10.00::numeric, 'credit side converted 3.00 USD -> 10.00 MRU');
select tests.eq((public.post_journal_entry((:'usd'::jsonb ->> 'id')::uuid) ->> 'status'), 'posted', 'foreign-currency entry posts');

select public.save_journal_entry(jsonb_build_object('organization_id', :'org', 'entry_date', :'d_feb15', 'description', 'Legacy MRO', 'currency_code', 'MRO',
          'exchange_rate', '99',
          'lines', jsonb_build_array(jsonb_build_object('account_id', :'cash', 'debit', '1000'), jsonb_build_object('account_id', :'sales', 'credit', '1000')))) as mro \gset
select tests.eq((:'mro'::jsonb ->> 'exchange_rate')::numeric, 0.1, 'MRO uses fixed 1 MRU = 10 MRO (client rate ignored)');
select tests.eq((:'mro'::jsonb ->> 'base_total_debit')::numeric, 100.00::numeric, '1000 MRO = 100 MRU');
select public.delete_journal_draft((:'mro'::jsonb ->> 'id')::uuid);

select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', %L, 'description', 'x', 'currency_code', 'EUR', 'lines', '[]'::jsonb))$$, :'org', :'d_feb15'),
          'exchange_rate_missing', 'missing exchange rate rejected');
select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', %L, 'description', 'x', 'currency_code', 'XOF',
          'exchange_rate', '0.07', 'lines', jsonb_build_array(jsonb_build_object('account_id', %L, 'debit', '10.5'))))$$, :'org', :'d_feb15', :'cash'),
          'amount_precision', 'XOF has no decimals');

-- ---------------------------------------------------------------------------
-- 10. Account protections
-- ---------------------------------------------------------------------------
select tests.throws(format($$update public.accounts set account_subtype = 'cash' where id = %L$$, :'capital'), '23514', 'subtype must match account type');
select tests.throws(format($$update public.accounts set is_active = false where organization_id = %L and code = '3300'$$, :'org'), 'system_account_protected', 'retained earnings cannot be deactivated');
insert into public.accounts (organization_id, code, name, account_type, account_subtype) values (:'org', '6210', 'Warehouse rent', 'expense', 'operating_expense');
select tests.throws(format($$insert into public.accounts (organization_id, code, name, account_type, account_subtype, parent_id) values (%L, '6211', 'x', 'expense', 'operating_expense', %L)$$, :'org', :'rent'),
          'account_parent_must_be_header', 'postable account cannot be a parent');
select tests.throws(format($$insert into public.accounts (organization_id, code, name, account_type, account_subtype, is_system) values (%L, '6299', 'x', 'expense', 'operating_expense', true)$$, :'org'),
          '42501', 'clients cannot create system accounts');

-- ---------------------------------------------------------------------------
-- 11. Global consistency
-- ---------------------------------------------------------------------------
select tests.eq((select count(*) from public.accounting_integrity_check(:'org'))::int, 0, 'integrity check reports no problems');
reset role;
select tests.ok((select count(*) from public.audit_logs where organization_id = :'org' and action = 'journal.post') >= 5, 'postings audited');
select tests.ok((select bool_and(entry_number ~ '^JE-[0-9]{4}-[0-9]{6}$') from public.journal_entries where status = 'posted' and organization_id = :'org'), 'entry numbers well-formed');
select tests.eq((select count(distinct entry_number) = count(*) from public.journal_entries where status = 'posted' and organization_id = :'org'), true, 'entry numbers unique');
select tests.eq((select max(right(entry_number, 6)::int) = count(*) from public.journal_entries where status = 'posted' and organization_id = :'org'), true, 'entry numbers gapless');
