-- 20261031_fix_profiles_permission.sql
-- Fixes permission denied for table profiles by granting table privileges,
-- setting up self-update RLS policies, and providing a SECURITY DEFINER RPC.

grant usage on schema public to anon, authenticated;

alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists updated_at timestamptz default now();

grant select, update on table public.profiles to authenticated;
grant select on table public.profiles to anon;

alter table public.profiles enable row level security;

-- Self-update policy for regular users (name & avatar)
drop policy if exists profiles_update_own_name on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Admin update policy
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Secure RPC for user self profile update (safe, server-verified, immune to permission denials)
create or replace function public.update_user_profile(
  p_full_name text,
  p_avatar_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid;
  v_name text;
begin
  v_user_id := auth.uid();
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  v_name := trim(p_full_name);
  if v_name is null or length(v_name) = 0 then
    raise exception 'নাম খালি রাখা যাবে না।';
  end if;

  update public.profiles
  set
    full_name = v_name,
    avatar_url = nullif(trim(p_avatar_url), ''),
    updated_at = now()
  where id = v_user_id;

  return jsonb_build_object('success', true, 'full_name', v_name);
end;
$$;

revoke all on function public.update_user_profile(text, text) from public;
grant execute on function public.update_user_profile(text, text) to authenticated;
