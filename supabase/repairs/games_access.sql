grant select on table public.games to anon, authenticated;
grant insert, update on table public.games to authenticated;
grant select on table public.user_achievements to authenticated;
grant select on table public.achievements to authenticated;

alter table public.games enable row level security;
alter table public.user_achievements enable row level security;
alter table public.achievements enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'games'
      and policyname = 'GameVerse can read public and owned games'
  ) then
    create policy "GameVerse can read public and owned games"
      on public.games for select to anon, authenticated
      using (published or owner_id = (select auth.uid()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'games'
      and policyname = 'GameVerse users create owned games'
  ) then
    create policy "GameVerse users create owned games"
      on public.games for insert to authenticated
      with check (owner_id = (select auth.uid()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'games'
      and policyname = 'GameVerse owners update games'
  ) then
    create policy "GameVerse owners update games"
      on public.games for update to authenticated
      using (owner_id = (select auth.uid()))
      with check (owner_id = (select auth.uid()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'user_achievements'
      and policyname = 'GameVerse users read own achievements'
  ) then
    create policy "GameVerse users read own achievements"
      on public.user_achievements for select to authenticated
      using (user_id = (select auth.uid()));
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public'
      and tablename = 'achievements'
      and policyname = 'GameVerse users read own earned achievement details'
  ) then
    create policy "GameVerse users read own earned achievement details"
      on public.achievements for select to authenticated
      using (
        exists (
          select 1 from public.user_achievements
          where user_achievements.achievement_id = achievements.id
            and user_achievements.user_id = (select auth.uid())
        )
      );
  end if;
end
$$;
