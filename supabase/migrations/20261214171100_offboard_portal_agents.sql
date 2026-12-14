begin;

set local lock_timeout = '3s';

create function hub_auth_private.offboard_portal_agent(p_user_id uuid)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  actor_id uuid := auth.uid();
  target auth.users%rowtype;
  offboarded_at timestamptz;
begin
  if not exists (
    select 1
    from auth.users as actor
    join auth.sessions as session on session.user_id = actor.id
    where actor.id = actor_id
      and session.id = (auth.jwt()->>'session_id')::uuid
      and actor.raw_app_meta_data->>'role' = 'admin'
      and actor.raw_app_meta_data->>'offboarded_at' is null
      and actor.email_confirmed_at is not null
      and actor.email ~* '^[^[:space:]@]+@thepncl[.]com$'
      and actor.deleted_at is null
      and (actor.banned_until is null or actor.banned_until <= now())
  ) then
    raise exception 'Full admin access is required.' using errcode = '42501';
  end if;

  if p_user_id = actor_id then
    raise exception 'You cannot offboard your own account.' using errcode = '22023';
  end if;

  select * into target from auth.users where id = p_user_id for update;
  if not found or target.deleted_at is not null
    or target.email is null or target.email !~* '^[^[:space:]@]+@thepncl[.]com$' then
    raise exception 'PNCL portal account not found.' using errcode = '22023';
  end if;

  if target.raw_app_meta_data->>'role' in ('admin', 'genesis_admin', 'admin_assist') then
    raise exception 'Remove elevated access before offboarding this user.' using errcode = '22023';
  end if;

  offboarded_at := (target.raw_app_meta_data->>'offboarded_at')::timestamptz;
  if offboarded_at is not null then
    return offboarded_at;
  end if;

  offboarded_at := clock_timestamp();
  update auth.users
  set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || jsonb_build_object(
        'offboarded_at', offboarded_at,
        'offboarded_by', actor_id
      ),
      banned_until = greatest(banned_until, offboarded_at + interval '100 years'),
      updated_at = offboarded_at
  where id = target.id;

  -- The session foreign key also removes its refresh tokens.
  delete from auth.sessions where user_id = target.id;
  return offboarded_at;
end;
$$;

revoke all on function hub_auth_private.offboard_portal_agent(uuid) from public, anon, authenticated, service_role;
grant execute on function hub_auth_private.offboard_portal_agent(uuid) to authenticated;

create function public.offboard_portal_agent(p_user_id uuid)
returns timestamptz
language sql
security invoker
set search_path = ''
as $$
  select hub_auth_private.offboard_portal_agent(p_user_id);
$$;

revoke all on function public.offboard_portal_agent(uuid) from public, anon, authenticated, service_role;
grant execute on function public.offboard_portal_agent(uuid) to authenticated;

-- Data and Storage requests can still carry an unexpired JWT after revocation.
-- Read the live account status once per query before applying ownership policies.
create function hub_auth_private.portal_account_is_active()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select not exists (
    select 1 from auth.users
    where id = (select auth.uid()) and raw_app_meta_data->>'offboarded_at' is not null
  );
$$;

revoke all on function hub_auth_private.portal_account_is_active() from public, anon, authenticated, service_role;
grant execute on function hub_auth_private.portal_account_is_active() to authenticated;

do $$
declare
  protected_table record;
begin
  for protected_table in
    select namespace.nspname, relation.relname
    from pg_class as relation
    join pg_namespace as namespace on namespace.oid = relation.relnamespace
    where relation.relkind in ('r', 'p') and relation.relrowsecurity
      and (namespace.nspname = 'public'
        or (namespace.nspname = 'storage' and relation.relname = 'objects'))
  loop
    execute format(
      'create policy "Active PNCL portal account" on %I.%I as restrictive for all to authenticated
         using ((select hub_auth_private.portal_account_is_active()))
         with check ((select hub_auth_private.portal_account_is_active()))',
      protected_table.nspname, protected_table.relname
    );
  end loop;
end;
$$;

commit;
