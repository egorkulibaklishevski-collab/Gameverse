alter table public.ugc_items
  drop constraint if exists ugc_items_category_check;
alter table public.ugc_items
  add constraint ugc_items_category_check check (category in (
    'Shirts','Pants','T-Shirts','Layered Clothing','Jackets','Hoodies','Shoes',
    'Hair','Hats','Faces','Glasses','Accessories','Back Accessories',
    'Shoulder Accessories','Neck Accessories','Animations','Emotes','Bundles',
    'Skins','Effects','Models'
  ));

alter table public.avatar_equipment
  drop constraint if exists avatar_equipment_slot_check;
alter table public.avatar_equipment
  add constraint avatar_equipment_slot_check check (slot in (
    'shirt','pants','tshirt','layered','jacket','hoodie','shoes','hair','hat',
    'face','glasses','accessory','back','shoulder','neck','animation','emote',
    'skin','bundle'
  ));

create table public.avatar_appearance (
  user_id uuid primary key references auth.users (id) on delete cascade,
  appearance jsonb not null default '{"rigType":"R15","skinColor":"#e4b994","bodyScale":1}'::jsonb
    check (jsonb_typeof(appearance) = 'object'),
  updated_at timestamptz not null default now()
);

alter table public.avatar_appearance enable row level security;
create policy "Users manage their own avatar appearance"
  on public.avatar_appearance for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
revoke all on public.avatar_appearance from anon, authenticated;
grant select, insert, update, delete on public.avatar_appearance to authenticated;

create or replace function public.equip_inventory_item(target_item_id uuid, target_slot text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare uid uuid := (select auth.uid());
begin
  if uid is null then raise exception 'Authentication required' using errcode = '42501'; end if;
  if target_slot not in (
    'shirt','pants','tshirt','layered','jacket','hoodie','shoes','hair','hat',
    'face','glasses','accessory','back','shoulder','neck','animation','emote',
    'skin','bundle'
  ) then
    raise exception 'Invalid avatar slot' using errcode = '22023';
  end if;
  if not exists (select 1 from public.user_inventory i where i.user_id = uid and i.item_id = target_item_id) then
    raise exception 'Item is not in this user inventory' using errcode = '42501';
  end if;
  insert into public.avatar_equipment (user_id, slot, item_id) values (uid, target_slot, target_item_id)
    on conflict (user_id, slot) do update set item_id = excluded.item_id, equipped_at = now();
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
  if outfit_data ? 'bodyColor' and outfit_data->>'bodyColor' !~ '^#[0-9A-Fa-f]{6}$' then
    raise exception 'Outfit body color is invalid' using errcode = '22023';
  end if;
  if outfit_data ? 'rigType' and outfit_data->>'rigType' not in ('R6','R15') then
    raise exception 'Outfit rig type is invalid' using errcode = '22023';
  end if;
  if outfit_data ? 'bodyScale' and not ((outfit_data->>'bodyScale')::numeric between 0.7 and 1.4) then
    raise exception 'Outfit body scale is invalid' using errcode = '22023';
  end if;
  if outfit_data ? 'motion' and outfit_data->>'motion' not in ('Idle','Walk','Run','Jump','Fall','Dance') then
    raise exception 'Outfit animation is invalid' using errcode = '22023';
  end if;
  for entry in select key, value from jsonb_each_text(outfit_data)
    where key not in ('bodyColor','shirtColor','rigType','bodyScale','motion')
  loop
    if entry.key not in (
      'shirt','pants','tshirt','layered','jacket','hoodie','shoes','hair','hat',
      'face','glasses','accessory','back','shoulder','neck','animation','emote',
      'skin','bundle'
    ) or not exists (
      select 1 from public.user_inventory i
      where i.user_id = uid and i.item_id = entry.value::uuid
    ) then
      raise exception 'Outfit contains an invalid or unowned item' using errcode = '42501';
    end if;
  end loop;
  delete from public.avatar_equipment where user_id = uid;
  for entry in select key, value from jsonb_each_text(outfit_data)
    where key not in ('bodyColor','shirtColor','rigType','bodyScale','motion')
  loop
    insert into public.avatar_equipment (user_id, slot, item_id)
      values (uid, entry.key, entry.value::uuid);
  end loop;
end;
$$;

grant execute on function public.equip_inventory_item(uuid, text) to authenticated;
grant execute on function public.apply_avatar_outfit(uuid) to authenticated;

insert into public.ugc_items (id, name, description, category, rarity, price_playtime, moderation_status, published_at)
values
  ('00000000-0000-4000-8000-000000000201','Violet Star Jacket','Original layered jacket with star details.','Jackets','Uncommon',55,'approved',now()),
  ('00000000-0000-4000-8000-000000000202','Cloudline Hoodie','Soft oversized hoodie in a cool purple palette.','Hoodies','Common',35,'approved',now()),
  ('00000000-0000-4000-8000-000000000203','Patchwork Layer','Color-blocked original layered top.','Layered Clothing','Rare',70,'approved',now()),
  ('00000000-0000-4000-8000-000000000204','Canvas Trail Pants','Durable olive trail trousers.','Pants','Common',25,'approved',now()),
  ('00000000-0000-4000-8000-000000000205','Sunset Tee','Original orange sunset graphic tee.','T-Shirts','Common',18,'approved',now()),
  ('00000000-0000-4000-8000-000000000206','Aurora Sneakers','Teal-accented high-top shoes.','Shoes','Uncommon',32,'approved',now()),
  ('00000000-0000-4000-8000-000000000207','Copper Coil Hair','A warm, wavy copper hairstyle.','Hair','Uncommon',28,'approved',now()),
  ('00000000-0000-4000-8000-000000000208','Wayfinder Cap','A simple explorer cap with a curved brim.','Hats','Common',22,'approved',now()),
  ('00000000-0000-4000-8000-000000000209','Cloudline Frames','Rounded charcoal glasses.','Glasses','Common',16,'approved',now()),
  ('00000000-0000-4000-8000-000000000210','Ember Scarf','A warm woven scarf for cool evenings.','Neck Accessories','Common',20,'approved',now()),
  ('00000000-0000-4000-8000-000000000211','Pocket Voyager','A compact travel backpack.','Back Accessories','Uncommon',42,'approved',now()),
  ('00000000-0000-4000-8000-000000000212','Little Moss Friend','A friendly original shoulder companion.','Shoulder Accessories','Rare',65,'approved',now()),
  ('00000000-0000-4000-8000-000000000213','Freckle Smile','A cheerful freckled face.','Faces','Common',12,'approved',now()),
  ('00000000-0000-4000-8000-000000000214','Workshop Shirt','A blue work shirt with rolled sleeves.','Shirts','Common',24,'approved',now()),
  ('00000000-0000-4000-8000-000000000215','Lucky Charm','A small gold neck charm.','Accessories','Uncommon',30,'approved',now())
on conflict (id) do nothing;

notify pgrst, 'reload schema';
