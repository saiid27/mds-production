-- =============================================================================
-- Phone identity, free trials, subscription enforcement, manual payment
-- verification, renewals, suspensions, platform administrators, support,
-- platform reports and print history.
-- =============================================================================
\set merchant '''0eee0000-0000-4000-8000-000000000001'''
\set merchant2 '''0eee0000-0000-4000-8000-000000000002'''
\set unverified '''0eee0000-0000-4000-8000-000000000003'''
\set superadm '''0eee0000-0000-4000-8000-000000000010'''
\set payadm '''0eee0000-0000-4000-8000-000000000011'''
\set supadm '''0eee0000-0000-4000-8000-000000000012'''
\set staff '''0eee0000-0000-4000-8000-000000000013'''

-- ---------------------------------------------------------------------------
-- Phone identity
-- ---------------------------------------------------------------------------
select tests.create_phone_user(:merchant::uuid, '+22236000001', 'Merchant One');
select tests.create_phone_user(:merchant2::uuid, '+22236000002', 'Merchant Two');
select tests.create_phone_user(:unverified::uuid, '+22236000003', 'Unverified', false);
select tests.create_user(:superadm::uuid, 'super@example.test', 'Super Admin');
select tests.create_user(:payadm::uuid, 'pay@example.test', 'Payment Admin');
select tests.create_user(:supadm::uuid, 'support@example.test', 'Support Admin');
select tests.create_phone_user(:staff::uuid, '+22236000013', 'Staff Member');

select tests.eq((select phone from public.profiles where id = :merchant::uuid), '+22236000001', 'profile phone mirrors the auth phone in E.164');
select tests.ok((select phone_verified_at is not null from public.profiles where id = :merchant::uuid), 'verified phone is mirrored');
select tests.ok((select terms_accepted_at is not null from public.profiles where id = :merchant::uuid), 'terms acceptance recorded at sign-up');
select tests.ok((select phone_verified_at is null from public.profiles where id = :unverified::uuid), 'unverified phone stays unverified');
insert into auth.users (id, raw_user_meta_data) values ('0eee0000-0000-4000-8000-000000000099', '{"phone":"+22299999999","full_name":"Meta"}');
select tests.ok((select phone is null from public.profiles where id = '0eee0000-0000-4000-8000-000000000099'), 'metadata phone is never trusted');
select tests.throws($$insert into auth.users (id, phone) values (gen_random_uuid(), '22236000001')$$, '23505', 'a phone number can be registered only once');
update auth.users set phone_confirmed_at = now() where id = :unverified::uuid;
select tests.ok((select phone_verified_at is not null from public.profiles where id = :unverified::uuid), 'OTP verification syncs to the profile');
update auth.users set phone_confirmed_at = null where id = :unverified::uuid;

-- ---------------------------------------------------------------------------
-- New organisation: no access until a trial or payment
-- ---------------------------------------------------------------------------
select tests.login(:merchant::uuid);
select public.create_organization('{"name":"Sahel Shop","industry":"retail","base_currency":"MRU"}'::jsonb) as org \gset
select tests.eq(public.get_billing_overview(:'org') ->> 'state', 'none', 'a new organisation has no access yet');
select tests.ok((public.get_billing_overview(:'org') ->> 'trial_eligible')::boolean, 'a new organisation is eligible for the free trial');
select tests.throws(format($$select public.save_exchange_rate(%L, 'USD', current_date, 40)$$, :'org'), 'subscription_inactive', 'no operations without a subscription');
select tests.throws(format($$insert into public.cost_centers (organization_id, code, name) values (%L, 'CC1', 'x')$$, :'org'), '42501', 'direct writes are blocked by RLS too');
select tests.ok((select count(*) from public.accounts where organization_id = :'org') > 0, 'data stays readable for export');
select tests.ok(not ('accounting.journal.create' = any(public.my_permissions(:'org'))), 'effective permissions exclude operations');
select tests.ok('subscriptions.manage' = any(public.my_permissions(:'org')), 'subscription management stays available');

-- ---------------------------------------------------------------------------
-- Free trial
-- ---------------------------------------------------------------------------
select tests.login(:unverified::uuid);
select public.create_organization('{"name":"Unverified Co","base_currency":"MRU"}'::jsonb) as org_unv \gset
select tests.throws(format($$select public.start_free_trial(%L)$$, :'org_unv'), 'phone_verification_required', 'trial requires a verified phone');

select tests.login(:merchant::uuid);
select public.start_free_trial(:'org') as trial \gset
select tests.eq(public.get_billing_overview(:'org') ->> 'state', 'trial', 'trial activated');
select tests.eq((select (ends_at - starts_at) from public.free_trials where organization_id = :'org')::text,
                (((now() + interval '1 month') - now()))::text, 'trial lasts exactly one calendar month');
select tests.ok(exists (select 1 from public.free_trials where organization_id = :'org' and phone = '+22236000001'
                         and merchant_user_id = :merchant::uuid), 'trial stores merchant, organisation and phone');
select tests.ok(public.save_exchange_rate(:'org', 'USD', current_date, 40) is not null, 'operations allowed during the trial');
select tests.throws(format($$select public.start_free_trial(%L)$$, :'org'), 'trial_already_used', 'trial cannot be repeated for the organisation');
select public.create_organization('{"name":"Sahel Shop 2","base_currency":"MRU"}'::jsonb) as org_b \gset
select tests.throws(format($$select public.start_free_trial(%L)$$, :'org_b'), 'trial_already_used', 'trial cannot be repeated with the same phone number');
select tests.ok(not (public.get_billing_overview(:'org_b') ->> 'trial_eligible')::boolean, 'second organisation of the same phone is not eligible');
select tests.throws($$update public.organization_subscriptions set current_period_end = now() + interval '10 years'$$, '42501', 'merchants cannot change expiry dates');
select tests.throws($$update public.free_trials set ends_at = now() + interval '10 years'$$, '42501', 'merchants cannot extend trials');
select tests.throws($$insert into public.subscription_periods (organization_id, kind, starts_at, ends_at) select organization_id, 'payment', now(), now() + interval '1 year' from public.organization_subscriptions$$, '42501', 'merchants cannot create subscription periods');
select tests.throws($$update public.subscription_plans set price = 1$$, '42501', 'merchants cannot change prices');
select tests.throws(format($$insert into public.platform_admins (user_id, role_id) select %L, id from public.platform_roles where key = 'super_admin'$$, :merchant), '42501', 'merchants cannot make themselves administrators');
select tests.eq((public.admin_me() ->> 'is_admin')::boolean, false, 'merchant is not a platform administrator');
select tests.throws($$select public.admin_dashboard_stats()$$, 'platform_admin_required', 'merchants cannot use admin RPCs');

-- Trial expiry (time travel as the database owner)
reset role;
select tests.as_superuser(format($$update public.organization_subscriptions set current_period_start = now() - interval '40 days', current_period_end = now() - interval '1 day' where organization_id = %L$$, :'org'));
select tests.login(:merchant::uuid);
select tests.eq(public.get_billing_overview(:'org') ->> 'state', 'expired', 'trial expires automatically');
select tests.throws(format($$select public.save_exchange_rate(%L, 'USD', current_date, 41)$$, :'org'), 'subscription_inactive', 'expired: operations blocked');
select tests.ok((select count(*) from public.exchange_rates where organization_id = :'org') = 1, 'expired: data is kept and readable');

-- ---------------------------------------------------------------------------
-- Platform administrators (bootstrap by the database owner)
-- ---------------------------------------------------------------------------
reset role;
insert into public.platform_admins (user_id, role_id) select :superadm::uuid, id from public.platform_roles where key = 'super_admin';
select tests.login(:superadm::uuid);
select tests.eq((public.admin_me() ->> 'mfa_satisfied')::boolean, false, 'admin session without MFA is detected');
select tests.ok(public.admin_dashboard_stats() is not null, 'authorized platform administrator can use dashboard without MFA');
select tests.login_mfa(:superadm::uuid);
select public.admin_add_admin('pay@example.test', 'payment_admin');
select tests.throws($$select public.admin_add_admin('support@example.test', 'nope')$$, 'role_not_found', 'unknown role rejected');
select public.admin_add_admin('support@example.test', 'support_admin');
select tests.throws($$select public.admin_add_admin('nobody@example.test', 'support_admin')$$, 'user_not_found', 'only existing users can become administrators');
select tests.throws(format($$select public.admin_update_admin(%L, 'payment_admin', 'active')$$, :superadm), 'cannot_modify_self', 'administrators cannot change their own role');
select tests.throws(format($$select public.admin_remove_admin(%L)$$, :superadm), 'cannot_modify_self', 'administrators cannot remove themselves');

-- Plans and payment methods are configured by the Super Administrator.
select public.admin_save_plan('{"code":"monthly","name":"Monthly","billing_period":"monthly","price":"500","currency":"MRU"}'::jsonb) as plan_m \gset
select public.admin_save_plan('{"code":"annual","name":"Annual","billing_period":"annual","price":"5000","currency":"MRU"}'::jsonb) as plan_y \gset
select tests.eq((select duration_months from public.subscription_plans where id = :'plan_m')::int, 1, 'monthly plan lasts one month');
select tests.throws($$select public.admin_save_plan('{"code":"bad","name":"Bad","billing_period":"monthly","price":"0","currency":"MRU"}'::jsonb)$$, 'invalid_plan', 'paid plans need a positive price');
select tests.throws($$select public.admin_save_plan('{"code":"x","name":"X","billing_period":"custom","price":"10","currency":"MRU"}'::jsonb)$$, 'invalid_plan', 'custom plans need a duration');
select public.admin_save_plan('{"code":"custom45","name":"45 days","billing_period":"custom","duration_days":"45","price":"700","currency":"MRU"}'::jsonb);
select tests.throws(format($$select public.admin_save_payment_method(jsonb_build_object('id', %L, 'name', 'Bankily', 'kind', 'mobile_money', 'is_active', true))$$,
                           (select id from public.payment_methods where code = 'bankily')), 'payment_method_incomplete', 'an active method needs recipient details');
select public.admin_save_payment_method(jsonb_build_object('id', (select id from public.payment_methods where code = 'bankily'), 'name', 'Bankily',
       'kind', 'mobile_money', 'recipient_name', 'MDS', 'recipient_phone', '+222 45 00 00 00', 'instructions', 'Send the amount', 'is_active', true)) as m_bankily \gset
select tests.eq((select recipient_phone from public.payment_methods where id = :'m_bankily'), '+22245000000', 'recipient phone normalised to E.164');

-- ---------------------------------------------------------------------------
-- Payment request (merchant)
-- ---------------------------------------------------------------------------
select tests.login(:merchant::uuid);
select tests.eq((select count(*) from public.payment_methods)::int, 1, 'merchants see only active payment methods');
select tests.throws(format($$select public.create_payment_request(%L, %L, %L, 400, 'MRU', 'TX-1001', current_date, '+22236000001')$$, :'org', :'plan_m', :'m_bankily'),
                    'payment_amount_mismatch', 'amount must match the selected plan');
select tests.throws(format($$select public.create_payment_request(%L, %L, %L, 500, 'USD', 'TX-1001', current_date, '+22236000001')$$, :'org', :'plan_m', :'m_bankily'),
                    'payment_currency_mismatch', 'currency must match the plan');
select tests.throws(format($$select public.create_payment_request(%L, %L, %L, 500, 'MRU', 'TX-1001', current_date)$$, :'org', :'plan_m', :'m_bankily'),
                    'sender_phone_required', 'mobile money requires the sender phone');
select tests.throws(format($$select public.create_payment_request(%L, %L, %L, 500, 'MRU', 'TX-1001', current_date + 10, '+22236000001')$$, :'org', :'plan_m', :'m_bankily'),
                    'payment_date_invalid', 'payment date cannot be in the future');
select tests.throws(format($$select public.create_payment_request(%L, (select id from public.subscription_plans where is_trial), %L, 1, 'MRU', 'TX-1001', current_date, '+22236000001')$$, :'org', :'m_bankily'),
                    'plan_not_available', 'the trial cannot be purchased');
select public.create_payment_request(:'org', :'plan_m', :'m_bankily', 500, 'MRU', 'TX-1001', current_date, '+22236000001') as req1 \gset
select tests.eq((select status from public.payment_requests where id = :'req1'), 'draft', 'request starts as a draft');
select tests.throws(format($$select public.submit_payment_request(%L, 'other-org/x/proof.png', 'image/png', 1000)$$, :'req1'), 'invalid_evidence_file', 'evidence must live under the request folder');
select tests.throws(format($$select public.submit_payment_request(%L, %L, 'application/x-msdownload', 1000)$$, :'req1', :'org' || '/' || :'req1' || '/proof.exe'), 'invalid_evidence_file', 'only images and PDF are accepted');
select tests.throws(format($$select public.submit_payment_request(%L, %L, 'image/png', 9000000)$$, :'req1', :'org' || '/' || :'req1' || '/proof.png'), 'invalid_evidence_file', 'evidence size is limited');
select public.submit_payment_request(:'req1', :'org' || '/' || :'req1' || '/proof.png', 'image/png', 120000);
select tests.eq((select status from public.payment_requests where id = :'req1'), 'pending', 'submitted request awaits verification');
select tests.throws(format($$select public.create_payment_request(%L, %L, %L, 500, 'MRU', 'tx-1001', current_date, '+22236000001')$$, :'org', :'plan_m', :'m_bankily'),
                    'duplicate_transaction_reference', 'the same transaction cannot be claimed twice');
select tests.eq(public.get_billing_overview(:'org') ->> 'state', 'expired', 'a pending payment does not grant access');
select tests.throws(format($$update public.payment_requests set status = 'approved' where id = %L$$, :'req1'), '42501', 'merchants cannot approve their own payments');
select tests.throws(format($$select public.admin_approve_payment(%L)$$, :'req1'), 'platform_admin_required', 'merchants cannot call the approval RPC');

-- Tenant isolation of payment data
select tests.login(:merchant2::uuid);
select public.create_organization('{"name":"Other Merchant","base_currency":"MRU"}'::jsonb) as org2 \gset
select tests.eq((select count(*) from public.payment_requests)::int, 0, 'other merchants cannot see payment requests');
select tests.throws(format($$select public.cancel_payment_request(%L)$$, :'req1'), 'not_a_member', 'other merchants cannot cancel the request');

-- ---------------------------------------------------------------------------
-- Review: role separation, approval, duplicate prevention
-- ---------------------------------------------------------------------------
select tests.login_mfa(:supadm::uuid);
select tests.throws(format($$select public.admin_approve_payment(%L)$$, :'req1'), 'permission_denied', 'support administrators cannot approve payments');
select tests.throws($$select public.admin_add_admin('+22236000013', 'support_admin')$$, 'permission_denied', 'support administrators cannot add administrators');
select tests.ok((select count(*) from public.admin_list_merchants()) >= 2, 'support administrators can look up merchants');

select tests.login_mfa(:payadm::uuid);
select tests.throws($$select public.admin_save_role(null, 'mega', 'Mega', null, array['platform.admins.manage'])$$, 'permission_denied', 'roles cannot be created without holding the permission');
select tests.eq((select count(*) from public.journal_entries)::int, 0, 'payment administrators cannot read merchant ledgers');
select tests.ok(not (public.admin_get_merchant(:'org') ? 'journal_entries'), 'merchant profile excludes accounting data');
select public.admin_start_payment_review(:'req1');
select tests.eq((select status from public.payment_requests where id = :'req1'), 'under_review', 'review started');
select public.admin_approve_payment(:'req1') as approval \gset
select tests.eq((public.admin_get_merchant(:'org') ->> 'state'), 'active', 'approval restores access');
select tests.throws($$select * from public.platform_audit_logs$$, '42501', 'audit table not directly readable');
select tests.eq((select count(*) from public.subscription_periods)::int, 0, 'administrators do not read tenant tables directly');
reset role;
select tests.ok((select current_period_end between now() + interval '1 month' - interval '1 minute' and now() + interval '1 month' + interval '1 minute'
                   from public.organization_subscriptions where organization_id = :'org'), 'expired subscription restarts at approval');
select tests.ok((select receipt_number like 'RCP-%' from public.subscription_receipts where payment_request_id = :'req1'), 'receipt issued');
select tests.eq((select decided_by from public.payment_requests where id = :'req1'), :payadm::uuid, 'approving administrator recorded');
select tests.throws(format($$select public.admin_approve_payment(%L)$$, :'req1'), 'payment_already_processed', 'a payment cannot be approved twice');
select tests.throws(format($$select public.admin_reject_payment(%L, 'Too late now')$$, :'req1'), 'payment_already_processed', 'an approved payment cannot be rejected');
select tests.eq((select count(*) from public.subscription_periods where payment_request_id = :'req1')::int, 1, 'exactly one activation per payment');
select tests.ok(exists (select 1 from public.platform_audit_logs where action = 'payment.approve' and target_id = :'req1'), 'approval is audited (platform)');
select tests.ok(exists (select 1 from public.audit_logs where action = 'subscription.payment_approved' and organization_id = :'org'), 'approval is audited (organisation)');
select tests.ok(exists (select 1 from public.merchant_notifications where organization_id = :'org' and kind = 'payment_approved'), 'merchant notified of approval');
select tests.eq((select count(*) from public.journal_entries where organization_id = :'org')::int, 0, 'platform revenue never touches the merchant ledger');
select tests.login_mfa(:payadm::uuid);

-- Early renewal keeps the remaining days
select tests.login(:merchant::uuid);
select tests.ok(public.save_exchange_rate(:'org', 'USD', current_date, 42) is not null, 'operations allowed after approval');
select current_period_end as end_before from public.organization_subscriptions where organization_id = :'org' \gset
select public.create_payment_request(:'org', :'plan_y', :'m_bankily', 5000, 'MRU', 'TX-2002', current_date, '+22236000001') as req2 \gset
select public.submit_payment_request(:'req2', :'org' || '/' || :'req2' || '/receipt.pdf', 'application/pdf', 50000);
select public.create_payment_request(:'org', :'plan_m', :'m_bankily', 500, 'MRU', 'TX-3003', current_date, '+22236000001') as req3 \gset
select public.submit_payment_request(:'req3', :'org' || '/' || :'req3' || '/receipt.jpg', 'image/jpeg', 50000);
select tests.login_mfa(:payadm::uuid);
select public.admin_approve_payment(:'req2');
reset role;
select tests.eq((select current_period_end from public.organization_subscriptions where organization_id = :'org'),
                (:'end_before'::timestamptz + interval '12 months'), 'early renewal extends from the current expiry');

-- Rejection
select current_period_end as end_mid from public.organization_subscriptions where organization_id = :'org' \gset
select tests.login_mfa(:payadm::uuid);
select tests.throws(format($$select public.admin_reject_payment(%L, '')$$, :'req3'), 'rejection_reason_required', 'rejection requires a reason');
select public.admin_reject_payment(:'req3', 'Reference not found in the wallet statement');
select tests.eq((select status from public.payment_requests where id = :'req3'), 'rejected', 'payment rejected');
reset role;
select tests.eq((select current_period_end from public.organization_subscriptions where organization_id = :'org'), :'end_mid'::timestamptz, 'rejection leaves the subscription unchanged');
select tests.ok(exists (select 1 from public.merchant_notifications where organization_id = :'org' and kind = 'payment_rejected'), 'merchant notified of rejection');
reset role;
select tests.throws(format($$update public.payment_requests set status = 'pending' where id = %L$$, :'req3'), 'payment_already_processed', 'decided requests are preserved unchanged');
select tests.throws(format($$delete from public.payment_requests where id = %L$$, :'req3'), 'immutable_record', 'payment requests cannot be deleted');

-- Corrected evidence after a rejection (same reference becomes reusable)
select tests.login(:merchant::uuid);
select public.create_payment_request(:'org', :'plan_m', :'m_bankily', 500, 'MRU', 'TX-3003', current_date, '+22236000001', 'corrected', :'req3') as req4 \gset
select tests.eq((select previous_request_id from public.payment_requests where id = :'req4'), :'req3'::uuid, 'corrected request links the rejected one');
select public.cancel_payment_request(:'req4');

-- ---------------------------------------------------------------------------
-- Extensions, plan changes, suspensions
-- ---------------------------------------------------------------------------
select tests.login_mfa(:payadm::uuid);
select tests.throws(format($$select public.admin_extend_subscription(%L, 10, '')$$, :'org2'), 'reason_required', 'extensions require a reason');
select tests.throws(format($$select public.admin_set_merchant_status(%L, 'suspended', 'Abuse report')$$, :'org'), 'permission_denied', 'payment administrators cannot suspend merchants');
select public.admin_extend_subscription(:'org2', 10, 'Goodwill extension after outage');
select tests.eq((public.admin_get_merchant(:'org2') ->> 'state'), 'active', 'manual extension grants access');
reset role;
select tests.ok(exists (select 1 from public.platform_audit_logs where action = 'subscription.extend' and organization_id = :'org2'), 'extension audited');

select tests.login_mfa(:superadm::uuid);
select public.admin_set_merchant_status(:'org', 'suspended', 'Fraud investigation');
select tests.login(:merchant::uuid);
select tests.eq(public.get_billing_overview(:'org') ->> 'state', 'suspended', 'merchant suspended');
select tests.throws(format($$select public.save_exchange_rate(%L, 'USD', current_date, 43)$$, :'org'), 'account_suspended', 'suspended: operations blocked');
select tests.ok((select count(*) from public.accounts where organization_id = :'org') > 0, 'suspended: data preserved and readable');
select tests.throws(format($$select public.start_free_trial(%L)$$, :'org'), 'account_suspended', 'suspended accounts cannot start trials');
select tests.login_mfa(:superadm::uuid);
select public.admin_set_merchant_status(:'org', 'active', 'Investigation closed');
select tests.login(:merchant::uuid);
select tests.ok(public.save_exchange_rate(:'org', 'USD', current_date, 44) is not null, 'restored: operations allowed again');
select tests.throws($$select * from public.account_suspensions$$, '42501', 'suspension records are not exposed to merchants');
reset role;
select tests.eq((select count(*) from public.account_suspensions where organization_id = :'org')::int, 2, 'suspension history kept');

-- ---------------------------------------------------------------------------
-- Admin role safety
-- ---------------------------------------------------------------------------
select tests.login_mfa(:superadm::uuid);
select public.admin_save_role(null, 'finance_viewer', 'Finance viewer', null, array['platform.reports.view','platform.dashboard.view']) as custom_role \gset
select id as super_role from public.admin_list_roles() where key = 'super_admin' \gset
select tests.throws(format($$select public.admin_save_role(%L, 'super_admin', 'X', null, array[]::text[])$$, :'super_role'),
                    'system_role_immutable', 'system roles are immutable');
select tests.throws($$select public.admin_save_role(null, 'bogus', 'Bogus', null, array['platform.nope'])$$, 'invalid_permission', 'unknown permissions rejected');
reset role;
-- Only one super admin: demoting the last one is refused (even by another super admin).
insert into public.platform_admins (user_id, role_id) select :staff::uuid, id from public.platform_roles where key = 'super_admin';
select tests.login_mfa(:staff::uuid);
select public.admin_update_admin(:superadm::uuid, 'support_admin', 'active');
select tests.login_mfa(:superadm::uuid);
select tests.throws($$select public.admin_get_settings()$$, 'permission_denied', 'demoted administrator loses permissions immediately');
select tests.login_mfa(:staff::uuid);
select tests.throws(format($$select public.admin_update_admin(%L, 'support_admin', 'active')$$, :staff), 'cannot_modify_self', 'the last super administrator cannot demote themselves');
reset role;
select tests.as_superuser(format($$update public.platform_admins set role_id = (select id from public.platform_roles where key = 'super_admin') where user_id = %L$$, :superadm));
select tests.login_mfa(:superadm::uuid);
select public.admin_update_admin(:staff::uuid, 'support_admin', 'active');
select tests.throws(format($$select public.admin_update_admin(%L, 'payment_admin', 'suspended')$$, :superadm), 'cannot_modify_self', 'self-suspension refused');

-- ---------------------------------------------------------------------------
-- Support tickets
-- ---------------------------------------------------------------------------
select tests.login(:merchant2::uuid);
select public.create_support_ticket(:'org2', 'Cannot upload proof', 'billing', 'The upload button fails') as ticket \gset
select tests.login(:merchant::uuid);
select tests.eq((select count(*) from public.support_tickets)::int, 0, 'tickets are private to their organisation');
select tests.throws(format($$select public.add_support_message(%L, 'hi')$$, :'ticket'), 'ticket_not_found', 'cannot post to another tenant''s ticket');
select tests.login_mfa(:supadm::uuid);
select public.admin_reply_ticket(:'ticket', 'Please try a smaller PDF.');
select tests.login(:merchant2::uuid);
select tests.eq((select status from public.support_tickets where id = :'ticket'), 'answered', 'staff reply recorded');
select tests.eq((select count(*) from public.support_messages where ticket_id = :'ticket')::int, 2, 'merchant sees the conversation');

-- ---------------------------------------------------------------------------
-- Platform reports use approved payments only
-- ---------------------------------------------------------------------------
select tests.login_mfa(:superadm::uuid);
select public.admin_platform_report(current_date - 30, current_date) as rpt \gset
select tests.eq((:'rpt'::jsonb -> 'collections' -> 0 ->> 'total')::numeric, 5500::numeric, 'collections = approved payments only');
select tests.eq((:'rpt'::jsonb -> 'conversions' ->> 'converted')::int, 1, 'trial-to-paid conversion counted');
select tests.eq((public.admin_dashboard_stats() -> 'payments' ->> 'rejected')::int, 1, 'dashboard counts rejected payments');
select tests.throws($$select public.admin_platform_report(current_date, current_date - 1)$$, 'invalid_date_range', 'report range validated');

-- ---------------------------------------------------------------------------
-- Printing: permissions and copy numbering
-- ---------------------------------------------------------------------------
select tests.login(:merchant::uuid);
insert into public.printer_profiles (organization_id, name, paper, is_default) values (:'org', 'Counter 1', '80mm', true);
select tests.throws(format($$insert into public.printer_profiles (organization_id, name, paper, printer_type) values (%L, 'Bad', 'a4', 'thermal')$$, :'org'),
                    '23514', 'thermal printers use 58/80 mm paper');
select tests.eq((public.record_print_job(:'org', 'subscription_receipt', :'req1', null, null, 'browser', 'failed', 'printer_offline') ->> 'copy_number')::int, 1, 'failed print logged');
select tests.eq((public.record_print_job(:'org', 'subscription_receipt', :'req1', null, null, 'browser', 'sent') ->> 'is_reprint')::boolean, false, 'first successful print is the original');
select tests.eq((public.record_print_job(:'org', 'subscription_receipt', :'req1', null, null, 'browser', 'sent') ->> 'copy_number')::int, 2, 'reprint numbered as copy 2');
select tests.eq(public.print_count(:'org', 'subscription_receipt', :'req1'), 2, 'print count');
select tests.throws(format($$select public.record_print_job(%L, 'sale_receipt', null, null, null, 'browser', 'sent')$$, :'org'), 'print_document_required', 'document prints need a document id');
select tests.throws($$update public.print_jobs set status = 'sent'$$, '42501', 'print history is read-only');
select tests.login(:merchant2::uuid);
select tests.eq((select count(*) from public.printer_profiles)::int, 0, 'printer profiles are tenant-isolated');
select tests.throws(format($$select public.record_print_job(%L, 'test', null, null, null, 'browser', 'sent')$$, :'org'), 'not_a_member', 'cannot log prints for another tenant');
reset role;
