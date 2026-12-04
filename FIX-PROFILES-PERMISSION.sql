-- ====================================================================
-- হাত খরচ (Earn App) — FIX PROFILES PERMISSION & PROFILE UPDATES
-- ====================================================================
-- Supabase Dashboard > SQL Editor-এ এই কোডটি পেস্ট করে "Run" করুন।
-- এটি সাধারণ ইউজারদের নিজেদের নাম ও ছবি আপডেট করার পারমিশন প্রদান করবে
-- এবং একই সাথে সিস্টেম অ্যাডমিনের পূর্ণ নিয়ন্ত্রণ নিশ্চিত করবে।

-- ১. Schema ও Table Grants নিশ্চিতকরণ
grant usage on schema public to anon, authenticated;

alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists updated_at timestamptz default now();

-- authenticated রোলকে profiles টেবিলে select এবং update পারমিশন দেওয়া
grant select, update on table public.profiles to authenticated;
grant select on table public.profiles to anon;

-- ২. Row Level Security (RLS) পলিসি আপডেট
alter table public.profiles enable row level security;

-- সাধারণ ইউজার শুধুমাত্র নিজের প্রোফাইল (full_name, avatar_url) আপডেট করতে পারবে
drop policy if exists profiles_update_own_name on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- অ্যাডমিন যেকোনো প্রোফাইল আপডেট বা পরিবর্তন করতে পারবে
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ৩. সিকিউর SECURITY DEFINER ফাংশন (যা RLS এর সীমাবদ্ধতা এড়িয়ে নিরাপদভাবে কাজ করে)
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

-- ৪. অ্যাডমিন ইউজার ওভাররাইড ফাংশন (নম্বর সংশোধন, ব্যান/অ্যাক্টিভেশন)
create or replace function public.admin_update_user_profile(
  p_user_id uuid,
  p_full_name text,
  p_phone text,
  p_is_activated boolean,
  p_is_banned boolean,
  p_payment_provider text default null,
  p_payment_number text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null then raise exception 'user_id_required'; end if;

  update public.profiles
  set full_name = coalesce(trim(p_full_name), full_name),
      phone = coalesce(trim(p_phone), phone),
      is_activated = coalesce(p_is_activated, is_activated),
      is_banned = coalesce(p_is_banned, is_banned),
      updated_at = now()
  where id = p_user_id;

  if p_payment_provider is not null and p_payment_number is not null and trim(p_payment_number) <> '' then
    insert into public.payment_accounts (user_id, provider, account_number, is_locked)
    values (p_user_id, p_payment_provider, trim(p_payment_number), true)
    on conflict (user_id) do update
    set provider = p_payment_provider,
        account_number = trim(p_payment_number);
  end if;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'admin_override_user', 'profile', p_user_id, jsonb_build_object(
    'full_name', p_full_name,
    'phone', p_phone,
    'is_activated', p_is_activated,
    'is_banned', p_is_banned
  ));
end;
$$;

revoke all on function public.admin_update_user_profile(uuid, text, text, boolean, boolean, text, text) from public;
grant execute on function public.admin_update_user_profile(uuid, text, text, boolean, boolean, text, text) to authenticated;

-- ৫. নিশ্চিতকরণ মেসেজ
select 'Profiles table permissions and update_user_profile RPC have been successfully configured!' as status;
