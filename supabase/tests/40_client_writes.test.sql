-- =============================================================================
-- Direct table writes performed by the frontend (src/services/*). Verifies the
-- exact statements succeed for authorised roles and fail for everyone else,
-- including cross-tenant attempts and privileged columns.
-- =============================================================================
\set owner  '''0ddd0000-0000-4000-8000-000000000001'''
\set acct   '''0ddd0000-0000-4000-8000-000000000002'''
\set viewer '''0ddd0000-0000-4000-8000-000000000003'''
\set rival  '''0ddd0000-0000-4000-8000-000000000004'''

select tests.create_user(:owner::uuid,  'cw-owner@example.test');
select tests.create_user(:acct::uuid,   'cw-acct@example.test');
select tests.create_user(:viewer::uuid, 'cw-viewer@example.test');
select tests.create_user(:rival::uuid,  'cw-rival@example.test');

select tests.login(:owner::uuid);
select public.create_organization('{"name":"Delta Services","industry":"services","base_currency":"MRU","coa_template":"services"}'::jsonb) as org \gset
select tests.grant_access(:'org'::uuid);
select public.create_organization('{"name":"Delta Second","industry":"services","base_currency":"MRU"}'::jsonb) as org2 \gset
select tests.grant_access(:'org2'::uuid);
select id as role_acct   from public.roles where organization_id = :'org' and key = 'accountant' \gset
select id as role_viewer from public.roles where organization_id = :'org' and key = 'read_only' \gset
select (public.invite_member(:'org', 'cw-acct@example.test', :'role_acct')) ->> 'token' as tok_acct \gset
select (public.invite_member(:'org', 'cw-viewer@example.test', :'role_viewer')) ->> 'token' as tok_viewer \gset
select tests.login(:acct::uuid);   select public.accept_invitation(:'tok_acct');
select tests.login(:viewer::uuid); select public.accept_invitation(:'tok_viewer');
select tests.login(:rival::uuid);
select public.create_organization('{"name":"Rival Co","industry":"retail","base_currency":"MRU"}'::jsonb) as rival_org \gset
select tests.grant_access(:'rival_org'::uuid);
reset role;

-- ---------------------------------------------------------------------------
-- organizations: updateOrganization() whitelisted columns only
-- ---------------------------------------------------------------------------
select tests.login(:owner::uuid);
update public.organizations set name = 'Delta Services SARL', legal_name = 'Delta Services SARL', city = 'Nouakchott',
       address = 'Tevragh Zeina', phone = '+222 00 00 00 00', email = 'info@delta.test', tax_id = 'NIF-1', registration_number = 'RC-1'
 where id = :'org';
select tests.eq((select name from public.organizations where id = :'org'), 'Delta Services SARL', 'owner updates organization profile');
select tests.throws(format($$update public.organizations set base_currency = 'USD' where id = %L$$, :'org'), '42501', 'base currency is not client-writable');
select tests.throws(format($$update public.organizations set status = 'archived' where id = %L$$, :'org'), '42501', 'organization status is not client-writable');
select tests.throws(format($$update public.organizations set created_by = %L where id = %L$$, :rival, :'org'), '42501', 'creator is not client-writable');
select tests.throws(format($$update public.organization_members set is_owner = true where organization_id = %L$$, :'org'), '42501', 'ownership is not client-writable');
update public.organizations set logo_path = :'org' || '/branding/logo.png' where id = :'org';
select tests.throws(format($$update public.organizations set logo_path = %L where id = %L$$, :'rival_org' || '/branding/logo.png', :'org'),
                    '23514', 'logo path must stay inside the organization folder');
select tests.login(:viewer::uuid);
update public.organizations set name = 'Hijacked' where id = :'org';
select tests.eq((select name from public.organizations where id = :'org'), 'Delta Services SARL', 'read-only member cannot rename the organization');
select tests.login(:rival::uuid);
update public.organizations set name = 'Hijacked' where id = :'org';
reset role;
select tests.eq((select name from public.organizations where id = :'org'), 'Delta Services SARL', 'other tenants cannot rename the organization');

-- ---------------------------------------------------------------------------
-- accounts: saveAccount() insert / update
-- ---------------------------------------------------------------------------
select tests.login(:acct::uuid);
insert into public.accounts (organization_id, code, name, account_type, account_subtype, parent_id, description, is_postable, currency_code, is_active)
values (:'org', '6290', 'Frais divers', 'expense', 'operating_expense', null, null, true, null, true);
select tests.ok(exists(select 1 from public.accounts where organization_id = :'org' and code = '6290'), 'accountant creates an account');
select tests.eq((select created_by from public.accounts where organization_id = :'org' and code = '6290'), :acct::uuid, 'created_by is taken from the session');
update public.accounts set name = 'Frais divers de gestion', description = 'Divers' where organization_id = :'org' and code = '6290';
select tests.eq((select name from public.accounts where organization_id = :'org' and code = '6290'), 'Frais divers de gestion', 'accountant renames an account');
select tests.throws(format($$insert into public.accounts (organization_id, code, name, account_type, account_subtype, is_postable, is_system)
                             values (%L, '6291', 'Fake system', 'expense', 'operating_expense', true, true)$$, :'org'),
                    '42501', 'clients cannot create system accounts');
select tests.throws(format($$update public.accounts set is_system = false where organization_id = %L$$, :'org'), '42501', 'system flag is not client-writable');
select tests.throws(format($$update public.accounts set is_control = false where organization_id = %L$$, :'org'), '42501', 'control flag is not client-writable');
select tests.throws(format($$update public.accounts set organization_id = %L where organization_id = %L and code = '6290'$$, :'org2', :'org'), '42501', 'accounts cannot move between organizations');
select tests.throws(format($$delete from public.accounts where organization_id = %L and code = '6290'$$, :'org'), '42501', 'accounts cannot be deleted by clients');
select tests.throws(format($$insert into public.accounts (organization_id, code, name, account_type, account_subtype, is_postable)
                             values (%L, '6292', 'Cross tenant', 'expense', 'operating_expense', true)$$, :'rival_org'),
                    '42501', 'accountant cannot create accounts in another tenant');
select tests.login(:viewer::uuid);
select tests.throws(format($$insert into public.accounts (organization_id, code, name, account_type, account_subtype, is_postable)
                             values (%L, '6293', 'Viewer account', 'expense', 'operating_expense', true)$$, :'org'),
                    '42501', 'read-only member cannot create accounts');
update public.accounts set name = 'Changed by viewer' where organization_id = :'org' and code = '6290';
reset role;
select tests.eq((select name from public.accounts where organization_id = :'org' and code = '6290'), 'Frais divers de gestion', 'read-only member cannot rename accounts');

-- ---------------------------------------------------------------------------
-- cost_centers: saveCostCenter()
-- ---------------------------------------------------------------------------
select tests.login(:acct::uuid);
insert into public.cost_centers (organization_id, code, name, is_active) values (:'org', 'CC1', 'Administration', true);
update public.cost_centers set name = 'Administration générale' where organization_id = :'org' and code = 'CC1';
select tests.eq((select name from public.cost_centers where organization_id = :'org' and code = 'CC1'), 'Administration générale', 'accountant manages cost centers');
select tests.login(:owner::uuid);
select tests.throws(format($$update public.cost_centers set organization_id = %L where organization_id = %L and code = 'CC1'$$, :'org2', :'org'),
                    '42501', 'cost centers cannot move between organizations');
select tests.login(:viewer::uuid);
select tests.throws(format($$insert into public.cost_centers (organization_id, code, name) values (%L, 'CC2', 'Viewer')$$, :'org'), '42501', 'read-only member cannot create cost centers');

-- ---------------------------------------------------------------------------
-- exchange_rates: saveExchangeRate() → public.save_exchange_rate RPC
-- ---------------------------------------------------------------------------
select tests.login(:owner::uuid);
select public.save_exchange_rate(:'org', 'USD', current_date, '39.80');
select public.save_exchange_rate(:'org', 'USD', current_date, '39.95');
select tests.eq((select rate from public.exchange_rates where organization_id = :'org' and currency_code = 'USD' and rate_date = current_date), 39.95::numeric,
                'saving again updates the rate of the day');
select tests.eq((select count(*)::int from public.exchange_rates where organization_id = :'org' and currency_code = 'USD'), 1, 'one rate per currency and day');
select tests.eq((select created_by from public.exchange_rates where organization_id = :'org' and currency_code = 'USD'), :owner::uuid, 'rate author recorded server-side');
select tests.throws(format($$select public.save_exchange_rate(%L, 'EUR', current_date, -1)$$, :'org'), 'exchange_rate_invalid', 'non-positive rates are rejected');
select tests.throws(format($$select public.save_exchange_rate(%L, 'EUR', current_date, 0.00000000001)$$, :'org'), 'amount_precision', 'rates beyond 10 decimals are rejected');
select tests.throws(format($$select public.save_exchange_rate(%L, 'MRU', current_date, 1)$$, :'org'), 'exchange_rate_not_applicable', 'no rate for the base currency');
select tests.throws(format($$select public.save_exchange_rate(%L, 'MRO', current_date, 0.1)$$, :'org'), 'exchange_rate_not_applicable', 'MRU/MRO ratio is fixed');
select tests.throws(format($$select public.save_exchange_rate(%L, 'ABC', current_date, 1)$$, :'org'), 'invalid_currency', 'unknown currency rejected');
select tests.throws(format($$select public.save_exchange_rate(%L, 'EUR', null, 1)$$, :'org'), 'rate_date_required', 'rate date required');
select tests.throws(format($$insert into public.exchange_rates (organization_id, currency_code, rate_date, rate) values (%L, 'EUR', current_date, 43)$$, :'org'),
                    '42501', 'rates cannot be inserted directly');
select tests.throws(format($$update public.exchange_rates set rate = 1 where organization_id = %L$$, :'org'), '42501', 'rates cannot be updated directly');
select tests.login(:viewer::uuid);
select tests.throws(format($$select public.save_exchange_rate(%L, 'EUR', current_date, 43)$$, :'org'), 'permission_denied', 'read-only member cannot record rates');
select tests.login(:rival::uuid);
select tests.throws(format($$select public.save_exchange_rate(%L, 'EUR', current_date, 43)$$, :'org'), 'not_a_member', 'other tenants cannot record rates');

-- ---------------------------------------------------------------------------
-- branches: saveBranch()
-- ---------------------------------------------------------------------------
select tests.login(:owner::uuid);
insert into public.branches (organization_id, code, name, city, address, phone, is_active) values (:'org', 'NDB', 'Nouadhibou', 'Nouadhibou', null, null, true);
update public.branches set phone = '+222 11 11 11 11' where organization_id = :'org' and code = 'NDB';
select tests.eq((select phone from public.branches where organization_id = :'org' and code = 'NDB'), '+222 11 11 11 11', 'owner manages branches');
select tests.throws(format($$update public.branches set organization_id = %L where organization_id = %L and code = 'NDB'$$, :'org2', :'org'),
                    '42501', 'branches cannot move between organizations');
select tests.throws(format($$update public.branches set is_headquarters = true where organization_id = %L and code = 'NDB'$$, :'org'),
                    '42501', 'headquarters flag is not client-writable');
select tests.throws(format($$update public.branches set is_active = false where organization_id = %L and is_headquarters$$, :'org'),
                    'headquarters_cannot_be_deactivated', 'headquarters cannot be deactivated');
update public.branches set is_active = false where organization_id = :'org' and code = 'NDB';
select tests.eq((select is_active from public.branches where organization_id = :'org' and code = 'NDB'), false, 'other branches can be deactivated');
select tests.login(:acct::uuid);
select tests.throws(format($$insert into public.branches (organization_id, code, name) values (%L, 'ROS', 'Rosso')$$, :'org'), '42501', 'accountant cannot create branches');

-- ---------------------------------------------------------------------------
-- tenant key is immutable even for privileged (definer / service) code paths
-- ---------------------------------------------------------------------------
reset role;
select tests.throws(format($$update public.accounts set organization_id = %L where organization_id = %L and code = '6290'$$, :'org2', :'org'),
                    'immutable_record', 'organization_id is immutable for every role');
select tests.throws(format($$update public.organization_members set organization_id = %L where organization_id = %L$$, :'org2', :'org'),
                    'immutable_record', 'memberships cannot be re-homed');

-- ---------------------------------------------------------------------------
-- profiles: updateProfile() — own row only
-- ---------------------------------------------------------------------------
select tests.login(:viewer::uuid);
update public.profiles set full_name = 'Viewer Name', preferred_language = 'ar' where id = :viewer::uuid;
select tests.throws(format($$update public.profiles set phone = '+22222222222' where id = %L$$, :viewer), '42501', 'the phone number is an auth identifier, not a profile field');
update public.profiles set full_name = 'Pwned' where id = :owner::uuid;
select tests.throws(format($$update public.profiles set created_at = now() - interval '1 year' where id = %L$$, :viewer), '42501', 'profile timestamps are not client-writable');
reset role;
select tests.eq((select full_name from public.profiles where id = :viewer::uuid), 'Viewer Name', 'users update their own profile');
select tests.ok((select full_name from public.profiles where id = :owner::uuid) <> 'Pwned', 'users cannot update other profiles');

-- ---------------------------------------------------------------------------
-- invitations: fetchInvitations() column allow-list; token hash never readable
-- ---------------------------------------------------------------------------
select tests.login(:owner::uuid);
select tests.ok((select count(*) from (select id, organization_id, email, role_id, branch_id, status, expires_at, created_at
                                         from public.invitations where organization_id = :'org') s) >= 2, 'admins list invitations');
select tests.throws(format($$select token_hash from public.invitations where organization_id = %L$$, :'org'), '42501', 'invitation token hashes are not readable');
select tests.login(:viewer::uuid);
select tests.eq((select count(*)::int from public.invitations where organization_id = :'org'), 0, 'members without org.members.manage see no invitations');
reset role;
