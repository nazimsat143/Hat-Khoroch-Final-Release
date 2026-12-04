-- 20261031_developer_profile_expansion.sql
-- Adds rich developer section profile, project metadata, social links, support numbers, and footer customizations

alter table public.support_settings add column if not exists developer_whatsapp_url text default '+880 1717 234567';
alter table public.support_settings add column if not exists developer_telegram_url text default 'https://t.me/HatKhorochOfficial';
alter table public.support_settings add column if not exists developer_tiktok_url text default 'https://tiktok.com/@hatkhoroch';
alter table public.support_settings add column if not exists developer_website_url text default 'https://hatkhoroch.netlify.app';

alter table public.support_settings add column if not exists project_name text default 'হাত খরচ';
alter table public.support_settings add column if not exists project_version text default 'v1.0.0';
alter table public.support_settings add column if not exists project_location text default 'Bangladesh';
alter table public.support_settings add column if not exists project_mission text default 'Better Earning for All';

alter table public.support_settings add column if not exists support_notice_text text default 'কোনো সমস্যা, প্রশ্ন বা পরামর্শ থাকলে নিচের মাধ্যমে যোগাযোগ করুন।';
alter table public.support_settings add column if not exists support_whatsapp_number text default '+880 1717 234567';
alter table public.support_settings add column if not exists support_telegram_username text default '@HatKhorochSupport';

alter table public.support_settings add column if not exists footer_text text default 'আপনার ভালোবাসাই আমাদের অনুপ্রেরণা';
alter table public.support_settings add column if not exists footer_subtext text default '— Thank You for Being with Hat Khoroch ❤️ —';

-- Update admin_save_all_settings function to persist all developer & support properties
create or replace function public.admin_save_all_settings(p_payload jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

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
    coalesce((p_payload->>'withdrawal_commission_percent')::numeric, 25),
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

  -- 2. Update support & developer settings
  insert into public.support_settings (
    id, bkash_number, nagad_number, rocket_number, gateway_mode,
    activation_instruction_text,
    telegram_url, whatsapp_url, apk_download_url,
    developer_name, developer_title, developer_bio,
    developer_photo_url, developer_youtube_url, developer_facebook_url,
    developer_whatsapp_url, developer_telegram_url, developer_tiktok_url, developer_website_url,
    project_name, project_version, project_location, project_mission,
    support_notice_text, support_whatsapp_number, support_telegram_username,
    footer_text, footer_subtext,
    app_logo_url, more_apps, updated_at, updated_by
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
    coalesce(p_payload->>'developer_name', 'Md Nazim'),
    coalesce(p_payload->>'developer_title', 'Founder & Developer'),
    coalesce(p_payload->>'developer_bio', 'আমি Md Nazim, এই “হাত খরচ” অ্যাপটির তৈরিকার ও ডেভেলপার। আমার লক্ষ্য হলো, সবার জন্য একটি নিরাপদ, সহজ এবং বিশ্বাসযোগ্য আর্নিং প্ল্যাটফর্ম তৈরি করা, যেখানে সবাই নিজের প্রতিদিনের অতিরিক্ত আয় করতে পারেন।'),
    nullif(trim(p_payload->>'developer_photo_url'), ''),
    nullif(trim(p_payload->>'developer_youtube_url'), ''),
    nullif(trim(p_payload->>'developer_facebook_url'), ''),
    nullif(trim(p_payload->>'developer_whatsapp_url'), ''),
    nullif(trim(p_payload->>'developer_telegram_url'), ''),
    nullif(trim(p_payload->>'developer_tiktok_url'), ''),
    nullif(trim(p_payload->>'developer_website_url'), ''),
    coalesce(p_payload->>'project_name', 'হাত খরচ'),
    coalesce(p_payload->>'project_version', 'v1.0.0'),
    coalesce(p_payload->>'project_location', 'Bangladesh'),
    coalesce(p_payload->>'project_mission', 'Better Earning for All'),
    coalesce(p_payload->>'support_notice_text', 'কোনো সমস্যা, প্রশ্ন বা পরামর্শ থাকলে নিচের মাধ্যমে যোগাযোগ করুন।'),
    coalesce(p_payload->>'support_whatsapp_number', '+880 1717 234567'),
    coalesce(p_payload->>'support_telegram_username', '@HatKhorochSupport'),
    coalesce(p_payload->>'footer_text', 'আপনার ভালোবাসাই আমাদের অনুপ্রেরণা'),
    coalesce(p_payload->>'footer_subtext', '— Thank You for Being with Hat Khoroch ❤️ —'),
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
      developer_whatsapp_url = excluded.developer_whatsapp_url,
      developer_telegram_url = excluded.developer_telegram_url,
      developer_tiktok_url = excluded.developer_tiktok_url,
      developer_website_url = excluded.developer_website_url,
      project_name = excluded.project_name,
      project_version = excluded.project_version,
      project_location = excluded.project_location,
      project_mission = excluded.project_mission,
      support_notice_text = excluded.support_notice_text,
      support_whatsapp_number = excluded.support_whatsapp_number,
      support_telegram_username = excluded.support_telegram_username,
      footer_text = excluded.footer_text,
      footer_subtext = excluded.footer_subtext,
      app_logo_url = excluded.app_logo_url,
      more_apps = excluded.more_apps,
      updated_at = now(),
      updated_by = auth.uid();

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'save_all_settings', 'settings', null, p_payload);
end;
$$;

grant execute on function public.admin_save_all_settings to authenticated;
