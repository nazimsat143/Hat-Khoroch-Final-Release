-- 20261031_full_system_enhancements.sql
-- Implements:
-- 1. Profile avatar support and self-update policy
-- 2. Developer branding, social links and More Apps showcase in support_settings
-- 3. Robust admin RLS for support_settings and app_business_settings
-- 4. Admin RPCs: user profile override, campaign edit & delete, settings saving

-- 1. Profiles enhancement
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists updated_at timestamptz default now();

-- Ensure schema & table privileges
grant usage on schema public to anon, authenticated;
grant select, update on table public.profiles to authenticated;
grant select on table public.profiles to anon;

-- Allow users to update their own profile details (full_name, avatar_url)
drop policy if exists profiles_update_own_name on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

-- Allow admins to update any user profile
drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Secure RPC for user profile update (immune to RLS or table-level permission errors)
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

-- 2. Support & App settings enhancement
alter table public.app_business_settings add column if not exists cashout_charge_per_thousand numeric default 18.50;
alter table public.support_settings add column if not exists activation_instruction_text text default 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।';
alter table public.support_settings add column if not exists developer_name text default 'Nazim Uddin';
alter table public.support_settings add column if not exists developer_title text default 'Senior Full-Stack Developer';
alter table public.support_settings add column if not exists developer_bio text default 'প্রফেশনাল আর্নিং ও রিওয়ার্ড প্ল্যাটফর্ম ডেভেলপার। সুপাবেস ও আধুনিক ওয়েব প্রযুক্তিতে পারদর্শী।';
alter table public.support_settings add column if not exists developer_photo_url text default '';
alter table public.support_settings add column if not exists developer_youtube_url text default 'https://youtube.com';
alter table public.support_settings add column if not exists developer_facebook_url text default 'https://facebook.com';
alter table public.support_settings add column if not exists developer_whatsapp_url text default '';
alter table public.support_settings add column if not exists app_logo_url text default '';
alter table public.support_settings add column if not exists more_apps jsonb default '[
  {
    "id": "app-1",
    "title": "দৈনিক ইনকাম প্রো",
    "description": "স্পিন ও কুইজ খেলে প্রতিদিন হাত খরচ উপার্জনের বিশ্বস্ত অ্যাপ।",
    "icon": "Gamepad2",
    "rating": "4.9",
    "download_url": "#"
  },
  {
    "id": "app-2",
    "title": "কুইজ মাস্টার বাংলাদেশ",
    "description": "সাধারণ জ্ঞান বাড়িয়ে পুরস্কার ও মোবাইল রিচার্জ জেতার সুযোগ।",
    "icon": "Trophy",
    "rating": "4.8",
    "download_url": "#"
  },
  {
    "id": "app-3",
    "title": "ভিডিও রিওয়ার্ড হাব",
    "description": "ভিডিও কনটেন্ট দেখে ও চ্যানেল সাবস্ক্রাইব করে পয়েন্ট অর্জন করুন।",
    "icon": "Video",
    "rating": "4.7",
    "download_url": "#"
  }
]'::jsonb;

-- Grant admin write access to support_settings
drop policy if exists support_settings_admin_all on public.support_settings;
create policy support_settings_admin_all on public.support_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select on public.support_settings to anon, authenticated;
grant insert, update, delete on public.support_settings to authenticated;

-- Ensure payment_accounts can be updated or read by admin
drop policy if exists payment_accounts_admin_all on public.payment_accounts;
create policy payment_accounts_admin_all on public.payment_accounts
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update on public.payment_accounts to authenticated;

-- 3. Admin User Override RPC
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
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null then raise exception 'user_id_required'; end if;

  -- Update profile
  update public.profiles
  set full_name = coalesce(trim(p_full_name), full_name),
      phone = coalesce(trim(p_phone), phone),
      is_activated = coalesce(p_is_activated, is_activated),
      is_banned = coalesce(p_is_banned, is_banned)
  where id = p_user_id;

  -- Update payment account if provided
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
grant execute on function public.admin_update_user_profile to authenticated;

-- 4. Campaign Edit and Delete RPCs
create or replace function public.admin_update_campaign(
  p_campaign_id uuid,
  p_title text,
  p_description text,
  p_campaign_type text,
  p_start_time timestamptz,
  p_end_time timestamptz,
  p_total_winners integer,
  p_prizes jsonb,
  p_status text
)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;

  update public.referral_campaigns
  set title = trim(p_title),
      description = trim(p_description),
      campaign_type = p_campaign_type,
      start_time = p_start_time,
      end_time = p_end_time,
      total_winners = p_total_winners,
      prizes = p_prizes,
      status = p_status
  where id = p_campaign_id;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'update_campaign', 'referral_campaign', p_campaign_id, jsonb_build_object('title', p_title));
end;
$$;
grant execute on function public.admin_update_campaign to authenticated;

create or replace function public.admin_delete_campaign(p_campaign_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;

  delete from public.campaign_winners where campaign_id = p_campaign_id;
  delete from public.referral_campaigns where id = p_campaign_id;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'delete_campaign', 'referral_campaign', p_campaign_id, '{}'::jsonb);
end;
$$;
grant execute on function public.admin_delete_campaign to authenticated;

-- 5. Atomic Settings Save RPC
create or replace function public.admin_save_all_settings(p_payload jsonb)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;

  -- 1. Update business settings
  insert into public.app_business_settings (
    id, activation_fee_paisa, referral_commission_paisa,
    withdrawal_commission_percent, minimum_withdrawal_paisa,
    cashout_charge_per_thousand, updated_at, updated_by
  )
  values (
    'primary',
    coalesce((p_payload->>'activation_fee_paisa')::bigint, 10000),
    coalesce((p_payload->>'referral_commission_paisa')::bigint, 7500),
    coalesce((p_payload->>'withdrawal_commission_percent')::numeric, 25.00),
    coalesce((p_payload->>'minimum_withdrawal_paisa')::bigint, 10000),
    coalesce((p_payload->>'cashout_charge_per_thousand')::numeric, 18.50),
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set activation_fee_paisa = excluded.activation_fee_paisa,
      referral_commission_paisa = excluded.referral_commission_paisa,
      withdrawal_commission_percent = excluded.withdrawal_commission_percent,
      minimum_withdrawal_paisa = excluded.minimum_withdrawal_paisa,
      cashout_charge_per_thousand = excluded.cashout_charge_per_thousand,
      updated_at = now(),
      updated_by = auth.uid();

  -- 2. Update support settings
  insert into public.support_settings (
    id, bkash_number, nagad_number, rocket_number, gateway_mode,
    activation_instruction_text,
    telegram_url, whatsapp_url, apk_download_url,
    developer_name, developer_title, developer_bio,
    developer_photo_url, developer_youtube_url, developer_facebook_url,
    app_logo_url,
    more_apps, updated_at, updated_by
  )
  values (
    'primary',
    nullif(trim(p_payload->>'bkash_number'), ''),
    nullif(trim(p_payload->>'nagad_number'), ''),
    nullif(trim(p_payload->>'rocket_number'), ''),
    coalesce(p_payload->>'gateway_mode', 'personal'),
    coalesce(nullif(trim(p_payload->>'activation_instruction_text'), ''), 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।'),
    nullif(trim(p_payload->>'telegram_url'), ''),
    nullif(trim(p_payload->>'whatsapp_url'), ''),
    nullif(trim(p_payload->>'apk_download_url'), ''),
    coalesce(p_payload->>'developer_name', 'Nazim Uddin'),
    coalesce(p_payload->>'developer_title', 'Senior Full-Stack Developer'),
    coalesce(p_payload->>'developer_bio', 'প্রফেশনাল আর্নিং ও রিওয়ার্ড প্ল্যাটফর্ম ডেভেলপার।'),
    nullif(trim(p_payload->>'developer_photo_url'), ''),
    nullif(trim(p_payload->>'developer_youtube_url'), ''),
    nullif(trim(p_payload->>'developer_facebook_url'), ''),
    nullif(trim(p_payload->>'app_logo_url'), ''),
    coalesce(p_payload->'more_apps', '[]'::jsonb),
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set bkash_number = excluded.bkash_number,
      nagad_number = excluded.nagad_number,
      rocket_number = excluded.rocket_number,
      gateway_mode = excluded.gateway_mode,
      activation_instruction_text = excluded.activation_instruction_text,
      telegram_url = excluded.telegram_url,
      whatsapp_url = excluded.whatsapp_url,
      apk_download_url = excluded.apk_download_url,
      developer_name = excluded.developer_name,
      developer_title = excluded.developer_title,
      developer_bio = excluded.developer_bio,
      developer_photo_url = excluded.developer_photo_url,
      developer_youtube_url = excluded.developer_youtube_url,
      developer_facebook_url = excluded.developer_facebook_url,
      app_logo_url = excluded.app_logo_url,
      more_apps = excluded.more_apps,
      updated_at = now(),
      updated_by = auth.uid();

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'save_all_settings', 'settings', null, p_payload);
end;
$$;
grant execute on function public.admin_save_all_settings to authenticated;
