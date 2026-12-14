-- =============================================================================
-- MDS ERP Production — Migration 1.4: printing
--
-- Printer PROFILES (paper, copies, density, margins, auto-print, drawer, cut)
-- are stored per organisation and optionally per branch. The binding of a
-- profile to a physical device (USB/serial port granted by the browser) is
-- kept on the workstation itself, because browsers only expose hardware to
-- the page that the user explicitly authorised. No printer credentials or
-- network endpoints are stored here.
--
-- Print HISTORY records every print attempt (success or failure) and numbers
-- copies so reprints are labelled as duplicates. Printing never creates or
-- modifies business documents.
-- =============================================================================

insert into public.permissions (code, module, description, sort_order) values
  ('printing.manage', 'hardware', 'Configure printers and printing', 170);

-- Organisation administrators (which hold every permission) receive it in
-- existing organisations too.
insert into public.role_permissions (organization_id, role_id, permission_code)
select r.organization_id, r.id, 'printing.manage' from public.roles r where r.key = 'org_admin'
on conflict do nothing;

create table public.printer_profiles (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references public.organizations (id) on delete restrict,
  branch_id         uuid,
  name              text not null check (char_length(btrim(name)) between 1 and 100),
  printer_type      text not null default 'thermal' check (printer_type in ('thermal','standard')),
  connection        text not null default 'browser' check (connection in ('browser','usb','serial','bluetooth','network_bridge')),
  paper             text not null default '80mm' check (paper in ('58mm','80mm','a4','a5')),
  copies            smallint not null default 1 check (copies between 1 and 5),
  density           smallint check (density is null or density between 1 and 8),
  margin_mm         numeric(4,1) not null default 2 check (margin_mm between 0 and 20),
  render_mode       text not null default 'image' check (render_mode in ('text','image')),
  code_page         smallint check (code_page is null or code_page between 0 and 255),
  auto_print        boolean not null default false,
  open_cash_drawer  boolean not null default false,
  auto_cut          boolean not null default true,
  footer_message    text check (footer_message is null or char_length(footer_message) <= 300),
  mark_duplicates   boolean not null default true,
  is_default        boolean not null default false,
  created_by        uuid references auth.users (id),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  check (printer_type = 'standard' or paper in ('58mm','80mm')),
  check (connection = 'browser' or printer_type = 'thermal')
);
-- One default per organisation scope (whole organisation or one branch).
create unique index printer_profiles_one_default on public.printer_profiles
  (organization_id, coalesce(branch_id, '00000000-0000-0000-0000-000000000000'::uuid)) where is_default;
create trigger printer_profiles_updated_at before update on public.printer_profiles
  for each row execute function private.set_updated_at();
create trigger printer_profiles_tenant_immutable before update on public.printer_profiles
  for each row execute function private.forbid_tenant_change();
create trigger printer_profiles_audit after insert or update or delete on public.printer_profiles
  for each row execute function private.audit_row_change();

create table public.print_jobs (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references public.organizations (id) on delete restrict,
  branch_id          uuid,
  printer_profile_id uuid,
  document_type      text not null check (document_type in ('test','journal_entry','report','subscription_receipt',
                                                            'sale_receipt','invoice')),
  document_id        text check (document_id is null or char_length(document_id) <= 100),
  copy_number        integer not null check (copy_number > 0),
  is_reprint         boolean not null default false,
  strategy           text not null check (strategy in ('browser','webusb','webserial')),
  status             text not null check (status in ('sent','failed')),
  error_code         text check (error_code is null or error_code ~ '^[a-z_]{2,60}$'),
  printed_by         uuid not null references auth.users (id),
  created_at         timestamptz not null default now(),
  foreign key (organization_id, branch_id) references public.branches (organization_id, id),
  foreign key (organization_id, printer_profile_id) references public.printer_profiles (organization_id, id) on delete set null (printer_profile_id)
);
create index print_jobs_doc_idx on public.print_jobs (organization_id, document_type, document_id, created_at);
create index print_jobs_org_created_idx on public.print_jobs (organization_id, created_at desc);
create trigger print_jobs_immutable before update or delete on public.print_jobs
  for each row execute function private.forbid_mutation();

alter table public.printer_profiles enable row level security;
alter table public.print_jobs enable row level security;
revoke all on public.printer_profiles, public.print_jobs from anon, authenticated;

grant select on public.printer_profiles, public.print_jobs to authenticated;
grant insert (organization_id, branch_id, name, printer_type, connection, paper, copies, density, margin_mm, render_mode,
              code_page, auto_print, open_cash_drawer, auto_cut, footer_message, mark_duplicates, is_default)
  on public.printer_profiles to authenticated;
grant update (branch_id, name, printer_type, connection, paper, copies, density, margin_mm, render_mode, code_page,
              auto_print, open_cash_drawer, auto_cut, footer_message, mark_duplicates, is_default)
  on public.printer_profiles to authenticated;
grant delete on public.printer_profiles to authenticated;

create policy printer_profiles_read on public.printer_profiles for select to authenticated
  using (private.is_member(organization_id));
create policy printer_profiles_insert on public.printer_profiles for insert to authenticated
  with check (private.has_permission(organization_id, 'printing.manage'));
create policy printer_profiles_update on public.printer_profiles for update to authenticated
  using (private.has_permission(organization_id, 'printing.manage'))
  with check (private.has_permission(organization_id, 'printing.manage'));
create policy printer_profiles_delete on public.printer_profiles for delete to authenticated
  using (private.has_permission(organization_id, 'printing.manage'));

create policy print_jobs_read on public.print_jobs for select to authenticated
  using (private.is_member(organization_id)
         and (printed_by = (select auth.uid()) or private.has_permission(organization_id, 'printing.manage')
              or private.has_permission(organization_id, 'audit.view')));

-- Who may print which document type.
create or replace function private.can_print(p_org uuid, p_type text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_type
    when 'test'                 then private.has_permission(p_org, 'printing.manage')
    when 'journal_entry'        then private.has_permission(p_org, 'accounting.view')
    when 'report'               then private.has_permission(p_org, 'reports.view')
    when 'subscription_receipt' then private.has_role_permission(p_org, 'subscriptions.manage')
    when 'sale_receipt'         then private.has_permission(p_org, 'pos.use') or private.has_permission(p_org, 'sales.view')
    when 'invoice'              then private.has_permission(p_org, 'sales.view')
    else false
  end;
$$;

-- Records a print attempt and returns its copy number. Copy 1 is the
-- original; any later successful print of the same document is a reprint.
create or replace function public.record_print_job(
  p_org uuid, p_document_type text, p_document_id text, p_printer_profile uuid, p_branch uuid,
  p_strategy text, p_status text, p_error_code text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prior  integer;
  v_copy   integer;
  v_id     uuid;
begin
  if auth.uid() is null then
    perform private.raise_app_error('not_authenticated');
  end if;
  if not private.is_member(p_org) then
    perform private.raise_app_error('not_a_member');
  end if;
  if not private.can_print(p_org, p_document_type) then
    perform private.raise_app_error('permission_denied', 'print:' || coalesce(p_document_type, ''));
  end if;
  if p_document_type <> 'test' and nullif(btrim(coalesce(p_document_id, '')), '') is null then
    perform private.raise_app_error('print_document_required');
  end if;
  if p_branch is not null and not private.has_branch_access(p_org, p_branch) then
    perform private.raise_app_error('permission_denied', 'branch');
  end if;
  -- Serialise copy numbering per document.
  perform pg_advisory_xact_lock(hashtextextended(p_org::text || ':' || p_document_type || ':' || coalesce(p_document_id, ''), 0));
  select count(*) into v_prior from public.print_jobs
   where organization_id = p_org and document_type = p_document_type
     and document_id is not distinct from nullif(btrim(p_document_id), '') and status = 'sent';
  v_copy := v_prior + 1;
  insert into public.print_jobs (organization_id, branch_id, printer_profile_id, document_type, document_id, copy_number,
                                 is_reprint, strategy, status, error_code, printed_by)
  values (p_org, p_branch, p_printer_profile, p_document_type, nullif(btrim(p_document_id), ''), v_copy,
          v_prior > 0, p_strategy, p_status, nullif(p_error_code, ''), auth.uid())
  returning id into v_id;
  return jsonb_build_object('id', v_id, 'copy_number', v_copy, 'is_reprint', v_prior > 0);
end;
$$;

-- Number of successful prints so far (to label the NEXT print as a copy
-- before it is sent).
create or replace function public.print_count(p_org uuid, p_document_type text, p_document_id text)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_member(p_org) or not private.can_print(p_org, p_document_type) then
    perform private.raise_app_error('permission_denied', 'print:' || coalesce(p_document_type, ''));
  end if;
  return (select count(*) from public.print_jobs
           where organization_id = p_org and document_type = p_document_type
             and document_id is not distinct from nullif(btrim(p_document_id), '') and status = 'sent');
end;
$$;

revoke execute on all functions in schema private from public, anon;
revoke execute on function public.record_print_job(uuid, text, text, uuid, uuid, text, text, text),
                           public.print_count(uuid, text, text) from public, anon;
grant execute on function public.record_print_job(uuid, text, text, uuid, uuid, text, text, text),
                          public.print_count(uuid, text, text) to authenticated;
