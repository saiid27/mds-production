-- Test helpers (installed only in the throwaway test cluster).
create schema tests;
grant usage on schema tests to anon, authenticated;

create function tests.create_user(p_id uuid, p_email text, p_name text default 'Test User') returns uuid
language sql as $$
  insert into auth.users (id, email, raw_user_meta_data)
  values (p_id, p_email, jsonb_build_object('full_name', p_name, 'preferred_language', 'fr'))
  returning id
$$;

-- Switch the session to an authenticated user (JWT claims + role).
create function tests.login(p_id uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, false);
  perform set_config('role', 'authenticated', false);
end $$;

create function tests.ok(p_condition boolean, p_message text) returns void language plpgsql as $$
begin
  if p_condition is distinct from true then
    raise exception 'ASSERTION FAILED: %', p_message;
  end if;
  raise notice 'ok - %', p_message;
end $$;

create function tests.eq(p_actual anyelement, p_expected anyelement, p_message text) returns void language plpgsql as $$
begin
  if p_actual is distinct from p_expected then
    raise exception 'ASSERTION FAILED: % (expected %, got %)', p_message, p_expected, p_actual;
  end if;
  raise notice 'ok - %', p_message;
end $$;

-- Asserts that p_sql raises an error whose message (app error code) or
-- SQLSTATE equals p_expected.
create function tests.throws(p_sql text, p_expected text, p_message text) returns void language plpgsql as $$
declare
  v_state text;
  v_msg   text;
begin
  begin
    execute p_sql;
  exception when others then
    get stacked diagnostics v_state = returned_sqlstate, v_msg = message_text;
    if v_msg = p_expected or v_state = p_expected then
      raise notice 'ok - % (raised %)', p_message, p_expected;
      return;
    end if;
    raise exception 'ASSERTION FAILED: % (expected error %, got % / %)', p_message, p_expected, v_state, v_msg;
  end;
  raise exception 'ASSERTION FAILED: % (expected error %, but statement succeeded)', p_message, p_expected;
end $$;

grant execute on all functions in schema tests to anon, authenticated;
