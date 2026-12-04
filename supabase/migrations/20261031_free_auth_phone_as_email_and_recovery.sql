-- 20261031_free_auth_phone_as_email_and_recovery.sql
-- Enables 100% free Phone-as-Email authentication and self-service automated password reset using Security PIN

-- 1. Ensure pgcrypto extension is installed in extensions schema
create extension if not exists pgcrypto with schema extensions;

-- 2. Add security_pin column to profiles table
alter table public.profiles add column if not exists security_pin text default '1234';

-- 3. Update handle_new_user() to extract phone and security_pin from metadata
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  referrer uuid;
  ref_code text;
  v_phone text;
  v_pin text;
  v_name text;
begin
  ref_code := nullif(upper(trim(coalesce(new.raw_user_meta_data->>'referral_code', ''))), '');
  v_phone := coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'phone', '')), ''), new.phone);
  v_pin := coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'security_pin', '')), ''), '1234');
  v_name := coalesce(nullif(trim(coalesce(new.raw_user_meta_data->>'full_name', '')), ''), coalesce(new.raw_user_meta_data->>'name', 'ইউজার'));

  insert into public.profiles(id, full_name, phone, security_pin)
  values(new.id, v_name, v_phone, v_pin)
  on conflict (id) do update
  set full_name = coalesce(nullif(excluded.full_name, ''), public.profiles.full_name),
      phone = coalesce(nullif(excluded.phone, ''), public.profiles.phone),
      security_pin = coalesce(nullif(excluded.security_pin, ''), public.profiles.security_pin);

  insert into public.wallets(user_id) values(new.id) on conflict (user_id) do nothing;

  if ref_code is not null then
    select id into referrer from public.profiles
      where referral_code = ref_code and id <> new.id limit 1;
    if referrer is not null then
      insert into public.referral_relationships(referrer_id, referred_id, status)
      values(referrer, new.id, 'registered')
      on conflict (referred_id) do nothing;
    end if;
  end if;

  return new;
end;
$$;

-- 4. Automated self-service password reset function using Security PIN
create or replace function public.reset_password_with_pin(
  p_phone text,
  p_pin text,
  p_new_password text
)
returns jsonb
language plpgsql
security definer
set search_path = public, auth, extensions
as $$
declare
  v_clean_phone text;
  v_synthetic_email text;
  v_user_id uuid;
  v_stored_pin text;
  v_hashed_password text;
begin
  -- 1. Normalize phone digits
  v_clean_phone := regexp_replace(trim(coalesce(p_phone, '')), '\D', '', 'g');
  if length(v_clean_phone) = 13 and v_clean_phone like '880%' then
    v_clean_phone := substring(v_clean_phone from 3);
  end if;

  if length(v_clean_phone) <> 11 or not (v_clean_phone like '01%') then
    return jsonb_build_object('success', false, 'error', 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।');
  end if;

  if length(trim(coalesce(p_pin, ''))) < 4 then
    return jsonb_build_object('success', false, 'error', 'সঠিক ৪-সংখ্যার সিকিউরিটি পিন দিন।');
  end if;

  if length(coalesce(p_new_password, '')) < 8 then
    return jsonb_build_object('success', false, 'error', 'নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।');
  end if;

  v_synthetic_email := v_clean_phone || '@hatkhoroch.app';

  -- 2. Locate user
  select id into v_user_id
  from auth.users
  where email = v_synthetic_email
     or phone = '+88' || v_clean_phone
     or phone = v_clean_phone
  limit 1;

  if v_user_id is null then
    -- Check profiles table
    select id into v_user_id
    from public.profiles
    where phone = v_clean_phone or phone = '+88' || v_clean_phone
    limit 1;
  end if;

  if v_user_id is null then
    return jsonb_build_object('success', false, 'error', 'এই মোবাইল নম্বরে কোনো অ্যাকাউন্ট খুঁজে পাওয়া যায়নি।');
  end if;

  -- 3. Verify security pin
  select security_pin into v_stored_pin
  from public.profiles
  where id = v_user_id;

  if v_stored_pin is null or trim(v_stored_pin) = '' then
    select coalesce(raw_user_meta_data->>'security_pin', '') into v_stored_pin
    from auth.users
    where id = v_user_id;
  end if;

  -- If still null, check if default pin applies or reject
  if v_stored_pin is null or trim(v_stored_pin) = '' then
    v_stored_pin := '1234'; -- initial fallback if created before pin migration
  end if;

  if trim(v_stored_pin) <> trim(p_pin) then
    return jsonb_build_object('success', false, 'error', 'সিকিউরিটি পিন সঠিক নয়। সঠিক পিন দিন অথবা হেল্পলাইনে যোগাযোগ করুন।');
  end if;

  -- 4. Hash new password with blowfish bcrypt using pgcrypto
  v_hashed_password := extensions.crypt(p_new_password, extensions.gen_salt('bf'));

  -- 5. Update auth.users encrypted_password
  update auth.users
  set encrypted_password = v_hashed_password,
      updated_at = now()
  where id = v_user_id;

  return jsonb_build_object('success', true, 'message', 'পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে! এখন নতুন পাসওয়ার্ড দিয়ে লগইন করুন।');
end;
$$;

grant execute on function public.reset_password_with_pin to anon, authenticated;
