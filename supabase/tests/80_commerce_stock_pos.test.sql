select tests.create_user('0abc0000-0000-4000-8000-000000000001','commerce-owner@example.test');
select tests.create_user('0abc0000-0000-4000-8000-000000000002','commerce-outsider@example.test');
select tests.create_user('0abc0000-0000-4000-8000-000000000003','commerce-cashier@example.test');
select tests.login('0abc0000-0000-4000-8000-000000000001');
select public.create_organization('{"name":"Commerce Test","industry":"retail","base_currency":"MRU","coa_template":"commerce","modules":["sales","inventory","pos"]}') as org \gset
select tests.grant_access(:'org');
select id as branch from public.branches where organization_id=:'org' and is_headquarters \gset
select id as cash from public.accounts where organization_id=:'org' and code='1110' \gset
select id as inv from public.accounts where organization_id=:'org' and code='1300' \gset
select id as rev from public.accounts where organization_id=:'org' and code='4100' \gset
select id as cogs from public.accounts where organization_id=:'org' and code='5100' \gset
select id as equity from public.accounts where organization_id=:'org' and code='3900' \gset
select public.commerce_save_settings(:'org',jsonb_build_object('cash_account_id',:'cash','inventory_account_id',:'inv','revenue_account_id',:'rev','cogs_account_id',:'cogs','opening_account_id',:'equity'));
select public.commerce_save_warehouse(:'org','Test warehouse',:'branch') as warehouse \gset
select public.commerce_save_item(:'org','{"sku":"TEA","name":"Tea","sale_price":"150"}') as item \gset
select tests.eq((public.commerce_snapshot(:'org')->'items'->0->>'sale_price'),'150.0000','prices returned as exact strings');
select public.commerce_post(:'org',jsonb_build_object('kind','opening','warehouse_id',:'warehouse','lines',jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','10','unit_price','100'))),'opening-key') as opening \gset
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),10::numeric,'opening stock quantity recorded');
select tests.eq((public.commerce_snapshot(:'org')->'stock'->0->>'value')::numeric,1000::numeric,'opening stock value recorded');
select tests.eq((select status::text from public.journal_entries where id=(:'opening'::jsonb->>'journal_entry_id')::uuid),'posted','opening posts a real ledger entry');
select jsonb_build_object('kind','sale','warehouse_id',:'warehouse','customer_name','Customer','lines',jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','2','unit_price','1'))) as sale_payload \gset
select public.commerce_post(:'org',:'sale_payload','sale-key') as sale \gset
select tests.eq((:'sale'::jsonb->>'total')::numeric,300::numeric,'sale uses server price and ignores forged price');
select tests.eq((:'sale'::jsonb->>'cost')::numeric,200::numeric,'sale uses weighted-average cost');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),8::numeric,'sale decrements stock');
select tests.eq((public.commerce_snapshot(:'org')->'stock'->0->>'value')::numeric,800::numeric,'sale removes acquisition cost');
select tests.eq((select total_debit from public.journal_entries where id=(:'sale'::jsonb->>'journal_entry_id')::uuid),500::numeric,'sale ledger includes revenue and COGS postings');
select tests.throws(format($$select public.reverse_journal_entry(%L,current_date,'Forbidden reversal','reverse-commerce')$$,:'sale'::jsonb->>'journal_entry_id'),'commerce_reverse_document','manual reversal cannot desynchronize stock and ledger');
select tests.eq((select total_credit from public.journal_entries where id=(:'sale'::jsonb->>'journal_entry_id')::uuid),500::numeric,'sale entry is balanced');
select tests.eq((public.commerce_post(:'org',:'sale_payload','sale-key')->>'id'),:'sale'::jsonb->>'id','retry returns the original document');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),8::numeric,'retry does not decrement stock again');
select tests.eq(jsonb_array_length(public.commerce_document_lines(:'org',(:'sale'::jsonb->>'id')::uuid)),1,'receipt lines are readable');
select tests.throws(format($$select public.commerce_post(%L,%L::jsonb||'{"customer_name":"Changed"}'::jsonb,'sale-key')$$,:'org',:'sale_payload'),'idempotency_key_reused','changed request cannot reuse a completed key');
select tests.throws(format($$select public.commerce_post(%L,jsonb_build_object('kind','pos','warehouse_id',%L,'lines',jsonb_build_array(jsonb_build_object('item_id',%L,'quantity','9'))),'too-many')$$,:'org',:'warehouse',:'item'),'commerce_insufficient_stock','overselling is blocked');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),8::numeric,'failed sale rolls stock back');
select tests.eq((select count(*) from public.commerce_documents where organization_id=:'org'),2::bigint,'failed sale creates no document');
select tests.throws(format($$select public.commerce_post(%L,jsonb_build_object('kind','sale','warehouse_id',%L,'lines',jsonb_build_array(jsonb_build_object('item_id',%L,'quantity','1'),jsonb_build_object('item_id',%L,'quantity','1'))),'duplicate')$$,:'org',:'warehouse',:'item',:'item'),'commerce_duplicate_item','duplicate item lines rejected');
select tests.throws(format($$insert into public.commerce_stock(organization_id,warehouse_id,item_id,quantity) values(%L,%L,%L,999)$$,:'org',:'warehouse',:'item'),'42501','direct stock forgery denied');
select tests.throws(format($$update public.commerce_documents set total=1 where id=%L$$,:'sale'::jsonb->>'id'),'42501','posted document cannot be edited by client');
select tests.login('0abc0000-0000-4000-8000-000000000002');
select tests.eq((select count(*) from public.commerce_items),0::bigint,'outsider cannot read items');
select tests.eq((select count(*) from public.commerce_documents),0::bigint,'outsider cannot read documents');
select tests.throws(format($$select public.commerce_snapshot(%L)$$,:'org'),'permission_denied','snapshot RPC isolates tenants');
select tests.throws(format($$select public.commerce_document_lines(%L,%L)$$,:'org',:'sale'::jsonb->>'id'),'permission_denied','receipt RPC isolates tenants');
reset role;
insert into public.organization_members(organization_id,user_id) values(:'org','0abc0000-0000-4000-8000-000000000003') returning id as cashier_member \gset
insert into public.member_roles(organization_id,member_id,role_id) select :'org', :'cashier_member',id from public.roles where organization_id=:'org' and key='cashier';
select tests.login('0abc0000-0000-4000-8000-000000000003');
select tests.ok((public.commerce_snapshot(:'org')->'stock'->0->'value')='null'::jsonb,'cashier cannot see acquisition costs through RPC');
select tests.throws($$select value from public.commerce_stock$$,'42501','cashier cannot bypass cost masking with REST reads');
select public.commerce_post(:'org',jsonb_build_object('kind','pos','warehouse_id',:'warehouse','lines',jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','1'))),'pos-sale-key') as pos \gset
select tests.eq((:'pos'::jsonb->>'total')::numeric,150::numeric,'cashier posts a POS sale');
select tests.ok(:'pos'::jsonb->'cost'='null'::jsonb,'checkout response hides acquisition costs from cashier');
select tests.throws(format($$select public.commerce_document_lines(%L,%L)$$,:'org',:'opening'::jsonb->>'id'),'permission_denied','cashier cannot infer costs from opening-stock lines');
select tests.throws(format($$select public.commerce_save_item(%L,'{"sku":"X","name":"No","sale_price":"1"}')$$,:'org'),'permission_denied','cashier cannot manage item prices');
select tests.login('0abc0000-0000-4000-8000-000000000001');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),7::numeric,'POS and sales share the same real stock');
select tests.eq((public.commerce_snapshot(:'org')->'stock'->0->>'value')::numeric,700::numeric,'POS and ledger valuation remain synchronized');
select tests.as_superuser(format($$update public.organization_subscriptions set current_period_start=now()-interval '40 days',current_period_end=now()-interval '1 day' where organization_id=%L$$,:'org'));
select tests.throws(format($$select public.commerce_post(%L,%L,'expired-key')$$,:'org',:'sale_payload'),'subscription_inactive','expired subscription cannot post sales');
select tests.throws(format($$select public.commerce_snapshot(%L)$$,:'org'),'permission_denied','expired subscription cannot open commercial modules');
select tests.grant_access(:'org');
select public.set_module_enabled(:'org','pos',false);
select tests.throws(format($$select public.commerce_post(%L,jsonb_build_object('kind','pos','warehouse_id',%L,'lines',jsonb_build_array(jsonb_build_object('item_id',%L,'quantity','1'))),'disabled-key')$$,:'org',:'warehouse',:'item'),'commerce_module_disabled','disabled POS cannot be called through RPC');
-- A late ledger failure must roll back the earlier stock mutation as well.
select id as period from public.fiscal_periods where organization_id=:'org' and current_date between start_date and end_date \gset
select public.set_fiscal_period_status(:'period','closed');
select tests.throws(format($$select public.commerce_post(%L,%L,'closed-period-sale')$$,:'org',:'sale_payload'),'fiscal_period_closed','closed period rejects the entire sale');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),7::numeric,'ledger failure rolls stock back atomically');
select public.set_fiscal_period_status(:'period','open');

-- Warehouse and document visibility respects branch-scoped cashiers.
insert into public.branches(organization_id,code,name) values(:'org','B2','Second branch') returning id as branch2 \gset
select public.commerce_save_warehouse(:'org','Second warehouse',:'branch2') as warehouse2 \gset
select public.set_module_enabled(:'org','pos',true);
select public.commerce_post(:'org',jsonb_build_object('kind','opening','warehouse_id',:'warehouse2','lines',jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','1','unit_price','100'))),'branch-opening-stock');
select tests.as_superuser(format($$update public.member_roles set branch_id=%L where member_id=%L$$,:'branch2',:'cashier_member'));
select tests.login('0abc0000-0000-4000-8000-000000000003');
select tests.eq(jsonb_array_length(public.commerce_snapshot(:'org')->'warehouses'),1,'cashier sees only authorized branch warehouse');
select tests.eq((select count(*) from public.commerce_stock where warehouse_id=:'warehouse'),0::bigint,'stock RLS hides other branches');
select tests.throws(format($$select public.commerce_document_lines(%L,%L)$$,:'org',:'sale'::jsonb->>'id'),'permission_denied','receipt RPC blocks other branch');
select tests.throws(format($$select public.commerce_post(%L,jsonb_build_object('kind','pos','warehouse_id',%L,'lines',jsonb_build_array(jsonb_build_object('item_id',%L,'quantity','1'))),'wrong-branch-sale')$$,:'org',:'warehouse',:'item'),'branch_access_denied','checkout cannot bypass branch restriction');

-- Even a user owning two organizations cannot mix references between them.
select tests.login('0abc0000-0000-4000-8000-000000000001');
select public.create_organization('{"name":"Other Commerce","coa_template":"commerce","modules":["inventory"]}') as org2 \gset
select tests.grant_access(:'org2');
select public.commerce_save_item(:'org2','{"sku":"OTHER","name":"Other tenant item","sale_price":"1"}') as other_item \gset
select tests.throws(format($$select public.commerce_post(%L,jsonb_build_object('kind','pos','warehouse_id',%L,'lines',jsonb_build_array(jsonb_build_object('item_id',%L,'quantity','1'))),'cross-tenant-item')$$,:'org',:'warehouse',:'other_item'),'commerce_item_not_found','mixed-tenant item references rejected');

-- Paid activation enables the three commercial modules automatically.
reset role;
insert into public.platform_admins(user_id,role_id) select '0abc0000-0000-4000-8000-000000000001',id from public.platform_roles where key='super_admin';
select tests.login('0abc0000-0000-4000-8000-000000000001');
select public.admin_save_plan('{"code":"commerce_paid","name":"Commerce paid","billing_period":"monthly","price":"500","currency":"MRU"}') as paid_plan \gset
select public.set_module_enabled(:'org','pos',false);
select public.set_module_enabled(:'org','sales',false);
select tests.as_superuser(format($$update public.organization_subscriptions set plan_id=%L,current_period_start=now(),current_period_end=now()+interval '1 month' where organization_id=%L$$,:'paid_plan',:'org'));
select tests.eq((select count(*) from public.organization_modules where organization_id=:'org' and module_code in ('sales','inventory','pos') and is_enabled),3::bigint,'paid subscription unlocks sales inventory and POS');
-- Restocking uses a cash purchase receipt, not repeated opening equity.
select tests.throws(format($$select public.commerce_post(%L,jsonb_build_object('kind','opening','warehouse_id',%L,'lines',jsonb_build_array(jsonb_build_object('item_id',%L,'quantity','1','unit_price','100'))),'repeat-opening-test')$$,:'org',:'warehouse',:'item'),'commerce_opening_exists','opening balances cannot be reused after stock activity');
select public.commerce_post(:'org',jsonb_build_object('kind','receipt','warehouse_id',:'warehouse','lines',jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','3','unit_price','200'))),'cash-stock-receipt') as receipt \gset
select tests.eq((select quantity from public.commerce_stock where item_id=:'item' and warehouse_id=:'warehouse'),10::numeric,'cash receipt replenishes stock');
select tests.eq((select base_total_debit from public.journal_entries where id=(:'receipt'::jsonb->>'journal_entry_id')::uuid),600::numeric,'cash receipt posts its actual acquisition cost');
select tests.eq((select account_id from public.journal_entry_lines where journal_entry_id=(:'receipt'::jsonb->>'journal_entry_id')::uuid and credit>0),:'cash'::uuid,'restocking credits cash instead of opening equity');
select tests.eq((public.commerce_snapshot(:'org')->'stock'->0->>'value')::numeric,1300::numeric,'weighted-average stock reflects replenishment');
