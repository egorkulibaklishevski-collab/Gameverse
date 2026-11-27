-- Run in Supabase SQL Editor to inspect the live schema before applying repairs.
select
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.is_nullable,
  c.column_default
from information_schema.columns c
where c.table_schema = 'public'
  and c.table_name = 'profiles'
order by c.ordinal_position;

select
  p.proname as function_name,
  pg_get_function_identity_arguments(p.oid) as arguments,
  pg_get_function_result(p.oid) as return_type,
  pg_get_functiondef(p.oid) as definition
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'current_user_role', 'get_platform_summary', 'claim_daily_reward',
    'save_profile_details', 'bootstrap_initial_owners', 'assign_platform_owner',
    'set_profile_role', 'set_user_suspension', 'moderate_ugc_item'
  )
order by p.proname, pg_get_function_identity_arguments(p.oid);

select
  routine_name,
  specific_name,
  grantee,
  privilege_type
from information_schema.routine_privileges
where specific_schema = 'public'
  and routine_name in (
    'current_user_role', 'get_platform_summary', 'claim_daily_reward',
    'save_profile_details', 'bootstrap_initial_owners', 'assign_platform_owner',
    'set_profile_role', 'set_user_suspension', 'moderate_ugc_item'
  )
order by routine_name, specific_name, grantee, privilege_type;
