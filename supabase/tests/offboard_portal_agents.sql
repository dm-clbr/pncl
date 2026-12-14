-- Run against an isolated database with the migrations installed.
begin;

create function pg_temp.fixture_id(n integer) returns uuid language sql as $$
  select ('61000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;

create function pg_temp.sign_in_as(user_number integer, session_number integer) returns void language sql as $$
  select set_config('request.jwt.claims', jsonb_build_object(
    'sub', pg_temp.fixture_id(user_number),
    'session_id', pg_temp.fixture_id(session_number),
    'role', 'authenticated',
    'app_metadata', jsonb_build_object('role', 'admin')
  )::text, true);
$$;

insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data)
values
  (pg_temp.fixture_id(1), 'offboard-test-admin@thepncl.com', now(), '{"role":"admin"}'),
  (pg_temp.fixture_id(2), 'offboard-test-agent@thepncl.com', now(), '{"source":"agent_onboarding"}'),
  (pg_temp.fixture_id(3), 'offboard-test-assist@thepncl.com', now(), '{"role":"admin_assist"}'),
  (pg_temp.fixture_id(4), 'offboard-test-external@example.com', now(), '{}');

insert into auth.sessions (id, user_id, created_at, updated_at)
select pg_temp.fixture_id(session_number), pg_temp.fixture_id(user_number), now(), now()
from (values (11, 1), (21, 2), (22, 2), (31, 3)) as sessions(session_number, user_number);

insert into auth.refresh_tokens (token, user_id, session_id)
values ('offboard-test-refresh', pg_temp.fixture_id(2)::text, pg_temp.fixture_id(21));

insert into public.portal_profiles (user_id, first_name, last_name)
values (pg_temp.fixture_id(2), 'Test', 'Agent');

insert into public.portal_profile_documents (user_id, label, file_path)
values (pg_temp.fixture_id(2), 'Test document', pg_temp.fixture_id(2) || '/documents/test.pdf');

insert into storage.objects (bucket_id, name)
values ('portal-profile-documents', pg_temp.fixture_id(2) || '/documents/test.pdf');

set local role authenticated;
select pg_temp.sign_in_as(2, 21);

do $$
begin
  assert exists (select 1 from public.portal_profiles where user_id = pg_temp.fixture_id(2));
  assert exists (select 1 from storage.objects where name = pg_temp.fixture_id(2) || '/documents/test.pdf');
  begin
    perform public.offboard_portal_agent(pg_temp.fixture_id(2));
    raise exception 'A non-admin was able to offboard a user';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select pg_temp.sign_in_as(1, 99);
do $$
begin
  begin
    perform public.offboard_portal_agent(pg_temp.fixture_id(2));
    raise exception 'An admin without a live session was able to offboard a user';
  exception when insufficient_privilege then null;
  end;
end;
$$;

select pg_temp.sign_in_as(1, 11);
do $$
declare
  invalid_target integer;
  offboarded_at timestamptz;
begin
  foreach invalid_target in array array[1, 3, 4, 5] loop
    begin
      perform public.offboard_portal_agent(pg_temp.fixture_id(invalid_target));
      raise exception 'An invalid target was offboarded';
    exception when invalid_parameter_value then null;
    end;
  end loop;

  offboarded_at := public.offboard_portal_agent(pg_temp.fixture_id(2));
  assert offboarded_at is not null;
  assert public.offboard_portal_agent(pg_temp.fixture_id(2)) = offboarded_at;
end;
$$;

-- An unexpired JWT issued before offboarding can no longer read or write data.
select pg_temp.sign_in_as(2, 21);
do $$
begin
  assert not exists (select 1 from public.portal_profiles where user_id = pg_temp.fixture_id(2));
  assert not exists (select 1 from storage.objects where name = pg_temp.fixture_id(2) || '/documents/test.pdf');
  update public.portal_profiles set first_name = 'Changed' where user_id = pg_temp.fixture_id(2);
  assert not found;
end;
$$;

reset role;
do $$
begin
  assert not has_function_privilege('anon', 'public.offboard_portal_agent(uuid)', 'execute');
  assert exists (select 1 from auth.users where id = pg_temp.fixture_id(2)
    and banned_until > now() and raw_app_meta_data->>'offboarded_by' = pg_temp.fixture_id(1)::text
    and raw_app_meta_data->>'source' = 'agent_onboarding');
  assert not exists (select 1 from auth.sessions where user_id = pg_temp.fixture_id(2));
  assert not exists (select 1 from auth.refresh_tokens where token = 'offboard-test-refresh');
  assert exists (select 1 from auth.sessions where user_id = pg_temp.fixture_id(1));
end;
$$;

set local role service_role;
do $$
begin
  assert exists (select 1 from public.portal_profiles where user_id = pg_temp.fixture_id(2) and first_name = 'Test');
  assert exists (select 1 from public.portal_profile_documents where user_id = pg_temp.fixture_id(2));
  assert exists (select 1 from storage.objects where name = pg_temp.fixture_id(2) || '/documents/test.pdf');
end;
$$;

rollback;
