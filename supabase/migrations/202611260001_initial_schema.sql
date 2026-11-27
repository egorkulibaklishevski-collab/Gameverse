create extension if not exists pgcrypto;

create type public.user_role as enum ('OWNER', 'ADMIN', 'USER');

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default 'Player' check (char_length(display_name) between 2 and 40),
  role public.user_role not null default 'USER',
  created_at timestamptz not null default now()
);

create table public.games (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  scene_data jsonb not null default '{"objects":[]}'::jsonb,
  image_url text,
  published boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.achievements (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  title text not null check (char_length(title) between 2 and 80),
  description text not null default '' check (char_length(description) <= 300),
  icon_url text,
  created_at timestamptz not null default now()
);

create table public.user_achievements (
  user_id uuid not null references public.profiles (id) on delete cascade,
  achievement_id uuid not null references public.achievements (id) on delete cascade,
  awarded_at timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

create index games_published_created_at_idx on public.games (published, created_at desc);
create index games_owner_id_idx on public.games (owner_id);
create index achievements_game_id_idx on public.achievements (game_id);
create index user_achievements_user_id_idx on public.user_achievements (user_id);

create function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(
      nullif(left(trim(new.raw_user_meta_data ->> 'display_name'), 40), ''),
      'Player'
    )
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select role from public.profiles where id = (select auth.uid())
$$;

create function public.set_profile_role(target_user_id uuid, next_role public.user_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if public.current_user_role() is distinct from 'OWNER' then
    raise exception 'Only an OWNER can change user roles' using errcode = '42501';
  end if;

  update public.profiles set role = next_role where id = target_user_id;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;
end;
$$;

alter table public.profiles enable row level security;
alter table public.games enable row level security;
alter table public.achievements enable row level security;
alter table public.user_achievements enable row level security;

create policy "Profiles are visible to signed-in users"
  on public.profiles for select to authenticated using (true);
create policy "Users update their own display name"
  on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create policy "Published games are visible to everyone"
  on public.games for select to anon, authenticated using (published or owner_id = (select auth.uid()));
create policy "Authenticated users create their own games"
  on public.games for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "Owners update their own games"
  on public.games for update to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));
create policy "Owners or admins delete games"
  on public.games for delete to authenticated
  using (owner_id = (select auth.uid()) or (select public.current_user_role()) in ('OWNER', 'ADMIN'));

create policy "Achievements for visible games can be read"
  on public.achievements for select to anon, authenticated
  using (
    exists (
      select 1 from public.games
      where games.id = achievements.game_id and (games.published or games.owner_id = (select auth.uid()))
    )
  );
create policy "Game owners manage achievements"
  on public.achievements for all to authenticated
  using (
    exists (select 1 from public.games where games.id = achievements.game_id and games.owner_id = (select auth.uid()))
  )
  with check (
    exists (select 1 from public.games where games.id = achievements.game_id and games.owner_id = (select auth.uid()))
  );

create policy "Users read their earned achievements"
  on public.user_achievements for select to authenticated
  using (user_id = (select auth.uid()));

grant execute on function public.current_user_role() to authenticated;
revoke all on function public.set_profile_role(uuid, public.user_role) from public, anon;
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;
grant execute on function public.set_profile_role(uuid, public.user_role) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('game-covers', 'game-covers', true, 5242880, array['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
on conflict (id) do nothing;

create policy "Public can view game covers"
  on storage.objects for select to anon, authenticated
  using (bucket_id = 'game-covers');
create policy "Users upload game covers to their own folder"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'game-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "Users update their own game covers"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'game-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'game-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "Users delete their own game covers"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'game-covers'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
