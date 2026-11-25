-- Run against an isolated database with the migrations installed.
begin;

create function pg_temp.agent_id(agent_number integer) returns uuid language sql as $$
  select ('10000000-0000-4000-8000-' || lpad(agent_number::text, 12, '0'))::uuid;
$$;

insert into auth.users (id, email, raw_app_meta_data)
select pg_temp.agent_id(n), 'designation-test-' || n || '@thepncl.com',
  case n when 8 then '{"role":"admin"}'::jsonb
    when 5 then jsonb_build_object('onboarding_id', pg_temp.agent_id(105))
    else '{}'::jsonb end
from generate_series(1, 10) n where n <> 7;

insert into public.portal_profiles (user_id, first_name, last_name)
select pg_temp.agent_id(n), 'Test', 'Agent' from unnest(array[1,2,4,5,6,9,10]) n;

insert into public.portal_agent_designations (user_id, designation) values
  (pg_temp.agent_id(2), 'loa'), (pg_temp.agent_id(4), 'ibo'), (pg_temp.agent_id(9), 'ibo');

insert into public.onboarding_records (
  id, supabase_user_id, referrer_user_id, workspace_email, status, legal_name, first_name,
  last_name, phone_number, date_of_birth, ssn_encrypted, state_of_residence, upline_network,
  has_license, has_eo_insurance, handoff_token_hash, handoff_token_expires_at, created_at
)
select pg_temp.agent_id(record_number), pg_temp.agent_id(agent_number)::text, pg_temp.agent_id(referrer)::text,
  'designation-test-' || mailbox || '@thepncl.com', status, 'Test Agent', 'Test', 'Agent',
  '5555550100', '01/01/1990', 'test', 'UT', 'Test', 'No', 'No', 'test-token-' || record_number,
  now() + interval '1 day', now() + age_offset
from (values
  (101, 1, 3, 1, 'ready', interval '0 days'), -- Legacy cycle, which must terminate.
  (102, 2, 1, 2, 'ready', interval '0 days'),
  (103, 3, 2, 3, 'ready', interval '0 days'), -- Existing account without a profile.
  (105, 5, 4, 5, 'ready', interval '0 days'), -- Pinned record places this account in another branch.
  (115, 5, 1, 5, 'ready', interval '1 day'),
  (106, null, 2, 6, 'ready', interval '0 days'), -- Account resolved by its legacy email link.
  (107, null, 1, 7, 'pending', interval '0 days'), -- No account exists for this invitation yet.
  (109, 9, 1, 9, 'ready', interval '0 days'), -- Already IBO, so skipped on the first switch.
  (110, 10, 1, 10, 'failed', interval '0 days')
) as fixture(record_number, agent_number, referrer, mailbox, status, age_offset);

do $$
declare
  signature text := 'public.admin_save_portal_profile(uuid,uuid,text,jsonb,text,boolean)';
begin
  assert not has_function_privilege('anon', signature, 'execute');
  assert not has_function_privilege('authenticated', signature, 'execute');
  assert has_function_privilege('service_role', signature, 'execute');
end;
$$;

set local role service_role;
do $$
declare
  admin_id uuid := pg_temp.agent_id(8);
  root_id uuid := pg_temp.agent_id(1);
  direct_id uuid := pg_temp.agent_id(2);
  no_profile_id uuid := pg_temp.agent_id(3);
  legacy_id uuid := pg_temp.agent_id(6);
  result jsonb;
begin
  result := public.admin_save_portal_profile(admin_id, root_id, 'thepncl.com',
    '{"first_name":"Updated","state_licenses":["UT"],"state_license_numbers":{"UT":"1234"}}', 'ibo', true);
  assert result = '{"updated":true,"downlineUpdated":3}';
  assert (select count(*) = 5 from public.portal_agent_designations
    where user_id in (root_id, direct_id, no_profile_id, legacy_id, pg_temp.agent_id(9)) and designation = 'ibo');
  assert (select first_name = 'Updated' and state_licenses = array['UT'] and state_license_numbers->>'UT' = '1234'
    from public.portal_profiles where user_id = root_id);
  assert not exists (select 1 from public.portal_agent_designations
    where user_id in (pg_temp.agent_id(5), pg_temp.agent_id(7), pg_temp.agent_id(10)));
  assert not exists (select 1 from public.portal_profiles where user_id = no_profile_id);
  assert (select invited_agent_designation = 'loa' from public.onboarding_records where id = pg_temp.agent_id(107));
  assert (select count(*) = 3 from public.admin_audit_log
    where admin_user_id = admin_id and changes->>'source_upline_user_id' = root_id::text
      and changes->'agent_designation' = '{"from":"loa","to":"ibo"}');

  result := public.admin_save_portal_profile(admin_id, direct_id, 'thepncl.com', '{}', 'loa', false);
  assert result = '{"updated":true,"downlineUpdated":0}';
  assert (select designation = 'loa' from public.portal_agent_designations where user_id = direct_id);
  assert (select designation = 'ibo' from public.portal_agent_designations where user_id = no_profile_id);

  -- Re-saving the same upline value must not undo the manual exception.
  result := public.admin_save_portal_profile(admin_id, root_id, 'thepncl.com', '{}', 'ibo', true);
  assert result = '{"updated":false,"downlineUpdated":0}';
  assert (select designation = 'loa' from public.portal_agent_designations where user_id = direct_id);

  result := public.admin_save_portal_profile(admin_id, root_id, 'thepncl.com', '{}', 'loa', true);
  assert result = '{"updated":true,"downlineUpdated":3}';
  assert (select count(*) = 5 from public.portal_agent_designations
    where user_id in (root_id, direct_id, no_profile_id, legacy_id, pg_temp.agent_id(9)) and designation = 'loa');
  assert (select designation = 'ibo' from public.portal_agent_designations where user_id = pg_temp.agent_id(4));

  begin
    perform public.admin_save_portal_profile(direct_id, root_id, 'thepncl.com', '{}', 'ibo', true);
    raise exception 'Expected an admin authorization failure';
  exception when insufficient_privilege then null;
  end;
end;
$$;
reset role;

-- Reject a future audit row and verify that the save cannot partially change a branch or profile.
alter table public.admin_audit_log add constraint test_reject_designation_audit check (
  target_user_id <> pg_temp.agent_id(3) or changes->'agent_designation'->>'to' <> 'ibo'
) not valid;

do $$
begin
  begin
    perform public.admin_save_portal_profile(pg_temp.agent_id(8), pg_temp.agent_id(1),
      'thepncl.com', '{"first_name":"Partial"}', 'ibo', true);
    raise exception 'Expected an audit failure';
  exception when check_violation then null;
  end;
  assert (select first_name = 'Updated' from public.portal_profiles where user_id = pg_temp.agent_id(1));
  assert (select count(*) = 5 from public.portal_agent_designations
    where user_id in (pg_temp.agent_id(1), pg_temp.agent_id(2), pg_temp.agent_id(3), pg_temp.agent_id(6), pg_temp.agent_id(9))
      and designation = 'loa');
end;
$$;

rollback;
