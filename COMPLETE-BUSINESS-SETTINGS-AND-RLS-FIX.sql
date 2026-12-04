-- ====================================================================
-- হাত খরচ (Earn App) — COMPLETE DATABASE TABLES, RLS & SETTINGS FIX
-- ====================================================================
-- এই স্ক্রিপ্টটি Supabase Dashboard > SQL Editor-এ সম্পূর্ণ পেস্ট করে "Run" করুন।
-- এটি সমস্ত প্রয়োজনীয় টেবিল তৈরি/নিশ্চিত করবে, RLS পলিসি ঠিক করবে,
-- এবং অ্যাডমিন প্যানেল থেকে ব্যবসার সেটিংস সরাসরি ডাটাবেজে সেভ নিশ্চিত করবে।

-- ১. হেল্পার ফাংশন: is_admin() নিশ্চিতকরণ
create or replace function public.is_admin()
returns boolean
language sql
security definer
stable
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

grant execute on function public.is_admin() to authenticated, anon;

-- ২. স্কিমা এক্সেস পারমিশন
grant usage on schema public to anon, authenticated;

-- ৩. প্রয়োজনীয় সমস্ত টেবিল নিশ্চিতকরণ
-- ৩.১ profiles টেবিল
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  phone text,
  role text default 'user',
  referral_code text,
  is_activated boolean default false,
  is_banned boolean default false,
  avatar_url text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists updated_at timestamptz default now();

-- ৩.২ app_business_settings (ব্যবসার সেটিংস টেবিল)
create table if not exists public.app_business_settings (
  id text primary key check (id = 'primary'),
  activation_fee_paisa bigint default 10000,
  referral_commission_paisa bigint default 7500,
  withdrawal_commission_percent numeric default 25.00,
  minimum_withdrawal_paisa bigint default 10000,
  cashout_charge_per_thousand numeric default 18.50,
  maintenance_mode boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now(),
  updated_by uuid references public.profiles(id)
);
alter table public.app_business_settings add column if not exists cashout_charge_per_thousand numeric default 18.50;
alter table public.app_business_settings add column if not exists maintenance_mode boolean default false;
insert into public.app_business_settings (id) values ('primary') on conflict (id) do nothing;

-- ৩.৩ support_settings (পেমেন্ট নম্বর, ডাউনলোড লিংক ও সাপোর্ট সেটিংস)
create table if not exists public.support_settings (
  id text primary key check (id = 'primary'),
  bkash_number text,
  nagad_number text,
  rocket_number text,
  gateway_mode text default 'personal',
  activation_instruction_text text default 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।',
  apk_download_url text,
  telegram_url text,
  whatsapp_url text,
  developer_name text default 'Nazim Uddin',
  developer_title text default 'Senior Full-Stack Developer',
  developer_bio text default 'প্রফেশনাল আর্নিং ও রিওয়ার্ড প্ল্যাটফর্ম ডেভেলপার।',
  developer_photo_url text,
  developer_youtube_url text default 'https://youtube.com',
  developer_facebook_url text default 'https://facebook.com',
  developer_whatsapp_url text,
  app_logo_url text,
  more_apps jsonb default '[]'::jsonb,
  updated_at timestamptz default now(),
  updated_by uuid references public.profiles(id)
);
alter table public.support_settings add column if not exists bkash_number text;
alter table public.support_settings add column if not exists nagad_number text;
alter table public.support_settings add column if not exists rocket_number text;
alter table public.support_settings add column if not exists gateway_mode text default 'personal';
alter table public.support_settings add column if not exists activation_instruction_text text default 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।';
alter table public.support_settings add column if not exists apk_download_url text;
alter table public.support_settings add column if not exists developer_whatsapp_url text;
alter table public.support_settings add column if not exists app_logo_url text;
insert into public.support_settings (id) values ('primary') on conflict (id) do nothing;

-- ৩.৪ activation_requests
create table if not exists public.activation_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  fee_amount bigint not null default 10000,
  provider text not null default 'bKash',
  sender_number text not null,
  trx_id text not null,
  status text not null default 'pending',
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id)
);

-- ৩.৫ withdrawal_requests
create table if not exists public.withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount bigint not null default 10000,
  net_amount bigint,
  admin_fee bigint default 0,
  payment_provider text not null default 'bKash',
  account_number text not null,
  status text not null default 'requested',
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id)
);

-- ৩.৬ tasks
create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  reward_amount bigint not null default 500,
  cooldown_hours integer not null default 24,
  is_active boolean not null default true,
  category text,
  created_at timestamptz not null default now()
);

-- ৩.৭ task_submissions
create table if not exists public.task_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete cascade,
  status text not null default 'submitted',
  review_note text,
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id)
);

-- ৩.৮ referral_relationships
create table if not exists public.referral_relationships (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- ৩.৯ referral_commissions
create table if not exists public.referral_commissions (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null references public.profiles(id) on delete cascade,
  amount bigint not null default 7500,
  status text not null default 'approved',
  created_at timestamptz not null default now()
);

-- ৩.১০ support_tickets
create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete set null,
  subject text not null,
  message text not null,
  status text not null default 'open',
  created_at timestamptz not null default now()
);

-- ৩.১১ referral_campaigns & campaign_winners
create table if not exists public.referral_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text,
  campaign_type text not null default 'monthly',
  start_time timestamptz not null default now(),
  end_time timestamptz not null default (now() + interval '30 days'),
  total_winners integer not null default 3,
  prizes jsonb not null default '[]'::jsonb,
  status text not null default 'active',
  created_at timestamptz not null default now()
);

create table if not exists public.campaign_winners (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.referral_campaigns(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rank integer not null,
  prize text not null,
  prize_amount_paisa bigint,
  payout_status text not null default 'pending',
  created_at timestamptz not null default now()
);

-- ৩.১২ wallets (Dual Balance System: active_balance & refer_balance)
create table if not exists public.wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  available_balance bigint not null default 0,
  active_balance bigint not null default 0,
  refer_balance bigint not null default 0,
  pending_balance bigint not null default 0,
  lifetime_earnings bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.wallets add column if not exists active_balance bigint not null default 0;
alter table public.wallets add column if not exists refer_balance bigint not null default 0;

-- ৪. টেবিল পারমিশন প্রদান (Table Level Grants)
grant select on table public.profiles to authenticated, anon;
grant select on table public.app_business_settings to authenticated, anon;
grant select on table public.support_settings to authenticated, anon;
grant select on table public.tasks to authenticated, anon;
grant select on table public.referral_campaigns to authenticated, anon;
grant select on table public.campaign_winners to authenticated, anon;

grant select on table public.activation_requests to authenticated;
grant select on table public.withdrawal_requests to authenticated;
grant select on table public.task_submissions to authenticated;
grant select on table public.referral_relationships to authenticated;
grant select on table public.referral_commissions to authenticated;
grant select on table public.support_tickets to authenticated;
grant select on table public.wallets to authenticated;

grant insert, update, delete on table public.app_business_settings to authenticated;
grant insert, update, delete on table public.support_settings to authenticated;
grant insert, update, delete on table public.tasks to authenticated;
grant insert, update, delete on table public.referral_campaigns to authenticated;
grant insert, update, delete on table public.campaign_winners to authenticated;
grant insert, update on table public.profiles to authenticated;
grant insert, update on table public.activation_requests to authenticated;
grant insert, update on table public.withdrawal_requests to authenticated;

-- ৫. Row Level Security (RLS) পলিসি কনফিগারেশন
alter table public.profiles enable row level security;
alter table public.app_business_settings enable row level security;
alter table public.support_settings enable row level security;
alter table public.activation_requests enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.tasks enable row level security;
alter table public.task_submissions enable row level security;
alter table public.referral_relationships enable row level security;
alter table public.referral_commissions enable row level security;
alter table public.support_tickets enable row level security;
alter table public.referral_campaigns enable row level security;
alter table public.campaign_winners enable row level security;
alter table public.wallets enable row level security;

-- ৫.১ app_business_settings পলিসি (সবার পড়ার এবং অ্যাডমিনের লেখার অনুমতি)
drop policy if exists business_settings_read on public.app_business_settings;
create policy business_settings_read on public.app_business_settings
  for select to anon, authenticated using (true);

drop policy if exists business_settings_admin_all on public.app_business_settings;
create policy business_settings_admin_all on public.app_business_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ৫.২ support_settings পলিসি
drop policy if exists support_settings_read on public.support_settings;
create policy support_settings_read on public.support_settings
  for select to anon, authenticated using (true);

drop policy if exists support_settings_admin_all on public.support_settings;
create policy support_settings_admin_all on public.support_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ৫.৩ অ্যাডমিনের জন্য সমস্ত টেবিলে SELECT পলিসি
do $$
declare
  tbl text;
begin
  for tbl in select unnest(array[
    'profiles', 'activation_requests', 'withdrawal_requests',
    'referral_relationships', 'tasks', 'task_submissions',
    'referral_commissions', 'support_tickets', 'wallets',
    'referral_campaigns', 'campaign_winners'
  ]) loop
    execute format('drop policy if exists admin_select_%I on public.%I', tbl, tbl);
    execute format('create policy admin_select_%I on public.%I for select to authenticated using (public.is_admin())', tbl, tbl);
  end loop;
end $$;

-- ৫.৪ সাধারণ ইউজারদের সেলফ-এক্সেস পলিসি
drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated using (true);

drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists activation_select_own on public.activation_requests;
create policy activation_select_own on public.activation_requests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists withdrawal_select_own on public.withdrawal_requests;
create policy withdrawal_select_own on public.withdrawal_requests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists tasks_read_all on public.tasks;
create policy tasks_read_all on public.tasks
  for select to anon, authenticated using (true);

-- ৬. সার্ভার-সাইড সেটিংস সেভ RPC (SECURITY DEFINER)
create or replace function public.admin_save_all_settings(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_act_fee bigint;
  v_ref_comm bigint;
  v_with_percent numeric;
  v_min_with bigint;
  v_cashout_charge numeric;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  v_act_fee := coalesce((p_payload->>'activation_fee_paisa')::bigint, 10000);
  v_ref_comm := coalesce((p_payload->>'referral_commission_paisa')::bigint, 7500);
  v_with_percent := coalesce((p_payload->>'withdrawal_commission_percent')::numeric, 25.00);
  v_min_with := coalesce((p_payload->>'minimum_withdrawal_paisa')::bigint, 10000);
  v_cashout_charge := coalesce((p_payload->>'cashout_charge_per_thousand')::numeric, 18.50);

  -- 1. app_business_settings আপডেট
  insert into public.app_business_settings (
    id, activation_fee_paisa, referral_commission_paisa,
    withdrawal_commission_percent, minimum_withdrawal_paisa,
    cashout_charge_per_thousand, updated_at, updated_by
  )
  values (
    'primary',
    v_act_fee,
    v_ref_comm,
    v_with_percent,
    v_min_with,
    v_cashout_charge,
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

  -- 2. support_settings আপডেট (ডাউনলোড লিংক ও পেমেন্ট নম্বরসহ)
  insert into public.support_settings (
    id, bkash_number, nagad_number, rocket_number, gateway_mode,
    activation_instruction_text,
    telegram_url, whatsapp_url, apk_download_url,
    developer_name, developer_title, developer_bio,
    developer_photo_url, developer_youtube_url, developer_facebook_url,
    developer_whatsapp_url, app_logo_url,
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
    nullif(trim(p_payload->>'developer_whatsapp_url'), ''),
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
      app_logo_url = excluded.app_logo_url,
      more_apps = excluded.more_apps,
      updated_at = now(),
      updated_by = auth.uid();

  return jsonb_build_object('success', true);
end;
$$;

revoke all on function public.admin_save_all_settings(jsonb) from public;
grant execute on function public.admin_save_all_settings(jsonb) to authenticated;

-- ৭. ফলাফল প্রদর্শন
select 'All database tables, RLS policies, and admin_save_all_settings RPC successfully configured!' as status;
