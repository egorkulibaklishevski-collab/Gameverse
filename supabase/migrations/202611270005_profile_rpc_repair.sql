begin;

do $$
begin
  if to_regclass('public.profiles') is null then
    raise exception 'public.profiles is missing; inspect the project schema before applying this migration';
  end if;
  if to_regclass('public.daily_rewards') is null
     or to_regclass('public.daily_reward_state') is null
     or to_regclass('public.daily_reward_claims') is null
     or to_regclass('public.user_playtime') is null
     or to_regclass('public.user_inventory') is null
     or to_regclass('public.playtime_transactions') is null
     or to_regclass('public.owner_roles') is null
     or to_regclass('public.platform_bootstrap') is null then
    raise exception 'Economy tables are missing; apply and verify the platform economy migration first';
  end if;
  if to_regtype('public.user_role') is null then
    raise exception 'public.user_role is missing; apply the initial GameWorld schema first';
  end if;
end
$$;

alter table public.profiles
  add column if not exists display_name text;

update public.profiles p
set display_name = source.display_name
from (
  select
    u.id,
    coalesce(
      case
        when char_length(trim(coalesce(u.raw_user_meta_data ->> 'display_name', ''))) between 2 and 40
          then trim(u.raw_user_meta_data ->> 'display_name')
      end,
      case
        when char_length(trim(split_part(coalesce(u.email, ''), '@', 1))) between 2 and 40
          then trim(split_part(u.email, '@', 1))
      end
    ) as display_name
  from auth.users u
) source
where p.id = source.id
  and nullif(trim(p.display_name), '') is null
  and source.display_name is not null;

create or replace function public.claim_daily_reward()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  today_utc date := (now() at time zone 'utc')::date;
  previous_state public.daily_reward_state%rowtype;
  next_streak integer;
  selected_reward public.daily_rewards%rowtype;
  next_balance bigint;
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;

  insert into public.user_playtime (user_id) values (uid) on conflict do nothing;
  insert into public.daily_reward_state (user_id) values (uid) on conflict do nothing;
  select * into previous_state
    from public.daily_reward_state
    where user_id = uid
    for update;

  if previous_state.last_claim_date = today_utc then
    return jsonb_build_object(
      'claimed', false,
      'streak_days', previous_state.streak_days,
      'claim_date', today_utc
    );
  end if;

  next_streak := case
    when previous_state.last_claim_date = today_utc - 1 then previous_state.streak_days + 1
    else 1
  end;

  select * into selected_reward
  from public.daily_rewards r
  where r.active
    and (r.streak_days = next_streak
      or (r.streak_days is null and r.day_number = ((next_streak - 1) % 7) + 1))
  order by (r.streak_days is not null) desc
  limit 1;

  if selected_reward.reward_code is null then
    raise exception 'No reward configured for this claim' using errcode = 'P0002';
  end if;

  insert into public.daily_reward_claims
    (user_id, claim_date, reward_code, streak_days, item_id, playtime_amount)
  values
    (uid, today_utc, selected_reward.reward_code, next_streak, selected_reward.item_id, selected_reward.playtime_amount);

  update public.daily_reward_state
  set streak_days = next_streak, last_claim_date = today_utc
  where user_id = uid;

  if selected_reward.playtime_amount > 0 then
    update public.user_playtime
    set balance = balance + selected_reward.playtime_amount, updated_at = now()
    where user_id = uid
    returning balance into next_balance;

    insert into public.playtime_transactions
      (user_id, amount, balance_after, reason, idempotency_key)
    values
      (uid, selected_reward.playtime_amount, next_balance, 'daily_reward', 'daily:' || today_utc::text);
  end if;

  if selected_reward.item_id is not null then
    insert into public.user_inventory
      (user_id, item_id, acquired_from, acquisition_key)
    values
      (uid, selected_reward.item_id, 'daily_reward', 'daily:' || today_utc::text)
    on conflict (user_id, item_id) do nothing;
  end if;

  return jsonb_build_object(
    'claimed', true,
    'streak_days', next_streak,
    'claim_date', today_utc,
    'reward_code', selected_reward.reward_code,
    'title', selected_reward.title,
    'playtime_amount', selected_reward.playtime_amount,
    'item_id', selected_reward.item_id
  );
end;
$$;

create or replace function public.set_profile_role(
  target_user_id uuid,
  next_role public.user_role
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.owner_roles where user_id = (select auth.uid())
  ) then
    raise exception 'Only a registered OWNER may manage roles' using errcode = '42501';
  end if;
  if next_role = 'OWNER' then
    raise exception 'OWNER roles are assigned only through the trusted UUID bootstrap procedure'
      using errcode = '42501';
  end if;
  if exists (
    select 1 from public.owner_roles where user_id = target_user_id
  ) then
    raise exception 'An OWNER account cannot be demoted here' using errcode = '42501';
  end if;
  update public.profiles set role = next_role where id = target_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
end;
$$;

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
  perform 1
  from public.platform_bootstrap
  where singleton = true and completed_at is null
  for update;
  if not found or exists (select 1 from public.owner_roles) then
    raise exception 'Initial OWNER bootstrap has already been completed' using errcode = '42501';
  end if;
  if (
    select count(*)
    from auth.users u
    join public.profiles p on p.id = u.id
    where u.id in (owner_one, owner_two)
  ) <> 2 then
    raise exception 'Both OWNER IDs must belong to registered accounts with profiles' using errcode = '22023';
  end if;

  insert into public.owner_roles (user_id) values (owner_one), (owner_two);
  update public.profiles set role = 'OWNER' where id in (owner_one, owner_two);
  update public.platform_bootstrap set completed_at = now() where singleton = true;
end;
$$;

revoke all on function public.claim_daily_reward() from public, anon;
grant execute on function public.claim_daily_reward() to authenticated;
revoke all on function public.set_profile_role(uuid, public.user_role) from public, anon;
grant execute on function public.set_profile_role(uuid, public.user_role) to authenticated;
revoke all on function public.bootstrap_initial_owners(uuid, uuid) from public, anon, authenticated;
grant execute on function public.bootstrap_initial_owners(uuid, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
