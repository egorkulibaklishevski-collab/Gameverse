begin;

alter table public.profiles
  add column if not exists display_name text,
  add column if not exists username text,
  add column if not exists username_changed_at timestamptz,
  add column if not exists character_name text,
  add column if not exists language_preference text not null default 'auto',
  add column if not exists theme text not null default 'retro',
  add column if not exists background_settings jsonb not null default '{}'::jsonb,
  add column if not exists last_seen_at timestamptz;

update public.profiles p
set display_name = coalesce(
  case
    when char_length(trim(coalesce(u.raw_user_meta_data ->> 'display_name', ''))) between 2 and 40
      then trim(u.raw_user_meta_data ->> 'display_name')
  end,
  case
    when char_length(trim(split_part(coalesce(u.email, ''), '@', 1))) between 2 and 40
      then trim(split_part(u.email, '@', 1))
  end
)
from auth.users u
where u.id = p.id
  and nullif(trim(p.display_name), '') is null
  and (
    char_length(trim(coalesce(u.raw_user_meta_data ->> 'display_name', ''))) between 2 and 40
    or char_length(trim(split_part(coalesce(u.email, ''), '@', 1))) between 2 and 40
  );

update public.profiles
set language_preference = 'auto'
where language_preference is null;

update public.profiles
set theme = 'retro'
where theme is null;

update public.profiles
set background_settings = '{}'::jsonb
where background_settings is null;

alter table public.profiles
  alter column language_preference set default 'auto',
  alter column language_preference set not null,
  alter column theme set default 'retro',
  alter column theme set not null,
  alter column background_settings set default '{}'::jsonb,
  alter column background_settings set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_language_preference_check'
  ) then
    alter table public.profiles
      add constraint profiles_language_preference_check
      check (language_preference in ('auto', 'ru', 'uk', 'en', 'pl', 'de', 'fr', 'es', 'pt', 'tr', 'ja', 'ko', 'zh'));
  end if;
end
$$;

with candidates as (
  select
    p.id,
    left(coalesce(
      nullif(regexp_replace(lower(coalesce(nullif(trim(p.username), ''), p.display_name)), '[^a-z0-9_-]', '', 'g'), ''),
      'player'
    ), 24) as base_name
  from public.profiles p
), ranked as (
  select id, base_name,
    row_number() over (partition by base_name order by id) as duplicate_number
  from candidates
)
update public.profiles p
set username = case
  when ranked.duplicate_number = 1 and char_length(ranked.base_name) >= 3 then ranked.base_name
  else left(ranked.base_name, 11) || '_' || left(replace(p.id::text, '-', ''), 12)
end
from ranked
where ranked.id = p.id and (p.username is null or p.username !~ '^[a-z0-9_-]{3,24}$'
  or exists (
    select 1 from public.profiles other
    where other.id <> p.id and lower(other.username) = lower(p.username)
  ));

update public.profiles
set username = 'player_' || left(replace(id::text, '-', ''), 16)
where username is null;

alter table public.profiles
  alter column username set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_username_format_check'
  ) then
    alter table public.profiles
      add constraint profiles_username_format_check
      check (username ~ '^[a-z0-9_-]{3,24}$');
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_character_name_length_check'
  ) then
    alter table public.profiles
      add constraint profiles_character_name_length_check
      check (character_name is null or char_length(character_name) between 1 and 40);
  end if;
end
$$;

create unique index if not exists profiles_username_unique_idx on public.profiles (username);

create or replace function public.set_default_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.username is null then
    new.username := 'player_' || left(replace(new.id::text, '-', ''), 16);
  end if;
  if new.language_preference is null then new.language_preference := 'auto'; end if;
  if new.theme is null then new.theme := 'retro'; end if;
  if new.background_settings is null then new.background_settings := '{}'::jsonb; end if;
  return new;
end;
$$;

drop trigger if exists set_default_profile_fields on public.profiles;
create trigger set_default_profile_fields
before insert on public.profiles
for each row execute function public.set_default_profile_fields();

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
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if char_length(next_display_name) not between 2 and 40 then
    raise exception 'Display name must be 2 to 40 characters' using errcode = '22023';
  end if;
  if next_username !~ '^[a-z0-9_-]{3,24}$' then
    raise exception 'Username must be 3 to 24 characters (letters, numbers, _ or -)' using errcode = '22023';
  end if;
  if next_character_name is not null and char_length(next_character_name) > 40 then
    raise exception 'Character name must be at most 40 characters' using errcode = '22023';
  end if;

  select p.username, p.username_changed_at
    into current_username, last_username_change
    from public.profiles p where p.id = uid for update;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;

  if next_username <> current_username then
    if last_username_change is not null and last_username_change > now() - interval '14 days' then
      raise exception 'Username can only be changed once every 14 days. Next change available at %',
        (last_username_change + interval '14 days') using errcode = '22023';
    end if;
    if next_username in ('admin','administrator','owner','moderator','support','gameverse','roblox269u','andrew174-alt') then
      raise exception 'This username is reserved' using errcode = '22023';
    end if;
    if exists (select 1 from public.profiles p where p.username = next_username and p.id <> uid) then
      raise exception 'Username is already taken' using errcode = '23505';
    end if;
  end if;

  update public.profiles
    set display_name = next_display_name,
        username = next_username,
        username_changed_at = case when next_username <> current_username then now() else username_changed_at end,
        character_name = next_character_name
    where id = uid;
end;
$$;

revoke all on function public.save_profile_details(text, text, text) from public, anon;
grant execute on function public.save_profile_details(text, text, text) to authenticated;
revoke update on public.profiles from authenticated;
grant update (language_preference) on public.profiles to authenticated;

create or replace function public.bootstrap_initial_owners(owner_one uuid, owner_two uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'This procedure is restricted to the trusted service role' using errcode = '42501';
  end if;
  if owner_one is null or owner_two is null or owner_one = owner_two then
    raise exception 'Two distinct verified Supabase Auth user IDs are required' using errcode = '22023';
  end if;
  perform 1 from public.platform_bootstrap where singleton = true and completed_at is null for update;
  if not found or exists (select 1 from public.owner_roles) then
    raise exception 'Initial OWNER bootstrap has already been completed' using errcode = '42501';
  end if;
  if (select count(*) from auth.users u join public.profiles p on p.id = u.id where u.id in (owner_one, owner_two)) <> 2 then
    raise exception 'Both OWNER IDs must belong to registered accounts with profiles' using errcode = '22023';
  end if;
  insert into public.owner_roles (user_id) values (owner_one), (owner_two);
  update public.profiles set role = 'OWNER' where id in (owner_one, owner_two);
  update public.platform_bootstrap set completed_at = now() where singleton = true;
end;
$$;

alter table public.daily_rewards drop constraint if exists daily_rewards_streak_days_check;
alter table public.daily_rewards
  add constraint daily_rewards_streak_days_check check (streak_days in (30,60,90,180,365));

insert into public.ugc_items (id, name, description, category, rarity, price_playtime, moderation_status, published_at)
values ('00000000-0000-4000-8000-000000000109','180 Day Voyager','Награда за 180 дней ежедневной активности.','Bundles','Legendary',0,'approved',now())
on conflict (id) do nothing;

insert into public.daily_rewards (reward_code, day_number, streak_days, title, description, playtime_amount, item_id)
values ('streak-180', null, 180, '180 Day Voyager', 'Награда за 180 дней ежедневной активности.', 0, '00000000-0000-4000-8000-000000000109')
on conflict (reward_code) do update set
  streak_days = excluded.streak_days,
  title = excluded.title,
  description = excluded.description,
  playtime_amount = excluded.playtime_amount,
  item_id = excluded.item_id;

create or replace function public.record_playtime_activity(target_user_id uuid, target_game_id uuid, target_session_id uuid, active_now boolean)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  now_at timestamptz := clock_timestamp();
  session_row public.game_playtime_sessions%rowtype;
  elapsed integer;
  eligible integer;
  credited_seconds integer;
  earned_minutes integer;
  next_awarded_minutes bigint;
  next_balance bigint;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Activity awards are server-only' using errcode = '42501';
  end if;
  if target_user_id is null or target_session_id is null then raise exception 'Session identity required' using errcode = '22023'; end if;
  if exists (
    select 1 from public.platform_suspensions s
    where s.user_id = target_user_id and (s.suspended_until is null or s.suspended_until > now_at)
  ) then
    raise exception 'Suspended users cannot earn PlayTime' using errcode = '42501';
  end if;
  if not exists (select 1 from public.games g where g.id = target_game_id and g.published) then
    raise exception 'Only published games earn PlayTime' using errcode = '42501';
  end if;
  insert into public.user_playtime (user_id) values (target_user_id) on conflict do nothing;
  insert into public.game_playtime_sessions (user_id, game_id, session_id, last_heartbeat_at)
    values (target_user_id, target_game_id, target_session_id, now_at) on conflict (session_id) do nothing;
  select * into session_row from public.game_playtime_sessions s where s.session_id = target_session_id for update;
  if session_row.user_id <> target_user_id or session_row.game_id <> target_game_id then
    raise exception 'Session does not belong to this player or game' using errcode = '42501';
  end if;
  elapsed := greatest(0, floor(extract(epoch from (now_at - session_row.last_heartbeat_at)))::integer);
  credited_seconds := case when elapsed <= 120 and active_now then elapsed else 0 end;
  eligible := case when credited_seconds > 0 then session_row.eligible_seconds + credited_seconds else 0 end;
  earned_minutes := eligible / 60;
  update public.game_playtime_sessions
    set eligible_seconds = eligible % 60, last_heartbeat_at = now_at
    where session_id = target_session_id;
  update public.profiles set last_seen_at = now_at where id = target_user_id;
  update public.user_playtime
    set total_seconds = total_seconds + credited_seconds, updated_at = now_at
    where user_id = target_user_id;
  if earned_minutes > 0 then
    update public.game_playtime_sessions
      set awarded_minutes = awarded_minutes + earned_minutes
      where session_id = target_session_id returning awarded_minutes into next_awarded_minutes;
    update public.user_playtime
      set balance = balance + earned_minutes, updated_at = now_at
      where user_id = target_user_id returning balance into next_balance;
    insert into public.playtime_transactions (user_id, amount, balance_after, reason, idempotency_key, game_id)
      values (target_user_id, earned_minutes, next_balance, 'activity',
        target_session_id::text || ':' || next_awarded_minutes::text, target_game_id);
  end if;
  return jsonb_build_object(
    'earned', earned_minutes,
    'balance', (select p.balance from public.user_playtime p where p.user_id = target_user_id),
    'total_seconds', (select p.total_seconds from public.user_playtime p where p.user_id = target_user_id)
  );
end;
$$;

do $$
begin
  if to_regprocedure('public.claim_daily_reward()') is null then
    raise exception 'Apply migration 202611270002_platform_economy.sql before this repair: claim_daily_reward() is missing';
  end if;
end
$$;
revoke all on function public.claim_daily_reward() from public, anon;
grant execute on function public.claim_daily_reward() to authenticated;

notify pgrst, 'reload schema';
commit;
