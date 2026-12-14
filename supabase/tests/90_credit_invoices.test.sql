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

select public.commerce_save_party(:'org','{"kind":"customer","name":"Credit Customer","phone":"22164866"}') as customer \gset
select public.commerce_save_party(:'org','{"kind":"supplier","name":"Supplier"}') as supplier \gset
select public.commerce_post(:'org',jsonb_build_object('kind','receipt','warehouse_id',:'warehouse','party_id',:'supplier','paid_amount','200','lines',jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','10','unit_price','100'))),'credit-purchase') as purchase \gset
select tests.eq((:'purchase'::jsonb->>'outstanding')::numeric,800::numeric,'supplier credit purchase creates payable');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),10::numeric,'credit purchase receives stock');
select tests.eq((select balance from jsonb_to_recordset(public.commerce_list_parties(:'org','supplier')) as x(id uuid,balance numeric) where id=:'supplier'),800::numeric,'supplier balance reflects actual invoice');
select public.commerce_pay_invoice(:'org',(:'purchase'::jsonb->>'id')::uuid,300,'Bank transfer','pay-supplier') as supplier_payment \gset
select tests.eq((:'supplier_payment'::jsonb->>'outstanding')::numeric,500::numeric,'supplier payment reduces payable');
select tests.eq(public.commerce_pay_invoice(:'org',(:'purchase'::jsonb->>'id')::uuid,300,'Bank transfer','pay-supplier')->>'id',:'supplier_payment'::jsonb->>'id','supplier payment retry is idempotent');
select tests.throws(format($$select public.commerce_pay_invoice(%L,%L,501,'','overpay-supplier')$$,:'org',:'purchase'::jsonb->>'id'),'commerce_payment_invalid','supplier overpayment rejected');
select jsonb_build_object('kind','sale','warehouse_id',:'warehouse','party_id',:'customer','paid_amount','100','lines',jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','4'))) as payload \gset
select public.commerce_post(:'org',:'payload','mixed-sale') as sale \gset
select tests.eq((:'sale'::jsonb->>'total')::numeric,600::numeric,'mixed sale total uses catalog price');
select tests.eq((:'sale'::jsonb->>'outstanding')::numeric,500::numeric,'mixed sale records receivable remainder');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),6::numeric,'credit sale reduces stock');
select tests.eq((select sum(l.debit-l.credit) from public.journal_entry_lines l join public.accounts a on a.id=l.account_id where l.journal_entry_id=(:'sale'::jsonb->>'journal_entry_id')::uuid and a.account_subtype='receivable'),500::numeric,'customer balance is backed by receivable ledger');
select tests.eq(public.commerce_operation_status(:'org','mixed-sale')->'document'->>'id',:'sale'::jsonb->>'id','uncertain checkout can recover existing document');
select tests.ok((public.commerce_operation_status(:'org','unknown-key')->>'found')::boolean=false,'missing operation is distinguishable');
select tests.throws(format($$select public.commerce_post(%L,%L::jsonb-'party_id','no-party-credit')$$,:'org',:'payload'),'commerce_party_required','credit without party rejected');
select tests.throws(format($$select public.commerce_post(%L,%L::jsonb||jsonb_build_object('party_id',%L),'wrong-party-credit')$$,:'org',:'payload',:'supplier'),'commerce_party_required','supplier cannot be customer on a sale');
select public.commerce_pay_invoice(:'org',(:'sale'::jsonb->>'id')::uuid,200,'Cash received','customer-pay') as payment \gset
select tests.eq((:'payment'::jsonb->>'outstanding')::numeric,300::numeric,'collection reduces customer debt');
select tests.eq((select balance from jsonb_to_recordset(public.commerce_list_parties(:'org','customer')) as x(id uuid,balance numeric) where id=:'customer'),300::numeric,'customer balance reflects collection');
select tests.eq(public.commerce_pay_invoice(:'org',(:'sale'::jsonb->>'id')::uuid,200,'Cash received','customer-pay')->>'id',:'payment'::jsonb->>'id','collection retry does not duplicate money');
select tests.throws(format($$select public.commerce_pay_invoice(%L,%L,301,'','overpay-customer')$$,:'org',:'sale'::jsonb->>'id'),'commerce_payment_invalid','customer overpayment rejected');
select tests.throws(format($$update public.commerce_payments set amount=1 where id=%L$$,:'payment'::jsonb->>'id'),'42501','client cannot alter recorded collection');
select public.commerce_return_sale(:'org',(:'sale'::jsonb->>'id')::uuid,jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','1')),'Damaged packaging','return-one') as ret1 \gset
select tests.eq((:'ret1'::jsonb->>'total')::numeric,150::numeric,'partial return uses original sale price');
select tests.eq((:'ret1'::jsonb->>'cost')::numeric,100::numeric,'partial return uses original acquisition cost');
select tests.eq((:'ret1'::jsonb->>'paid_at_post')::numeric,0::numeric,'return reduces debt before refund');
select tests.eq((public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'document'->>'outstanding')::numeric,150::numeric,'partial return reduces debt');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),7::numeric,'return restores warehouse quantity');
select tests.eq(public.commerce_return_sale(:'org',(:'sale'::jsonb->>'id')::uuid,jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','1')),'Damaged packaging','return-one')->>'id',:'ret1'::jsonb->>'id','return retry does not duplicate stock');
select public.commerce_return_sale(:'org',(:'sale'::jsonb->>'id')::uuid,jsonb_build_array(jsonb_build_object('item_id',:'item','quantity','3')),'Remaining goods','return-rest') as ret2 \gset
select tests.eq((:'ret2'::jsonb->>'paid_at_post')::numeric,300::numeric,'full return refunds money already collected');
select tests.eq((select quantity from public.commerce_stock where item_id=:'item'),10::numeric,'full return restores original quantity');
select tests.eq((public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'document'->>'paid_amount')::numeric,0::numeric,'net paid is zero after full refund');
select tests.eq((public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'document'->>'payment_status'),'returned','original invoice records returned status');
select tests.throws(format($$select public.commerce_return_sale(%L,%L,jsonb_build_array(jsonb_build_object('item_id',%L,'quantity','1')),'Excess','excess-return')$$,:'org',:'sale'::jsonb->>'id',:'item'),'commerce_return_quantity','cannot return sold units twice');
select tests.eq(jsonb_array_length(public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'payments'),1,'invoice includes collection history');
select tests.eq(jsonb_array_length(public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'returns'),2,'invoice includes credit note history');
select tests.eq((public.commerce_list_invoices(:'org',null,:'customer')->>'total')::integer,3,'party statement includes sale and both returns');
select tests.eq((public.commerce_list_invoices(:'org',null,null,'due')->>'total')::integer,1,'outstanding filter includes only unpaid supplier invoice');
select tests.eq(jsonb_array_length(public.commerce_list_invoices(:'org',null,null,null,null,null,1,1)->'rows'),1,'history supports server pagination');
select public.commerce_save_item(:'org',jsonb_build_object('id',:'item','sku','NEW','name','Renamed','sale_price','999'));
select tests.eq((public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'lines'->0->>'item_name'),'Tea','issued invoice keeps original item name');
select tests.eq((public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'lines'->0->>'sku'),'TEA','issued invoice keeps original SKU');
select tests.eq((public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'lines'->0->>'unit_price')::numeric,150::numeric,'issued invoice keeps original price');
select tests.eq((select sum(l.debit-l.credit) from public.journal_entry_lines l join public.accounts a on a.id=l.account_id where l.organization_id=:'org' and a.account_subtype='receivable'),0::numeric,'receivable ledger clears after full return');
select tests.eq((select sum(l.credit-l.debit) from public.journal_entry_lines l join public.accounts a on a.id=l.account_id where l.organization_id=:'org' and a.account_subtype='payable'),500::numeric,'supplier ledger matches outstanding invoice');
select tests.eq((select sum(l.debit-l.credit) from public.journal_entry_lines l join public.accounts a on a.id=l.account_id where l.organization_id=:'org' and a.account_subtype='inventory'),1000::numeric,'inventory valuation matches ledger after returns');
select tests.ok((public.commerce_cancel_checkout(:'org','cancel-delayed')->>'cancelled')::boolean,'uncertain checkout can be cancelled safely');
select tests.throws(format($$select public.commerce_post(%L,%L,'cancel-delayed')$$,:'org',:'payload'),'idempotency_key_reused','delayed request cannot post after cancellation');
select tests.eq(public.commerce_cancel_checkout(:'org','mixed-sale')->'document'->>'id',:'sale'::jsonb->>'id','cancel cannot delete an already posted invoice');
-- Partial returns must never create a rounding remainder larger than the source.
select public.commerce_save_item(:'org','{"sku":"TINY","name":"Fractional item","sale_price":"1"}') as tiny \gset
select public.commerce_post(:'org',jsonb_build_object('kind','receipt','warehouse_id',:'warehouse','lines',jsonb_build_array(jsonb_build_object('item_id',:'tiny','quantity','0.03','unit_price','1'))),'tiny-receipt');
select public.commerce_post(:'org',jsonb_build_object('kind','sale','warehouse_id',:'warehouse','lines',jsonb_build_array(jsonb_build_object('item_id',:'tiny','quantity','0.03'))),'tiny-sale') as tiny_sale \gset
select public.commerce_return_sale(:'org',(:'tiny_sale'::jsonb->>'id')::uuid,jsonb_build_array(jsonb_build_object('item_id',:'tiny','quantity','0.005')),'Fractional return','tiny-return-'||i) from generate_series(1,6) i;
select tests.eq((select quantity from public.commerce_stock where item_id=:'tiny'),0.03::numeric,'fractional returns restore exact original quantity');
select tests.eq((public.commerce_get_invoice(:'org',(:'tiny_sale'::jsonb->>'id')::uuid)->'document'->>'returned_total')::numeric,0.03::numeric,'fractional returns never over-refund rounding pennies');
select tests.eq((select sum((x->>'paid_at_post')::numeric) from jsonb_array_elements(public.commerce_get_invoice(:'org',(:'tiny_sale'::jsonb->>'id')::uuid)->'returns') x),0.03::numeric,'cash refunds equal original payment exactly');
-- Account mapping changes must not move outstanding balances to another control account.
select public.commerce_save_item(:'org',jsonb_build_object('id',:'tiny','sku','TINY','name','Fractional item','sale_price','10'));
select public.commerce_post(:'org',jsonb_build_object('kind','receipt','warehouse_id',:'warehouse','lines',jsonb_build_array(jsonb_build_object('item_id',:'tiny','quantity','1','unit_price','5'))),'mapping-receipt');
select public.commerce_post(:'org',jsonb_build_object('kind','sale','warehouse_id',:'warehouse','party_id',:'customer','paid_amount','0','lines',jsonb_build_array(jsonb_build_object('item_id',:'tiny','quantity','1'))),'mapping-sale') as mapped_sale \gset
insert into public.accounts(organization_id,code,name,account_type,account_subtype,is_postable) values(:'org','1201','New receivable','asset','receivable',true) returning id as new_receivable \gset
select public.commerce_snapshot(:'org')->'settings' as old_settings \gset
select public.commerce_save_settings(:'org',:'old_settings'::jsonb||jsonb_build_object('receivable_account_id',:'new_receivable'));
select public.commerce_pay_invoice(:'org',(:'mapped_sale'::jsonb->>'id')::uuid,5,'After mapping change','mapping-collection');
select public.commerce_return_sale(:'org',(:'mapped_sale'::jsonb->>'id')::uuid,jsonb_build_array(jsonb_build_object('item_id',:'tiny','quantity','1')),'After mapping change','mapping-return');
select tests.eq((select count(*) from public.journal_entry_lines where account_id=:'new_receivable'),0::bigint,'collections and returns use the invoice original control account');
select tests.eq((public.commerce_get_invoice(:'org',(:'mapped_sale'::jsonb->>'id')::uuid)->'document'->>'outstanding')::numeric,0::numeric,'invoice clears correctly after account mapping change');
select public.commerce_save_settings(:'org',:'old_settings');
select tests.eq((select count(*) from public.accounting_integrity_check(:'org')),0::bigint,'entire purchase sale collection return cycle preserves ledger integrity');
select tests.throws(format($$select public.reverse_journal_entry(%L,current_date,'Invalid payment reversal','reverse-payment')$$,(select journal_entry_id from public.commerce_payments where id=(:'payment'::jsonb->>'id')::uuid)),'commerce_reverse_document','manual payment reversal cannot desynchronize invoice debt');
reset role;
insert into public.organization_members(organization_id,user_id) values(:'org','0abc0000-0000-4000-8000-000000000003') returning id as buyer_member \gset
insert into public.member_roles(organization_id,member_id,role_id) select :'org',:'buyer_member',id from public.roles where organization_id=:'org' and key='purchasing_manager';
select tests.login('0abc0000-0000-4000-8000-000000000003');
select public.commerce_post(:'org',jsonb_build_object('kind','receipt','warehouse_id',:'warehouse','party_id',:'supplier','paid_amount','0','lines',jsonb_build_array(jsonb_build_object('item_id',:'tiny','quantity','1','unit_price','1'))),'buyer-credit-purchase') as buyer_purchase \gset
select tests.eq((:'buyer_purchase'::jsonb->>'outstanding')::numeric,1::numeric,'purchasing manager can receive supplier stock and post its payable');
select tests.eq(public.print_count(:'org','invoice',:'buyer_purchase'::jsonb->>'id'),0,'purchasing manager can print supplier invoice');
select tests.throws(format($$select public.commerce_post(%L,%L,'buyer-sale-denied')$$,:'org',:'payload'),'permission_denied','purchasing role cannot post a customer sale');
select tests.login('0abc0000-0000-4000-8000-000000000001');
select tests.login('0abc0000-0000-4000-8000-000000000002');
select tests.throws(format($$select public.commerce_get_invoice(%L,%L)$$,:'org',:'sale'::jsonb->>'id'),'permission_denied','outsider cannot download invoice');
select tests.throws(format($$select public.commerce_pay_invoice(%L,%L,1,'','outsider-pay')$$,:'org',:'purchase'::jsonb->>'id'),'not_a_member','outsider cannot record payment');
select tests.login('0abc0000-0000-4000-8000-000000000001');
select tests.as_superuser(format($$update public.organization_subscriptions set current_period_start=now()-interval '40 days',current_period_end=now()-interval '1 day' where organization_id=%L$$,:'org'));
select tests.eq(public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->'document'->>'id',:'sale'::jsonb->>'id','expired subscription retains read-only invoice export');
select tests.throws(format($$select public.commerce_pay_invoice(%L,%L,1,'','expired-pay')$$,:'org',:'purchase'::jsonb->>'id'),'subscription_inactive','expired subscription cannot pay invoice');

select tests.ok((public.commerce_get_invoice(:'org',(:'sale'::jsonb->>'id')::uuid)->>'can_write')::boolean=false,'expired invoice response disables settlement and return forms');
