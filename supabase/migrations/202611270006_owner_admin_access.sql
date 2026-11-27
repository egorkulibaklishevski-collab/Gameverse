begin;

do $$
begin
  if to_regclass('public.profiles') is null
     or to_regclass('public.games') is null
     or to_regclass('public.owner_roles') is null
     or to_regprocedure('public.current_user_role()') is null
     or to_regtype('public.user_role') is null then
    raise exception 'Apply and verify the profile schema and platform economy migrations before this migration';
  end if;
end
$$;

create or replace function public.assign_platform_owner(target_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'This procedure is restricted to the trusted service role' using errcode = '42501';
  end if;
  if target_user_id is null then
    raise exception 'A verified Supabase Auth user ID is required' using errcode = '22023';
  end if;
  if not exists (
    select 1
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.id = target_user_id
  ) then
    raise exception 'The Auth user and profile must both exist' using errcode = '22023';
  end if;

  insert into public.owner_roles (user_id)
  values (target_user_id)
  on conflict (user_id) do nothing;

  update public.profiles
  set role = 'OWNER'
  where id = target_user_id;
end;
$$;

revoke all on function public.assign_platform_owner(uuid) from public, anon, authenticated;
grant execute on function public.assign_platform_owner(uuid) to service_role;

grant select, update, delete on public.games to authenticated;

drop policy if exists "GameVerse managers read all games" on public.games;
create policy "GameVerse managers read all games"
  on public.games for select to authenticated
  using ((select public.current_user_role()) in ('OWNER', 'ADMIN'));

drop policy if exists "GameVerse managers update all games" on public.games;
create policy "GameVerse managers update all games"
  on public.games for update to authenticated
  using ((select public.current_user_role()) in ('OWNER', 'ADMIN'))
  with check ((select public.current_user_role()) in ('OWNER', 'ADMIN'));

drop policy if exists "GameVerse managers delete all games" on public.games;
create policy "GameVerse managers delete all games"
  on public.games for delete to authenticated
  using ((select public.current_user_role()) in ('OWNER', 'ADMIN'));

notify pgrst, 'reload schema';
commit;
