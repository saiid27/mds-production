select tests.create_phone_user('0fff0000-0000-4000-8000-000000000001', '+22236000901');
select tests.create_phone_user('0fff0000-0000-4000-8000-000000000002', '+22236000902');
select tests.create_user('0fff0000-0000-4000-8000-000000000010', 'revoke-admin@example.test');
insert into public.platform_admins(user_id,role_id) select '0fff0000-0000-4000-8000-000000000010',id from public.platform_roles where key='super_admin';
select tests.login('0fff0000-0000-4000-8000-000000000001');
select public.create_organization('{"name":"Session Test","base_currency":"MRU"}') as org \gset
reset role;
select tests.grant_access(:'org');
insert into auth.sessions(id,user_id) values
('0fff0000-0000-4000-8000-000000000101','0fff0000-0000-4000-8000-000000000001'),
('0fff0000-0000-4000-8000-000000000102','0fff0000-0000-4000-8000-000000000002');
insert into auth.refresh_tokens(session_id) values ('0fff0000-0000-4000-8000-000000000101');
select tests.login('0fff0000-0000-4000-8000-000000000001');
select tests.throws(format($$select public.admin_revoke_merchant_sessions(%L,'Security review')$$,:'org'),'platform_admin_required','merchant cannot revoke sessions');
select tests.login('0fff0000-0000-4000-8000-000000000010');
select tests.throws(format($$select public.admin_revoke_merchant_sessions(%L,'')$$,:'org'),'reason_required','administrator without MFA reaches reason validation');
select tests.login_mfa('0fff0000-0000-4000-8000-000000000010');
select tests.throws(format($$select public.admin_revoke_merchant_sessions(%L,'')$$,:'org'),'reason_required','reason required');
select tests.eq(public.admin_revoke_merchant_sessions(:'org','Security review'),1,'one merchant session revoked');
select tests.eq(public.admin_revoke_merchant_sessions(:'org','Security review'),0,'repeat revocation is idempotent');
reset role;
select tests.eq((select count(*) from auth.refresh_tokens),0::bigint,'refresh token removed');
select tests.eq((select count(*) from auth.sessions where user_id='0fff0000-0000-4000-8000-000000000001'),0::bigint,'merchant auth session deleted');
select tests.eq((select count(*) from auth.sessions where user_id='0fff0000-0000-4000-8000-000000000002'),1::bigint,'other merchant sessions preserved');
select tests.login('0fff0000-0000-4000-8000-000000000001');
select set_config('request.jwt.claims','{"sub":"0fff0000-0000-4000-8000-000000000001","role":"authenticated","session_id":"0fff0000-0000-4000-8000-000000000101"}',false);
select tests.ok(not private.is_member(:'org'),'revoked JWT loses membership access immediately');
select tests.ok(not private.is_owner(:'org'),'revoked JWT loses owner permissions');
select tests.ok(not private.has_permission(:'org','accounting.journal.create'),'revoked JWT loses ERP write permissions');
select tests.eq((select count(*) from public.accounts where organization_id=:'org'),0::bigint,'RLS denies financial reads with revoked JWT');
select tests.throws($$select * from private.revoked_sessions$$,'42501','revocation registry is private');
select set_config('request.jwt.claims','{"sub":"0fff0000-0000-4000-8000-000000000001","role":"authenticated","session_id":"0fff0000-0000-4000-8000-000000000199"}',false);
select tests.ok(private.is_member(:'org'),'new authenticated session regains authorized access');
