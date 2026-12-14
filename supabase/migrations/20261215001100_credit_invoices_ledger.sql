alter table public.commerce_lines add column sku_snapshot text;
-- Customer/supplier credit, invoice payments and stock-aware sales returns.
create table public.commerce_parties (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 kind text not null check(kind in ('customer','supplier')), name text not null check(char_length(btrim(name)) between 1 and 200),
 phone text check(phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'), address text check(char_length(address)<=500),
 is_active boolean not null default true, created_at timestamptz not null default now(), unique(organization_id,id)
);
alter table public.commerce_settings add column receivable_account_id uuid, add column payable_account_id uuid,
 add foreign key(organization_id,receivable_account_id) references public.accounts(organization_id,id),
 add foreign key(organization_id,payable_account_id) references public.accounts(organization_id,id);
update public.commerce_settings s set
 receivable_account_id=(select id from public.accounts where organization_id=s.organization_id and account_subtype='receivable' and is_active and is_postable order by code limit 1),
 payable_account_id=(select id from public.accounts where organization_id=s.organization_id and account_subtype='payable' and is_active and is_postable order by code limit 1);
alter table public.commerce_documents add column party_id uuid, add column paid_at_post numeric(20,4),
 add column due_date date, add column original_id uuid, add column issuer_snapshot jsonb not null default '{}',
 add column party_snapshot jsonb not null default '{}', add column account_snapshot jsonb not null default '{}', add column reason text,
 add foreign key(organization_id,party_id) references public.commerce_parties(organization_id,id),
 add foreign key(organization_id,original_id) references public.commerce_documents(organization_id,id),
 add check(paid_at_post is null or paid_at_post>=0);
alter table public.commerce_documents drop constraint commerce_documents_kind_check;
alter table public.commerce_documents add constraint commerce_documents_kind_check check(kind in ('opening','receipt','sale','pos','sale_return'));
create table public.commerce_payments (
 id uuid primary key default gen_random_uuid(),organization_id uuid not null,document_id uuid not null,party_id uuid not null,
 branch_id uuid not null,amount numeric(20,4) not null check(amount>0),number text not null,
 journal_entry_id uuid not null,created_by uuid not null references auth.users(id),created_at timestamptz not null default now(),
 reference text check(char_length(reference)<=200),unique(organization_id,id),unique(organization_id,number),
 foreign key(organization_id,document_id) references public.commerce_documents(organization_id,id),
 foreign key(organization_id,party_id) references public.commerce_parties(organization_id,id),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,journal_entry_id) references public.journal_entries(organization_id,id)
);
create index commerce_payments_invoice on public.commerce_payments(organization_id,document_id);
create index commerce_documents_party on public.commerce_documents(organization_id,party_id,created_at);
create index commerce_documents_original on public.commerce_documents(organization_id,original_id);
alter table public.commerce_parties enable row level security;
alter table public.commerce_payments enable row level security;
revoke all on public.commerce_parties,public.commerce_payments from anon,authenticated;
grant select on public.commerce_parties,public.commerce_payments to authenticated;
create policy parties_read on public.commerce_parties for select to authenticated using (private.is_member(organization_id) and private.subscription_state(organization_id) in ('active','trial') and (case when kind='customer' then private.has_permission(organization_id,'customers.view') or private.has_permission(organization_id,'sales.view') or private.has_permission(organization_id,'pos.use') else private.has_permission(organization_id,'suppliers.view') or private.has_permission(organization_id,'purchases.view') end));
create policy payments_read on public.commerce_payments for select to authenticated using (private.commerce_read(organization_id) and private.has_branch_access(organization_id,branch_id) and exists(select 1 from public.commerce_documents where id=commerce_payments.document_id and organization_id=commerce_payments.organization_id));
create trigger parties_tenant_immutable before update on public.commerce_parties for each row execute function private.forbid_tenant_change();
create trigger payments_immutable before update or delete on public.commerce_payments for each row execute function private.forbid_mutation();
create trigger payments_no_truncate before truncate on public.commerce_payments for each statement execute function private.forbid_mutation();

create or replace function private.commerce_due(p_document uuid)
returns numeric language sql stable security definer set search_path='' as $$
 select case when d.kind in ('sale','pos','receipt') then greatest(0,d.total-coalesce(d.paid_at_post,d.total)-
 coalesce((select sum(amount) from public.commerce_payments where document_id=d.id),0)-
 coalesce((select sum(total) from public.commerce_documents where original_id=d.id and kind='sale_return'),0)) else 0 end
 from public.commerce_documents d where d.id=p_document;
$$;
create or replace function private.commerce_invoice_read(p_org uuid,p_branch uuid,p_kind text)
returns boolean language sql stable security definer set search_path='' as $$
 select private.is_member(p_org) and exists(select 1 from public.organizations where id=p_org and status='active')
 and private.has_branch_access(p_org,p_branch) and case
 when p_kind in ('opening') then private.has_role_permission(p_org,'inventory.view')
 when p_kind='receipt' then private.has_role_permission(p_org,'inventory.view') or private.has_role_permission(p_org,'purchases.view') or private.has_role_permission(p_org,'suppliers.view')
 else private.has_role_permission(p_org,'sales.view') or private.has_role_permission(p_org,'pos.use') or private.has_role_permission(p_org,'customers.view') end;
$$;
create or replace function private.commerce_document_json(p_doc public.commerce_documents)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare ret numeric:=coalesce((select sum(total) from public.commerce_documents where original_id=p_doc.id and kind='sale_return'),0); debt numeric:=private.commerce_due(p_doc.id); begin
 return to_jsonb(p_doc)||jsonb_build_object('total',p_doc.total::text,'paid_at_post',coalesce(p_doc.paid_at_post,p_doc.total)::text,
 'cost',case when private.has_role_permission(p_doc.organization_id,'inventory.view') then p_doc.cost::text end,
 'outstanding',coalesce(debt,0)::text,'returned_total',ret::text,'net_total',(p_doc.total-ret)::text,
 'paid_amount',case when p_doc.kind in ('sale','pos','receipt') then greatest(0,p_doc.total-ret-coalesce(debt,0))::text else coalesce(p_doc.paid_at_post,0)::text end,
 'payment_status',case when p_doc.kind='sale_return' then 'returned' when ret>=p_doc.total and ret>0 then 'returned' when ret>0 then 'partial_return' when debt=0 then 'paid' when debt=p_doc.total then 'unpaid' else 'partial' end);
end $$;
create or replace function public.commerce_save_party(p_org uuid,p jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid:=nullif(p->>'id','')::uuid; v_kind text:=p->>'kind'; v_phone text:=private.e164(case when btrim(coalesce(p->>'phone',''))~'^[0-9]{8}$' then '+222'||btrim(p->>'phone') else p->>'phone' end); begin
 if v_kind not in ('customer','supplier') or v_kind is null then perform private.raise_app_error('commerce_party_required'); end if;
 perform private.require_permission(p_org,case when v_kind='customer' then 'customers.manage' else 'suppliers.manage' end);
 if v_id is null then
  insert into public.commerce_parties(organization_id,kind,name,phone,address,is_active) values(p_org,v_kind,btrim(p->>'name'),v_phone,nullif(btrim(p->>'address'),''),coalesce((p->>'is_active')::boolean,true)) returning id into v_id;
 else
  update public.commerce_parties set name=btrim(p->>'name'),phone=v_phone,address=nullif(btrim(p->>'address'),''),is_active=coalesce((p->>'is_active')::boolean,true) where organization_id=p_org and id=v_id and kind=v_kind;
  if not found then perform private.raise_app_error('commerce_party_required'); end if;
 end if;
 perform private.write_audit(p_org,'commerce.party.save','commerce_parties',v_id::text,null,p);
 return v_id;
end $$;

create or replace function public.commerce_post(p_org uuid,p jsonb,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_kind text:=p->>'kind'; v_warehouse public.commerce_warehouses; v_item public.commerce_items; v_stock public.commerce_stock;
 v_settings public.commerce_settings; v_doc uuid:=gen_random_uuid(); v_entry public.journal_entries;
 v_cur char(3); v_dec integer; v_qty numeric; v_price numeric; v_total numeric:=0; v_cost numeric:=0; v_line_total numeric; v_line_cost numeric;
 v_party public.commerce_parties; v_paid numeric; v_due numeric; v_party_id uuid:=nullif(p->>'party_id','')::uuid; v_issuer jsonb; v_mapping record; v_row jsonb; v_lines jsonb:='[]'; v_jlines jsonb; v_seq bigint; v_number text; v_result jsonb; v_replay jsonb; v_date date:=current_date;
begin
 if v_kind not in ('opening','receipt','sale','pos') or v_kind is null then perform private.raise_app_error('invalid_reference'); end if;
 perform private.require_commerce(p_org,case v_kind when 'opening' then 'inventory' when 'receipt' then 'inventory' when 'pos' then 'pos' else 'sales' end,case v_kind when 'opening' then 'inventory.manage' when 'receipt' then case when private.has_permission(p_org,'purchases.manage') then 'purchases.manage' else 'inventory.manage' end when 'pos' then 'pos.use' else 'sales.manage' end);
 if p_key is null or char_length(p_key) not between 8 and 100 then perform private.raise_app_error('commerce_key_required'); end if;
 if v_kind='opening' or (v_kind='receipt' and not private.has_permission(p_org,'purchases.manage')) then perform private.require_permission(p_org,'accounting.journal.post'); end if;
 v_replay:=private.idempotency_lookup(p_org,p_key,'commerce_post',p);
 if v_replay is not null then return v_replay; end if;
 -- Serialize organization checkouts, account mapping and average-cost movements.
 perform pg_advisory_xact_lock(hashtextextended('commerce:'||p_org::text,0));
 select * into v_warehouse from public.commerce_warehouses where organization_id=p_org and id=(p->>'warehouse_id')::uuid;
 if v_warehouse.id is null then perform private.raise_app_error('commerce_warehouse_required'); end if;
 if not private.has_branch_access(p_org,v_warehouse.branch_id) then perform private.raise_app_error('branch_access_denied'); end if;
 if not exists(select 1 from public.branches where id=v_warehouse.branch_id and organization_id=p_org and is_active) then perform private.raise_app_error('invalid_reference'); end if;
 select * into v_settings from public.commerce_settings where organization_id=p_org for share;
 if v_settings.cash_account_id is null or v_settings.inventory_account_id is null or v_settings.revenue_account_id is null or v_settings.cogs_account_id is null or v_settings.opening_account_id is null then perform private.raise_app_error('commerce_accounts_required'); end if;
 for v_mapping in select * from (values (v_settings.cash_account_id,'cash'),(v_settings.inventory_account_id,'inventory'),(v_settings.revenue_account_id,'operating_revenue'),(v_settings.cogs_account_id,'cost_of_sales'),(v_settings.opening_account_id,'equity')) as a(id,subtype) loop
  if not exists(select 1 from public.accounts where organization_id=p_org and id=v_mapping.id and is_active and is_postable and (account_subtype=v_mapping.subtype or (v_mapping.subtype='cash' and account_subtype='bank'))) then perform private.raise_app_error('commerce_accounts_required'); end if;
 end loop;
 if (select inventory_costing_method from public.organization_settings where organization_id=p_org) <> 'weighted_average' then perform private.raise_app_error('commerce_cost_method'); end if;
 select base_currency into v_cur from public.organizations where id=p_org;
 v_dec:=private.currency_decimals(v_cur);
 if jsonb_typeof(p->'lines') is distinct from 'array' or jsonb_array_length(p->'lines') not between 1 and 100 then perform private.raise_app_error('commerce_lines_required'); end if;
 if exists(select 1 from jsonb_array_elements(p->'lines') x group by x->>'item_id' having count(*)>1) then perform private.raise_app_error('commerce_duplicate_item'); end if;
 for v_row in select * from jsonb_array_elements(p->'lines') order by value->>'item_id' loop
  select * into v_item from public.commerce_items where organization_id=p_org and id=(v_row->>'item_id')::uuid and is_active for share;
  if v_item.id is null then perform private.raise_app_error('commerce_item_not_found'); end if;
  v_qty:=(v_row->>'quantity')::numeric;
  v_price:=case when v_kind in ('opening','receipt') then (v_row->>'unit_price')::numeric else v_item.sale_price end;
  if v_qty is null or v_qty<=0 or v_qty>=1e9 or round(v_qty,4)<>v_qty or v_price is null or v_price<0 or v_price>=1e12 or round(v_price,4)<>v_price then perform private.raise_app_error('invalid_amount'); end if;
  insert into public.commerce_stock(organization_id,warehouse_id,item_id) values(p_org,v_warehouse.id,v_item.id) on conflict do nothing;
  select * into v_stock from public.commerce_stock where organization_id=p_org and warehouse_id=v_warehouse.id and item_id=v_item.id for update;
  v_line_total:=round(v_qty*v_price,v_dec);
  if v_kind='opening' and exists(select 1 from public.commerce_movements where organization_id=p_org and warehouse_id=v_warehouse.id and item_id=v_item.id) then perform private.raise_app_error('commerce_opening_exists'); end if;
  if v_kind in ('opening','receipt') then
   v_line_cost:=v_line_total;
   update public.commerce_stock set quantity=quantity+v_qty,value=value+v_line_cost where organization_id=p_org and warehouse_id=v_warehouse.id and item_id=v_item.id;
  else
   if v_stock.quantity<v_qty then perform private.raise_app_error('commerce_insufficient_stock'); end if;
   v_line_cost:=case when v_qty=v_stock.quantity then v_stock.value else round(v_stock.value*v_qty/v_stock.quantity,v_dec) end;
   update public.commerce_stock set quantity=quantity-v_qty,value=value-v_line_cost where organization_id=p_org and warehouse_id=v_warehouse.id and item_id=v_item.id;
  end if;
  v_total:=v_total+v_line_total; v_cost:=v_cost+v_line_cost;
  v_lines:=v_lines||jsonb_build_array(jsonb_build_object('item_id',v_item.id,'item_name',v_item.name,'sku',v_item.sku,'quantity',v_qty,'unit_price',v_price,'total',v_line_total,'cost',v_line_cost));
 end loop;
 if v_kind in ('sale','pos') and v_total<=0 then perform private.raise_app_error('journal_zero_amount'); end if;
 if v_kind='opening' then v_paid:=v_total; else v_paid:=coalesce(nullif(p->>'paid_amount','')::numeric,v_total); end if;
 if v_paid<0 or v_paid>v_total or round(v_paid,v_dec)<>v_paid then perform private.raise_app_error('commerce_payment_invalid'); end if;
 v_due:=v_total-v_paid;
 if v_party_id is not null then
  select * into v_party from public.commerce_parties where organization_id=p_org and id=v_party_id and is_active and kind=case when v_kind='receipt' then 'supplier' else 'customer' end for share;
  if v_party.id is null then perform private.raise_app_error('commerce_party_required'); end if;
 end if;
 if v_due>0 and v_party.id is null then perform private.raise_app_error('commerce_party_required'); end if;
 if v_due>0 and not exists(select 1 from public.accounts where organization_id=p_org and id=case when v_kind='receipt' then v_settings.payable_account_id else v_settings.receivable_account_id end and is_active and is_postable and account_subtype=case when v_kind='receipt' then 'payable' else 'receivable' end) then perform private.raise_app_error('commerce_accounts_required'); end if;
 select jsonb_build_object('name',name,'legal_name',legal_name,'address',address,'city',city,'phone',phone,'tax_id',tax_id,'registration_number',registration_number) into v_issuer from public.organizations where id=p_org;
 v_seq:=private.next_document_number(p_org,'commerce_'||v_kind,extract(year from v_date)::integer);
 v_number:=upper(v_kind)||'-'||extract(year from v_date)::text||'-'||lpad(v_seq::text,6,'0');
 if v_total>0 then
  insert into public.journal_entries(organization_id,branch_id,entry_date,entry_type,description,reference,source_type,source_id,currency_code,exchange_rate,created_by)
  values(p_org,v_warehouse.branch_id,v_date,'system',v_number,v_number,'commerce_'||v_kind,v_doc,v_cur,1,auth.uid()) returning * into v_entry;
  if v_kind='opening' then
   v_jlines:=jsonb_build_array(jsonb_build_object('account_id',v_settings.inventory_account_id,'debit',v_total,'credit',0),jsonb_build_object('account_id',v_settings.opening_account_id,'debit',0,'credit',v_total));
  elsif v_kind='receipt' then
   v_jlines:=jsonb_build_array(jsonb_build_object('account_id',v_settings.inventory_account_id,'debit',v_total,'credit',0));
   if v_paid>0 then v_jlines:=v_jlines||jsonb_build_array(jsonb_build_object('account_id',v_settings.cash_account_id,'debit',0,'credit',v_paid)); end if;
   if v_due>0 then v_jlines:=v_jlines||jsonb_build_array(jsonb_build_object('account_id',v_settings.payable_account_id,'debit',0,'credit',v_due)); end if;
  else
   v_jlines:=jsonb_build_array(jsonb_build_object('account_id',v_settings.revenue_account_id,'debit',0,'credit',v_total));
   if v_paid>0 then v_jlines:=v_jlines||jsonb_build_array(jsonb_build_object('account_id',v_settings.cash_account_id,'debit',v_paid,'credit',0)); end if;
   if v_due>0 then v_jlines:=v_jlines||jsonb_build_array(jsonb_build_object('account_id',v_settings.receivable_account_id,'debit',v_due,'credit',0)); end if;
  end if;
  if v_kind in ('sale','pos') and v_cost>0 then
   v_jlines:=v_jlines||jsonb_build_array(jsonb_build_object('account_id',v_settings.cogs_account_id,'debit',v_cost,'credit',0),jsonb_build_object('account_id',v_settings.inventory_account_id,'debit',0,'credit',v_cost));
  end if;
  perform private.write_journal_lines(v_entry,v_jlines);
  if v_party.id is not null then update public.journal_entry_lines set partner_type=v_party.kind,partner_id=v_party.id where journal_entry_id=v_entry.id and account_id in (v_settings.receivable_account_id,v_settings.payable_account_id); end if;
  perform private.post_entry(v_entry.id);
 end if;
 insert into public.commerce_documents(id,organization_id,warehouse_id,branch_id,kind,number,customer_name,currency,total,cost,journal_entry_id,created_by,party_id,paid_at_post,due_date,issuer_snapshot,party_snapshot,account_snapshot)
 values(v_doc,p_org,v_warehouse.id,v_warehouse.branch_id,v_kind,v_number,coalesce(v_party.name,left(nullif(btrim(p->>'customer_name'),''),200)),v_cur,v_total,v_cost,v_entry.id,auth.uid(),v_party.id,v_paid,nullif(p->>'due_date','')::date,v_issuer,coalesce(to_jsonb(v_party),'{}'::jsonb),to_jsonb(v_settings));
 for v_row in select * from jsonb_array_elements(v_lines) loop
  insert into public.commerce_lines(organization_id,document_id,item_id,item_name,quantity,unit_price,total,cost,sku_snapshot)
  values(p_org,v_doc,(v_row->>'item_id')::uuid,v_row->>'item_name',(v_row->>'quantity')::numeric,(v_row->>'unit_price')::numeric,(v_row->>'total')::numeric,(v_row->>'cost')::numeric,v_row->>'sku');
  insert into public.commerce_movements(organization_id,warehouse_id,item_id,document_id,quantity,value)
  values(p_org,v_warehouse.id,(v_row->>'item_id')::uuid,v_doc,(case when v_kind in ('opening','receipt') then 1 else -1 end)*(v_row->>'quantity')::numeric,(case when v_kind in ('opening','receipt') then 1 else -1 end)*(v_row->>'cost')::numeric);
 end loop;
 perform private.write_audit(p_org,'commerce.post','commerce_documents',v_doc::text,null,jsonb_build_object('kind',v_kind,'number',v_number,'total',v_total,'cost',v_cost));
 select private.commerce_document_json(d) into v_result from public.commerce_documents d where d.id=v_doc;
 perform private.idempotency_store(p_org,p_key,'commerce_post',p,v_result);
 return v_result;
end $$;

create or replace function public.commerce_save_settings(p_org uuid,p jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare k text; aid uuid; subtype text; begin
 perform private.require_permission(p_org,'org.settings.manage');
 for k,subtype in select * from (values('cash_account_id','cash'),('inventory_account_id','inventory'),('revenue_account_id','operating_revenue'),('cogs_account_id','cost_of_sales'),('opening_account_id','equity')) as x(k,s) loop
  aid:=nullif(p->>k,'')::uuid;
  if aid is null or not exists(select 1 from public.accounts where organization_id=p_org and id=aid and is_active and is_postable and (account_subtype=subtype or (k='cash_account_id' and account_subtype='bank'))) then
   perform private.raise_app_error('commerce_accounts_required');
  end if;
 end loop;
 insert into public.commerce_settings(organization_id,cash_account_id,inventory_account_id,revenue_account_id,cogs_account_id,opening_account_id)
 values(p_org,(p->>'cash_account_id')::uuid,(p->>'inventory_account_id')::uuid,(p->>'revenue_account_id')::uuid,(p->>'cogs_account_id')::uuid,(p->>'opening_account_id')::uuid)
 on conflict(organization_id) do update set cash_account_id=excluded.cash_account_id,inventory_account_id=excluded.inventory_account_id,revenue_account_id=excluded.revenue_account_id,cogs_account_id=excluded.cogs_account_id,opening_account_id=excluded.opening_account_id;
 for k,subtype in select * from (values('receivable_account_id','receivable'),('payable_account_id','payable')) as x(k,s) loop
  aid:=coalesce(nullif(p->>k,'')::uuid,(select id from public.accounts where organization_id=p_org and account_subtype=subtype and is_active and is_postable order by code limit 1));
  if aid is not null and not exists(select 1 from public.accounts where organization_id=p_org and id=aid and account_subtype=subtype and is_active and is_postable) then perform private.raise_app_error('commerce_accounts_required'); end if;
  if k='receivable_account_id' then update public.commerce_settings set receivable_account_id=aid where organization_id=p_org; else update public.commerce_settings set payable_account_id=aid where organization_id=p_org; end if;
 end loop;
 perform private.write_audit(p_org,'commerce.settings.save','commerce_settings',p_org::text,null,p);
end $$;

create or replace function private.commerce_initialize(p_org uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
 insert into public.commerce_settings(organization_id,cash_account_id,inventory_account_id,revenue_account_id,cogs_account_id,opening_account_id)
 select p_org,(select id from public.accounts where organization_id=p_org and account_subtype='cash' and is_postable and is_active order by code limit 1),
 (select id from public.accounts where organization_id=p_org and account_subtype='inventory' and is_postable and is_active order by code limit 1),
 (select id from public.accounts where organization_id=p_org and account_subtype='operating_revenue' and is_postable and is_active order by (code='4100') desc,code limit 1),
 (select id from public.accounts where organization_id=p_org and account_subtype='cost_of_sales' and is_postable and is_active order by code limit 1),
 (select id from public.accounts where organization_id=p_org and account_subtype='equity' and is_postable and is_active order by (code='3900') desc,code limit 1)
 on conflict(organization_id) do nothing;
 update public.commerce_settings s set
 receivable_account_id=coalesce(s.receivable_account_id,(select id from public.accounts where organization_id=p_org and account_subtype='receivable' and is_active and is_postable order by code limit 1)),
 payable_account_id=coalesce(s.payable_account_id,(select id from public.accounts where organization_id=p_org and account_subtype='payable' and is_active and is_postable order by code limit 1)) where s.organization_id=p_org;
 if not exists(select 1 from public.commerce_warehouses where organization_id=p_org) then
  insert into public.commerce_warehouses(organization_id,name,branch_id)
  select p_org,'Main warehouse',id from public.branches where organization_id=p_org and is_headquarters and is_active
  on conflict(organization_id,name) do nothing;
 end if;
end $$;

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
  if v_entry.source_type like 'commerce\_%' escape '\' then
    perform private.raise_app_error('commerce_reverse_document');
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

create or replace function public.commerce_pay_invoice(p_org uuid,p_document uuid,p_amount numeric,p_reference text,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.commerce_documents;s public.commerce_settings;e public.journal_entries; result jsonb; replay jsonb; payload jsonb:=jsonb_build_object('id',p_document,'amount',p_amount,'reference',p_reference); due numeric; pid uuid:=gen_random_uuid(); num text; lines jsonb; party_kind text;
begin
 if p_key is null or char_length(p_key) not between 8 and 100 then perform private.raise_app_error('commerce_key_required'); end if;
 if private.has_permission(p_org,'treasury.manage') then perform private.require_permission(p_org,'treasury.manage'); else
  select kind into party_kind from public.commerce_parties where organization_id=p_org and id=(select party_id from public.commerce_documents where organization_id=p_org and id=p_document);
  perform private.require_permission(p_org,case when party_kind='supplier' then 'purchases.manage' else 'sales.manage' end);
 end if;
 replay:=private.idempotency_lookup(p_org,p_key,'commerce_pay_invoice',payload); if replay is not null then return replay; end if;
 perform pg_advisory_xact_lock(hashtextextended('commerce:'||p_org::text,0));
 select * into d from public.commerce_documents where organization_id=p_org and id=p_document for update;
 if d.id is null or d.kind not in ('sale','pos','receipt') or d.party_id is null or not private.has_branch_access(p_org,d.branch_id) then perform private.raise_app_error('permission_denied'); end if;
 due:=private.commerce_due(d.id);
 if p_amount is null or p_amount<=0 or p_amount>due or round(p_amount,private.currency_decimals(d.currency))<>p_amount then perform private.raise_app_error('commerce_payment_invalid'); end if;
 select * into s from public.commerce_settings where organization_id=p_org for share;
 s.receivable_account_id:=coalesce(nullif(d.account_snapshot->>'receivable_account_id','')::uuid,s.receivable_account_id);
 s.payable_account_id:=coalesce(nullif(d.account_snapshot->>'payable_account_id','')::uuid,s.payable_account_id);

 if not exists(select 1 from public.accounts where id=s.cash_account_id and organization_id=p_org and is_active and is_postable and account_subtype in ('cash','bank')) or not exists(select 1 from public.accounts where id=case when d.kind='receipt' then s.payable_account_id else s.receivable_account_id end and organization_id=p_org and is_active and is_postable and account_subtype=case when d.kind='receipt' then 'payable' else 'receivable' end) then perform private.raise_app_error('commerce_accounts_required'); end if;
 num:='PAY-'||extract(year from current_date)::text||'-'||lpad(private.next_document_number(p_org,'commerce_payment',extract(year from current_date)::integer)::text,6,'0');
 insert into public.journal_entries(organization_id,branch_id,entry_date,entry_type,description,reference,source_type,source_id,currency_code,exchange_rate,created_by)
 values(p_org,d.branch_id,current_date,'system',num,num,'commerce_payment',pid,d.currency,1,auth.uid()) returning * into e;
 if d.kind='receipt' then lines:=jsonb_build_array(jsonb_build_object('account_id',s.payable_account_id,'debit',p_amount,'credit',0),jsonb_build_object('account_id',s.cash_account_id,'debit',0,'credit',p_amount));
 else lines:=jsonb_build_array(jsonb_build_object('account_id',s.cash_account_id,'debit',p_amount,'credit',0),jsonb_build_object('account_id',s.receivable_account_id,'debit',0,'credit',p_amount)); end if;
 perform private.write_journal_lines(e,lines);
 update public.journal_entry_lines set partner_type=case when d.kind='receipt' then 'supplier' else 'customer' end,partner_id=d.party_id where journal_entry_id=e.id and account_id in (s.receivable_account_id,s.payable_account_id);
 perform private.post_entry(e.id);
 insert into public.commerce_payments(id,organization_id,document_id,party_id,branch_id,amount,number,journal_entry_id,created_by,reference)
 values(pid,p_org,d.id,d.party_id,d.branch_id,p_amount,num,e.id,auth.uid(),left(nullif(btrim(p_reference),''),200));
 perform private.write_audit(p_org,'commerce.payment','commerce_payments',pid::text,null,jsonb_build_object('invoice',d.number,'amount',p_amount,'party_id',d.party_id));
 result:=jsonb_build_object('id',pid,'number',num,'amount',p_amount::text,'outstanding',private.commerce_due(d.id)::text,'document_id',d.id);
 perform private.idempotency_store(p_org,p_key,'commerce_pay_invoice',payload,result);return result;
end $$;

create or replace function public.commerce_return_sale(p_org uuid,p_document uuid,p_lines jsonb,p_reason text,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare d public.commerce_documents;s public.commerce_settings;e public.journal_entries;row jsonb;orig public.commerce_lines;stock public.commerce_stock;
 qty numeric; returned_qty numeric; returned_cost numeric;line_total numeric;line_cost numeric;total numeric:=0;cost numeric:=0;due numeric;credit_amount numeric;refund numeric;result jsonb;replay jsonb;
 payload jsonb:=jsonb_build_object('id',p_document,'lines',p_lines,'reason',p_reason);newid uuid:=gen_random_uuid();num text;lines jsonb:='[]';normalized jsonb:='[]';decimals integer;
begin
 perform private.require_commerce(p_org,'sales','sales.manage');
 if char_length(btrim(coalesce(p_reason,''))) not between 3 and 500 then perform private.raise_app_error('reason_required'); end if;
 if p_key is null or char_length(p_key) not between 8 and 100 then perform private.raise_app_error('commerce_key_required'); end if;
 replay:=private.idempotency_lookup(p_org,p_key,'commerce_return_sale',payload);if replay is not null then return replay;end if;
 perform pg_advisory_xact_lock(hashtextextended('commerce:'||p_org::text,0));
 select * into d from public.commerce_documents where organization_id=p_org and id=p_document for update;
 if d.id is null or d.kind not in ('sale','pos') or not private.has_branch_access(p_org,d.branch_id) then perform private.raise_app_error('permission_denied');end if;
 if jsonb_typeof(p_lines) is distinct from 'array' or jsonb_array_length(p_lines) not between 1 and 100 then perform private.raise_app_error('commerce_lines_required');end if;
 if exists(select 1 from jsonb_array_elements(p_lines) x group by x->>'item_id' having count(*)>1) then perform private.raise_app_error('commerce_duplicate_item');end if;
 select * into s from public.commerce_settings where organization_id=p_org for share;
 s.receivable_account_id:=coalesce(nullif(d.account_snapshot->>'receivable_account_id','')::uuid,s.receivable_account_id);
 s.payable_account_id:=coalesce(nullif(d.account_snapshot->>'payable_account_id','')::uuid,s.payable_account_id);

 s.revenue_account_id:=coalesce(nullif(d.account_snapshot->>'revenue_account_id','')::uuid,(select l.account_id from public.journal_entry_lines l join public.accounts a on a.id=l.account_id where l.journal_entry_id=d.journal_entry_id and a.account_type='revenue' order by line_number limit 1),s.revenue_account_id);
 s.inventory_account_id:=coalesce(nullif(d.account_snapshot->>'inventory_account_id','')::uuid,(select l.account_id from public.journal_entry_lines l join public.accounts a on a.id=l.account_id where l.journal_entry_id=d.journal_entry_id and a.account_subtype='inventory' order by line_number limit 1),s.inventory_account_id);
 s.cogs_account_id:=coalesce(nullif(d.account_snapshot->>'cogs_account_id','')::uuid,(select l.account_id from public.journal_entry_lines l join public.accounts a on a.id=l.account_id where l.journal_entry_id=d.journal_entry_id and a.account_subtype='cost_of_sales' order by line_number limit 1),s.cogs_account_id);
 decimals:=private.currency_decimals(d.currency);
 for row in select * from jsonb_array_elements(p_lines) order by value->>'item_id' loop
  select * into orig from public.commerce_lines where organization_id=p_org and document_id=d.id and item_id=(row->>'item_id')::uuid;
  if orig.id is null then perform private.raise_app_error('commerce_item_not_found');end if;
  qty:=(row->>'quantity')::numeric;
  select coalesce(sum(l.quantity),0),coalesce(sum(l.cost),0) into returned_qty,returned_cost from public.commerce_lines l join public.commerce_documents r on r.organization_id=l.organization_id and r.id=l.document_id where r.original_id=d.id and r.kind='sale_return' and l.item_id=orig.item_id;
  if qty is null or qty<=0 or round(qty,4)<>qty or qty>orig.quantity-returned_qty then perform private.raise_app_error('commerce_return_quantity');end if;
  -- The last returned part consumes any rounding remainder of original revenue/cost.
  if qty=orig.quantity-returned_qty then
   select orig.total-coalesce(sum(l.total),0) into line_total from public.commerce_lines l join public.commerce_documents r on r.organization_id=l.organization_id and r.id=l.document_id where r.original_id=d.id and r.kind='sale_return' and l.item_id=orig.item_id;
   line_cost:=orig.cost-returned_cost;
  else
   select least(round(orig.total*qty/orig.quantity,decimals),orig.total-coalesce(sum(l.total),0)) into line_total from public.commerce_lines l join public.commerce_documents r on r.organization_id=l.organization_id and r.id=l.document_id where r.original_id=d.id and r.kind='sale_return' and l.item_id=orig.item_id;
   line_cost:=least(round(orig.cost*qty/orig.quantity,decimals),orig.cost-returned_cost);
  end if;
  insert into public.commerce_stock(organization_id,warehouse_id,item_id) values(p_org,d.warehouse_id,orig.item_id) on conflict do nothing;
  select * into stock from public.commerce_stock where organization_id=p_org and warehouse_id=d.warehouse_id and item_id=orig.item_id for update;
  update public.commerce_stock set quantity=quantity+qty,value=value+line_cost where organization_id=p_org and warehouse_id=d.warehouse_id and item_id=orig.item_id;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('item_id',orig.item_id,'item_name',orig.item_name,'sku',orig.sku_snapshot,'quantity',qty,'unit_price',orig.unit_price,'total',line_total,'cost',line_cost));
  total:=total+line_total;cost:=cost+line_cost;
 end loop;

 due:=private.commerce_due(d.id);credit_amount:=least(due,total);refund:=total-credit_amount;
 num:='CRN-'||extract(year from current_date)::text||'-'||lpad(private.next_document_number(p_org,'commerce_return',extract(year from current_date)::integer)::text,6,'0');
 if total>0 or cost>0 then
 insert into public.journal_entries(organization_id,branch_id,entry_date,entry_type,description,reference,source_type,source_id,currency_code,exchange_rate,created_by)
 values(p_org,d.branch_id,current_date,'system',num,num,'commerce_sale_return',newid,d.currency,1,auth.uid()) returning * into e;
 lines:='[]';
 if total>0 then lines:=jsonb_build_array(jsonb_build_object('account_id',s.revenue_account_id,'debit',total,'credit',0));end if;
 if credit_amount>0 then lines:=lines||jsonb_build_array(jsonb_build_object('account_id',s.receivable_account_id,'debit',0,'credit',credit_amount));end if;
 if refund>0 then lines:=lines||jsonb_build_array(jsonb_build_object('account_id',s.cash_account_id,'debit',0,'credit',refund));end if;
 if cost>0 then lines:=lines||jsonb_build_array(jsonb_build_object('account_id',s.inventory_account_id,'debit',cost,'credit',0),jsonb_build_object('account_id',s.cogs_account_id,'debit',0,'credit',cost));end if;
 perform private.write_journal_lines(e,lines);
 if d.party_id is not null then update public.journal_entry_lines set partner_type='customer',partner_id=d.party_id where journal_entry_id=e.id and account_id=s.receivable_account_id;end if;
 perform private.post_entry(e.id);
 end if;
 insert into public.commerce_documents(id,organization_id,warehouse_id,branch_id,kind,number,customer_name,currency,total,cost,journal_entry_id,created_by,party_id,paid_at_post,original_id,issuer_snapshot,party_snapshot,account_snapshot,reason)
 values(newid,p_org,d.warehouse_id,d.branch_id,'sale_return',num,d.customer_name,d.currency,total,cost,e.id,auth.uid(),d.party_id,refund,d.id,d.issuer_snapshot,d.party_snapshot,d.account_snapshot,btrim(p_reason));
 for row in select * from jsonb_array_elements(normalized) loop
  insert into public.commerce_lines(organization_id,document_id,item_id,item_name,quantity,unit_price,total,cost,sku_snapshot) values(p_org,newid,(row->>'item_id')::uuid,row->>'item_name',(row->>'quantity')::numeric,(row->>'unit_price')::numeric,(row->>'total')::numeric,(row->>'cost')::numeric,row->>'sku');
  insert into public.commerce_movements(organization_id,warehouse_id,item_id,document_id,quantity,value) values(p_org,d.warehouse_id,(row->>'item_id')::uuid,newid,(row->>'quantity')::numeric,(row->>'cost')::numeric);
 end loop;
 perform private.write_audit(p_org,'commerce.return','commerce_documents',newid::text,null,jsonb_build_object('original',d.id,'total',total,'debt_reduction',credit_amount,'cash_refund',refund,'reason',p_reason));
 select private.commerce_document_json(r) into result from public.commerce_documents r where id=newid;
 perform private.idempotency_store(p_org,p_key,'commerce_return_sale',payload,result);return result;
end $$;

create or replace function public.commerce_get_invoice(p_org uuid,p_document uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare d public.commerce_documents; issuer jsonb; begin
 select * into d from public.commerce_documents where organization_id=p_org and id=p_document;
 if d.id is null or not private.commerce_invoice_read(p_org,d.branch_id,d.kind) then perform private.raise_app_error('permission_denied');end if;
 select jsonb_build_object('name',name,'legal_name',legal_name,'address',address,'city',city,'phone',phone,'tax_id',tax_id,'registration_number',registration_number) into issuer from public.organizations where id=p_org;
 return jsonb_build_object('can_write',private.subscription_state(p_org) in ('active','trial'),'document',private.commerce_document_json(d),'issuer',coalesce(nullif(d.issuer_snapshot,'{}'::jsonb),issuer),
 'party',d.party_snapshot,'original_number',(select number from public.commerce_documents where id=d.original_id),
 'branch',(select name from public.branches where id=d.branch_id and organization_id=p_org),
 'lines',coalesce((select jsonb_agg(jsonb_build_object('item_id',l.item_id,'item_name',l.item_name,'sku',coalesce(l.sku_snapshot,i.sku),'quantity',l.quantity::text,'unit_price',l.unit_price::text,'total',l.total::text,'returned_quantity',coalesce((select sum(rl.quantity) from public.commerce_lines rl join public.commerce_documents r on r.id=rl.document_id and r.organization_id=rl.organization_id where r.original_id=d.id and r.kind='sale_return' and rl.item_id=l.item_id),0)::text) order by l.id) from public.commerce_lines l join public.commerce_items i on i.id=l.item_id and i.organization_id=l.organization_id where l.organization_id=p_org and l.document_id=d.id),'[]'::jsonb),
 'payments',coalesce((select jsonb_agg(jsonb_build_object('id',id,'number',number,'amount',amount::text,'created_at',created_at,'reference',reference) order by created_at) from public.commerce_payments where organization_id=p_org and document_id=d.id),'[]'::jsonb),
 'returns',coalesce((select jsonb_agg(private.commerce_document_json(r) order by r.created_at) from public.commerce_documents r where organization_id=p_org and original_id=d.id),'[]'::jsonb));
end $$;
create or replace function public.commerce_list_invoices(p_org uuid,p_search text default null,p_party uuid default null,p_status text default null,p_from date default null,p_to date default null,p_limit integer default 25,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb; begin
 if not private.is_member(p_org) then perform private.raise_app_error('not_a_member');end if;
 with filtered as (
 select d.* from public.commerce_documents d where organization_id=p_org and kind<>'opening'
 and private.commerce_invoice_read(p_org,branch_id,kind)
 and (p_party is null or party_id=p_party) and (nullif(btrim(p_search),'') is null or number ilike '%'||btrim(p_search)||'%' or customer_name ilike '%'||btrim(p_search)||'%')
 and (p_from is null or created_at::date>=p_from) and (p_to is null or created_at::date<=p_to)
 and (nullif(p_status,'') is null or (p_status='due' and private.commerce_due(id)>0) or (p_status='paid' and private.commerce_due(id)=0 and kind<>'sale_return') or (p_status='returned' and (kind='sale_return' or exists(select 1 from public.commerce_documents r where r.original_id=d.id))))
 ), page as (select * from filtered order by created_at desc,id desc limit least(greatest(coalesce(p_limit,25),1),100) offset greatest(coalesce(p_offset,0),0))
 select jsonb_build_object('total',(select count(*) from filtered),'rows',coalesce((select jsonb_agg(private.commerce_document_json(p) order by created_at desc,id desc) from page p),'[]'::jsonb)) into result;
 return result;
end $$;
create or replace function public.commerce_list_parties(p_org uuid,p_kind text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if p_kind not in ('customer','supplier') then perform private.raise_app_error('commerce_party_required');end if;
 if not private.is_member(p_org) or private.subscription_state(p_org) not in ('active','trial') or not (private.has_permission(p_org,case when p_kind='customer' then 'customers.view' else 'suppliers.view' end) or private.has_permission(p_org,case when p_kind='customer' then 'pos.use' else 'purchases.view' end)) then perform private.raise_app_error('permission_denied');end if;
 return coalesce((select jsonb_agg(to_jsonb(c)||jsonb_build_object('balance',coalesce((select sum(private.commerce_due(d.id)) from public.commerce_documents d where d.organization_id=p_org and d.party_id=c.id and private.has_branch_access(p_org,d.branch_id)),0)::text) order by c.name) from public.commerce_parties c where organization_id=p_org and kind=p_kind),'[]'::jsonb);
end $$;
create or replace function public.commerce_operation_status(p_org uuid,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare response jsonb; d public.commerce_documents; begin
 if not private.commerce_read(p_org) then perform private.raise_app_error('permission_denied');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_key,0));
 select k.response into response from public.idempotency_keys k where organization_id=p_org and idempotency_key=p_key and operation='commerce_post';
 if response is null then return jsonb_build_object('found',false);end if;
 select * into d from public.commerce_documents where organization_id=p_org and id=(response->>'id')::uuid;
 if not private.commerce_invoice_read(p_org,d.branch_id,d.kind) then perform private.raise_app_error('permission_denied');end if;
 return jsonb_build_object('found',true,'document',private.commerce_document_json(d));
end $$;

-- Keep snapshot reads exact and include current invoice settlement information.
create or replace function public.commerce_snapshot(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.commerce_read(p_org) then perform private.raise_app_error('permission_denied');end if;
 return jsonb_build_object(
 'items',coalesce((select jsonb_agg(to_jsonb(i)||jsonb_build_object('sale_price',i.sale_price::text) order by i.name) from public.commerce_items i where organization_id=p_org),'[]'::jsonb),
 'warehouses',coalesce((select jsonb_agg(to_jsonb(w) order by w.name) from public.commerce_warehouses w where organization_id=p_org and private.has_branch_access(p_org,w.branch_id)),'[]'::jsonb),
 'stock',coalesce((select jsonb_agg(jsonb_build_object('item_id',s.item_id,'warehouse_id',s.warehouse_id,'quantity',s.quantity::text,'value',case when private.has_permission(p_org,'inventory.view') then s.value::text end)) from public.commerce_stock s join public.commerce_warehouses w on w.organization_id=s.organization_id and w.id=s.warehouse_id where s.organization_id=p_org and private.has_branch_access(p_org,w.branch_id)),'[]'::jsonb),
 'documents',coalesce((select jsonb_agg(private.commerce_document_json(d) order by d.created_at desc) from (select * from public.commerce_documents where organization_id=p_org and private.commerce_invoice_read(p_org,branch_id,kind) order by created_at desc limit 100) d),'[]'::jsonb),
 'settings',(select to_jsonb(s) from public.commerce_settings s where organization_id=p_org));
end $$;
revoke all on function private.commerce_due(uuid),private.commerce_invoice_read(uuid,uuid,text),private.commerce_document_json(public.commerce_documents) from public,anon,authenticated;
revoke all on function public.commerce_save_party(uuid,jsonb),public.commerce_pay_invoice(uuid,uuid,numeric,text,text),public.commerce_return_sale(uuid,uuid,jsonb,text,text),public.commerce_get_invoice(uuid,uuid),public.commerce_list_invoices(uuid,text,uuid,text,date,date,integer,integer),public.commerce_list_parties(uuid,text),public.commerce_operation_status(uuid,text) from public,anon;
grant execute on function public.commerce_save_party(uuid,jsonb),public.commerce_pay_invoice(uuid,uuid,numeric,text,text),public.commerce_return_sale(uuid,uuid,jsonb,text,text),public.commerce_get_invoice(uuid,uuid),public.commerce_list_invoices(uuid,text,uuid,text,date,date,integer,integer),public.commerce_list_parties(uuid,text),public.commerce_operation_status(uuid,text) to authenticated;

-- Read-only invoice access remains available for export after a subscription expires.
create or replace function private.can_print(p_org uuid,p_type text)
returns boolean language sql stable security definer set search_path='' as $$
 select private.is_member(p_org) and case p_type
 when 'test' then private.has_permission(p_org,'printing.manage')
 when 'journal_entry' then private.has_permission(p_org,'accounting.view')
 when 'report' then private.has_role_permission(p_org,'reports.view')
 when 'subscription_receipt' then private.has_role_permission(p_org,'subscriptions.manage')
 when 'sale_receipt' then private.has_role_permission(p_org,'pos.use') or private.has_role_permission(p_org,'sales.view')
 when 'invoice' then private.has_role_permission(p_org,'sales.view') or private.has_role_permission(p_org,'pos.use') or private.has_role_permission(p_org,'inventory.view') or private.has_role_permission(p_org,'purchases.view') or private.has_role_permission(p_org,'customers.view') or private.has_role_permission(p_org,'suppliers.view')
 else false end;
$$;

-- A cancellation tombstone prevents a delayed network request from posting later.
create or replace function public.commerce_cancel_checkout(p_org uuid,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare k public.idempotency_keys; d public.commerce_documents; begin
 if not private.commerce_read(p_org) or p_key is null or char_length(p_key) not between 8 and 100 then perform private.raise_app_error('permission_denied');end if;
 perform pg_advisory_xact_lock(hashtextextended(p_org::text||':'||p_key,0));
 select * into k from public.idempotency_keys where organization_id=p_org and idempotency_key=p_key;
 if k.operation='commerce_post' then
  select * into d from public.commerce_documents where organization_id=p_org and id=(k.response->>'id')::uuid;
  if not private.commerce_invoice_read(p_org,d.branch_id,d.kind) then perform private.raise_app_error('permission_denied');end if;
  return jsonb_build_object('found',true,'document',private.commerce_document_json(d));
 elsif k.operation is not null and k.operation<>'commerce_cancel' then perform private.raise_app_error('idempotency_key_reused');end if;
 if k.operation is null then
  perform private.idempotency_store(p_org,p_key,'commerce_cancel','{}','{"cancelled":true}');
  perform private.write_audit(p_org,'commerce.checkout.cancel','idempotency_keys',p_key);
 end if;
 return jsonb_build_object('found',false,'cancelled',true);
end $$;
revoke all on function public.commerce_cancel_checkout(uuid,text) from public,anon;
grant execute on function public.commerce_cancel_checkout(uuid,text) to authenticated;
