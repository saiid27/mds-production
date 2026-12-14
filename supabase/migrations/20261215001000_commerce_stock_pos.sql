-- Operational core: valued opening stock, cash sales and POS in base currency.
-- All writes are RPC-only. Inventory and ledger changes commit atomically.
create table public.commerce_items (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 sku text not null check(char_length(btrim(sku)) between 1 and 80), name text not null check(char_length(btrim(name)) between 1 and 200),
 sale_price numeric(20,4) not null check(sale_price>=0 and sale_price<1e12), is_active boolean not null default true,
 created_at timestamptz not null default now(), unique(organization_id,id), unique(organization_id,sku)
);
create table public.commerce_warehouses (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 name text not null check(char_length(btrim(name)) between 1 and 120), branch_id uuid not null,
 unique(organization_id,id), unique(organization_id,name),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id)
);
create table public.commerce_settings (
 organization_id uuid primary key references public.organizations(id), cash_account_id uuid, inventory_account_id uuid,
 revenue_account_id uuid, cogs_account_id uuid, opening_account_id uuid,
 foreign key(organization_id,cash_account_id) references public.accounts(organization_id,id),
 foreign key(organization_id,inventory_account_id) references public.accounts(organization_id,id),
 foreign key(organization_id,revenue_account_id) references public.accounts(organization_id,id),
 foreign key(organization_id,cogs_account_id) references public.accounts(organization_id,id),
 foreign key(organization_id,opening_account_id) references public.accounts(organization_id,id)
);
create table public.commerce_stock (
 organization_id uuid not null, warehouse_id uuid not null, item_id uuid not null,
 quantity numeric(20,4) not null default 0 check(quantity>=0), value numeric(20,4) not null default 0 check(value>=0),
 primary key(organization_id,warehouse_id,item_id),
 foreign key(organization_id,warehouse_id) references public.commerce_warehouses(organization_id,id),
 foreign key(organization_id,item_id) references public.commerce_items(organization_id,id),
 check(quantity<>0 or value=0)
);
create table public.commerce_documents (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null references public.organizations(id),
 warehouse_id uuid not null, branch_id uuid not null, kind text not null check(kind in ('opening','receipt','sale','pos')),
 number text not null, customer_name text, currency char(3) not null references public.currencies(code),
 total numeric(20,4) not null, cost numeric(20,4) not null, journal_entry_id uuid,
 created_by uuid not null references auth.users(id), created_at timestamptz not null default now(),
 unique(organization_id,id), unique(organization_id,number),
 foreign key(organization_id,warehouse_id) references public.commerce_warehouses(organization_id,id),
 foreign key(organization_id,branch_id) references public.branches(organization_id,id),
 foreign key(organization_id,journal_entry_id) references public.journal_entries(organization_id,id)
);
create table public.commerce_lines (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, document_id uuid not null, item_id uuid not null,
 item_name text not null, quantity numeric(20,4) not null check(quantity>0), unit_price numeric(20,4) not null check(unit_price>=0),
 total numeric(20,4) not null check(total>=0), cost numeric(20,4) not null check(cost>=0),
 foreign key(organization_id,document_id) references public.commerce_documents(organization_id,id),
 foreign key(organization_id,item_id) references public.commerce_items(organization_id,id)
);
create table public.commerce_movements (
 id uuid primary key default gen_random_uuid(), organization_id uuid not null, warehouse_id uuid not null, item_id uuid not null,
 document_id uuid not null, quantity numeric(20,4) not null, value numeric(20,4) not null, created_at timestamptz not null default now(),
 foreign key(organization_id,warehouse_id) references public.commerce_warehouses(organization_id,id),
 foreign key(organization_id,item_id) references public.commerce_items(organization_id,id),
 foreign key(organization_id,document_id) references public.commerce_documents(organization_id,id)
);
create index commerce_documents_org_date on public.commerce_documents(organization_id,created_at desc);
create index commerce_lines_document on public.commerce_lines(organization_id,document_id);
create index commerce_movements_stock on public.commerce_movements(organization_id,warehouse_id,item_id,created_at);

create or replace function private.commerce_read(p_org uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select private.subscription_state(p_org) in ('active','trial') and private.is_member(p_org) and (private.has_permission(p_org,'sales.view') or private.has_permission(p_org,'inventory.view') or private.has_permission(p_org,'pos.use'));
$$;
revoke all on function private.commerce_read(uuid) from public,anon;
grant execute on function private.commerce_read(uuid) to authenticated;
do $$ declare t text; begin
 foreach t in array array['commerce_items','commerce_warehouses','commerce_settings','commerce_stock','commerce_documents','commerce_lines','commerce_movements'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('create policy commerce_read on public.%I for select to authenticated using (private.commerce_read(organization_id))',t);
  execute format('create trigger commerce_tenant_immutable before update on public.%I for each row execute function private.forbid_tenant_change()',t);
 end loop;
 foreach t in array array['commerce_documents','commerce_lines','commerce_movements'] loop
  execute format('create trigger commerce_immutable before update or delete on public.%I for each row execute function private.forbid_mutation()',t);
  execute format('create trigger commerce_no_truncate before truncate on public.%I for each statement execute function private.forbid_mutation()',t);
 end loop;
end $$;

create or replace function private.require_commerce(p_org uuid,p_module text,p_permission text)
returns void language plpgsql stable security definer set search_path='' as $$
begin
 perform private.require_permission(p_org,p_permission);
 if not exists(select 1 from public.organization_modules where organization_id=p_org and module_code=p_module and is_enabled) then
  perform private.raise_app_error('commerce_module_disabled');
 end if;
end $$;

create or replace function public.commerce_save_item(p_org uuid,p jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid:=nullif(p->>'id','')::uuid; begin
 perform private.require_commerce(p_org,'inventory','inventory.manage');
 if (p->>'sale_price')::numeric is null or (p->>'sale_price')::numeric<0 or (p->>'sale_price')::numeric>=1e12 or round((p->>'sale_price')::numeric,4)<>(p->>'sale_price')::numeric then perform private.raise_app_error('invalid_amount'); end if;
 if v_id is null then
  insert into public.commerce_items(organization_id,sku,name,sale_price,is_active)
  values(p_org,btrim(p->>'sku'),btrim(p->>'name'),(p->>'sale_price')::numeric,coalesce((p->>'is_active')::boolean,true)) returning id into v_id;
 else
  update public.commerce_items set sku=btrim(p->>'sku'),name=btrim(p->>'name'),sale_price=(p->>'sale_price')::numeric,is_active=coalesce((p->>'is_active')::boolean,true) where id=v_id and organization_id=p_org;
  if not found then perform private.raise_app_error('commerce_item_not_found'); end if;
 end if;
 perform private.write_audit(p_org,'commerce.item.save','commerce_items',v_id::text,null,p);
 return v_id;
end $$;
create or replace function public.commerce_save_warehouse(p_org uuid,p_name text,p_branch uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v_id uuid; begin
 perform private.require_commerce(p_org,'inventory','inventory.manage');
 if not private.has_branch_access(p_org,p_branch) then perform private.raise_app_error('branch_access_denied'); end if;
 if not exists(select 1 from public.branches where organization_id=p_org and id=p_branch and is_active) then perform private.raise_app_error('invalid_reference'); end if;
 insert into public.commerce_warehouses(organization_id,name,branch_id) values(p_org,btrim(p_name),p_branch) returning id into v_id;
 perform private.write_audit(p_org,'commerce.warehouse.create','commerce_warehouses',v_id::text);
 return v_id;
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
 perform private.write_audit(p_org,'commerce.settings.save','commerce_settings',p_org::text,null,p);
end $$;

create or replace function public.commerce_post(p_org uuid,p jsonb,p_key text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 v_kind text:=p->>'kind'; v_warehouse public.commerce_warehouses; v_item public.commerce_items; v_stock public.commerce_stock;
 v_settings public.commerce_settings; v_doc uuid:=gen_random_uuid(); v_entry public.journal_entries;
 v_cur char(3); v_dec integer; v_qty numeric; v_price numeric; v_total numeric:=0; v_cost numeric:=0; v_line_total numeric; v_line_cost numeric;
 v_mapping record; v_row jsonb; v_lines jsonb:='[]'; v_jlines jsonb; v_seq bigint; v_number text; v_result jsonb; v_replay jsonb; v_date date:=current_date;
begin
 if v_kind not in ('opening','receipt','sale','pos') or v_kind is null then perform private.raise_app_error('invalid_reference'); end if;
 perform private.require_commerce(p_org,case v_kind when 'opening' then 'inventory' when 'receipt' then 'inventory' when 'pos' then 'pos' else 'sales' end,case v_kind when 'opening' then 'inventory.manage' when 'receipt' then 'inventory.manage' when 'pos' then 'pos.use' else 'sales.manage' end);
 if p_key is null or char_length(p_key) not between 8 and 100 then perform private.raise_app_error('commerce_key_required'); end if;
 if v_kind in ('opening','receipt') then perform private.require_permission(p_org,'accounting.journal.post'); end if;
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
  v_lines:=v_lines||jsonb_build_array(jsonb_build_object('item_id',v_item.id,'item_name',v_item.name,'quantity',v_qty,'unit_price',v_price,'total',v_line_total,'cost',v_line_cost));
 end loop;
 if v_kind in ('sale','pos') and v_total<=0 then perform private.raise_app_error('journal_zero_amount'); end if;
 v_seq:=private.next_document_number(p_org,'commerce_'||v_kind,extract(year from v_date)::integer);
 v_number:=upper(v_kind)||'-'||extract(year from v_date)::text||'-'||lpad(v_seq::text,6,'0');
 if v_total>0 then
  insert into public.journal_entries(organization_id,branch_id,entry_date,entry_type,description,reference,source_type,source_id,currency_code,exchange_rate,created_by)
  values(p_org,v_warehouse.branch_id,v_date,'system',v_number,v_number,'commerce_'||v_kind,v_doc,v_cur,1,auth.uid()) returning * into v_entry;
  v_jlines:=case when v_kind in ('opening','receipt') then jsonb_build_array(jsonb_build_object('account_id',v_settings.inventory_account_id,'debit',v_total,'credit',0),jsonb_build_object('account_id',case when v_kind='opening' then v_settings.opening_account_id else v_settings.cash_account_id end,'debit',0,'credit',v_total)) else jsonb_build_array(jsonb_build_object('account_id',v_settings.cash_account_id,'debit',v_total,'credit',0),jsonb_build_object('account_id',v_settings.revenue_account_id,'debit',0,'credit',v_total)) end;
  if v_kind in ('sale','pos') and v_cost>0 then
   v_jlines:=v_jlines||jsonb_build_array(jsonb_build_object('account_id',v_settings.cogs_account_id,'debit',v_cost,'credit',0),jsonb_build_object('account_id',v_settings.inventory_account_id,'debit',0,'credit',v_cost));
  end if;
  perform private.write_journal_lines(v_entry,v_jlines);
  perform private.post_entry(v_entry.id);
 end if;
 insert into public.commerce_documents(id,organization_id,warehouse_id,branch_id,kind,number,customer_name,currency,total,cost,journal_entry_id,created_by)
 values(v_doc,p_org,v_warehouse.id,v_warehouse.branch_id,v_kind,v_number,left(nullif(btrim(p->>'customer_name'),''),200),v_cur,v_total,v_cost,v_entry.id,auth.uid());
 for v_row in select * from jsonb_array_elements(v_lines) loop
  insert into public.commerce_lines(organization_id,document_id,item_id,item_name,quantity,unit_price,total,cost)
  values(p_org,v_doc,(v_row->>'item_id')::uuid,v_row->>'item_name',(v_row->>'quantity')::numeric,(v_row->>'unit_price')::numeric,(v_row->>'total')::numeric,(v_row->>'cost')::numeric);
  insert into public.commerce_movements(organization_id,warehouse_id,item_id,document_id,quantity,value)
  values(p_org,v_warehouse.id,(v_row->>'item_id')::uuid,v_doc,(case when v_kind in ('opening','receipt') then 1 else -1 end)*(v_row->>'quantity')::numeric,(case when v_kind in ('opening','receipt') then 1 else -1 end)*(v_row->>'cost')::numeric);
 end loop;
 perform private.write_audit(p_org,'commerce.post','commerce_documents',v_doc::text,null,jsonb_build_object('kind',v_kind,'number',v_number,'total',v_total,'cost',v_cost));
 select to_jsonb(d)||jsonb_build_object('total',d.total::text,'cost',case when private.has_permission(p_org,'inventory.view') then d.cost::text end) into v_result from public.commerce_documents d where d.id=v_doc;
 perform private.idempotency_store(p_org,p_key,'commerce_post',p,v_result);
 return v_result;
end $$;

-- Defaults reference existing accounts and branches; no stock or sales are seeded.
insert into public.commerce_settings(organization_id,cash_account_id,inventory_account_id,revenue_account_id,cogs_account_id,opening_account_id)
select o.id,(select id from public.accounts where organization_id=o.id and account_subtype='cash' and is_postable and is_active order by code limit 1),
(select id from public.accounts where organization_id=o.id and account_subtype='inventory' and is_postable and is_active order by code limit 1),
(select id from public.accounts where organization_id=o.id and account_type='revenue' and is_postable and is_active order by code limit 1),
(select id from public.accounts where organization_id=o.id and account_subtype='cost_of_sales' and is_postable and is_active order by code limit 1),
(select id from public.accounts where organization_id=o.id and account_type='equity' and is_postable and is_active order by (code='3900') desc,code limit 1)
from public.organizations o;
insert into public.commerce_warehouses(organization_id,name,branch_id)
select b.organization_id,'Main warehouse',b.id from public.branches b where b.is_headquarters and is_active;

revoke all on function private.require_commerce(uuid,text,text) from public,anon,authenticated;
revoke all on function public.commerce_save_item(uuid,jsonb),public.commerce_save_warehouse(uuid,text,uuid),public.commerce_save_settings(uuid,jsonb),public.commerce_post(uuid,jsonb,text) from public,anon;
grant execute on function public.commerce_save_item(uuid,jsonb),public.commerce_save_warehouse(uuid,text,uuid),public.commerce_save_settings(uuid,jsonb),public.commerce_post(uuid,jsonb,text) to authenticated;

-- Branch scoping is also enforced on direct REST reads.
alter policy commerce_read on public.commerce_warehouses using (private.commerce_read(organization_id) and private.has_branch_access(organization_id,branch_id));
alter policy commerce_read on public.commerce_documents using (private.commerce_read(organization_id) and private.has_branch_access(organization_id,branch_id) and (case when kind in ('opening','receipt') then private.has_permission(organization_id,'inventory.view') else private.has_permission(organization_id,'sales.view') or private.has_permission(organization_id,'pos.use') end));
alter policy commerce_read on public.commerce_stock using (private.commerce_read(organization_id) and exists(select 1 from public.commerce_warehouses w where w.organization_id=commerce_stock.organization_id and w.id=commerce_stock.warehouse_id));
alter policy commerce_read on public.commerce_movements using (private.commerce_read(organization_id) and exists(select 1 from public.commerce_warehouses w where w.organization_id=commerce_movements.organization_id and w.id=commerce_movements.warehouse_id));
alter policy commerce_read on public.commerce_lines using (private.commerce_read(organization_id) and exists(select 1 from public.commerce_documents d where d.organization_id=commerce_lines.organization_id and d.id=commerce_lines.document_id));
-- Cashiers may read quantities and sale prices, but cannot fetch inventory cost.
revoke select on public.commerce_stock,public.commerce_documents,public.commerce_lines,public.commerce_movements from authenticated;
grant select(organization_id,warehouse_id,item_id,quantity) on public.commerce_stock to authenticated;
grant select(id,organization_id,warehouse_id,branch_id,kind,number,customer_name,currency,total,journal_entry_id,created_by,created_at) on public.commerce_documents to authenticated;
grant select(id,organization_id,document_id,item_id,item_name,quantity,unit_price,total) on public.commerce_lines to authenticated;
grant select(id,organization_id,warehouse_id,item_id,document_id,quantity,created_at) on public.commerce_movements to authenticated;

create or replace function public.commerce_snapshot(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.commerce_read(p_org) then perform private.raise_app_error('permission_denied'); end if;
 return jsonb_build_object(
 'items',coalesce((select jsonb_agg(to_jsonb(i)||jsonb_build_object('sale_price',i.sale_price::text) order by i.name) from public.commerce_items i where i.organization_id=p_org),'[]'::jsonb),
 'warehouses',coalesce((select jsonb_agg(to_jsonb(w) order by w.name) from public.commerce_warehouses w where w.organization_id=p_org and private.has_branch_access(p_org,w.branch_id)),'[]'::jsonb),
 'stock',coalesce((select jsonb_agg(jsonb_build_object('item_id',s.item_id,'warehouse_id',s.warehouse_id,'quantity',s.quantity::text,'value',case when private.has_permission(p_org,'inventory.view') then s.value::text end)) from public.commerce_stock s join public.commerce_warehouses w on w.organization_id=s.organization_id and w.id=s.warehouse_id where s.organization_id=p_org and private.has_branch_access(p_org,w.branch_id)),'[]'::jsonb),
 'documents',coalesce((select jsonb_agg(to_jsonb(d)||jsonb_build_object('total',d.total::text,'cost',case when private.has_permission(p_org,'inventory.view') then d.cost::text end) order by d.created_at desc) from (select * from public.commerce_documents where organization_id=p_org and private.has_branch_access(p_org,branch_id) and (case when kind in ('opening','receipt') then private.has_permission(p_org,'inventory.view') else private.has_permission(p_org,'sales.view') or private.has_permission(p_org,'pos.use') end) order by created_at desc limit 100) d),'[]'::jsonb),
 'settings',(select to_jsonb(s) from public.commerce_settings s where s.organization_id=p_org));
end $$;
create or replace function public.commerce_document_lines(p_org uuid,p_document uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if not private.commerce_read(p_org) or not exists(select 1 from public.commerce_documents where organization_id=p_org and id=p_document and private.has_branch_access(p_org,branch_id) and (case when kind in ('opening','receipt') then private.has_permission(p_org,'inventory.view') else private.has_permission(p_org,'sales.view') or private.has_permission(p_org,'pos.use') end)) then perform private.raise_app_error('permission_denied'); end if;
 return coalesce((select jsonb_agg(jsonb_build_object('item_id',item_id,'item_name',item_name,'quantity',quantity::text,'unit_price',unit_price::text,'total',total::text) order by id) from public.commerce_lines where organization_id=p_org and document_id=p_document),'[]'::jsonb);
end $$;
revoke all on function public.commerce_snapshot(uuid),public.commerce_document_lines(uuid,uuid) from public,anon;
grant execute on function public.commerce_snapshot(uuid),public.commerce_document_lines(uuid,uuid) to authenticated;

-- Do not let manual journal reversal desynchronize the commercial sub-ledger.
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
  if v_entry.source_type in ('commerce_opening','commerce_receipt','commerce_sale','commerce_pos') then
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

-- Initialize empty operational metadata after onboarding / subscription activation.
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
 if not exists(select 1 from public.commerce_warehouses where organization_id=p_org) then
  insert into public.commerce_warehouses(organization_id,name,branch_id)
  select p_org,'Main warehouse',id from public.branches where organization_id=p_org and is_headquarters and is_active
  on conflict(organization_id,name) do nothing;
 end if;
end $$;
create or replace function private.commerce_subscription_activated()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.current_period_start<=now() and new.current_period_end>now() then
  perform private.commerce_initialize(new.organization_id);
  if exists(select 1 from public.subscription_plans where id=new.plan_id and not is_trial) then
   insert into public.organization_modules(organization_id,module_code,is_enabled)
   select new.organization_id,m,true from unnest(array['sales','inventory','pos']) m
   on conflict(organization_id,module_code) do update set is_enabled=true;
  end if;
 end if;
 return new;
end $$;
create trigger commerce_subscription_activated after insert or update on public.organization_subscriptions for each row execute function private.commerce_subscription_activated();
insert into public.organization_modules(organization_id,module_code,is_enabled)
select s.organization_id,m,true from public.organization_subscriptions s join public.subscription_plans p on p.id=s.plan_id cross join unnest(array['sales','inventory','pos']) m
where not p.is_trial and s.current_period_start<=now() and s.current_period_end>now()
on conflict(organization_id,module_code) do update set is_enabled=true;
revoke all on function private.commerce_initialize(uuid),private.commerce_subscription_activated() from public,anon,authenticated;
