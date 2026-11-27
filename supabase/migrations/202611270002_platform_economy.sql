begin;

alter table public.games add column if not exists cover_url text;
alter table public.games add column if not exists visibility text not null default 'private'
  check (visibility in ('public','unlisted','private'));
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'games' and column_name = 'image_url'
  ) then
    execute 'update public.games set cover_url = image_url where cover_url is null and image_url is not null';
  end if;
end
$$;
update public.games set visibility = 'public' where published and visibility = 'private';

create table public.owner_roles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  assigned_at timestamptz not null default now()
);

create table public.platform_suspensions (
  user_id uuid primary key references auth.users (id) on delete cascade,
  reason text not null check (char_length(reason) between 2 and 500),
  suspended_until timestamptz,
  updated_by uuid not null references auth.users (id),
  updated_at timestamptz not null default now()
);

create table public.platform_bootstrap (
  singleton boolean primary key default true check (singleton),
  completed_at timestamptz
);
insert into public.platform_bootstrap (singleton) values (true) on conflict do nothing;

create table public.ugc_items (
  id uuid primary key default gen_random_uuid(),
  creator_id uuid references auth.users (id) on delete set null,
  name text not null check (char_length(name) between 2 and 80),
  description text not null default '' check (char_length(description) <= 500),
  category text not null check (category in ('Shirts','Pants','T-Shirts','Hair','Hats','Faces','Accessories','Animations','Emotes','Bundles','Skins','Effects','Models')),
  rarity text not null default 'Common' check (rarity in ('Common','Uncommon','Rare','Epic','Legendary')),
  price_playtime bigint not null default 0 check (price_playtime >= 0),
  preview_url text,
  asset_path text,
  moderation_status text not null default 'pending' check (moderation_status in ('pending','approved','rejected','removed')),
  published_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.user_playtime (
  user_id uuid primary key references auth.users (id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  total_seconds bigint not null default 0 check (total_seconds >= 0),
  updated_at timestamptz not null default now()
);

create table public.playtime_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  amount bigint not null check (amount <> 0),
  balance_after bigint not null check (balance_after >= 0),
  reason text not null check (reason in ('activity','purchase','daily_reward','admin_adjustment')),
  idempotency_key text not null,
  game_id uuid references public.games (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (user_id, idempotency_key)
);

create table public.game_playtime_sessions (
  user_id uuid not null references auth.users (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  session_id uuid not null,
  last_heartbeat_at timestamptz not null default now(),
  eligible_seconds integer not null default 0 check (eligible_seconds between 0 and 59),
  awarded_minutes bigint not null default 0,
  started_at timestamptz not null default now(),
  primary key (session_id)
);

create table public.user_inventory (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.ugc_items (id) on delete restrict,
  acquired_from text not null check (acquired_from in ('purchase','daily_reward','admin','migration')),
  acquisition_key text not null,
  acquired_at timestamptz not null default now(),
  unique (user_id, acquisition_key),
  unique (user_id, item_id)
);

create table public.ugc_purchases (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  item_id uuid not null references public.ugc_items (id) on delete restrict,
  request_id uuid not null,
  price_playtime bigint not null check (price_playtime >= 0),
  created_at timestamptz not null default now(),
  unique (user_id, request_id),
  unique (user_id, item_id)
);

create table public.daily_rewards (
  reward_code text primary key,
  day_number smallint unique check (day_number between 1 and 7),
  streak_days integer unique check (streak_days in (30,60,90,365)),
  title text not null,
  description text not null default '',
  playtime_amount bigint not null default 0 check (playtime_amount >= 0),
  item_id uuid references public.ugc_items (id) on delete restrict,
  active boolean not null default true,
  check ((day_number is null) <> (streak_days is null))
);

create table public.daily_reward_state (
  user_id uuid primary key references auth.users (id) on delete cascade,
  streak_days integer not null default 0 check (streak_days >= 0),
  last_claim_date date
);

create table public.daily_reward_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  claim_date date not null,
  reward_code text not null references public.daily_rewards (reward_code),
  streak_days integer not null,
  item_id uuid references public.ugc_items (id) on delete restrict,
  playtime_amount bigint not null default 0,
  claimed_at timestamptz not null default now(),
  unique (user_id, claim_date)
);

create table public.avatar_equipment (
  user_id uuid not null references auth.users (id) on delete cascade,
  slot text not null check (slot in ('shirt','pants','tshirt','hair','hat','face','accessory','animation','emote','skin','bundle')),
  item_id uuid not null references public.ugc_items (id) on delete restrict,
  equipped_at timestamptz not null default now(),
  primary key (user_id, slot)
);

create table public.avatar_outfits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  appearance jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (user_id, name)
);

create table public.account_milestones (
  user_id uuid not null references auth.users (id) on delete cascade,
  milestone_days integer not null check (milestone_days in (7,30,100,365,730,1095,1825)),
  reached_at timestamptz not null default now(),
  primary key (user_id, milestone_days)
);

create index ugc_items_published_idx on public.ugc_items (category, rarity, price_playtime) where moderation_status = 'approved';
create index playtime_transactions_user_created_idx on public.playtime_transactions (user_id, created_at desc);
create index daily_reward_claims_user_date_idx on public.daily_reward_claims (user_id, claim_date desc);
create index game_playtime_sessions_user_game_idx on public.game_playtime_sessions (user_id, game_id);

update public.profiles set role = 'USER' where role = 'OWNER';

alter table public.owner_roles enable row level security;
alter table public.platform_suspensions enable row level security;
alter table public.ugc_items enable row level security;
alter table public.user_playtime enable row level security;
alter table public.playtime_transactions enable row level security;
alter table public.game_playtime_sessions enable row level security;
alter table public.user_inventory enable row level security;
alter table public.ugc_purchases enable row level security;
alter table public.daily_rewards enable row level security;
alter table public.daily_reward_state enable row level security;
alter table public.daily_reward_claims enable row level security;
alter table public.avatar_equipment enable row level security;
alter table public.avatar_outfits enable row level security;
alter table public.account_milestones enable row level security;
alter table public.platform_bootstrap enable row level security;

create or replace function public.current_user_role()
returns public.user_role
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when exists (select 1 from public.owner_roles where user_id = (select auth.uid())) then 'OWNER'::public.user_role
    else coalesce((select p.role from public.profiles p where p.id = (select auth.uid()) and p.role = 'ADMIN'), 'USER'::public.user_role)
  end
$$;

create policy "Users read their own owner role"
  on public.owner_roles for select to authenticated using (user_id = (select auth.uid()));
create policy "Users and platform managers read suspension status"
  on public.platform_suspensions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.current_user_role()) in ('OWNER','ADMIN'));
create policy "Published UGC and own submissions are visible"
  on public.ugc_items for select to authenticated
  using (
    moderation_status = 'approved'
    or creator_id = (select auth.uid())
    or exists (select 1 from public.owner_roles o where o.user_id = (select auth.uid()))
    or exists (
      select 1 from public.user_inventory i
      where i.item_id = ugc_items.id and i.user_id = (select auth.uid())
    )
  );
create policy "Users submit pending UGC"
  on public.ugc_items for insert to authenticated
  with check (creator_id = (select auth.uid()) and moderation_status = 'pending' and price_playtime >= 0);
create policy "Creators edit pending UGC"
  on public.ugc_items for update to authenticated
  using (creator_id = (select auth.uid()) and moderation_status = 'pending')
  with check (creator_id = (select auth.uid()) and moderation_status = 'pending');
create policy "Users read their PlayTime balance"
  on public.user_playtime for select to authenticated using (user_id = (select auth.uid()));
create policy "Users read their PlayTime transactions"
  on public.playtime_transactions for select to authenticated using (user_id = (select auth.uid()));
create policy "Users read their inventory"
  on public.user_inventory for select to authenticated using (user_id = (select auth.uid()));
create policy "Users read their purchases"
  on public.ugc_purchases for select to authenticated using (user_id = (select auth.uid()));
create policy "Everyone reads active reward calendar"
  on public.daily_rewards for select to authenticated using (active);
create policy "Users read their daily reward state"
  on public.daily_reward_state for select to authenticated using (user_id = (select auth.uid()));
create policy "Users read their daily reward claims"
  on public.daily_reward_claims for select to authenticated using (user_id = (select auth.uid()));
create policy "Users read their avatar equipment"
  on public.avatar_equipment for select to authenticated using (user_id = (select auth.uid()));
create policy "Users read and manage their outfits"
  on public.avatar_outfits for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
create policy "Users read their account milestones"
  on public.account_milestones for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.owner_roles, public.platform_bootstrap, public.user_playtime,
  public.playtime_transactions, public.game_playtime_sessions, public.user_inventory,
  public.ugc_purchases, public.daily_reward_state, public.daily_reward_claims,
  public.avatar_equipment, public.account_milestones from anon, authenticated;
grant select on public.owner_roles, public.user_playtime, public.playtime_transactions,
  public.user_inventory, public.ugc_purchases, public.daily_rewards, public.daily_reward_state,
  public.daily_reward_claims, public.avatar_equipment, public.avatar_outfits,
  public.account_milestones, public.ugc_items to authenticated;
grant select on public.platform_suspensions to authenticated;
grant insert, update, delete on public.avatar_outfits to authenticated;
grant insert, update on public.ugc_items to authenticated;
grant select on public.ugc_items, public.daily_rewards to anon;
revoke insert, update, delete on public.user_playtime, public.playtime_transactions,
  public.game_playtime_sessions, public.user_inventory, public.ugc_purchases,
  public.daily_reward_state, public.daily_reward_claims, public.avatar_equipment,
  public.account_milestones, public.owner_roles, public.platform_bootstrap from anon, authenticated;
revoke insert, update, delete on public.platform_suspensions from anon, authenticated;

create or replace function public.set_profile_role(target_user_id uuid, next_role public.user_role)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.owner_roles where user_id = (select auth.uid())) then
    raise exception 'Only a registered OWNER may manage roles' using errcode = '42501';
  end if;
  if next_role = 'OWNER' then
    raise exception 'OWNER roles are assigned only through the trusted bootstrap procedure' using errcode = '42501';
  end if;
  if exists (select 1 from public.owner_roles where user_id = target_user_id) then
    raise exception 'An OWNER account cannot be demoted here' using errcode = '42501';
  end if;
  update public.profiles set role = next_role where id = target_user_id;
  if not found then raise exception 'Profile not found' using errcode = 'P0002'; end if;
end;
$$;

create or replace function public.set_user_suspension(target_user_id uuid, blocked boolean, suspension_reason text default 'Platform moderation', duration_hours integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare caller_role public.user_role := public.current_user_role();
begin
  if caller_role not in ('OWNER','ADMIN') then
    raise exception 'Only OWNER or ADMIN may manage suspensions' using errcode = '42501';
  end if;
  if exists (select 1 from public.owner_roles where user_id = target_user_id) then
    raise exception 'OWNER accounts cannot be suspended here' using errcode = '42501';
  end if;
  if blocked then
    if duration_hours is not null and duration_hours not between 1 and 8760 then
      raise exception 'Suspension duration must be from 1 to 8760 hours' using errcode = '22023';
    end if;
    insert into public.platform_suspensions (user_id, reason, suspended_until, updated_by, updated_at)
      values (target_user_id, left(coalesce(nullif(trim(suspension_reason), ''), 'Platform moderation'), 500),
        case when duration_hours is null then null else now() + make_interval(hours => duration_hours) end,
        (select auth.uid()), now())
      on conflict (user_id) do update set reason = excluded.reason,
        suspended_until = excluded.suspended_until, updated_by = excluded.updated_by, updated_at = excluded.updated_at;
  else
    delete from public.platform_suspensions where user_id = target_user_id;
  end if;
end;
$$;

create or replace function public.is_user_suspended(target_user_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Suspension checks are server-only' using errcode = '42501';
  end if;
  return exists (
    select 1 from public.platform_suspensions s
    where s.user_id = target_user_id
      and (s.suspended_until is null or s.suspended_until > now())
  );
end;
$$;

create or replace function public.is_current_user_suspended()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.platform_suspensions s
    where s.user_id = (select auth.uid())
      and (s.suspended_until is null or s.suspended_until > now())
  )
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
  if owner_one = owner_two then raise exception 'Two distinct account IDs are required'; end if;
  perform 1 from public.platform_bootstrap where singleton = true and completed_at is null for update;
  if not found or exists (select 1 from public.owner_roles) then
    raise exception 'Initial OWNER bootstrap has already been completed' using errcode = '42501';
  end if;
  if (select count(*) from auth.users u join public.profiles p on p.id = u.id
      where u.id in (owner_one, owner_two)) <> 2 then
    raise exception 'Both OWNER IDs must belong to registered accounts with profiles' using errcode = '22023';
  end if;
  insert into public.owner_roles (user_id) values (owner_one), (owner_two);
  update public.profiles set role = 'OWNER' where id in (owner_one, owner_two);
  update public.platform_bootstrap set completed_at = now() where singleton = true;
end;
$$;

create or replace function public.get_platform_summary()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  registered_at timestamptz;
  balance_value bigint := 0;
  total_seconds_value bigint := 0;
  streak_value integer := 0;
  last_claim_value date;
  visits_value bigint := 0;
  games_value bigint := 0;
  inventory_value bigint := 0;
  favorite_title text;
  age_days integer := 0;
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select u.created_at into registered_at from auth.users u where u.id = uid;
  if registered_at is null then raise exception 'Auth account not found'; end if;
  select p.balance, p.total_seconds into balance_value, total_seconds_value
    from public.user_playtime p where p.user_id = uid;
  select s.streak_days, s.last_claim_date into streak_value, last_claim_value
    from public.daily_reward_state s where s.user_id = uid;
  select count(*) into visits_value from public.game_playtime_sessions s where s.user_id = uid;
  select count(*) into games_value from public.games g where g.owner_id = uid;
  select count(*) into inventory_value from public.user_inventory i where i.user_id = uid;
  select g.title into favorite_title
    from public.game_playtime_sessions s join public.games g on g.id = s.game_id
    where s.user_id = uid group by g.id, g.title
    order by count(*) desc, g.title limit 1;
  age_days := greatest(0, floor(extract(epoch from (now() - registered_at)) / 86400)::integer);
  insert into public.account_milestones (user_id, milestone_days, reached_at)
    select uid, milestone.day_count, registered_at + (milestone.day_count * interval '1 day')
      from unnest(array[7,30,100,365,730,1095,1825]) as milestone(day_count)
      where age_days >= milestone.day_count
    on conflict do nothing;
  return jsonb_build_object(
    'account_created_at', registered_at,
    'account_age_days', age_days,
    'playtime_balance', coalesce(balance_value,0),
    'total_seconds', coalesce(total_seconds_value,0),
    'game_visits', coalesce(visits_value,0),
    'created_games', coalesce(games_value,0),
    'inventory_count', coalesce(inventory_value,0),
    'favorite_game', favorite_title,
    'daily_streak', coalesce(streak_value,0),
    'last_claim_date', last_claim_value,
    'milestones', coalesce((select jsonb_agg(m.milestone_days order by m.milestone_days) from public.account_milestones m where m.user_id = uid),'[]'::jsonb)
  );
end;
$$;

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
  select * into previous_state from public.daily_reward_state where user_id = uid for update;
  if previous_state.last_claim_date = today_utc then
    return jsonb_build_object('claimed', false, 'streak_days', previous_state.streak_days, 'claim_date', today_utc);
  end if;
  next_streak := case
    when previous_state.last_claim_date = today_utc - 1 then previous_state.streak_days + 1
    else 1
  end;
  select * into selected_reward from public.daily_rewards r
    where r.active and (r.streak_days = next_streak or (r.streak_days is null and r.day_number = ((next_streak - 1) % 7) + 1))
    order by (r.streak_days is not null) desc limit 1;
  if selected_reward.reward_code is null then raise exception 'No reward configured for this claim' using errcode = 'P0002'; end if;
  insert into public.daily_reward_claims (user_id, claim_date, reward_code, streak_days, item_id, playtime_amount)
    values (uid, today_utc, selected_reward.reward_code, next_streak, selected_reward.item_id, selected_reward.playtime_amount);
  update public.daily_reward_state set streak_days = next_streak, last_claim_date = today_utc where user_id = uid;
  if selected_reward.playtime_amount > 0 then
    update public.user_playtime set balance = balance + selected_reward.playtime_amount, updated_at = now()
      where user_id = uid returning balance into next_balance;
    insert into public.playtime_transactions (user_id, amount, balance_after, reason, idempotency_key)
      values (uid, selected_reward.playtime_amount, next_balance, 'daily_reward', 'daily:' || today_utc::text);
  end if;
  if selected_reward.item_id is not null then
    insert into public.user_inventory (user_id, item_id, acquired_from, acquisition_key)
      values (uid, selected_reward.item_id, 'daily_reward', 'daily:' || today_utc::text)
      on conflict (user_id, item_id) do nothing;
  end if;
  return jsonb_build_object(
    'claimed', true, 'streak_days', next_streak, 'claim_date', today_utc,
    'reward_code', selected_reward.reward_code, 'title', selected_reward.title,
    'playtime_amount', selected_reward.playtime_amount, 'item_id', selected_reward.item_id
  );
end;
$$;

create or replace function public.purchase_ugc_item(target_item_id uuid, client_request_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  item public.ugc_items%rowtype;
  existing public.ugc_purchases%rowtype;
  wallet public.user_playtime%rowtype;
  new_balance bigint;
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if client_request_id is null then raise exception 'Request ID is required' using errcode = '22023'; end if;
  select * into existing from public.ugc_purchases p where p.user_id = uid and p.request_id = client_request_id;
  if existing.id is not null then
    return jsonb_build_object('purchased', true, 'purchase_id', existing.id, 'item_id', existing.item_id, 'price', existing.price_playtime, 'duplicate_request', true);
  end if;
  select * into item from public.ugc_items i where i.id = target_item_id and i.moderation_status = 'approved' for share;
  if item.id is null then raise exception 'Item is unavailable' using errcode = 'P0002'; end if;
  insert into public.user_playtime (user_id) values (uid) on conflict do nothing;
  select * into wallet from public.user_playtime p where p.user_id = uid for update;
  select * into existing from public.ugc_purchases p where p.user_id = uid and p.request_id = client_request_id;
  if existing.id is not null then
    return jsonb_build_object('purchased', true, 'purchase_id', existing.id, 'item_id', existing.item_id, 'price', existing.price_playtime, 'duplicate_request', true);
  end if;
  if wallet.balance < item.price_playtime then raise exception 'Insufficient PlayTime balance' using errcode = '22003'; end if;
  if exists (select 1 from public.user_inventory i where i.user_id = uid and i.item_id = item.id) then
    raise exception 'Item already owned' using errcode = '23505';
  end if;
  update public.user_playtime set balance = balance - item.price_playtime, updated_at = now()
    where user_id = uid returning balance into new_balance;
  insert into public.ugc_purchases (user_id, item_id, request_id, price_playtime)
    values (uid, item.id, client_request_id, item.price_playtime) returning * into existing;
  insert into public.user_inventory (user_id, item_id, acquired_from, acquisition_key)
    values (uid, item.id, 'purchase', 'purchase:' || existing.id::text);
  if item.price_playtime > 0 then
    insert into public.playtime_transactions (user_id, amount, balance_after, reason, idempotency_key)
      values (uid, -item.price_playtime, new_balance, 'purchase', 'purchase:' || existing.id::text);
  end if;
  return jsonb_build_object('purchased', true, 'purchase_id', existing.id, 'item_id', item.id, 'price', item.price_playtime, 'balance', new_balance, 'duplicate_request', false);
end;
$$;

create or replace function public.equip_inventory_item(target_item_id uuid, target_slot text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if target_slot not in ('shirt','pants','tshirt','hair','hat','face','accessory','animation','emote','skin','bundle') then
    raise exception 'Invalid avatar slot' using errcode = '22023';
  end if;
  if not exists (select 1 from public.user_inventory i where i.user_id = uid and i.item_id = target_item_id) then
    raise exception 'Item is not in this user inventory' using errcode = '42501';
  end if;
  insert into public.avatar_equipment (user_id, slot, item_id) values (uid, target_slot, target_item_id)
    on conflict (user_id, slot) do update set item_id = excluded.item_id, equipped_at = now();
end;
$$;

create or replace function public.unequip_avatar_slot(target_slot text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  delete from public.avatar_equipment where user_id = (select auth.uid()) and slot = target_slot;
end;
$$;

create or replace function public.apply_avatar_outfit(target_outfit_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  outfit_data jsonb;
  entry record;
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  select o.appearance into outfit_data
    from public.avatar_outfits o where o.id = target_outfit_id and o.user_id = uid;
  if outfit_data is null or jsonb_typeof(outfit_data) <> 'object' then
    raise exception 'Outfit not found or invalid' using errcode = 'P0002';
  end if;
  for entry in select key, value from jsonb_each_text(outfit_data)
    where key <> 'bodyColor' and key <> 'shirtColor'
  loop
    if entry.key not in ('shirt','pants','tshirt','hair','hat','face','accessory','animation','emote','skin','bundle')
       or not exists (
         select 1 from public.user_inventory i
         where i.user_id = uid and i.item_id = entry.value::uuid
       ) then
      raise exception 'Outfit contains an invalid or unowned item' using errcode = '42501';
    end if;
  end loop;
  delete from public.avatar_equipment where user_id = uid;
  for entry in select key, value from jsonb_each_text(outfit_data)
    where key <> 'bodyColor' and key <> 'shirtColor'
  loop
    insert into public.avatar_equipment (user_id, slot, item_id)
      values (uid, entry.key, entry.value::uuid);
  end loop;
end;
$$;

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
    where s.user_id = target_user_id and (s.suspended_until is null or s.suspended_until > now())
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
  if elapsed > 120 then
    eligible := 0;
  elsif active_now then
    eligible := session_row.eligible_seconds + elapsed;
  else
    eligible := 0;
  end if;
  earned_minutes := eligible / 60;
  update public.game_playtime_sessions
    set eligible_seconds = eligible % 60, last_heartbeat_at = now_at
    where session_id = target_session_id;
  if earned_minutes > 0 then
    update public.game_playtime_sessions
      set awarded_minutes = awarded_minutes + earned_minutes
      where session_id = target_session_id returning awarded_minutes into next_awarded_minutes;
    update public.user_playtime
      set balance = balance + earned_minutes, total_seconds = total_seconds + earned_minutes * 60, updated_at = now_at
      where user_id = target_user_id returning balance into next_balance;
    insert into public.playtime_transactions (user_id, amount, balance_after, reason, idempotency_key, game_id)
      values (target_user_id, earned_minutes, next_balance, 'activity',
        target_session_id::text || ':' || next_awarded_minutes::text, target_game_id);
  end if;
  return jsonb_build_object('earned', earned_minutes, 'balance', (select p.balance from public.user_playtime p where p.user_id = target_user_id));
end;
$$;

create or replace function public.moderate_ugc_item(target_item_id uuid, next_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.owner_roles where user_id = (select auth.uid())) then
    raise exception 'Only an OWNER may moderate UGC' using errcode = '42501';
  end if;
  if next_status not in ('approved','rejected','removed') then raise exception 'Invalid moderation status'; end if;
  update public.ugc_items set moderation_status = next_status,
    published_at = case when next_status = 'approved' then coalesce(published_at, now()) else published_at end
    where id = target_item_id;
  if not found then raise exception 'UGC item not found' using errcode = 'P0002'; end if;
end;
$$;

revoke all on function public.current_user_role() from public, anon;
revoke all on function public.set_profile_role(uuid, public.user_role) from public, anon;
revoke all on function public.set_user_suspension(uuid, boolean, text, integer) from public, anon;
revoke all on function public.is_user_suspended(uuid) from public, anon, authenticated;
revoke all on function public.is_current_user_suspended() from public, anon;
revoke all on function public.bootstrap_initial_owners(uuid, uuid) from public, anon, authenticated;
revoke all on function public.get_platform_summary() from public, anon;
revoke all on function public.claim_daily_reward() from public, anon;
revoke all on function public.purchase_ugc_item(uuid, uuid) from public, anon;
revoke all on function public.equip_inventory_item(uuid, text) from public, anon;
revoke all on function public.unequip_avatar_slot(text) from public, anon;
revoke all on function public.apply_avatar_outfit(uuid) from public, anon;
revoke all on function public.record_playtime_activity(uuid, uuid, uuid, boolean) from public, anon, authenticated;
revoke all on function public.moderate_ugc_item(uuid, text) from public, anon;
grant execute on function public.current_user_role() to authenticated;
grant execute on function public.set_profile_role(uuid, public.user_role) to authenticated;
grant execute on function public.set_user_suspension(uuid, boolean, text, integer) to authenticated;
grant execute on function public.is_user_suspended(uuid) to service_role;
grant execute on function public.is_current_user_suspended() to authenticated;
grant execute on function public.bootstrap_initial_owners(uuid, uuid) to service_role;
grant execute on function public.get_platform_summary() to authenticated;
grant execute on function public.claim_daily_reward() to authenticated;
grant execute on function public.purchase_ugc_item(uuid, uuid) to authenticated;
grant execute on function public.equip_inventory_item(uuid, text) to authenticated;
grant execute on function public.unequip_avatar_slot(text) to authenticated;
grant execute on function public.apply_avatar_outfit(uuid) to authenticated;
grant execute on function public.record_playtime_activity(uuid, uuid, uuid, boolean) to service_role;
grant execute on function public.moderate_ugc_item(uuid, text) to authenticated;
revoke update on public.profiles from authenticated;
grant update (display_name) on public.profiles to authenticated;

insert into public.ugc_items (id, name, description, category, rarity, price_playtime, moderation_status, published_at)
values
  ('00000000-0000-4000-8000-000000000101','Daily Spark','Ежедневный значок для аватара.','Accessories','Common',0,'approved',now()),
  ('00000000-0000-4000-8000-000000000102','Trailblazer','Набор для активных игроков.','Skins','Uncommon',40,'approved',now()),
  ('00000000-0000-4000-8000-000000000103','Lucky Emote','Эмоция за серию входов.','Emotes','Rare',80,'approved',now()),
  ('00000000-0000-4000-8000-000000000104','Streak Crown','Особый аксессуар за месяц активности.','Hats','Epic',250,'approved',now()),
  ('00000000-0000-4000-8000-000000000105','Season Aura','Редкий эффект длительной активности.','Effects','Legendary',900,'approved',now()),
  ('00000000-0000-4000-8000-000000000106','Century Bundle','Комплект за 100 дней подряд.','Bundles','Legendary',1200,'approved',now()),
  ('00000000-0000-4000-8000-000000000107','Anniversary Set','Годовой эксклюзивный комплект.','Bundles','Legendary',3000,'approved',now()),
  ('00000000-0000-4000-8000-000000000108','Streak Voyager','Эксклюзивный предмет за 30 дней подряд.','Accessories','Epic',500,'approved',now())
on conflict (id) do nothing;

insert into public.daily_rewards (reward_code, day_number, streak_days, title, description, playtime_amount, item_id)
values
  ('day-1',1,null,'Daily Spark','Небольшой аксессуар',0,'00000000-0000-4000-8000-000000000101'),
  ('day-2',2,null,'PlayTime bonus','Монеты PlayTime',15,null),
  ('day-3',3,null,'Trailblazer','Скин',0,'00000000-0000-4000-8000-000000000102'),
  ('day-4',4,null,'PlayTime bonus','Монеты PlayTime',25,null),
  ('day-5',5,null,'Lucky Emote','Эмоция',0,'00000000-0000-4000-8000-000000000103'),
  ('day-6',6,null,'PlayTime bonus','Монеты PlayTime',40,null),
  ('day-7',7,null,'Streak Crown','Эксклюзивный комплект',0,'00000000-0000-4000-8000-000000000104'),
  ('streak-30',null,30,'30-day streak','Награда за 30 дней подряд',0,'00000000-0000-4000-8000-000000000108'),
  ('streak-60',null,60,'60-day streak','Награда за 60 дней подряд',100,null),
  ('streak-90',null,90,'90-day streak','Награда за 90 дней подряд',0,'00000000-0000-4000-8000-000000000106'),
  ('streak-365',null,365,'365-day streak','Годовой эксклюзивный комплект',0,'00000000-0000-4000-8000-000000000107')
on conflict (reward_code) do nothing;

notify pgrst, 'reload schema';
commit;
