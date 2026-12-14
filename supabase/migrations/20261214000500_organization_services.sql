-- =============================================================================
-- MDS ERP Production — Migration 0500: chart-of-accounts templates, default
-- roles and organisation service RPCs (onboarding, invitations, members,
-- roles, modules, accounting settings).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Chart of accounts templates (reference data, read-only for clients).
-- These are generic starting points and do NOT claim conformity with any
-- national accounting plan (see ACCOUNTING_ENGINE.md).
-- -----------------------------------------------------------------------------
create table public.coa_template_accounts (
  code         text primary key,
  parent_code  text references public.coa_template_accounts (code),
  account_type public.account_type not null,
  subtype      text not null,
  is_postable  boolean not null,
  is_control   boolean not null default false,
  templates    text[] not null,
  name_en      text not null,
  name_fr      text not null,
  name_ar      text not null
);

insert into public.coa_template_accounts (code, parent_code, account_type, subtype, is_postable, is_control, templates, name_en, name_fr, name_ar) values
  ('1',    null, 'asset', 'current_asset', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Assets', 'Actifs', 'الأصول'),
  ('11',   '1',  'asset', 'current_asset', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Current assets', 'Actifs courants', 'الأصول المتداولة'),
  ('1110', '11', 'asset', 'cash',          true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Cash on hand', 'Caisse', 'الصندوق'),
  ('1120', '11', 'asset', 'bank',          true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Bank accounts', 'Comptes bancaires', 'الحسابات البنكية'),
  ('1130', '11', 'asset', 'bank',          true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Mobile money wallets', 'Portefeuilles mobiles', 'المحافظ الإلكترونية'),
  ('1200', '11', 'asset', 'receivable',    true,  true,  '{general,commerce,services,manufacturing,nonprofit}', 'Accounts receivable', 'Clients', 'الذمم المدينة (العملاء)'),
  ('1250', '11', 'asset', 'current_asset', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Other receivables', 'Autres créances', 'ذمم مدينة أخرى'),
  ('1300', '11', 'asset', 'inventory',     true,  true,  '{general,commerce,manufacturing}',                    'Inventory', 'Stocks', 'المخزون'),
  ('1310', '11', 'asset', 'inventory',     true,  true,  '{manufacturing}',                                     'Raw materials', 'Matières premières', 'المواد الخام'),
  ('1320', '11', 'asset', 'inventory',     true,  true,  '{manufacturing}',                                     'Work in progress', 'En-cours de production', 'إنتاج قيد التنفيذ'),
  ('1400', '11', 'asset', 'current_asset', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Recoverable taxes', 'Taxes récupérables', 'ضرائب قابلة للاسترداد'),
  ('1450', '11', 'asset', 'current_asset', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Prepaid expenses', 'Charges constatées d''avance', 'مصروفات مدفوعة مقدماً'),
  ('15',   '1',  'asset', 'non_current_asset', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Non-current assets', 'Actifs non courants', 'الأصول غير المتداولة'),
  ('1510', '15', 'asset', 'fixed_asset',   true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Land and buildings', 'Terrains et constructions', 'الأراضي والمباني'),
  ('1520', '15', 'asset', 'fixed_asset',   true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Vehicles', 'Matériel de transport', 'وسائل النقل'),
  ('1530', '15', 'asset', 'fixed_asset',   true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Furniture and IT equipment', 'Mobilier et matériel informatique', 'الأثاث ومعدات الحاسوب'),
  ('1540', '15', 'asset', 'fixed_asset',   true,  false, '{manufacturing}',                                     'Machinery and equipment', 'Machines et équipements', 'الآلات والمعدات'),
  ('1590', '15', 'asset', 'accumulated_depreciation', true, false, '{general,commerce,services,manufacturing,nonprofit}', 'Accumulated depreciation', 'Amortissements cumulés', 'مجمع الإهلاك'),

  ('2',    null, 'liability', 'current_liability', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Liabilities', 'Passifs', 'الخصوم'),
  ('21',   '2',  'liability', 'current_liability', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Current liabilities', 'Passifs courants', 'الخصوم المتداولة'),
  ('2100', '21', 'liability', 'payable',           true,  true,  '{general,commerce,services,manufacturing,nonprofit}', 'Accounts payable', 'Fournisseurs', 'الذمم الدائنة (الموردون)'),
  ('2200', '21', 'liability', 'tax_payable',       true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Taxes payable', 'Taxes à payer', 'ضرائب مستحقة الدفع'),
  ('2300', '21', 'liability', 'current_liability', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Salaries payable', 'Rémunérations dues', 'رواتب مستحقة'),
  ('2350', '21', 'liability', 'current_liability', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Social contributions payable', 'Charges sociales à payer', 'اشتراكات اجتماعية مستحقة'),
  ('2400', '21', 'liability', 'current_liability', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Customer deposits', 'Avances clients', 'دفعات مقدمة من العملاء'),
  ('2500', '21', 'liability', 'current_liability', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Short-term borrowings', 'Emprunts à court terme', 'قروض قصيرة الأجل'),
  ('2550', '21', 'liability', 'current_liability', true,  false, '{nonprofit}',                                         'Restricted funds received in advance', 'Fonds affectés reçus d''avance', 'أموال مقيدة مستلمة مقدماً'),
  ('25',   '2',  'liability', 'non_current_liability', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Non-current liabilities', 'Passifs non courants', 'الخصوم غير المتداولة'),
  ('2600', '25', 'liability', 'non_current_liability', true, false, '{general,commerce,services,manufacturing,nonprofit}', 'Long-term borrowings', 'Emprunts à long terme', 'قروض طويلة الأجل'),

  ('3',    null, 'equity', 'equity',            false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Equity', 'Capitaux propres', 'حقوق الملكية'),
  ('3100', '3',  'equity', 'equity',            true,  false, '{general,commerce,services,manufacturing}',           'Share capital', 'Capital', 'رأس المال'),
  ('3150', '3',  'equity', 'equity',            true,  false, '{nonprofit}',                                         'Net assets', 'Fonds associatifs', 'صافي الأصول'),
  ('3200', '3',  'equity', 'equity',            true,  false, '{general,commerce,services,manufacturing}',           'Owner current account', 'Compte de l''exploitant', 'الحساب الجاري للمالك'),
  ('3300', '3',  'equity', 'retained_earnings', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Retained earnings', 'Report à nouveau', 'الأرباح المحتجزة'),
  ('3900', '3',  'equity', 'equity',            true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Opening balance equity', 'Capitaux d''ouverture', 'حقوق ملكية افتتاحية'),

  ('4',    null, 'revenue', 'operating_revenue', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Operating revenue', 'Produits d''exploitation', 'الإيرادات التشغيلية'),
  ('4100', '4',  'revenue', 'operating_revenue', true,  false, '{general,commerce,manufacturing}',                    'Sales of goods', 'Ventes de marchandises', 'مبيعات البضائع'),
  ('4200', '4',  'revenue', 'operating_revenue', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Service revenue', 'Prestations de services', 'إيرادات الخدمات'),
  ('4300', '4',  'revenue', 'operating_revenue', true,  false, '{nonprofit}',                                         'Donations', 'Dons', 'التبرعات'),
  ('4400', '4',  'revenue', 'operating_revenue', true,  false, '{nonprofit}',                                         'Grants', 'Subventions', 'المنح'),
  ('4900', '4',  'revenue', 'operating_revenue', true,  false, '{general,commerce,services,manufacturing}',           'Sales returns and discounts', 'Retours et remises sur ventes', 'مردودات وخصومات المبيعات'),

  ('5',    null, 'expense', 'cost_of_sales', false, false, '{general,commerce,manufacturing}', 'Cost of sales', 'Coût des ventes', 'تكلفة المبيعات'),
  ('5100', '5',  'expense', 'cost_of_sales', true,  false, '{general,commerce,manufacturing}', 'Cost of goods sold', 'Coût des marchandises vendues', 'تكلفة البضاعة المباعة'),
  ('5300', '5',  'expense', 'cost_of_sales', true,  false, '{manufacturing}',                  'Direct production costs', 'Coûts directs de production', 'تكاليف الإنتاج المباشرة'),

  ('6',    null, 'expense', 'operating_expense', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Operating expenses', 'Charges d''exploitation', 'المصروفات التشغيلية'),
  ('6100', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Salaries and wages', 'Salaires et traitements', 'الرواتب والأجور'),
  ('6150', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Employer social contributions', 'Charges sociales patronales', 'الاشتراكات الاجتماعية لصاحب العمل'),
  ('6200', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Rent', 'Loyers', 'الإيجار'),
  ('6300', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Electricity and water', 'Électricité et eau', 'الكهرباء والماء'),
  ('6400', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Telecommunications and internet', 'Télécommunications et internet', 'الاتصالات والإنترنت'),
  ('6500', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Transport and fuel', 'Transport et carburant', 'النقل والوقود'),
  ('6600', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Office supplies', 'Fournitures de bureau', 'اللوازم المكتبية'),
  ('6700', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Maintenance and repairs', 'Entretien et réparations', 'الصيانة والإصلاحات'),
  ('6800', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Professional fees', 'Honoraires', 'الأتعاب المهنية'),
  ('6850', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Bank charges', 'Frais bancaires', 'المصاريف البنكية'),
  ('6900', '6',  'expense', 'depreciation_expense', true, false, '{general,commerce,services,manufacturing,nonprofit}', 'Depreciation expense', 'Dotations aux amortissements', 'مصروف الإهلاك'),
  ('6950', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing}',           'Marketing and advertising', 'Publicité et marketing', 'الدعاية والتسويق'),
  ('6960', '6',  'expense', 'operating_expense', true,  false, '{nonprofit}',                                         'Program expenses', 'Dépenses de programmes', 'مصروفات البرامج'),
  ('6990', '6',  'expense', 'operating_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Other operating expenses', 'Autres charges d''exploitation', 'مصروفات تشغيلية أخرى'),

  ('7',    null, 'revenue', 'other_income', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Other income', 'Autres produits', 'إيرادات أخرى'),
  ('7100', '7',  'revenue', 'other_income', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Foreign exchange gains', 'Gains de change', 'أرباح فروق العملة'),
  ('7200', '7',  'revenue', 'other_income', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Miscellaneous income', 'Produits divers', 'إيرادات متنوعة'),

  ('8',    null, 'expense', 'other_expense', false, false, '{general,commerce,services,manufacturing,nonprofit}', 'Other expenses', 'Autres charges', 'مصروفات أخرى'),
  ('8100', '8',  'expense', 'other_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Foreign exchange losses', 'Pertes de change', 'خسائر فروق العملة'),
  ('8200', '8',  'expense', 'other_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Interest expense', 'Charges d''intérêts', 'مصروف الفوائد'),
  ('8900', '8',  'expense', 'other_expense', true,  false, '{general,commerce,services,manufacturing,nonprofit}', 'Miscellaneous expenses', 'Charges diverses', 'مصروفات متنوعة');

alter table public.coa_template_accounts enable row level security;
create policy coa_template_read on public.coa_template_accounts for select to authenticated using (true);
revoke all on public.coa_template_accounts from anon;
revoke insert, update, delete, truncate on public.coa_template_accounts from authenticated;

create or replace function private.seed_chart_of_accounts(p_org uuid, p_template text, p_lang text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row public.coa_template_accounts;
begin
  if not exists (select 1 from public.coa_template_accounts where p_template = any (templates)) then
    perform private.raise_app_error('invalid_coa_template', p_template);
  end if;
  for v_row in
    select * from public.coa_template_accounts
     where p_template = any (templates)
     order by char_length(code), code
  loop
    insert into public.accounts (organization_id, code, name, name_translations, account_type, account_subtype,
                                 parent_id, is_postable, is_control, is_system, created_by)
    values (p_org, v_row.code,
            case p_lang when 'ar' then v_row.name_ar when 'en' then v_row.name_en else v_row.name_fr end,
            jsonb_build_object('en', v_row.name_en, 'fr', v_row.name_fr, 'ar', v_row.name_ar),
            v_row.account_type, v_row.subtype,
            (select id from public.accounts where organization_id = p_org and code = v_row.parent_code),
            v_row.is_postable, v_row.is_control, v_row.parent_code is null or v_row.is_control or v_row.subtype = 'retained_earnings',
            auth.uid());
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Default roles (system roles per organisation, editable permissions).
-- -----------------------------------------------------------------------------
create or replace function private.seed_default_roles(p_org uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_def  record;
  v_role uuid;
  v_all_view text[] := array(select code from public.permissions where code like '%.view' and code <> 'hr.salaries.view');
begin
  for v_def in
    select * from (values
      ('org_admin',          'Organization Administrator', array(select code from public.permissions)),
      ('general_manager',    'General Manager',
        v_all_view || array['reports.export','accounting.journal.approve','sales.approve','purchases.approve','expenses.approve',
                            'payroll.approve','budgets.approve','hr.salaries.view','audit.view']),
      ('financial_manager',  'Financial Manager',
        array['accounting.view','accounting.accounts.manage','accounting.journal.create','accounting.journal.approve',
              'accounting.journal.post','accounting.journal.reverse','accounting.periods.manage','accounting.rates.manage',
              'reports.view','reports.export','audit.view','treasury.view','treasury.manage','expenses.approve',
              'budgets.manage','budgets.approve','assets.manage','customers.view','suppliers.view','sales.view',
              'purchases.view','payroll.approve','documents.view','documents.manage','ai.use']),
      ('accountant',         'Accountant',
        array['accounting.view','accounting.accounts.manage','accounting.journal.create','accounting.journal.post',
              'reports.view','reports.export','customers.view','suppliers.view','sales.view','purchases.view',
              'treasury.view','expenses.create','documents.view','documents.manage','ai.use']),
      ('auditor',            'Auditor',             v_all_view || array['reports.export','audit.view']),
      ('cashier',            'Cashier',             array['pos.use','customers.view','treasury.view']),
      ('sales_manager',      'Sales Manager',
        array['customers.view','customers.manage','sales.view','sales.manage','sales.approve','inventory.view','reports.view','ai.use']),
      ('sales_agent',        'Sales Agent',         array['customers.view','customers.manage','sales.view','sales.manage']),
      ('purchasing_manager', 'Purchasing Manager',
        array['suppliers.view','suppliers.manage','purchases.view','purchases.manage','purchases.approve','inventory.view']),
      ('inventory_manager',  'Inventory Manager',   array['inventory.view','inventory.manage','purchases.view','sales.view']),
      ('hr_manager',         'Human Resources Manager', array['hr.view','hr.manage','hr.salaries.view','payroll.process','documents.view']),
      ('project_manager',    'Project Manager',     array['projects.manage','documents.view','documents.manage']),
      ('employee',           'Employee',            array['expenses.create','documents.view']),
      ('read_only',          'Read-only User',      v_all_view || array['reports.view'])
    ) as t(key, name, perms)
  loop
    insert into public.roles (organization_id, key, name, is_system)
    values (p_org, v_def.key, v_def.name, true)
    returning id into v_role;
    insert into public.role_permissions (organization_id, role_id, permission_code)
    select p_org, v_role, p from unnest(v_def.perms) as p
    where p in (select code from public.permissions)
    on conflict do nothing;
  end loop;
end;
$$;

-- -----------------------------------------------------------------------------
-- Onboarding: create an organisation with everything it needs, atomically.
-- -----------------------------------------------------------------------------
create or replace function public.create_organization(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid       uuid := auth.uid();
  v_org       uuid;
  v_member    uuid;
  v_lang      text := coalesce(nullif(p ->> 'default_language', ''), 'fr');
  v_template  text := coalesce(nullif(p ->> 'coa_template', ''), 'general');
  v_start_m   smallint := coalesce(nullif(p ->> 'fiscal_year_start_month', '')::smallint, 1);
  v_fy_start  date;
  v_module    text;
  v_count     integer;
begin
  if v_uid is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  select count(*) into v_count from public.organization_members where user_id = v_uid and is_owner;
  if v_count >= 20 then
    perform private.raise_app_error('organization_limit_reached');
  end if;
  if v_lang not in ('ar','fr','en') then
    v_lang := 'fr';
  end if;

  insert into public.organizations (name, legal_name, industry, country_code, city, address, phone, email, tax_id,
                                    registration_number, base_currency, fiscal_year_start_month, accounting_basis,
                                    default_language, created_by)
  values (btrim(p ->> 'name'), nullif(btrim(p ->> 'legal_name'), ''),
          coalesce(nullif(p ->> 'industry', ''), 'other')::public.industry_type,
          upper(coalesce(nullif(p ->> 'country_code', ''), 'MR')),
          nullif(btrim(p ->> 'city'), ''), nullif(btrim(p ->> 'address'), ''), nullif(btrim(p ->> 'phone'), ''),
          nullif(lower(btrim(p ->> 'email')), ''), nullif(btrim(p ->> 'tax_id'), ''),
          nullif(btrim(p ->> 'registration_number'), ''),
          upper(coalesce(nullif(p ->> 'base_currency', ''), 'MRU')), v_start_m,
          coalesce(nullif(p ->> 'accounting_basis', ''), 'accrual')::public.accounting_basis,
          v_lang, v_uid)
  returning id into v_org;

  insert into public.organization_members (organization_id, user_id, is_owner) values (v_org, v_uid, true)
  returning id into v_member;

  insert into public.organization_settings (organization_id, coa_template, invoice_number_prefix, require_journal_approval)
  values (v_org, v_template,
          coalesce(nullif(upper(p ->> 'invoice_number_prefix'), ''), 'INV'),
          coalesce((p ->> 'require_journal_approval')::boolean, false));

  perform private.seed_default_roles(v_org);
  insert into public.member_roles (organization_id, member_id, role_id)
  select v_org, v_member, id from public.roles where organization_id = v_org and key = 'org_admin';

  insert into public.branches (organization_id, code, name, city, address, is_headquarters)
  values (v_org, 'HQ', coalesce(nullif(btrim(p ->> 'branch_name'), ''), btrim(p ->> 'name')),
          nullif(btrim(p ->> 'city'), ''), nullif(btrim(p ->> 'address'), ''), true);

  perform private.seed_chart_of_accounts(v_org, v_template, v_lang);
  update public.organization_settings
     set retained_earnings_account_id = (select id from public.accounts where organization_id = v_org and account_subtype = 'retained_earnings' order by code limit 1)
   where organization_id = v_org;

  -- Current fiscal year from the configured start month.
  v_fy_start := make_date(extract(year from current_date)::integer, v_start_m, 1);
  if v_fy_start > current_date then
    v_fy_start := (v_fy_start - interval '1 year')::date;
  end if;
  perform private.create_fiscal_year_internal(v_org, v_fy_start, (v_fy_start + interval '1 year - 1 day')::date,
          case when v_start_m = 1 then 'FY ' || extract(year from v_fy_start)
               else 'FY ' || extract(year from v_fy_start) || '-' || (extract(year from v_fy_start) + 1) end);

  -- Accounting is always enabled; other modules as selected.
  insert into public.organization_modules (organization_id, module_code, is_enabled, updated_by)
  values (v_org, 'accounting', true, v_uid);
  if jsonb_typeof(p -> 'modules') = 'array' then
    for v_module in select jsonb_array_elements_text(p -> 'modules') loop
      if v_module <> 'accounting' then
        insert into public.organization_modules (organization_id, module_code, is_enabled, updated_by)
        values (v_org, v_module, true, v_uid)
        on conflict do nothing;
      end if;
    end loop;
  end if;

  update public.profiles set last_organization_id = v_org where id = v_uid;
  return v_org;
end;
$$;

-- -----------------------------------------------------------------------------
-- Invitations
-- -----------------------------------------------------------------------------
-- Returns the plaintext token ONCE; only its SHA-256 hash is stored.
create or replace function public.invite_member(p_org uuid, p_email text, p_role_id uuid, p_branch_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := encode(extensions.gen_random_bytes(32), 'hex');
  v_id    uuid;
  v_email text := lower(btrim(p_email));
begin
  perform private.require_permission(p_org, 'org.members.manage');
  if not exists (select 1 from public.roles where id = p_role_id and organization_id = p_org) then
    perform private.raise_app_error('role_not_found');
  end if;
  perform private.assert_can_grant_role(p_org, p_role_id);
  if exists (select 1 from public.organization_members m join auth.users u on u.id = m.user_id
              where m.organization_id = p_org and lower(u.email) = v_email) then
    perform private.raise_app_error('already_member');
  end if;
  update public.invitations set status = 'revoked'
   where organization_id = p_org and lower(email) = v_email and status = 'pending';
  insert into public.invitations (organization_id, email, role_id, branch_id, token_hash, invited_by)
  values (p_org, v_email, p_role_id, p_branch_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), auth.uid())
  returning id into v_id;
  perform private.write_audit(p_org, 'member.invite', 'invitations', v_id::text, null,
                              jsonb_build_object('email', v_email, 'role_id', p_role_id, 'branch_id', p_branch_id));
  return jsonb_build_object('invitation_id', v_id, 'token', v_token);
end;
$$;

create or replace function public.get_invitation(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inv public.invitations;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  select * into v_inv from public.invitations
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');
  if v_inv.id is null or v_inv.status <> 'pending' or v_inv.expires_at < now() then
    perform private.raise_app_error('invitation_invalid');
  end if;
  return jsonb_build_object(
    'organization_name', (select name from public.organizations where id = v_inv.organization_id),
    'role_key',          (select key from public.roles where id = v_inv.role_id),
    'role_name',         (select name from public.roles where id = v_inv.role_id),
    'email',             v_inv.email,
    'expires_at',        v_inv.expires_at);
end;
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inv    public.invitations;
  v_email  text;
  v_member uuid;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  select * into v_inv from public.invitations
   where token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex')
   for update;
  if v_inv.id is null or v_inv.status <> 'pending' then
    perform private.raise_app_error('invitation_invalid');
  end if;
  if v_inv.expires_at < now() then
    update public.invitations set status = 'expired' where id = v_inv.id;
    perform private.raise_app_error('invitation_expired');
  end if;
  select lower(email) into v_email from auth.users where id = auth.uid();
  if v_email is distinct from lower(v_inv.email) then
    perform private.raise_app_error('invitation_email_mismatch');
  end if;

  insert into public.organization_members (organization_id, user_id, invited_by)
  values (v_inv.organization_id, auth.uid(), v_inv.invited_by)
  on conflict (organization_id, user_id) do update set status = 'active'
  returning id into v_member;
  insert into public.member_roles (organization_id, member_id, role_id, branch_id)
  values (v_inv.organization_id, v_member, v_inv.role_id, v_inv.branch_id)
  on conflict do nothing;
  update public.invitations set status = 'accepted', accepted_by = auth.uid() where id = v_inv.id;
  update public.profiles set last_organization_id = v_inv.organization_id where id = auth.uid();
  return v_inv.organization_id;
end;
$$;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select organization_id into v_org from public.invitations where id = p_invitation_id;
  if v_org is null then
    perform private.raise_app_error('invitation_invalid');
  end if;
  perform private.require_permission(v_org, 'org.members.manage');
  update public.invitations set status = 'revoked' where id = p_invitation_id and status = 'pending';
  perform private.write_audit(v_org, 'member.invite_revoke', 'invitations', p_invitation_id::text);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privilege-escalation guard: non-owners may only grant roles whose
-- permissions they themselves hold.
-- -----------------------------------------------------------------------------
create or replace function private.assert_can_grant_permissions(p_org uuid, p_permissions text[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_missing text;
begin
  if private.is_owner(p_org) then
    return;
  end if;
  select p into v_missing from unnest(p_permissions) p where not private.has_permission(p_org, p) limit 1;
  if v_missing is not null then
    perform private.raise_app_error('cannot_grant_unheld_permission', v_missing);
  end if;
end;
$$;

create or replace function private.assert_can_grant_role(p_org uuid, p_role_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.assert_can_grant_permissions(p_org,
    array(select permission_code from public.role_permissions where role_id = p_role_id));
end;
$$;

-- -----------------------------------------------------------------------------
-- Members
-- -----------------------------------------------------------------------------
-- p_roles: [{ "role_id": uuid, "branch_id": uuid|null }]
create or replace function public.set_member_roles(p_member_id uuid, p_roles jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.organization_members;
  v_item   jsonb;
begin
  select * into v_member from public.organization_members where id = p_member_id for update;
  if v_member.id is null then
    perform private.raise_app_error('member_not_found');
  end if;
  perform private.require_permission(v_member.organization_id, 'org.members.manage');
  if v_member.user_id = auth.uid() and not private.is_owner(v_member.organization_id) then
    perform private.raise_app_error('cannot_change_own_roles');
  end if;
  if v_member.is_owner and not private.is_owner(v_member.organization_id) then
    perform private.raise_app_error('owner_protected');
  end if;
  -- Removing roles the caller could not grant is also forbidden.
  perform private.assert_can_grant_permissions(v_member.organization_id,
    array(select rp.permission_code from public.member_roles mr join public.role_permissions rp on rp.role_id = mr.role_id
           where mr.member_id = v_member.id));

  delete from public.member_roles where member_id = v_member.id;
  for v_item in select * from jsonb_array_elements(coalesce(p_roles, '[]'::jsonb)) loop
    perform private.assert_can_grant_role(v_member.organization_id, (v_item ->> 'role_id')::uuid);
    insert into public.member_roles (organization_id, member_id, role_id, branch_id)
    values (v_member.organization_id, v_member.id, (v_item ->> 'role_id')::uuid, nullif(v_item ->> 'branch_id', '')::uuid)
    on conflict do nothing;
  end loop;
end;
$$;

create or replace function public.set_member_status(p_member_id uuid, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_member public.organization_members;
begin
  select * into v_member from public.organization_members where id = p_member_id for update;
  if v_member.id is null then
    perform private.raise_app_error('member_not_found');
  end if;
  perform private.require_permission(v_member.organization_id, 'org.members.manage');
  if p_status not in ('active','suspended') then
    perform private.raise_app_error('invalid_status');
  end if;
  if v_member.user_id = auth.uid() then
    perform private.raise_app_error('cannot_change_own_status');
  end if;
  if v_member.is_owner and not private.is_owner(v_member.organization_id) then
    perform private.raise_app_error('owner_protected');
  end if;
  update public.organization_members set status = p_status where id = v_member.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Roles
-- -----------------------------------------------------------------------------
create or replace function public.save_role(p_org uuid, p_role_id uuid, p_key text, p_name text, p_description text,
                                            p_permissions text[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.roles;
  v_id   uuid;
begin
  perform private.require_permission(p_org, 'org.roles.manage');
  perform private.assert_can_grant_permissions(p_org, coalesce(p_permissions, '{}'));
  if exists (select 1 from unnest(coalesce(p_permissions, '{}')) p where p not in (select code from public.permissions)) then
    perform private.raise_app_error('unknown_permission');
  end if;

  if p_role_id is null then
    insert into public.roles (organization_id, key, name, description)
    values (p_org, p_key, btrim(p_name), nullif(btrim(p_description), ''))
    returning id into v_id;
  else
    select * into v_role from public.roles where id = p_role_id and organization_id = p_org for update;
    if v_role.id is null then
      perform private.raise_app_error('role_not_found');
    end if;
    -- Editing a role the caller could not have granted is forbidden.
    perform private.assert_can_grant_role(p_org, v_role.id);
    update public.roles set name = btrim(p_name), description = nullif(btrim(p_description), '') where id = v_role.id;
    delete from public.role_permissions where role_id = v_role.id;
    v_id := v_role.id;
  end if;

  insert into public.role_permissions (organization_id, role_id, permission_code)
  select p_org, v_id, p from unnest(coalesce(p_permissions, '{}')) p
  on conflict do nothing;
  return v_id;
end;
$$;

create or replace function public.delete_role(p_role_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.roles;
begin
  select * into v_role from public.roles where id = p_role_id for update;
  if v_role.id is null then
    perform private.raise_app_error('role_not_found');
  end if;
  perform private.require_permission(v_role.organization_id, 'org.roles.manage');
  if v_role.is_system then
    perform private.raise_app_error('system_role_protected');
  end if;
  if exists (select 1 from public.member_roles where role_id = v_role.id)
     or exists (select 1 from public.invitations where role_id = v_role.id and status = 'pending') then
    perform private.raise_app_error('role_in_use');
  end if;
  delete from public.roles where id = v_role.id;
end;
$$;

-- -----------------------------------------------------------------------------
-- Modules & accounting settings
-- -----------------------------------------------------------------------------
create or replace function public.set_module_enabled(p_org uuid, p_module text, p_enabled boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.require_permission(p_org, 'org.modules.manage');
  if p_module = 'accounting' and not p_enabled then
    perform private.raise_app_error('accounting_module_required');
  end if;
  insert into public.organization_modules (organization_id, module_code, is_enabled, updated_by, updated_at)
  values (p_org, p_module, p_enabled, auth.uid(), now())
  on conflict (organization_id, module_code) do update
    set is_enabled = excluded.is_enabled, updated_by = excluded.updated_by, updated_at = now();
end;
$$;

create or replace function public.update_accounting_settings(p_org uuid, p jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_re uuid := nullif(p ->> 'retained_earnings_account_id', '')::uuid;
begin
  perform private.require_permission(p_org, 'accounting.periods.manage');
  if v_re is not null and not exists (select 1 from public.accounts where id = v_re and organization_id = p_org
                                         and account_subtype = 'retained_earnings' and is_postable) then
    perform private.raise_app_error('retained_earnings_account_required');
  end if;
  update public.organization_settings
     set retained_earnings_account_id = coalesce(v_re, retained_earnings_account_id),
         require_journal_approval = coalesce((p ->> 'require_journal_approval')::boolean, require_journal_approval),
         allow_self_approval      = coalesce((p ->> 'allow_self_approval')::boolean, allow_self_approval),
         journal_number_prefix    = coalesce(nullif(upper(p ->> 'journal_number_prefix'), ''), journal_number_prefix),
         opening_balance_date     = coalesce(nullif(p ->> 'opening_balance_date', '')::date, opening_balance_date)
   where organization_id = p_org;
end;
$$;

-- Effective permissions of the caller in an organisation (drives the UI;
-- the backend re-checks every action independently).
create or replace function public.my_permissions(p_org uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when not private.is_member(p_org) then '{}'::text[]
    when private.is_owner(p_org) then array(select code from public.permissions order by code)
    else array(
      select distinct rp.permission_code
        from public.organization_members m
        join public.member_roles mr on mr.member_id = m.id
        join public.role_permissions rp on rp.role_id = mr.role_id
       where m.organization_id = p_org and m.user_id = auth.uid() and m.status = 'active'
       order by 1)
  end;
$$;

-- Members list with e-mail (auth.users is not directly readable by clients).
create or replace function public.list_members(p_org uuid)
returns table (member_id uuid, user_id uuid, email text, full_name text, is_owner boolean, status text,
               job_title text, created_at timestamptz, roles jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_member(p_org) then
    perform private.raise_app_error('not_a_member');
  end if;
  return query
    select m.id, m.user_id, u.email::text, p.full_name, m.is_owner, m.status, m.job_title, m.created_at,
           coalesce((select jsonb_agg(jsonb_build_object('role_id', r.id, 'key', r.key, 'name', r.name, 'branch_id', mr.branch_id))
                       from public.member_roles mr join public.roles r on r.id = mr.role_id
                      where mr.member_id = m.id), '[]'::jsonb)
      from public.organization_members m
      join auth.users u on u.id = m.user_id
      left join public.profiles p on p.id = m.user_id
     where m.organization_id = p_org
     order by m.is_owner desc, m.created_at;
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke execute on all functions in schema private from public, anon;
grant execute on function private.is_member(uuid), private.is_owner(uuid),
                          private.has_permission(uuid, text), private.has_branch_access(uuid, uuid),
                          private.is_platform_admin(), private.raise_app_error(text, text),
                          private.require_permission(uuid, text)
  to authenticated;

revoke execute on function
  public.create_organization(jsonb), public.invite_member(uuid, text, uuid, uuid), public.get_invitation(text),
  public.accept_invitation(text), public.revoke_invitation(uuid), public.set_member_roles(uuid, jsonb),
  public.set_member_status(uuid, text), public.save_role(uuid, uuid, text, text, text, text[]),
  public.delete_role(uuid), public.set_module_enabled(uuid, text, boolean),
  public.update_accounting_settings(uuid, jsonb), public.my_permissions(uuid), public.list_members(uuid)
  from public, anon;
grant execute on function
  public.create_organization(jsonb), public.invite_member(uuid, text, uuid, uuid), public.get_invitation(text),
  public.accept_invitation(text), public.revoke_invitation(uuid), public.set_member_roles(uuid, jsonb),
  public.set_member_status(uuid, text), public.save_role(uuid, uuid, text, text, text, text[]),
  public.delete_role(uuid), public.set_module_enabled(uuid, text, boolean),
  public.update_accounting_settings(uuid, jsonb), public.my_permissions(uuid), public.list_members(uuid)
  to authenticated;
