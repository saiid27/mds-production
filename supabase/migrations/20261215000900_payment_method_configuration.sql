-- Require complete active payment methods and normalize Mauritanian numbers.
create or replace function public.admin_save_payment_method(p jsonb)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id     uuid := nullif(p ->> 'id', '')::uuid;
  v_kind   text := p ->> 'kind';
  v_active boolean := coalesce((p ->> 'is_active')::boolean, false);
  v_phone text := private.e164(case
    when btrim(coalesce(p ->> 'recipient_phone', '')) ~ '^[0-9]{8}$'
      then '+222' || btrim(p ->> 'recipient_phone')
    else p ->> 'recipient_phone' end);
begin
  perform private.require_platform_permission('platform.payment_methods.manage');
  -- An active method must tell merchants where to pay.
  if v_active and (
       (v_kind = 'mobile_money' and (v_phone is null or nullif(btrim(p ->> 'recipient_name'), '') is null))
    or (v_kind = 'bank_transfer' and (nullif(btrim(p ->> 'recipient_account'), '') is null or nullif(btrim(p ->> 'recipient_name'), '') is null))
    or nullif(btrim(p ->> 'instructions'), '') is null) then
    perform private.raise_app_error('payment_method_incomplete');
  end if;
  begin
    if v_id is null then
      insert into public.payment_methods (code, name, kind, recipient_name, recipient_phone, recipient_account, instructions,
                                          instructions_translations, logo_path, qr_path, is_active, sort_order, updated_by)
      values (lower(btrim(p ->> 'code')), btrim(p ->> 'name'), v_kind, nullif(btrim(p ->> 'recipient_name'), ''), v_phone,
              nullif(btrim(p ->> 'recipient_account'), ''), nullif(btrim(p ->> 'instructions'), ''),
              coalesce(p -> 'instructions_translations', '{}'::jsonb), nullif(p ->> 'logo_path', ''), nullif(p ->> 'qr_path', ''),
              v_active, coalesce((p ->> 'sort_order')::integer, 0), auth.uid())
      returning id into v_id;
    else
      update public.payment_methods
         set name = btrim(p ->> 'name'), kind = v_kind, recipient_name = nullif(btrim(p ->> 'recipient_name'), ''),
             recipient_phone = v_phone, recipient_account = nullif(btrim(p ->> 'recipient_account'), ''),
             instructions = nullif(btrim(p ->> 'instructions'), ''),
             instructions_translations = coalesce(p -> 'instructions_translations', instructions_translations),
             logo_path = nullif(p ->> 'logo_path', ''), qr_path = nullif(p ->> 'qr_path', ''),
             is_active = v_active, sort_order = coalesce((p ->> 'sort_order')::integer, sort_order), updated_by = auth.uid()
       where id = v_id;
      if not found then
        perform private.raise_app_error('invalid_payment_method');
      end if;
    end if;
  exception
    when check_violation or not_null_violation then
      perform private.raise_app_error('invalid_payment_method');
    when unique_violation then
      perform private.raise_app_error('duplicate_value');
  end;
  perform private.platform_audit('settings', 'payment_method.save', 'payment_method', v_id::text, null,
                                 p - 'instructions_translations');
  return v_id;
end;
$$;
alter table public.payment_methods add constraint payment_methods_active_details check (
  not is_active or (
    nullif(btrim(instructions), '') is not null and
    (kind <> 'mobile_money' or (nullif(btrim(recipient_name), '') is not null and recipient_phone is not null)) and
    (kind <> 'bank_transfer' or (nullif(btrim(recipient_name), '') is not null and nullif(btrim(recipient_account), '') is not null))
  )
);
