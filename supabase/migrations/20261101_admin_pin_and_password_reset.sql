-- 20261101_admin_pin_and_password_reset.sql
-- Enables PIN-based authentication & self-service instant password reset for Admin Panel

-- 1. Ensure pgcrypto extension is installed
create extension if not exists pgcrypto with schema extensions;

-- 2. Ensure security_pin column exists in profiles
alter table public.profiles add column if not exists security_pin text default '1234';

-- 3. Update admin profile security PIN if needed (default to 1234)
update public.profiles
set security_pin = '1234'
where role = 'admin' and (security_pin is null or trim(security_pin) = '');

-- 4. Admin instant password reset function using 4-digit Security PIN
create or replace function public.reset_admin_password_with_pin(
  p_admin_email text,
  p_pin text,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_user_id uuid;
  v_stored_pin text;
  v_user_role text;
  v_hashed_password text;
  v_clean_email text;
begin
  v_clean_email := lower(trim(coalesce(p_admin_email, '')));

  if v_clean_email = '' or not (v_clean_email like '%@%') then
    return jsonb_build_object('success', false, 'error', 'সঠিক অ্যাডমিন জিমেইল/ইমেইল লিখুন।');
  end if;

  if length(trim(coalesce(p_pin, ''))) < 4 then
    return jsonb_build_object('success', false, 'error', 'সঠিক ৪-সংখ্যার সিকিউরিটি পিন দিন।');
  end if;

  if length(coalesce(p_new_password, '')) < 8 then
    return jsonb_build_object('success', false, 'error', 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');
  end if;

  -- 1. Locate user in auth.users by email
  select id into v_user_id
  from auth.users
  where lower(email) = v_clean_email
  limit 1;

  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', 'এই জিমেইলে কোনো অ্যাডমিন অ্যাকাউন্ট পাওয়া যায়নি।');
  end if;

  -- 2. Verify admin role in public.profiles
  select role, security_pin into v_user_role, v_stored_pin
  from public.profiles
  where id = v_user_id;

  if v_user_role is null or v_user_role <> 'admin' then
    return jsonb_build_object('success', false, 'error', 'অননুমোদিত অনুরোধ: এই অ্যাকাউন্টটির কোনো অ্যাডমিন পারমিশন নেই।');
  end if;

  -- Check stored pin or default
  if v_stored_pin is null or trim(v_stored_pin) = '' then
    select coalesce(raw_user_meta_data->>'security_pin', '') into v_stored_pin
    from auth.users
    where id = v_user_id;
  end if;

  if v_stored_pin is null or trim(v_stored_pin) = '' then
    v_stored_pin := '1234'; -- Default initial master pin
  end if;

  if trim(v_stored_pin) <> trim(p_pin) then
    return jsonb_build_object('success', false, 'error', 'সিকিউরিটি পিন সঠিক নয়। সঠিক ৪-সংখ্যার পিন দিন।');
  end if;

  -- 3. Hash new password with blowfish bcrypt using pgcrypto
  v_hashed_password := extensions.crypt(p_new_password, extensions.gen_salt('bf'));

  -- 4. Update auth.users encrypted_password
  update auth.users
  set encrypted_password = v_hashed_password,
      updated_at = now()
  where id = v_user_id;

  return jsonb_build_object(
    'success', true,
    'message', 'অ্যাডমিন পাসওয়ার্ড সফলভাবে রিসেট করা হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।'
  );
end;
$$;

grant execute on function public.reset_admin_password_with_pin to anon, authenticated;
