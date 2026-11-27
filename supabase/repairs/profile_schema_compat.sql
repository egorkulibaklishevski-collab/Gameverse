begin;

lock table public.profiles in share row exclusive mode;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles does not exist';
  end if;
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'id' and data_type = 'uuid'
  ) or not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles'
      and column_name = 'username' and data_type = 'text'
  ) then
    raise exception 'Expected public.profiles(id uuid, username text); inspect the live schema before applying';
  end if;
  if exists (
    select lower(username)
    from public.profiles
    group by lower(username)
    having count(*) > 1
  ) then
    raise exception 'Duplicate usernames ignoring case exist; resolve them before adding the unique index';
  end if;
  if to_regtype('public.user_role') is null then
    execute 'create type public.user_role as enum (''OWNER'', ''ADMIN'', ''USER'')';
  end if;
end
$$;

alter table public.profiles
  add column if not exists display_name text,
  add column if not exists username_changed_at timestamptz,
  add column if not exists character_name text,
  add column if not exists role public.user_role not null default 'USER',
  add column if not exists language_preference text not null default 'auto',
  add column if not exists theme text not null default 'retro',
  add column if not exists background_settings jsonb not null default '{}'::jsonb;

update public.profiles
set display_name = username
where display_name is null or char_length(trim(display_name)) = 0;

alter table public.profiles
  drop constraint if exists profiles_username_check,
  drop constraint if exists profiles_character_name_length_check,
  drop constraint if exists profiles_language_preference_check,
  add constraint profiles_username_check
    check (username ~ '^[A-Za-z0-9_-]{3,24}$'),
  add constraint profiles_character_name_length_check
    check (character_name is null or char_length(character_name) between 1 and 40),
  add constraint profiles_language_preference_check
    check (language_preference in ('auto', 'ru', 'uk', 'en', 'pl', 'de', 'fr', 'es', 'pt', 'tr', 'ja', 'ko', 'zh'));

create unique index if not exists profiles_username_lower_unique_idx
  on public.profiles (lower(username));

create or replace function public.set_profile_display_name_from_username()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if nullif(trim(new.display_name), '') is null then
    new.display_name := new.username;
  end if;
  return new;
end;
$$;

drop trigger if exists set_profile_display_name_from_username on public.profiles;
create trigger set_profile_display_name_from_username
before insert on public.profiles
for each row execute function public.set_profile_display_name_from_username();

create or replace function public.save_profile_details(
  p_display_name text,
  p_username text,
  p_character_name text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  next_display_name text := trim(coalesce(p_display_name, ''));
  next_username text := lower(regexp_replace(trim(coalesce(p_username, '')), '^@', ''));
  next_character_name text := nullif(trim(coalesce(p_character_name, '')), '');
  current_username text;
  last_username_change timestamptz;
begin
  if uid is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if exists (
    select 1 from public.profiles p where p.id = uid and p.is_banned
  ) then
    raise exception 'Banned users cannot edit their profile' using errcode = '42501';
  end if;
  if char_length(next_display_name) not between 2 and 40 then
    raise exception 'Display name must be 2 to 40 characters' using errcode = '22023';
  end if;
  if next_username !~ '^[a-z0-9_-]{3,24}$' then
    raise exception 'Username must be 3 to 24 characters (letters, numbers, underscore or hyphen)' using errcode = '22023';
  end if;
  if next_character_name is not null and char_length(next_character_name) > 40 then
    raise exception 'Character name must be at most 40 characters' using errcode = '22023';
  end if;

  select p.username, p.username_changed_at
    into current_username, last_username_change
    from public.profiles p
    where p.id = uid
    for update;
  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  if next_username <> lower(current_username) then
    if last_username_change is not null and last_username_change > now() - interval '14 days' then
      raise exception 'Username can only be changed once every 14 days. Next change available at %',
        (last_username_change + interval '14 days') using errcode = '22023';
    end if;
  end if;

  update public.profiles
  set display_name = next_display_name,
      username = next_username,
      username_changed_at = case
        when next_username <> lower(current_username) then now()
        else username_changed_at
      end,
      character_name = next_character_name,
      updated_at = now()
  where id = uid;
end;
$$;

revoke all on function public.save_profile_details(text, text, text) from public, anon;
grant execute on function public.save_profile_details(text, text, text) to authenticated;

grant select on public.profiles to authenticated;
revoke update on public.profiles from public, anon, authenticated;
revoke update (
  id, username, avatar_url, bio, created_at, updated_at, total_play_seconds,
  last_seen_at, is_banned, display_name, username_changed_at, character_name,
  role, language_preference, theme, background_settings
) on public.profiles from public, anon, authenticated;
grant update (avatar_url, bio, language_preference, theme, background_settings)
  on public.profiles to authenticated;

notify pgrst, 'reload schema';
commit;
