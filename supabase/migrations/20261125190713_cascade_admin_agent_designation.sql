set local lock_timeout = '5s';
-- Referrals can already point to a portal account whose profile has not been filled out.
alter table public.portal_agent_designations
  drop constraint portal_agent_designations_user_id_fkey,
  add constraint portal_agent_designations_user_id_fkey
    foreign key (user_id) references auth.users(id) on delete cascade;

create function public.admin_save_portal_profile(
  p_admin_id uuid,
  p_user_id uuid,
  p_domain text,
  p_profile_updates jsonb,
  p_designation text,
  p_cascade_designation boolean
) returns jsonb
language plpgsql security invoker set search_path = '' as $$
declare
  current_profile jsonb;
  changes jsonb;
  profile_columns text;
  profile_assignments text;
  previous_designation text;
  affected_users uuid[] := array[p_user_id];
  downline_updated integer := 0;
begin
  if not exists (
    select 1 from auth.users where id = p_admin_id and deleted_at is null
      and raw_app_meta_data->>'role' = 'admin'
  ) then
    raise exception 'Full admin access required' using errcode = '42501';
  end if;

  if jsonb_typeof(p_profile_updates) is distinct from 'object' or
    p_profile_updates - array[
      'first_name', 'last_name', 'shirt_size', 'polo_shirt_size', 'hoodie_size',
      'waist_size', 'shoe_size', 'address_line1', 'address_city', 'address_state',
      'address_zip', 'county', 'npn', 'eo_policy_number', 'state_licenses', 'state_license_numbers'
    ] <> '{}'::jsonb then
    raise exception 'Invalid profile fields' using errcode = '22023';
  end if;

  if p_designation is not null then
    if p_designation not in ('loa', 'ibo') or p_cascade_designation is null then
      raise exception 'Invalid designation or update scope' using errcode = '22023';
    end if;
    if not exists (
      select 1 from auth.users where id = p_user_id and deleted_at is null
        and split_part(lower(email), '@', 2) = lower(p_domain)
    ) then
      raise exception 'Portal user not found' using errcode = '22023';
    end if;

    -- Serialize overlapping cascades, individual edits, and initial enrollment writes.
    lock table public.portal_agent_designations in share row exclusive mode;
    select designation into previous_designation
    from public.portal_agent_designations where user_id = p_user_id;
    previous_designation := coalesce(previous_designation, 'loa');
  end if;

  changes := '{}'::jsonb;
  if p_profile_updates <> '{}'::jsonb then
    select to_jsonb(profile) into current_profile from public.portal_profiles profile
      where user_id = p_user_id for update;
    if current_profile is null and (
      nullif(btrim(p_profile_updates->>'first_name'), '') is null or
      nullif(btrim(p_profile_updates->>'last_name'), '') is null
    ) then
      raise exception 'First and last name are required to create a portal profile' using errcode = '22023';
    end if;

    select coalesce(jsonb_object_agg(key, jsonb_build_object('from', current_profile->key, 'to', value)), '{}'::jsonb)
    into changes from jsonb_each(p_profile_updates)
    where coalesce(current_profile->key, 'null'::jsonb) is distinct from value;

    if changes <> '{}'::jsonb then
      -- Build the typed upsert from validated column names and pass all values as parameters.
      select string_agg(format('%I', key), ', ' order by key),
        string_agg(format('%1$I = excluded.%1$I', key), ', ' order by key)
      into profile_columns, profile_assignments
      from jsonb_object_keys(p_profile_updates) as fields(key);
      execute format(
        'insert into public.portal_profiles (user_id, %1$s)
         select $1, %1$s from jsonb_populate_record(null::public.portal_profiles, $2)
         on conflict (user_id) do update set %2$s',
        profile_columns, profile_assignments
      ) using p_user_id, p_profile_updates;
    end if;
  end if;

  if p_designation is not null and previous_designation <> p_designation then
    changes := changes || jsonb_build_object(
      'agent_designation', jsonb_build_object('from', previous_designation, 'to', p_designation)
    );

    if p_cascade_designation then
      -- Match the hierarchy's enrollment precedence: pinned record, account ID, then email.
      -- Follow actual referrer edges. UNION visits each account once, including in legacy cycles.
      with recursive enrollments as materialized (
        select id, supabase_user_id, lower(btrim(workspace_email)) as email, referrer_user_id, created_at
        from public.onboarding_records where status <> 'failed'
      ), by_user as (
        select distinct on (supabase_user_id) supabase_user_id, id
        from enrollments where supabase_user_id is not null
        order by supabase_user_id, created_at desc, id desc
      ), by_email as (
        select distinct on (email) email, id from enrollments where email <> ''
        order by email, created_at desc, id desc
      ), referrers as materialized (
        select u.id as user_id, enrollment.referrer_user_id
        from auth.users u
        left join enrollments pinned on pinned.id::text = u.raw_app_meta_data->>'onboarding_id'
        left join by_user linked on linked.supabase_user_id = u.id::text
        left join by_email legacy on legacy.email = lower(btrim(u.email))
        join enrollments enrollment on enrollment.id = coalesce(pinned.id, linked.id, legacy.id)
        where u.deleted_at is null and split_part(lower(u.email), '@', 2) = lower(p_domain)
      ), descendants(user_id) as (
        select p_user_id
        union
        select child.user_id from descendants parent
        join referrers child on child.referrer_user_id = parent.user_id::text
      )
      select array_agg(user_id) into affected_users from descendants;
    end if;

    with prior as materialized (
      select affected.user_id, coalesce(d.designation, 'loa') as designation
      from unnest(affected_users) as affected(user_id)
      left join public.portal_agent_designations d on d.user_id = affected.user_id
      where coalesce(d.designation, 'loa') <> p_designation
    ), saved as (
      insert into public.portal_agent_designations (user_id, designation)
      select user_id, p_designation from prior
      on conflict (user_id) do update set designation = excluded.designation
      returning user_id
    )
    insert into public.admin_audit_log (admin_user_id, target_user_id, action, changes)
    select p_admin_id, saved.user_id, 'profile_updated', jsonb_build_object(
      'agent_designation', jsonb_build_object('from', prior.designation, 'to', p_designation),
      'source_upline_user_id', p_user_id
    )
    from saved join prior using (user_id)
    where saved.user_id <> p_user_id;
    get diagnostics downline_updated = row_count;
  end if;

  if changes <> '{}'::jsonb then
    insert into public.admin_audit_log (admin_user_id, target_user_id, action, changes)
    values (p_admin_id, p_user_id, 'profile_updated', changes);
  end if;

  return jsonb_build_object('updated', changes <> '{}'::jsonb, 'downlineUpdated', downline_updated);
end;
$$;

revoke all on function public.admin_save_portal_profile(uuid, uuid, text, jsonb, text, boolean)
  from public, anon, authenticated;
grant execute on function public.admin_save_portal_profile(uuid, uuid, text, jsonb, text, boolean)
  to service_role;
