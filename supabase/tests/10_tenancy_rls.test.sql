-- =============================================================================
-- Tenant isolation, RLS, privileges, RBAC and privilege-escalation tests
-- =============================================================================
\set alice   '''a11ce000-0000-4000-8000-000000000001'''
\set bob     '''b0b00000-0000-4000-8000-000000000002'''
\set mallory '''aa110000-0000-4000-8000-000000000003'''
\set carol   '''ca201000-0000-4000-8000-000000000004'''

select tests.create_user(:alice::uuid,   'alice@example.test',   'Alice');
select tests.create_user(:bob::uuid,     'bob@example.test',     'Bob');
select tests.create_user(:mallory::uuid, 'mallory@example.test', 'Mallory');
select tests.create_user(:carol::uuid,   'carol@example.test',   'Carol');

select tests.eq((select count(*) from public.profiles)::int, 4, 'profiles auto-created by auth trigger');

-- Alice creates organisation A, Bob creates organisation B.
select tests.login(:alice::uuid);
select public.create_organization('{"name":"Alpha SARL","industry":"retail","base_currency":"MRU","coa_template":"commerce","modules":["sales","inventory","pos"]}'::jsonb) as org_a \gset
select tests.grant_access(:'org_a'::uuid);
reset role;
select tests.login(:bob::uuid);
select public.create_organization('{"name":"Beta Services","industry":"services","base_currency":"MRU","coa_template":"services"}'::jsonb) as org_b \gset
select tests.grant_access(:'org_b'::uuid);
reset role;

-- ---------------------------------------------------------------------------
-- Onboarding produced a complete organisation
-- ---------------------------------------------------------------------------
select tests.ok(exists(select 1 from public.organization_members where organization_id = :'org_a' and user_id = :alice::uuid and is_owner), 'creator is owner');
select tests.eq((select count(*) from public.roles where organization_id = :'org_a' and is_system)::int, 14, '14 system roles seeded');
select tests.ok((select count(*) from public.accounts where organization_id = :'org_a') > 40, 'chart of accounts seeded');
select tests.ok(exists(select 1 from public.accounts where organization_id = :'org_a' and code = '1300'), 'commerce template has inventory');
select tests.ok(not exists(select 1 from public.accounts where organization_id = :'org_b' and code = '1300'), 'services template has no inventory');
select tests.ok((select retained_earnings_account_id is not null from public.organization_settings where organization_id = :'org_a'), 'retained earnings configured');
select tests.eq((select count(*) from public.fiscal_periods where organization_id = :'org_a')::int, 12, 'fiscal year with 12 periods');
select tests.ok(exists(select 1 from public.branches where organization_id = :'org_a' and is_headquarters), 'HQ branch created');
select tests.eq((select count(*) from public.organization_modules where organization_id = :'org_a' and is_enabled)::int, 4, 'accounting + 3 selected modules enabled');

-- ---------------------------------------------------------------------------
-- Isolation: each user sees only their organisation
-- ---------------------------------------------------------------------------
select tests.login(:alice::uuid);
select tests.eq((select count(*) from public.organizations)::int, 1, 'alice sees exactly one organisation');
select tests.eq((select count(*) from public.accounts where organization_id = :'org_b')::int, 0, 'alice cannot read org B accounts');
select tests.eq((select count(*) from public.organization_members where organization_id = :'org_b')::int, 0, 'alice cannot read org B members');
select tests.eq((select count(*) from public.audit_logs where organization_id = :'org_b')::int, 0, 'alice cannot read org B audit log');
select tests.throws(format($$insert into public.accounts (organization_id, code, name, account_type, account_subtype) values (%L, '9999', 'Hack', 'asset', 'current_asset')$$, :'org_b'),
                    '42501', 'alice cannot insert accounts into org B (RLS)');
select tests.throws(format($$select public.save_journal_entry('{"organization_id":"%s","entry_date":"2026-01-10","description":"x","lines":[]}'::jsonb)$$, :'org_b'),
                    'not_a_member', 'alice cannot create journal entries in org B');
select tests.throws(format($$select public.list_members(%L)$$, :'org_b'), 'not_a_member', 'alice cannot list org B members');
select tests.eq(cardinality(public.my_permissions(:'org_b')), 0, 'alice has no permissions in org B');
-- Updating another tenant's organisation silently affects zero rows under RLS.
update public.organizations set name = 'pwned' where id = :'org_b';
reset role;
select tests.eq((select name from public.organizations where id = :'org_b'), 'Beta Services', 'org B unchanged after cross-tenant update attempt');

-- Mallory (no membership) sees nothing.
select tests.login(:mallory::uuid);
select tests.eq((select count(*) from public.organizations)::int, 0, 'non-member sees no organisations');
select tests.eq((select count(*) from public.journal_entries)::int, 0, 'non-member sees no journal entries');
reset role;

-- Anonymous role has no access to tenant data.
set role anon;
select tests.throws('select count(*) from public.organizations', '42501', 'anon cannot read organizations');
select tests.throws('select count(*) from public.journal_entries', '42501', 'anon cannot read journal entries');
select tests.throws($$select public.create_organization('{"name":"x"}'::jsonb)$$, '42501', 'anon cannot call create_organization');
reset role;

-- ---------------------------------------------------------------------------
-- Direct writes to authoritative tables are impossible for clients
-- ---------------------------------------------------------------------------
select tests.login(:alice::uuid);
select tests.throws(format($$insert into public.journal_entries (organization_id, entry_date, description, currency_code) values (%L, current_date, 'x', 'MRU')$$, :'org_a'),
                    '42501', 'owner cannot insert journal_entries directly');
select tests.throws('update public.journal_entries set description = ''x''', '42501', 'owner cannot update journal_entries directly');
select tests.throws('delete from public.journal_entry_lines', '42501', 'owner cannot delete journal lines directly');
select tests.throws('delete from public.audit_logs', '42501', 'audit log not deletable by clients');
select tests.throws(format($$insert into public.organization_members (organization_id, user_id, is_owner) values (%L, %L, true)$$, :'org_a', :mallory::uuid),
                    '42501', 'cannot self-insert memberships');
select tests.throws(format($$update public.organizations set base_currency = 'USD' where id = %L$$, :'org_a'),
                    '42501', 'base currency not client-updatable');
select tests.throws('select token_hash from public.invitations', '42501', 'invitation token hash unreadable');
select tests.throws('select * from public.idempotency_keys', '42501', 'idempotency keys unreadable');
select tests.throws(format($$select private.next_document_number(%L, 'journal_entry', 2026)$$, :'org_a'), '42501', 'internal private functions not executable by clients');
select tests.throws(format($$select private.post_entry(gen_random_uuid())$$), '42501', 'internal posting routine not executable by clients');
reset role;

-- ---------------------------------------------------------------------------
-- Cross-tenant references are structurally impossible (composite FKs)
-- ---------------------------------------------------------------------------
select id as b_cash from public.accounts where organization_id = :'org_b' and code = '1110' \gset
select id as a_cash from public.accounts where organization_id = :'org_a' and code = '1110' \gset
select tests.login(:alice::uuid);
select tests.throws(format($$select public.save_journal_entry(jsonb_build_object('organization_id', %L, 'entry_date', current_date, 'description', 'cross',
                    'lines', jsonb_build_array(jsonb_build_object('account_id', %L, 'debit', 10), jsonb_build_object('account_id', %L, 'credit', 10))))$$,
                    :'org_a', :'a_cash', :'b_cash'),
                    '23503', 'journal line cannot reference another tenant''s account');
reset role;

-- ---------------------------------------------------------------------------
-- Invitations & RBAC
-- ---------------------------------------------------------------------------
select id as role_accountant from public.roles where organization_id = :'org_a' and key = 'accountant' \gset
select id as role_admin      from public.roles where organization_id = :'org_a' and key = 'org_admin' \gset
select tests.login(:alice::uuid);
select (public.invite_member(:'org_a', 'Mallory@Example.test', :'role_accountant')) ->> 'token' as tok_mallory \gset
reset role;

-- Wrong user cannot accept someone else's invitation.
select tests.login(:carol::uuid);
select tests.throws(format($$select public.accept_invitation(%L)$$, :'tok_mallory'), 'invitation_email_mismatch', 'invitation bound to e-mail');
select tests.throws($$select public.accept_invitation('deadbeef')$$, 'invitation_invalid', 'forged token rejected');
reset role;

select tests.login(:mallory::uuid);
select tests.eq(public.accept_invitation(:'tok_mallory'), :'org_a'::uuid, 'mallory accepts invitation');
select tests.throws(format($$select public.accept_invitation(%L)$$, :'tok_mallory'), 'invitation_invalid', 'invitation is single-use');
select tests.ok('accounting.journal.create' = any (public.my_permissions(:'org_a')), 'accountant can create journals');
select tests.ok(not ('org.members.manage' = any (public.my_permissions(:'org_a'))), 'accountant cannot manage members');
select tests.throws(format($$select public.invite_member(%L, 'x@example.test', %L)$$, :'org_a', :'role_admin'), 'permission_denied', 'accountant cannot invite');
select tests.throws(format($$select public.set_module_enabled(%L, 'payroll', true)$$, :'org_a'), 'permission_denied', 'accountant cannot change modules');
select tests.eq((select count(*) from public.audit_logs)::int, 0, 'accountant cannot read the audit trail');
select tests.ok((select count(*) from public.accounts where organization_id = :'org_a') > 0, 'accountant reads accounts');
reset role;

-- Privilege escalation: a "member manager" role without accounting powers
-- cannot grant org_admin (which holds permissions it lacks).
select tests.login(:alice::uuid);
select public.save_role(:'org_a', null, 'member_manager', 'Member manager', null, array['org.members.manage','hr.view']) as role_mm \gset
select (public.invite_member(:'org_a', 'carol@example.test', :'role_mm')) ->> 'token' as tok_carol \gset
reset role;
select tests.login(:carol::uuid);
select public.accept_invitation(:'tok_carol');
select tests.throws(format($$select public.invite_member(%L, 'eve@example.test', %L)$$, :'org_a', :'role_admin'),
                    'cannot_grant_unheld_permission', 'cannot invite with a more powerful role');
select tests.throws(format($$select public.save_role(%L, null, 'sneaky', 'Sneaky', null, array['accounting.journal.post'])$$, :'org_a'),
                    'permission_denied', 'cannot create roles without org.roles.manage');
select member_id as carol_member from public.list_members(:'org_a') where email = 'carol@example.test' \gset
select tests.throws(format($$select public.set_member_roles(%L, jsonb_build_array(jsonb_build_object('role_id', %L)))$$, :'carol_member', :'role_admin'),
                    'cannot_change_own_roles', 'cannot escalate own roles');
select member_id as alice_member from public.list_members(:'org_a') where email = 'alice@example.test' \gset
select tests.throws(format($$select public.set_member_status(%L, 'suspended')$$, :'alice_member'), 'owner_protected', 'cannot suspend the owner');
reset role;

-- Suspension removes access immediately.
select id as mallory_member from public.organization_members where organization_id = :'org_a' and user_id = :mallory::uuid \gset
select tests.login(:alice::uuid);
select public.set_member_status(:'mallory_member', 'suspended');
reset role;
select tests.login(:mallory::uuid);
select tests.eq((select count(*) from public.organizations)::int, 0, 'suspended member loses access');
select tests.throws(format($$select public.save_journal_entry('{"organization_id":"%s","entry_date":"2026-01-10","description":"x","lines":[]}'::jsonb)$$, :'org_a'),
                    'not_a_member', 'suspended member cannot write');
reset role;

-- Platform administrators get NO implicit access to tenant financial data.
insert into public.platform_admins (user_id, role_id) select :carol::uuid, id from public.platform_roles where key = 'super_admin';
select tests.login_mfa(:carol::uuid);
select tests.eq((select count(*) from public.journal_entries where organization_id = :'org_b')::int, 0, 'platform admin cannot read tenant journals');
select tests.eq((select count(*) from public.organizations where id = :'org_b')::int, 0, 'platform admin cannot read non-member organisation');
reset role;

-- Audit log is append-only even for the table owner.
select tests.ok((select count(*) from public.audit_logs where organization_id = :'org_a') > 0, 'administrative actions are audited');
select tests.throws('update public.audit_logs set action = ''tampered''', 'immutable_record', 'audit rows cannot be updated');
select tests.throws('delete from public.audit_logs', 'immutable_record', 'audit rows cannot be deleted');
select tests.ok(exists(select 1 from public.audit_logs where action = 'member.invite' and organization_id = :'org_a'), 'invitations audited');
select tests.ok(not exists(select 1 from public.audit_logs where new_values ? 'token' or new_values ? 'token_hash'), 'tokens never written to the audit log');
