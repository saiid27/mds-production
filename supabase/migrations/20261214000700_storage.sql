-- =============================================================================
-- MDS ERP Production — Migration 0700: private storage buckets
--   Object paths MUST start with the organisation id:
--     organization-files/<organization_id>/<area>/<file>
--   Buckets are private; files are served via short-lived signed URLs.
--   Guarded so the migration is a no-op where the storage schema is absent
--   (e.g. the plain-PostgreSQL CI test cluster).
-- =============================================================================
do $migration$
begin
  if not exists (select 1 from pg_namespace where nspname = 'storage') then
    raise notice 'storage schema not present: skipping storage policies';
    return;
  end if;

  insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('organization-files', 'organization-files', false, 20971520,
          array['image/png','image/jpeg','image/webp','image/svg+xml','application/pdf',
                'text/csv','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                'application/vnd.ms-excel',
                'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
  on conflict (id) do nothing;

  execute $p$
    create policy org_files_read on storage.objects for select to authenticated
      using (bucket_id = 'organization-files'
             and private.is_member(((storage.foldername(name))[1])::uuid))
  $p$;

  -- Logos/branding: org.settings.manage. Everything else: documents.manage.
  execute $p$
    create policy org_files_insert on storage.objects for insert to authenticated
      with check (bucket_id = 'organization-files'
                  and (((storage.foldername(name))[2] = 'branding'
                        and private.has_permission(((storage.foldername(name))[1])::uuid, 'org.settings.manage'))
                    or ((storage.foldername(name))[2] <> 'branding'
                        and private.has_permission(((storage.foldername(name))[1])::uuid, 'documents.manage'))))
  $p$;

  execute $p$
    create policy org_files_update on storage.objects for update to authenticated
      using (bucket_id = 'organization-files'
             and (((storage.foldername(name))[2] = 'branding'
                   and private.has_permission(((storage.foldername(name))[1])::uuid, 'org.settings.manage'))
               or ((storage.foldername(name))[2] <> 'branding'
                   and private.has_permission(((storage.foldername(name))[1])::uuid, 'documents.manage'))))
  $p$;

  -- Deletion of stored financial evidence is not allowed from clients.
  execute $p$
    create policy org_files_delete_branding on storage.objects for delete to authenticated
      using (bucket_id = 'organization-files'
             and (storage.foldername(name))[2] = 'branding'
             and private.has_permission(((storage.foldername(name))[1])::uuid, 'org.settings.manage'))
  $p$;
end;
$migration$;
