-- 20261113_complete_final_sync_and_features.sql
-- Audited & hardened consolidated idempotent migration for Hat Khoroch.
-- Safe to run on an existing Supabase project WITHOUT harming existing users, wallets, ledger, or referral records.
-- Wrapped in an explicit transaction so any error rolls back cleanly.

begin;

-- ============================================================
-- 0. CORE EXTENSION & ADMIN HELPER (MUST EXIST BEFORE RLS POLICIES)
-- ============================================================
create extension if not exists pgcrypto with schema extensions;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles where id = auth.uid() and role = 'admin'
  )
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- ============================================================
-- 1. STORAGE BUCKET: app-assets (with strict user folder isolation)
-- ============================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'app-assets',
  'app-assets',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml']
)
on conflict (id) do update
set public = true,
    file_size_limit = 5242880,
    allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/svg+xml'];

drop policy if exists "Public Access to App Assets" on storage.objects;
create policy "Public Access to App Assets" on storage.objects
  for select to public
  using (bucket_id = 'app-assets');

drop policy if exists "Authenticated Upload to App Assets" on storage.objects;
create policy "Authenticated Upload to App Assets" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'app-assets'
    and name !~ '\.\.'
    and (
      public.is_admin()
      or (
        split_part(name, '/', 1) = 'avatars'
        and split_part(name, '/', 2) = auth.uid()::text
      )
    )
  );

drop policy if exists "Authenticated Update to App Assets" on storage.objects;
create policy "Authenticated Update to App Assets" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'app-assets'
    and name !~ '\.\.'
    and (
      public.is_admin()
      or (
        split_part(name, '/', 1) = 'avatars'
        and split_part(name, '/', 2) = auth.uid()::text
      )
    )
  )
  with check (
    bucket_id = 'app-assets'
    and name !~ '\.\.'
    and (
      public.is_admin()
      or (
        split_part(name, '/', 1) = 'avatars'
        and split_part(name, '/', 2) = auth.uid()::text
      )
    )
  );

drop policy if exists "Authenticated Delete from App Assets" on storage.objects;
create policy "Authenticated Delete from App Assets" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'app-assets'
    and name !~ '\.\.'
    and (
      public.is_admin()
      or (
        split_part(name, '/', 1) = 'avatars'
        and split_part(name, '/', 2) = auth.uid()::text
      )
    )
  );

-- ============================================================
-- 2. APP_BUSINESS_SETTINGS & SUPPORT_SETTINGS COMPLETE COLUMNS + RLS
-- ============================================================
create table if not exists public.app_business_settings (
  id text primary key check (id = 'primary'),
  activation_fee_paisa bigint not null default 10000 check (activation_fee_paisa >= 0),
  referral_commission_paisa bigint not null default 7500 check (referral_commission_paisa >= 0),
  withdrawal_commission_percent numeric(5,2) not null default 25.00 check (withdrawal_commission_percent >= 0 and withdrawal_commission_percent <= 100),
  minimum_withdrawal_paisa bigint not null default 10000 check (minimum_withdrawal_paisa > 0),
  cashout_charge_per_thousand numeric default 18.50,
  maintenance_mode boolean not null default false,
  created_at timestamptz default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);

alter table public.app_business_settings add column if not exists cashout_charge_per_thousand numeric default 18.50;
alter table public.app_business_settings add column if not exists maintenance_mode boolean not null default false;
alter table public.app_business_settings add column if not exists created_at timestamptz default now();
alter table public.app_business_settings add column if not exists updated_at timestamptz default now();
alter table public.app_business_settings add column if not exists updated_by uuid references public.profiles(id);

insert into public.app_business_settings (id) values ('primary') on conflict (id) do nothing;

alter table public.app_business_settings enable row level security;
grant select on public.app_business_settings to anon, authenticated;
grant insert, update, delete on public.app_business_settings to authenticated;

drop policy if exists business_settings_read on public.app_business_settings;
create policy business_settings_read on public.app_business_settings
  for select to anon, authenticated using (true);

drop policy if exists business_settings_admin_write on public.app_business_settings;
drop policy if exists business_settings_admin_all on public.app_business_settings;
drop policy if exists admin_manage_business_settings on public.app_business_settings;
create policy business_settings_admin_all on public.app_business_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Support settings schema completeness
alter table public.support_settings drop constraint if exists support_telegram_https;
alter table public.support_settings drop constraint if exists support_whatsapp_https;
alter table public.support_settings drop constraint if exists support_apk_https;

alter table public.support_settings add column if not exists bkash_number text;
alter table public.support_settings add column if not exists nagad_number text;
alter table public.support_settings add column if not exists rocket_number text;
alter table public.support_settings add column if not exists deposit_bkash_number text;
alter table public.support_settings add column if not exists deposit_nagad_number text;
alter table public.support_settings add column if not exists deposit_rocket_number text;
alter table public.support_settings add column if not exists gateway_mode text default 'personal';
alter table public.support_settings add column if not exists activation_instruction_text text default 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।';

alter table public.support_settings add column if not exists app_logo_url text default '';
alter table public.support_settings add column if not exists app_icon_url text default '';
alter table public.support_settings add column if not exists app_tagline text default 'কাজ করুন, শিখুন, আয় করুন';
alter table public.support_settings add column if not exists referral_poster_url text default '';

alter table public.support_settings add column if not exists developer_name text default 'মোঃ নাজিম হোসেন';
alter table public.support_settings add column if not exists developer_title text default 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার';
alter table public.support_settings add column if not exists developer_bio text default 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা।';
alter table public.support_settings add column if not exists developer_email text default '';
alter table public.support_settings add column if not exists developer_photo_url text default '';
alter table public.support_settings add column if not exists developer_youtube_url text default 'https://youtube.com';
alter table public.support_settings add column if not exists developer_facebook_url text default 'https://facebook.com';
alter table public.support_settings add column if not exists developer_whatsapp_url text default '+880 1717 234567';
alter table public.support_settings add column if not exists developer_telegram_url text default 'https://t.me/HatKhorochOfficial';
alter table public.support_settings add column if not exists developer_tiktok_url text default 'https://tiktok.com/@hatkhoroch';
alter table public.support_settings add column if not exists developer_website_url text default 'https://hatkhoroch.netlify.app';

alter table public.support_settings add column if not exists project_name text default 'হাত খরচ';
alter table public.support_settings add column if not exists project_version text default 'v1.0.0';
alter table public.support_settings add column if not exists project_location text default 'Bangladesh';
alter table public.support_settings add column if not exists project_mission text default 'Better Earning for All';

alter table public.support_settings add column if not exists support_notice_text text default 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।';
alter table public.support_settings add column if not exists support_whatsapp_number text default '+880 1717 234567';
alter table public.support_settings add column if not exists support_telegram_username text default '@HatKhorochSupport';
alter table public.support_settings add column if not exists support_email text default '';
alter table public.support_settings add column if not exists support_phone text default '';

alter table public.support_settings add column if not exists footer_text text default 'Hat Khoroch - Pocket Money';
alter table public.support_settings add column if not exists footer_subtext text default 'স্মার্ট অ্যাপ, স্মার্ট উপার্জন!';
alter table public.support_settings add column if not exists more_apps jsonb default '[]'::jsonb;

alter table public.support_settings add column if not exists pwa_latest_version text default '1.0.0';
alter table public.support_settings add column if not exists pwa_update_title text default '';
alter table public.support_settings add column if not exists pwa_update_description text default '';
alter table public.support_settings add column if not exists pwa_new_features text default '';
alter table public.support_settings add column if not exists pwa_bug_fixes text default '';
alter table public.support_settings add column if not exists pwa_update_url text default '';
alter table public.support_settings add column if not exists pwa_update_mandatory boolean not null default false;
alter table public.support_settings add column if not exists pwa_update_published boolean not null default false;
alter table public.support_settings add column if not exists pwa_updated_at timestamptz default now();

alter table public.support_settings add column if not exists apk_latest_version text default '1.0.0';
alter table public.support_settings add column if not exists apk_version_code integer not null default 1;
alter table public.support_settings add column if not exists apk_update_title text default '';
alter table public.support_settings add column if not exists apk_update_description text default '';
alter table public.support_settings add column if not exists apk_update_mandatory boolean not null default false;
alter table public.support_settings add column if not exists apk_update_published boolean not null default false;
alter table public.support_settings add column if not exists apk_updated_at timestamptz default now();

alter table public.support_settings add column if not exists admin_latest_version text default '1.0.0';
alter table public.support_settings add column if not exists admin_apk_version_code integer not null default 1;
alter table public.support_settings add column if not exists admin_update_title text default '';
alter table public.support_settings add column if not exists admin_update_description text default '';
alter table public.support_settings add column if not exists admin_update_url text default '';
alter table public.support_settings add column if not exists admin_apk_download_url text default '';
alter table public.support_settings add column if not exists admin_update_mandatory boolean not null default false;
alter table public.support_settings add column if not exists admin_update_published boolean not null default false;
alter table public.support_settings add column if not exists admin_updated_at timestamptz default now();

insert into public.support_settings (id) values ('primary') on conflict (id) do nothing;

alter table public.support_settings enable row level security;
grant select on public.support_settings to anon, authenticated;
grant insert, update, delete on public.support_settings to authenticated;

drop policy if exists support_settings_read on public.support_settings;
create policy support_settings_read on public.support_settings
  for select to anon, authenticated using (true);

drop policy if exists admin_manage_support_settings on public.support_settings;
drop policy if exists support_settings_admin_all on public.support_settings;
create policy support_settings_admin_all on public.support_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- ============================================================
-- 3. PROFILES: AVATAR_URL, BIO & UNAMBIGUOUS SELF-UPDATE RPC
-- ============================================================
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists bio text default '';
alter table public.profiles add column if not exists share_referral_identity boolean not null default true;
alter table public.profiles add column if not exists updated_at timestamptz default now();

revoke update on public.profiles from authenticated;
grant update (full_name, avatar_url, bio, share_referral_identity, updated_at) on public.profiles to authenticated;

drop policy if exists profiles_update_own_name on public.profiles;
drop policy if exists profiles_update_own on public.profiles;
create policy profiles_update_own on public.profiles
  for update to authenticated
  using (id = auth.uid())
  with check (id = auth.uid());

drop policy if exists profiles_admin_update on public.profiles;
create policy profiles_admin_update on public.profiles
  for update to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- CRITICAL: Drop old 2-arg overload so PostgreSQL has zero PGRST203 overload ambiguity
drop function if exists public.update_user_profile(text, text);

create or replace function public.update_user_profile(
  p_full_name text,
  p_avatar_url text default null,
  p_bio text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user_id uuid := auth.uid();
  v_name text;
begin
  if v_user_id is null then
    raise exception 'not_authenticated';
  end if;

  v_name := trim(coalesce(p_full_name, ''));
  if length(v_name) = 0 then
    raise exception 'নাম খালি রাখা যাবে না।';
  end if;

  update public.profiles
  set
    full_name = left(v_name, 120),
    avatar_url = coalesce(nullif(trim(p_avatar_url), ''), avatar_url),
    bio = case when p_bio is not null then left(trim(p_bio), 300) else bio end,
    updated_at = now()
  where id = v_user_id;

  if not found then
    raise exception 'profile_not_found';
  end if;

  return jsonb_build_object(
    'success', true,
    'full_name', left(v_name, 120)
  );
end;
$$;

revoke all on function public.update_user_profile(text, text, text) from public, anon;
grant execute on function public.update_user_profile(text, text, text) to authenticated;

-- Ensure admin_update_user_profile exists safely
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
  set full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
      phone = coalesce(nullif(trim(p_phone), ''), phone),
      is_activated = coalesce(p_is_activated, is_activated),
      is_banned = coalesce(p_is_banned, is_banned),
      updated_at = now()
  where id = p_user_id;

  if p_payment_provider is not null and p_payment_number is not null and trim(p_payment_number) <> '' then
    insert into public.payment_accounts (user_id, provider, account_number, is_locked)
    values (p_user_id, p_payment_provider, trim(p_payment_number), true)
    on conflict (user_id) do update
    set provider = excluded.provider,
        account_number = excluded.account_number;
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

revoke all on function public.admin_update_user_profile(uuid, text, text, boolean, boolean, text, text) from public, anon;
grant execute on function public.admin_update_user_profile(uuid, text, text, boolean, boolean, text, text) to authenticated;

-- ============================================================
-- 4. DEPOSIT_REQUESTS, WALLETS DUAL-BALANCE BACKFILL & LEDGER CONSTRAINTS
-- ============================================================
create table if not exists public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_paisa bigint not null check (amount_paisa > 0),
  provider text not null check (provider in ('bKash','Nagad','Rocket')),
  sender_number text not null check (sender_number ~ '^01[3-9][0-9]{8}$'),
  trx_id text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id)
);

create unique index if not exists deposit_requests_trx_id_unique on public.deposit_requests (lower(trx_id));
create index if not exists deposit_requests_user_created_idx on public.deposit_requests(user_id, created_at desc);
create index if not exists deposit_requests_status_idx on public.deposit_requests(status);

alter table public.deposit_requests enable row level security;
grant select, insert on public.deposit_requests to authenticated;

drop policy if exists deposit_select_own on public.deposit_requests;
create policy deposit_select_own on public.deposit_requests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists deposit_insert_own on public.deposit_requests;
create policy deposit_insert_own on public.deposit_requests
  for insert to authenticated with check (user_id = auth.uid() and status = 'pending');

drop policy if exists admin_select_deposit_requests on public.deposit_requests;
create policy admin_select_deposit_requests on public.deposit_requests
  for select to authenticated using (public.is_admin());

drop policy if exists admin_all_deposit_requests on public.deposit_requests;
create policy admin_all_deposit_requests on public.deposit_requests
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

do $$
begin
  alter publication supabase_realtime add table public.deposit_requests;
exception when others then null;
end $$;

-- Dual-balance wallet columns with non-negative bounds
alter table public.wallets add column if not exists active_balance bigint not null default 0;
alter table public.wallets add column if not exists refer_balance bigint not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'wallets_active_balance_check' and conrelid = 'public.wallets'::regclass
  ) then
    alter table public.wallets add constraint wallets_active_balance_check check (active_balance >= 0);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'wallets_refer_balance_check' and conrelid = 'public.wallets'::regclass
  ) then
    alter table public.wallets add constraint wallets_refer_balance_check check (refer_balance >= 0);
  end if;
end $$;

-- Clean transaction_ledger types (gaming removed)
alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger
  add constraint transaction_ledger_transaction_type_check
  check (transaction_type in (
    'task_reward',
    'referral_commission',
    'withdrawal',
    'withdrawal_reversal',
    'admin_adjustment',
    'deposit',
    'activation'
  ));

-- SAFE NON-DESTRUCTIVE BACKFILL:
-- Only initializes active_balance & refer_balance for pre-existing wallets where both are still 0
-- and available_balance > 0. Never modifies available_balance, pending_balance, or lifetime_earnings.
update public.wallets w
set
  active_balance = calc.new_active,
  refer_balance = greatest(0, w.available_balance - calc.new_active),
  updated_at = now()
from (
  select
    w2.user_id,
    least(
      w2.available_balance,
      greatest(
        0,
        coalesce((
          select sum(d.amount_paisa)
          from public.deposit_requests d
          where d.user_id = w2.user_id and d.status = 'approved'
        ), 0)
        - coalesce((
          select sum(abs(l.amount))
          from public.transaction_ledger l
          where l.user_id = w2.user_id and l.transaction_type = 'activation'
        ), 0)
      )
    ) as new_active
  from public.wallets w2
  where w2.active_balance = 0
    and w2.refer_balance = 0
    and w2.available_balance > 0
) calc
where w.user_id = calc.user_id;

-- ============================================================
-- 5. SYNCHRONIZED FINANCIAL RPCs (DEPOSIT, ACTIVATION, TASKS, WITHDRAWAL)
-- ============================================================

-- 5A. Deposit Review RPC (idempotent, updates available_balance + active_balance)
create or replace function public.admin_review_deposit_request(
  p_request_id uuid,
  p_approved boolean,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.deposit_requests%rowtype;
  v_idem text;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select * into v_req
  from public.deposit_requests
  where id = p_request_id
  for update;

  if not found then
    raise exception 'request_not_found';
  end if;

  if v_req.status <> 'pending' then
    raise exception 'request_already_processed';
  end if;

  if coalesce(v_req.amount_paisa, 0) <= 0 then
    raise exception 'invalid_deposit_amount';
  end if;

  v_idem := 'deposit:' || v_req.id::text;

  if p_approved then
    if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'deposit_already_credited';
    end if;

    insert into public.wallets (user_id, available_balance, active_balance, refer_balance)
    values (v_req.user_id, v_req.amount_paisa, v_req.amount_paisa, 0)
    on conflict (user_id) do update
    set available_balance = public.wallets.available_balance + v_req.amount_paisa,
        active_balance = coalesce(public.wallets.active_balance, 0) + v_req.amount_paisa,
        updated_at = now();

    update public.deposit_requests
    set status = 'approved',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        admin_note = left(coalesce(p_admin_note, 'Approved by Admin'), 500)
    where id = p_request_id;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_req.user_id,
      v_req.amount_paisa,
      'available',
      'deposit',
      'ডিপোজিট / অ্যাড মানি ক্রেডিট (' || v_req.provider || ' - ' || v_req.trx_id || ')',
      v_req.id,
      v_idem
    )
    on conflict (idempotency_key) do nothing;

    insert into public.notifications (user_id, title, body)
    values (
      v_req.user_id,
      'ডিপোজিট সফল হয়েছে',
      'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' ডিপোজিট সফলভাবে মূল ব্যালেন্সে যুক্ত করা হয়েছে।'
    );

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'deposit_approved',
      'deposit_request',
      v_req.id,
      jsonb_build_object('user_id', v_req.user_id, 'amount_paisa', v_req.amount_paisa, 'trx_id', v_req.trx_id)
    );
  else
    update public.deposit_requests
    set status = 'rejected',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        admin_note = left(coalesce(p_admin_note, 'Rejected by Admin'), 500)
    where id = p_request_id;

    insert into public.notifications (user_id, title, body)
    values (
      v_req.user_id,
      'ডিপোজিট বাতিল হয়েছে',
      'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' ডিপোজিট অনুরোধ বাতিল করা হয়েছে। কারণ: ' || coalesce(p_admin_note, 'যাচাই করা যায়নি বা ভুল TrxID')
    );

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'deposit_rejected',
      'deposit_request',
      v_req.id,
      jsonb_build_object('user_id', v_req.user_id, 'amount_paisa', v_req.amount_paisa, 'reason', left(coalesce(p_admin_note, ''), 500))
    );
  end if;
end;
$$;

revoke all on function public.admin_review_deposit_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_deposit_request(uuid, boolean, text) to authenticated;

-- 5B. Atomic Instant Account Activation from Main Balance (active_balance)
create or replace function public.activate_account_with_main_balance()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_w public.wallets%rowtype;
  v_fee bigint := 10000;
  v_comm bigint := 7500;
  v_rel public.referral_relationships%rowtype;
  v_commission_id uuid;
  v_idem text;
  v_ref_idem text;
  v_new_active bigint;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found';
  end if;
  if coalesce(v_prof.is_banned, false) then
    raise exception 'banned_user_cannot_be_activated';
  end if;
  if coalesce(v_prof.is_activated, false) then
    raise exception 'already_activated';
  end if;

  select coalesce(activation_fee_paisa, 10000), coalesce(referral_commission_paisa, 7500)
    into v_fee, v_comm
  from public.app_business_settings
  where id = 'primary';

  v_fee := coalesce(v_fee, 10000);
  v_comm := coalesce(v_comm, 7500);

  select * into v_w from public.wallets where user_id = v_uid for update;
  if not found then
    raise exception 'wallet_not_found';
  end if;

  if coalesce(v_w.active_balance, 0) < v_fee then
    raise exception 'insufficient_main_balance';
  end if;

  v_idem := 'activation:' || v_uid::text;
  if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
    update public.profiles set is_activated = true, updated_at = now() where id = v_uid;
    return jsonb_build_object('success', true, 'already_processed', true, 'fee_paisa', v_fee);
  end if;

  v_new_active := coalesce(v_w.active_balance, 0) - v_fee;

  update public.wallets
  set active_balance = v_new_active,
      available_balance = v_new_active + coalesce(v_w.refer_balance, 0),
      updated_at = now()
  where user_id = v_uid;

  update public.profiles
  set is_activated = true,
      updated_at = now()
  where id = v_uid;

  insert into public.transaction_ledger (
    user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
  ) values (
    v_uid,
    -v_fee,
    'available',
    'activation',
    'মূল ব্যালেন্স থেকে তাৎক্ষণিক অ্যাকাউন্ট অ্যাক্টিভেশন ফি',
    v_uid,
    v_idem
  );

  -- One-level referral bonus if referred (only if referrer is active & not banned)
  select * into v_rel
  from public.referral_relationships
  where referred_id = v_uid and status <> 'rejected'
  for update;

  if found and v_rel.referrer_id <> v_uid and v_comm > 0
     and exists (select 1 from public.profiles where id = v_rel.referrer_id and is_banned = false) then
    v_ref_idem := 'referral-activation:' || v_rel.id::text;

    insert into public.referral_commissions (
      referral_relationship_id, referrer_id, referred_id, amount, status, credited_at
    ) values (
      v_rel.id, v_rel.referrer_id, v_uid, v_comm, 'credited', now()
    )
    on conflict (referral_relationship_id) do nothing
    returning id into v_commission_id;

    if v_commission_id is not null and not exists (select 1 from public.transaction_ledger where idempotency_key = v_ref_idem) then
      update public.wallets
      set available_balance = available_balance + v_comm,
          refer_balance = coalesce(refer_balance, 0) + v_comm,
          lifetime_earnings = lifetime_earnings + v_comm,
          updated_at = now()
      where user_id = v_rel.referrer_id;

      insert into public.transaction_ledger (
        user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
      ) values (
        v_rel.referrer_id,
        v_comm,
        'available',
        'referral_commission',
        'অ্যাকাউন্ট অ্যাক্টিভেশনে রেফারেল বোনাস',
        v_commission_id,
        v_ref_idem
      ) on conflict (idempotency_key) do nothing;

      update public.referral_relationships set status = 'qualified' where id = v_rel.id;

      insert into public.notifications (user_id, title, body)
      values (
        v_rel.referrer_id,
        'নতুন রেফারেল অ্যাক্টিভ হয়েছে',
        'আপনার রেফার করা ব্যবহারকারীর অ্যাকাউন্ট সক্রিয় হয়েছে। রেফার বোনাস ৳' || (v_comm::numeric / 100)::text || ' আপনার Bonus Wallet-এ যোগ হয়েছে।'
      );
    end if;
  end if;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'অ্যাকাউন্ট সক্রিয় হয়েছে!',
    'মূল ব্যালেন্স থেকে ৳' || (v_fee::numeric / 100)::text || ' ফি পরিশোধ করে আপনার অ্যাকাউন্ট তাৎক্ষণিকভাবে সক্রিয় হয়েছে।'
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_uid,
    'instant_main_balance_activation',
    'profile',
    v_uid,
    jsonb_build_object('fee_paisa', v_fee, 'new_active_balance', v_new_active)
  );

  return jsonb_build_object(
    'success', true,
    'fee_paisa', v_fee,
    'new_active_balance', v_new_active
  );
end;
$$;

revoke all on function public.activate_account_with_main_balance() from public, anon;
grant execute on function public.activate_account_with_main_balance() to authenticated;

-- 5C. Keep manual activation referral bonus synced with refer_balance
create or replace function public.admin_review_activation_request(
  p_request_id uuid,
  p_approve boolean,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.activation_requests%rowtype;
  rel public.referral_relationships%rowtype;
  bonus bigint := 0;
  commission_id uuid;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_request_id is null or p_approve is null then raise exception 'invalid_input'; end if;

  select * into req from public.activation_requests where id = p_request_id for update;
  if not found then raise exception 'activation_request_not_found'; end if;
  if req.status <> 'pending' then raise exception 'activation_request_already_reviewed'; end if;
  if p_approve and exists (select 1 from public.profiles where id = req.user_id and is_banned = true) then
    raise exception 'banned_user_cannot_be_activated';
  end if;

  update public.activation_requests
    set status = case when p_approve then 'approved' else 'rejected' end,
        admin_note = left(coalesce(p_note, ''), 500),
        reviewed_at = now(), reviewer_id = auth.uid()
    where id = p_request_id;

  if p_approve then
    update public.profiles set is_activated = true, updated_at = now() where id = req.user_id;

    select * into rel
      from public.referral_relationships
      where referred_id = req.user_id and status <> 'rejected'
      for update;

    if found and rel.referrer_id <> req.user_id
       and exists (select 1 from public.profiles where id = rel.referrer_id and is_banned = false) then
      select referral_commission_paisa into bonus
        from public.app_business_settings where id = 'primary';
      bonus := coalesce(bonus, 7500);

      if bonus > 0 then
        insert into public.referral_commissions
          (referral_relationship_id, referrer_id, referred_id, amount, status, credited_at)
        values (rel.id, rel.referrer_id, req.user_id, bonus, 'credited', now())
        on conflict (referral_relationship_id) do nothing
        returning id into commission_id;

        if commission_id is not null and not exists (select 1 from public.transaction_ledger where idempotency_key = 'referral-activation:' || rel.id::text) then
          update public.wallets
            set available_balance = available_balance + bonus,
                refer_balance = coalesce(refer_balance, 0) + bonus,
                lifetime_earnings = lifetime_earnings + bonus,
                updated_at = now()
            where user_id = rel.referrer_id;

          insert into public.transaction_ledger
            (user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key)
          values
            (rel.referrer_id, bonus, 'available', 'referral_commission',
             'অ্যাকাউন্ট অ্যাক্টিভেশনে রেফারেল বোনাস', commission_id,
             'referral-activation:' || rel.id::text)
          on conflict (idempotency_key) do nothing;

          update public.referral_relationships set status = 'qualified' where id = rel.id;

          insert into public.notifications(user_id, title, body)
          values (rel.referrer_id, 'নতুন রেফারেল অ্যাক্টিভ হয়েছে',
                  'আপনার রেফার করা ব্যবহারকারীর অ্যাকাউন্ট অনুমোদিত হয়েছে। রেফার বোনাস ৳' || (bonus::numeric / 100)::text || ' আপনার Bonus Wallet-এ যোগ হয়েছে।');
        end if;
      end if;
    end if;
  end if;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), case when p_approve then 'activation_approved' else 'activation_rejected' end,
          'activation_request', p_request_id,
          jsonb_build_object('user_id', req.user_id, 'provider', req.provider, 'trx_id', req.trx_id));
end;
$$;

revoke all on function public.admin_review_activation_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_activation_request(uuid, boolean, text) to authenticated;

-- 5D. Keep task rewards synced with refer_balance
create or replace function public.admin_review_task_submission(
  p_submission_id uuid,
  p_approve boolean,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  sub public.task_submissions%rowtype;
  t public.tasks%rowtype;
  uid uuid;
  idem text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  select * into sub from public.task_submissions where id=p_submission_id for update;
  if not found then raise exception 'task_submission_not_found'; end if;
  if sub.status not in ('submitted','under_review') then raise exception 'task_submission_already_reviewed'; end if;
  select * into t from public.tasks where id=sub.task_id;
  if not found then raise exception 'task_not_found'; end if;
  uid := sub.user_id;
  idem := 'task-reward:' || sub.id::text;

  update public.task_submissions
  set status=case when p_approve then 'approved' else 'rejected' end,
      reviewed_at=now(), reviewer_id=auth.uid(), review_note=left(coalesce(p_note,''),500)
  where id=sub.id;

  if p_approve then
    if exists(select 1 from public.profiles where id=uid and is_banned=true) then
      raise exception 'account_banned';
    end if;
    if exists(select 1 from public.transaction_ledger where idempotency_key=idem) then
      raise exception 'task_reward_already_credited';
    end if;
    update public.wallets
      set available_balance=available_balance+t.reward_amount,
          refer_balance=coalesce(refer_balance, 0)+t.reward_amount,
          lifetime_earnings=lifetime_earnings+t.reward_amount,
          updated_at=now()
      where user_id=uid;
    if not found then raise exception 'wallet_not_found'; end if;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(uid,t.reward_amount,'available','task_reward','টাস্ক রিওয়ার্ড',sub.id,idem);
  end if;

  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),case when p_approve then 'task_submission_approved' else 'task_submission_rejected' end,
    'task_submission',sub.id,jsonb_build_object('user_id',uid,'task_id',sub.task_id,'reward_amount',case when p_approve then t.reward_amount else 0 end,'note',left(coalesce(p_note,''),500)));
end;
$$;

revoke all on function public.admin_review_task_submission(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_task_submission(uuid, boolean, text) to authenticated;

-- 5E. Keep withdrawal reservation & refund synced with refer_balance (protects active_balance from direct withdrawal)
alter table public.withdrawal_requests add column if not exists platform_commission_paisa bigint not null default 0;
alter table public.withdrawal_requests add column if not exists cashout_charge_paisa bigint not null default 0;
alter table public.withdrawal_requests add column if not exists balance_before_paisa bigint;
alter table public.withdrawal_requests add column if not exists balance_after_paisa bigint;

update public.withdrawal_requests
set platform_commission_paisa = coalesce(tax_deduction, 0)
where platform_commission_paisa = 0 and coalesce(tax_deduction, 0) > 0;

grant select on public.withdrawal_requests, public.payment_accounts, public.wallets to authenticated;

drop policy if exists admin_select_withdrawal_requests on public.withdrawal_requests;
create policy admin_select_withdrawal_requests on public.withdrawal_requests
  for select to authenticated
  using (public.is_admin());

drop policy if exists admin_select_payment_accounts on public.payment_accounts;
create policy admin_select_payment_accounts on public.payment_accounts
  for select to authenticated
  using (public.is_admin());

drop policy if exists admin_select_wallets on public.wallets;
create policy admin_select_wallets on public.wallets
  for select to authenticated
  using (public.is_admin());

create or replace function public.request_withdrawal(p_amount bigint)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  w public.wallets%rowtype;
  pa public.payment_accounts%rowtype;
  prof public.profiles%rowtype;
  bs public.app_business_settings%rowtype;
  req_id uuid;
  v_commission bigint := 0;
  v_after_commission bigint := 0;
  v_cashout_charge bigint := 0;
  tax bigint := 0;
  net bigint;
  withdrawable_pool bigint;
  v_refer_before bigint := 0;
  v_refer_after bigint := 0;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  select * into bs from public.app_business_settings where id='primary';
  if not found then raise exception 'business_settings_missing'; end if;
  if p_amount is null or p_amount < bs.minimum_withdrawal_paisa then raise exception 'minimum_withdrawal_not_met'; end if;
  select * into prof from public.profiles where id=uid for update;
  if not found or not prof.is_activated or prof.is_banned then raise exception 'activation_required'; end if;
  select * into pa from public.payment_accounts where user_id=uid for update;
  if not found then raise exception 'payment_account_required'; end if;
  select * into w from public.wallets where user_id=uid for update;
  withdrawable_pool := greatest(0, coalesce(w.available_balance, 0) - coalesce(w.active_balance, 0));
  if not found or w.available_balance < p_amount or withdrawable_pool < p_amount then
    raise exception 'insufficient_balance';
  end if;

  v_refer_before := coalesce(w.refer_balance, withdrawable_pool);
  v_refer_after := greatest(0, v_refer_before - p_amount);

  v_commission := floor((p_amount::numeric * coalesce(bs.withdrawal_commission_percent, 25.00) / 100.0))::bigint;
  v_after_commission := greatest(0, p_amount - v_commission);
  v_cashout_charge := round((p_amount::numeric * coalesce(bs.cashout_charge_per_thousand, 18.50) / 1000.0))::bigint;
  tax := v_commission + v_cashout_charge;
  net := p_amount - tax;
  if net <= 0 then raise exception 'net_withdrawal_zero'; end if;

  update public.wallets
  set available_balance=available_balance-p_amount,
      refer_balance=greatest(0, coalesce(refer_balance, 0) - p_amount),
      pending_balance=pending_balance+net,
      updated_at=now()
  where user_id=uid;

  insert into public.withdrawal_requests(
    user_id, amount, provider, account_number, status,
    requested_amount, platform_commission_paisa, cashout_charge_paisa,
    tax_deduction, net_amount, withdrawal_number,
    balance_before_paisa, balance_after_paisa
  )
  values(
    uid, net, pa.provider, pa.account_number, 'requested',
    p_amount, v_commission, v_cashout_charge,
    tax, net, (select count(*)+1 from public.withdrawal_requests where user_id=uid),
    v_refer_before, v_refer_after
  ) returning id into req_id;

  insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
  values(
    uid,
    -p_amount,
    'available',
    'withdrawal',
    'উত্তোলনের অনুরোধ (' || pa.provider || ') • কমিশন ও চার্জ বাদে নিট প্রাপ্য ৳' || to_char(net::numeric / 100.0, 'FM999999990.00'),
    req_id,
    'withdrawal-request:'||req_id::text
  );

  return req_id;
end;
$$;

revoke all on function public.request_withdrawal(bigint) from public, anon;
grant execute on function public.request_withdrawal(bigint) to authenticated;

create or replace function public.admin_review_withdrawal(p_request_id uuid, p_action text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.withdrawal_requests%rowtype;
  w public.wallets%rowtype;
  refund_amount bigint;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('paid','rejected') then raise exception 'invalid_action'; end if;
  select * into req from public.withdrawal_requests where id=p_request_id for update;
  if not found then raise exception 'withdrawal_not_found'; end if;
  if req.status not in ('requested','under_review','approved','processing') then raise exception 'withdrawal_already_final'; end if;
  select * into w from public.wallets where user_id=req.user_id for update;
  if not found or w.pending_balance < req.amount then raise exception 'wallet_reservation_mismatch'; end if;
  refund_amount := coalesce(req.requested_amount, req.amount + coalesce(req.tax_deduction, 0));

  if p_action='paid' then
    update public.wallets set pending_balance=pending_balance-req.amount, updated_at=now() where user_id=req.user_id;
    update public.withdrawal_requests set status='paid', admin_note=left(coalesce(p_note,''),500), reviewed_at=now(), reviewer_id=auth.uid() where id=p_request_id;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,-req.amount,'pending','withdrawal','উত্তোলন পেমেন্ট সম্পন্ন',req.id,'withdrawal-paid:'||req.id::text)
    on conflict (idempotency_key) do nothing;
  else
    update public.wallets
    set pending_balance=pending_balance-req.amount,
        available_balance=available_balance+refund_amount,
        refer_balance=coalesce(refer_balance, 0)+refund_amount,
        updated_at=now()
    where user_id=req.user_id;

    update public.withdrawal_requests set status='rejected', admin_note=left(coalesce(p_note,''),500), reviewed_at=now(), reviewer_id=auth.uid() where id=p_request_id;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,refund_amount,'available','withdrawal_reversal','প্রত্যাখ্যাত উত্তোলনের অর্থ ফেরত (কমিশনসহ)',req.id,'withdrawal-reversal:'||req.id::text)
    on conflict (idempotency_key) do nothing;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,-req.amount,'pending','withdrawal','প্রত্যাখ্যাত উত্তোলনের pending reserve বাতিল',req.id,'withdrawal-pending-cancel:'||req.id::text)
    on conflict (idempotency_key) do nothing;
  end if;

  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),'withdrawal_'||p_action,'withdrawal_request',req.id,jsonb_build_object('user_id',req.user_id,'amount',req.amount,'refund_amount',refund_amount,'note',left(coalesce(p_note,''),500)));
end;
$$;

revoke all on function public.admin_review_withdrawal(uuid, text, text) from public, anon;
grant execute on function public.admin_review_withdrawal(uuid, text, text) to authenticated;

-- ============================================================
-- 6. SUPPORT TICKETS & ADMIN MANAGEMENT
-- ============================================================
alter table public.support_tickets add column if not exists attachment_url text;
alter table public.support_tickets drop constraint if exists support_tickets_status_check;
alter table public.support_tickets
  add constraint support_tickets_status_check
  check (status in ('open','pending','in_progress','replied','resolved','closed'));

drop policy if exists admin_manage_support_tickets on public.support_tickets;
create policy admin_manage_support_tickets on public.support_tickets
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

grant select, insert, update on public.support_tickets to authenticated;

-- Notifications RLS & Realtime (user reads own + global broadcasts, admin manages all)
alter table public.notifications enable row level security;
grant select, insert, update, delete on public.notifications to authenticated;

drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated
  using (user_id = auth.uid() or user_id is null);

drop policy if exists notifications_admin_all on public.notifications;
create policy notifications_admin_all on public.notifications
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when others then null;
end $$;

-- ============================================================
-- 7. ADMIN_SAVE_ALL_SETTINGS RPC (SAFE RETURN TYPE & PARTIAL-PAYLOAD PRESERVATION)
-- ============================================================
-- CRITICAL: Drop previous void-returning definition if present so return type jsonb succeeds cleanly
drop function if exists public.admin_save_all_settings(jsonb);

create function public.admin_save_all_settings(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz public.app_business_settings%rowtype;
  v_sup public.support_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select * into v_biz from public.app_business_settings where id = 'primary';
  select * into v_sup from public.support_settings where id = 'primary';

  insert into public.app_business_settings (
    id, activation_fee_paisa, referral_commission_paisa,
    withdrawal_commission_percent, minimum_withdrawal_paisa,
    cashout_charge_per_thousand, maintenance_mode, updated_at, updated_by
  )
  values (
    'primary',
    case when p_payload ? 'activation_fee_paisa' then coalesce((p_payload->>'activation_fee_paisa')::bigint, 10000) else coalesce(v_biz.activation_fee_paisa, 10000) end,
    case when p_payload ? 'referral_commission_paisa' then coalesce((p_payload->>'referral_commission_paisa')::bigint, 7500) else coalesce(v_biz.referral_commission_paisa, 7500) end,
    case when p_payload ? 'withdrawal_commission_percent' then coalesce((p_payload->>'withdrawal_commission_percent')::numeric, 25) else coalesce(v_biz.withdrawal_commission_percent, 25) end,
    case when p_payload ? 'minimum_withdrawal_paisa' then coalesce((p_payload->>'minimum_withdrawal_paisa')::bigint, 10000) else coalesce(v_biz.minimum_withdrawal_paisa, 10000) end,
    case when p_payload ? 'cashout_charge_per_thousand' then coalesce((p_payload->>'cashout_charge_per_thousand')::numeric, 18.50) else coalesce(v_biz.cashout_charge_per_thousand, 18.50) end,
    case when p_payload ? 'maintenance_mode' then coalesce((p_payload->>'maintenance_mode')::boolean, false) else coalesce(v_biz.maintenance_mode, false) end,
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set activation_fee_paisa = excluded.activation_fee_paisa,
      referral_commission_paisa = excluded.referral_commission_paisa,
      withdrawal_commission_percent = excluded.withdrawal_commission_percent,
      minimum_withdrawal_paisa = excluded.minimum_withdrawal_paisa,
      cashout_charge_per_thousand = excluded.cashout_charge_per_thousand,
      maintenance_mode = excluded.maintenance_mode,
      updated_at = now(),
      updated_by = auth.uid();

  insert into public.support_settings (
    id, bkash_number, nagad_number, rocket_number,
    deposit_bkash_number, deposit_nagad_number, deposit_rocket_number,
    gateway_mode, activation_instruction_text,
    telegram_url, whatsapp_url, apk_download_url,
    developer_name, developer_title, developer_bio, developer_email,
    developer_photo_url, developer_youtube_url, developer_facebook_url,
    developer_whatsapp_url, developer_telegram_url, developer_tiktok_url, developer_website_url,
    project_name, project_version, project_location, project_mission,
    support_notice_text, support_whatsapp_number, support_telegram_username, support_email, support_phone,
    footer_text, footer_subtext,
    app_logo_url, app_icon_url, app_tagline, referral_poster_url,
    pwa_latest_version, pwa_update_title, pwa_update_description,
    pwa_new_features, pwa_bug_fixes, pwa_update_url, pwa_update_mandatory, pwa_update_published, pwa_updated_at,
    apk_latest_version, apk_version_code, apk_update_title, apk_update_description,
    apk_update_mandatory, apk_update_published, apk_updated_at,
    admin_latest_version, admin_apk_version_code, admin_update_title, admin_update_description,
    admin_update_url, admin_apk_download_url, admin_update_mandatory, admin_update_published, admin_updated_at,
    more_apps, updated_at, updated_by
  )
  values (
    'primary',
    case when p_payload ? 'bkash_number' then nullif(trim(p_payload->>'bkash_number'), '') else v_sup.bkash_number end,
    case when p_payload ? 'nagad_number' then nullif(trim(p_payload->>'nagad_number'), '') else v_sup.nagad_number end,
    case when p_payload ? 'rocket_number' then nullif(trim(p_payload->>'rocket_number'), '') else v_sup.rocket_number end,
    case when p_payload ? 'deposit_bkash_number' then nullif(trim(p_payload->>'deposit_bkash_number'), '') else coalesce(v_sup.deposit_bkash_number, nullif(trim(p_payload->>'bkash_number'), '')) end,
    case when p_payload ? 'deposit_nagad_number' then nullif(trim(p_payload->>'deposit_nagad_number'), '') else coalesce(v_sup.deposit_nagad_number, nullif(trim(p_payload->>'nagad_number'), '')) end,
    case when p_payload ? 'deposit_rocket_number' then nullif(trim(p_payload->>'deposit_rocket_number'), '') else coalesce(v_sup.deposit_rocket_number, nullif(trim(p_payload->>'rocket_number'), '')) end,
    case when p_payload ? 'gateway_mode' then coalesce(nullif(trim(p_payload->>'gateway_mode'), ''), 'personal') else coalesce(v_sup.gateway_mode, 'personal') end,
    case when p_payload ? 'activation_instruction_text' then coalesce(nullif(trim(p_payload->>'activation_instruction_text'), ''), 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।') else coalesce(v_sup.activation_instruction_text, 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।') end,
    case when p_payload ? 'telegram_url' then nullif(trim(p_payload->>'telegram_url'), '') else v_sup.telegram_url end,
    case when p_payload ? 'whatsapp_url' then nullif(trim(p_payload->>'whatsapp_url'), '') else v_sup.whatsapp_url end,
    case when p_payload ? 'apk_download_url' then nullif(trim(p_payload->>'apk_download_url'), '') else v_sup.apk_download_url end,
    case when p_payload ? 'developer_name' then coalesce(nullif(trim(p_payload->>'developer_name'), ''), 'মোঃ নাজিম হোসেন') else coalesce(v_sup.developer_name, 'মোঃ নাজিম হোসেন') end,
    case when p_payload ? 'developer_title' then coalesce(nullif(trim(p_payload->>'developer_title'), ''), 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার') else coalesce(v_sup.developer_title, 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার') end,
    case when p_payload ? 'developer_bio' then coalesce(nullif(trim(p_payload->>'developer_bio'), ''), 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা।') else coalesce(v_sup.developer_bio, 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা।') end,
    case when p_payload ? 'developer_email' then nullif(trim(p_payload->>'developer_email'), '') else v_sup.developer_email end,
    case when p_payload ? 'developer_photo_url' then nullif(trim(p_payload->>'developer_photo_url'), '') else v_sup.developer_photo_url end,
    case when p_payload ? 'developer_youtube_url' then nullif(trim(p_payload->>'developer_youtube_url'), '') else v_sup.developer_youtube_url end,
    case when p_payload ? 'developer_facebook_url' then nullif(trim(p_payload->>'developer_facebook_url'), '') else v_sup.developer_facebook_url end,
    case when p_payload ? 'developer_whatsapp_url' then nullif(trim(p_payload->>'developer_whatsapp_url'), '') else v_sup.developer_whatsapp_url end,
    case when p_payload ? 'developer_telegram_url' then nullif(trim(p_payload->>'developer_telegram_url'), '') else v_sup.developer_telegram_url end,
    case when p_payload ? 'developer_tiktok_url' then nullif(trim(p_payload->>'developer_tiktok_url'), '') else v_sup.developer_tiktok_url end,
    case when p_payload ? 'developer_website_url' then nullif(trim(p_payload->>'developer_website_url'), '') else v_sup.developer_website_url end,
    case when p_payload ? 'project_name' then coalesce(nullif(trim(p_payload->>'project_name'), ''), 'হাত খরচ') else coalesce(v_sup.project_name, 'হাত খরচ') end,
    case when p_payload ? 'project_version' then coalesce(nullif(trim(p_payload->>'project_version'), ''), 'v1.0.0') else coalesce(v_sup.project_version, 'v1.0.0') end,
    case when p_payload ? 'project_location' then coalesce(nullif(trim(p_payload->>'project_location'), ''), 'Bangladesh') else coalesce(v_sup.project_location, 'Bangladesh') end,
    case when p_payload ? 'project_mission' then coalesce(nullif(trim(p_payload->>'project_mission'), ''), 'Better Earning for All') else coalesce(v_sup.project_mission, 'Better Earning for All') end,
    case when p_payload ? 'support_notice_text' then coalesce(nullif(trim(p_payload->>'support_notice_text'), ''), 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।') else coalesce(v_sup.support_notice_text, 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।') end,
    case when p_payload ? 'support_whatsapp_number' then nullif(trim(p_payload->>'support_whatsapp_number'), '') else v_sup.support_whatsapp_number end,
    case when p_payload ? 'support_telegram_username' then nullif(trim(p_payload->>'support_telegram_username'), '') else v_sup.support_telegram_username end,
    case when p_payload ? 'support_email' then nullif(trim(p_payload->>'support_email'), '') else v_sup.support_email end,
    case when p_payload ? 'support_phone' then nullif(trim(p_payload->>'support_phone'), '') else v_sup.support_phone end,
    case when p_payload ? 'footer_text' then coalesce(nullif(trim(p_payload->>'footer_text'), ''), 'Hat Khoroch - Pocket Money') else coalesce(v_sup.footer_text, 'Hat Khoroch - Pocket Money') end,
    case when p_payload ? 'footer_subtext' then coalesce(nullif(trim(p_payload->>'footer_subtext'), ''), 'স্মার্ট অ্যাপ, স্মার্ট উপার্জন!') else coalesce(v_sup.footer_subtext, 'স্মার্ট অ্যাপ, স্মার্ট উপার্জন!') end,
    case when p_payload ? 'app_logo_url' then nullif(trim(p_payload->>'app_logo_url'), '') else v_sup.app_logo_url end,
    case when p_payload ? 'app_icon_url' then nullif(trim(p_payload->>'app_icon_url'), '') else v_sup.app_icon_url end,
    case when p_payload ? 'app_tagline' then coalesce(nullif(trim(p_payload->>'app_tagline'), ''), 'কাজ করুন, শিখুন, আয় করুন') else coalesce(v_sup.app_tagline, 'কাজ করুন, শিখুন, আয় করুন') end,
    case when p_payload ? 'referral_poster_url' then nullif(trim(p_payload->>'referral_poster_url'), '') else v_sup.referral_poster_url end,
    case when p_payload ? 'pwa_latest_version' then coalesce(nullif(trim(p_payload->>'pwa_latest_version'), ''), '1.0.0') else coalesce(v_sup.pwa_latest_version, '1.0.0') end,
    case when p_payload ? 'pwa_update_title' then coalesce(p_payload->>'pwa_update_title', '') else coalesce(v_sup.pwa_update_title, '') end,
    case when p_payload ? 'pwa_update_description' then coalesce(p_payload->>'pwa_update_description', '') else coalesce(v_sup.pwa_update_description, '') end,
    case when p_payload ? 'pwa_new_features' then coalesce(p_payload->>'pwa_new_features', '') else coalesce(v_sup.pwa_new_features, '') end,
    case when p_payload ? 'pwa_bug_fixes' then coalesce(p_payload->>'pwa_bug_fixes', '') else coalesce(v_sup.pwa_bug_fixes, '') end,
    case when p_payload ? 'pwa_update_url' then coalesce(nullif(trim(p_payload->>'pwa_update_url'), ''), '') else coalesce(v_sup.pwa_update_url, '') end,
    case when p_payload ? 'pwa_update_mandatory' then coalesce((p_payload->>'pwa_update_mandatory')::boolean, false) else coalesce(v_sup.pwa_update_mandatory, false) end,
    case when p_payload ? 'pwa_update_published' then coalesce((p_payload->>'pwa_update_published')::boolean, false) else coalesce(v_sup.pwa_update_published, false) end,
    case when p_payload ? 'pwa_updated_at' then now() else coalesce(v_sup.pwa_updated_at, now()) end,
    case when p_payload ? 'apk_latest_version' then coalesce(nullif(trim(p_payload->>'apk_latest_version'), ''), '1.0.0') else coalesce(v_sup.apk_latest_version, '1.0.0') end,
    case when p_payload ? 'apk_version_code' then greatest(1, coalesce((p_payload->>'apk_version_code')::integer, 1)) else greatest(1, coalesce(v_sup.apk_version_code, 1)) end,
    case when p_payload ? 'apk_update_title' then coalesce(p_payload->>'apk_update_title', '') else coalesce(v_sup.apk_update_title, '') end,
    case when p_payload ? 'apk_update_description' then coalesce(p_payload->>'apk_update_description', '') else coalesce(v_sup.apk_update_description, '') end,
    case when p_payload ? 'apk_update_mandatory' then coalesce((p_payload->>'apk_update_mandatory')::boolean, false) else coalesce(v_sup.apk_update_mandatory, false) end,
    case when p_payload ? 'apk_update_published' then coalesce((p_payload->>'apk_update_published')::boolean, false) else coalesce(v_sup.apk_update_published, false) end,
    case when p_payload ? 'apk_updated_at' then now() else coalesce(v_sup.apk_updated_at, now()) end,
    case when p_payload ? 'admin_latest_version' then coalesce(nullif(trim(p_payload->>'admin_latest_version'), ''), '1.0.0') else coalesce(v_sup.admin_latest_version, '1.0.0') end,
    case when p_payload ? 'admin_apk_version_code' then greatest(1, coalesce((p_payload->>'admin_apk_version_code')::integer, 1)) else greatest(1, coalesce(v_sup.admin_apk_version_code, 1)) end,
    case when p_payload ? 'admin_update_title' then coalesce(p_payload->>'admin_update_title', '') else coalesce(v_sup.admin_update_title, '') end,
    case when p_payload ? 'admin_update_description' then coalesce(p_payload->>'admin_update_description', '') else coalesce(v_sup.admin_update_description, '') end,
    case when p_payload ? 'admin_update_url' then coalesce(nullif(trim(p_payload->>'admin_update_url'), ''), '') else coalesce(v_sup.admin_update_url, '') end,
    case when p_payload ? 'admin_apk_download_url' then coalesce(nullif(trim(p_payload->>'admin_apk_download_url'), ''), '') else coalesce(v_sup.admin_apk_download_url, '') end,
    case when p_payload ? 'admin_update_mandatory' then coalesce((p_payload->>'admin_update_mandatory')::boolean, false) else coalesce(v_sup.admin_update_mandatory, false) end,
    case when p_payload ? 'admin_update_published' then coalesce((p_payload->>'admin_update_published')::boolean, false) else coalesce(v_sup.admin_update_published, false) end,
    case when p_payload ? 'admin_updated_at' then now() else coalesce(v_sup.admin_updated_at, now()) end,
    case when p_payload ? 'more_apps' then coalesce(p_payload->'more_apps', '[]'::jsonb) else coalesce(v_sup.more_apps, '[]'::jsonb) end,
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set bkash_number = excluded.bkash_number,
      nagad_number = excluded.nagad_number,
      rocket_number = excluded.rocket_number,
      deposit_bkash_number = excluded.deposit_bkash_number,
      deposit_nagad_number = excluded.deposit_nagad_number,
      deposit_rocket_number = excluded.deposit_rocket_number,
      gateway_mode = excluded.gateway_mode,
      activation_instruction_text = excluded.activation_instruction_text,
      telegram_url = excluded.telegram_url,
      whatsapp_url = excluded.whatsapp_url,
      apk_download_url = excluded.apk_download_url,
      developer_name = excluded.developer_name,
      developer_title = excluded.developer_title,
      developer_bio = excluded.developer_bio,
      developer_email = excluded.developer_email,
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
      support_email = excluded.support_email,
      support_phone = excluded.support_phone,
      footer_text = excluded.footer_text,
      footer_subtext = excluded.footer_subtext,
      app_logo_url = excluded.app_logo_url,
      app_icon_url = excluded.app_icon_url,
      app_tagline = excluded.app_tagline,
      referral_poster_url = excluded.referral_poster_url,
      pwa_latest_version = excluded.pwa_latest_version,
      pwa_update_title = excluded.pwa_update_title,
      pwa_update_description = excluded.pwa_update_description,
      pwa_new_features = excluded.pwa_new_features,
      pwa_bug_fixes = excluded.pwa_bug_fixes,
      pwa_update_url = excluded.pwa_update_url,
      pwa_update_mandatory = excluded.pwa_update_mandatory,
      pwa_update_published = excluded.pwa_update_published,
      pwa_updated_at = excluded.pwa_updated_at,
      apk_latest_version = excluded.apk_latest_version,
      apk_version_code = excluded.apk_version_code,
      apk_update_title = excluded.apk_update_title,
      apk_update_description = excluded.apk_update_description,
      apk_update_mandatory = excluded.apk_update_mandatory,
      apk_update_published = excluded.apk_update_published,
      apk_updated_at = excluded.apk_updated_at,
      admin_latest_version = excluded.admin_latest_version,
      admin_apk_version_code = excluded.admin_apk_version_code,
      admin_update_title = excluded.admin_update_title,
      admin_update_description = excluded.admin_update_description,
      admin_update_url = excluded.admin_update_url,
      admin_apk_download_url = excluded.admin_apk_download_url,
      admin_update_mandatory = excluded.admin_update_mandatory,
      admin_update_published = excluded.admin_update_published,
      admin_updated_at = excluded.admin_updated_at,
      more_apps = excluded.more_apps,
      updated_at = now(),
      updated_by = auth.uid();

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'save_all_settings', 'settings', null, p_payload);

  return jsonb_build_object('success', true);
end;
$$;

revoke all on function public.admin_save_all_settings(jsonb) from public, anon;
grant execute on function public.admin_save_all_settings(jsonb) to authenticated;

-- Enable Realtime on support_settings & app_business_settings safely
do $$
begin
  alter publication supabase_realtime add table public.support_settings;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.app_business_settings;
exception when others then null;
end $$;

-- ============================================================
-- 8. ADMIN WALLET OVERRIDE RPC (REPLACES DIRECT CLIENT WALLETS UPSERT)
-- ============================================================
create or replace function public.admin_adjust_user_wallet(
  p_user_id uuid,
  p_active_balance bigint,
  p_refer_balance bigint,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_w public.wallets%rowtype;
  v_new_active bigint;
  v_new_refer bigint;
  v_new_available bigint;
  v_delta bigint;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if p_user_id is null then
    raise exception 'user_id_required';
  end if;
  if p_active_balance is null or p_active_balance < 0 or p_refer_balance is null or p_refer_balance < 0 then
    raise exception 'invalid_wallet_amount';
  end if;

  v_new_active := p_active_balance;
  v_new_refer := p_refer_balance;
  v_new_available := v_new_active + v_new_refer;

  insert into public.wallets (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select * into v_w from public.wallets where user_id = p_user_id for update;

  v_delta := v_new_available - coalesce(v_w.available_balance, 0);

  update public.wallets
  set active_balance = v_new_active,
      refer_balance = v_new_refer,
      available_balance = v_new_available,
      updated_at = now()
  where user_id = p_user_id;

  if v_delta <> 0 then
    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      p_user_id,
      v_delta,
      'available',
      'admin_adjustment',
      coalesce(nullif(trim(p_note), ''), 'অ্যাডমিন ওয়ালেট ব্যালেন্স সমন্বয়'),
      p_user_id,
      'admin-adjust:' || gen_random_uuid()::text
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'admin_adjust_user_wallet',
    'wallet',
    p_user_id,
    jsonb_build_object(
      'old_active_balance', coalesce(v_w.active_balance, 0),
      'old_refer_balance', coalesce(v_w.refer_balance, 0),
      'old_available_balance', coalesce(v_w.available_balance, 0),
      'new_active_balance', v_new_active,
      'new_refer_balance', v_new_refer,
      'new_available_balance', v_new_available,
      'note', left(coalesce(p_note, ''), 500)
    )
  );

  return jsonb_build_object(
    'success', true,
    'active_balance', v_new_active,
    'refer_balance', v_new_refer,
    'available_balance', v_new_available
  );
end;
$$;

revoke all on function public.admin_adjust_user_wallet(uuid, bigint, bigint, text) from public, anon;
grant execute on function public.admin_adjust_user_wallet(uuid, bigint, bigint, text) to authenticated;

-- ============================================================
-- 9. SECURITY HARDENING: REMOVE INSECURE PIN RESET RPCS & HARDEN SIGNUP TRIGGER
-- ============================================================
-- Remove anonymous PIN-based password reset RPCs (manual Support Center recovery only)
drop function if exists public.reset_password_with_pin(text, text, text);
drop function if exists public.reset_admin_password_with_pin(text, text, text);
drop function if exists public.update_admin_security_pin(text);

-- Remove hardcoded '1234' default PIN values safely without deleting any user records
do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'security_pin'
  ) then
    alter table public.profiles alter column security_pin drop default;
    update public.profiles set security_pin = null where security_pin = '1234';
  end if;
end $$;

-- Harden handle_new_user() trigger for Phone+Password signup & 1-level referral attribution
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name text;
  v_phone text;
  v_ref_code text;
  v_att_token text;
  v_referrer_id uuid;
  v_new_code text;
begin
  v_name := left(coalesce(nullif(trim(new.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(new.email, ''), '@', 1), 'ব্যবহারকারী'), 120);
  v_phone := regexp_replace(coalesce(nullif(trim(new.raw_user_meta_data->>'phone'), ''), nullif(trim(new.phone), ''), ''), '\D', '', 'g');
  if length(v_phone) = 13 and v_phone like '880%' then
    v_phone := substring(v_phone from 3);
  elsif v_phone = '' and coalesce(new.email, '') ~ '^01[3-9][0-9]{8}@hatkhoroch\.app$' then
    v_phone := split_part(new.email, '@', 1);
  end if;

  v_new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.profiles (id, full_name, phone, referral_code)
  values (new.id, v_name, nullif(v_phone, ''), v_new_code)
  on conflict (id) do update
  set full_name = coalesce(nullif(trim(public.profiles.full_name), ''), excluded.full_name),
      phone = coalesce(nullif(trim(public.profiles.phone), ''), excluded.phone),
      referral_code = coalesce(nullif(trim(public.profiles.referral_code), ''), excluded.referral_code),
      updated_at = now();

  insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
  values (new.id, 0, 0, 0, 0, 0)
  on conflict (user_id) do nothing;

  v_ref_code := regexp_replace(upper(trim(coalesce(new.raw_user_meta_data->>'referral_code', ''))), '^HK-', '');
  v_att_token := trim(coalesce(new.raw_user_meta_data->>'referral_attribution_token', ''));

  if v_ref_code <> '' then
    select id into v_referrer_id
    from public.profiles
    where upper(referral_code) = v_ref_code
      and id <> new.id
      and coalesce(phone, '') <> coalesce(nullif(v_phone, ''), '__none__')
      and coalesce(is_banned, false) = false
    limit 1;

    if v_referrer_id is not null then
      insert into public.referral_relationships (referrer_id, referred_id, status)
      values (v_referrer_id, new.id, 'registered')
      on conflict (referred_id) do nothing;

      if v_att_token <> '' and to_regclass('public.referral_attributions') is not null then
        update public.referral_attributions
        set claimed_by = coalesce(claimed_by, new.id),
            claimed_at = coalesce(claimed_at, now())
        where attribution_token = v_att_token
          and referrer_id = v_referrer_id
          and claimed_by is null;
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

do $$
begin
  if not exists (
    select 1 from pg_trigger where tgname = 'on_auth_user_created'
  ) then
    create trigger on_auth_user_created
      after insert on auth.users
      for each row execute function public.handle_new_user();
  end if;
end $$;

-- ============================================================
-- 10. CORE BAN, TASK SUBMIT & CAMPAIGN PAYOUT REFER_BALANCE SYNC
-- ============================================================
create or replace function public.admin_set_user_banned(p_user_id uuid, p_banned boolean, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare target public.profiles%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null or p_banned is null then raise exception 'invalid_request'; end if;
  if p_user_id = auth.uid() then raise exception 'cannot_change_own_ban_status'; end if;
  select * into target from public.profiles where id = p_user_id for update;
  if not found then raise exception 'user_not_found'; end if;
  if target.role = 'admin' then raise exception 'cannot_change_admin_account'; end if;
  update public.profiles set is_banned = p_banned, updated_at = now() where id = p_user_id;
  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), case when p_banned then 'user_banned' else 'user_unbanned' end, 'profile', p_user_id,
    jsonb_build_object('note', left(coalesce(p_note, ''), 500), 'previous_status', target.is_banned, 'new_status', p_banned));
end;
$$;

revoke all on function public.admin_set_user_banned(uuid, boolean, text) from public, anon;
grant execute on function public.admin_set_user_banned(uuid, boolean, text) to authenticated;

create or replace function public.submit_task(p_task_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  t public.tasks%rowtype;
  last_submit timestamptz;
  submission_id uuid;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  if exists(select 1 from public.profiles where id = uid and is_banned = true) then raise exception 'account_banned'; end if;
  if not exists(select 1 from public.profiles where id = uid and is_activated = true) then raise exception 'account_not_activated'; end if;
  select * into t from public.tasks where id = p_task_id and is_active = true;
  if not found then raise exception 'task_not_active'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || p_task_id::text, 0));
  select max(submitted_at) into last_submit from public.task_submissions
  where user_id = uid and task_id = p_task_id and status in ('submitted', 'under_review', 'approved', 'completed');
  if last_submit is not null and last_submit + make_interval(hours => coalesce(t.cooldown_hours, 3)) > now() then
    raise exception 'task_cooldown_active';
  end if;
  insert into public.task_submissions(user_id, task_id, status) values (uid, p_task_id, 'submitted') returning id into submission_id;
  return submission_id;
end;
$$;

revoke all on function public.submit_task(uuid) from public, anon;
grant execute on function public.submit_task(uuid) to authenticated;

-- Sync campaign winner payout to update refer_balance alongside available_balance (guarded if table exists)
do $$
begin
  if to_regclass('public.campaign_winners') is not null then
    execute $fn$
      create or replace function public.admin_payout_campaign_winner(p_winner_id uuid, p_status text, p_note text default null)
      returns void
      language plpgsql
      security definer
      set search_path = public
      as $body$
      declare
        w_row public.campaign_winners%rowtype;
      begin
        if not public.is_admin() then raise exception 'admin_required'; end if;
        select * into w_row from public.campaign_winners where id = p_winner_id for update;
        if not found then raise exception 'winner_not_found'; end if;
        if p_status not in ('paid', 'delivered') then raise exception 'invalid_status'; end if;

        update public.campaign_winners
        set payout_status = p_status,
            payout_note = left(coalesce(p_note, ''), 500),
            paid_at = now()
        where id = p_winner_id;

        if w_row.prize_amount_paisa > 0 and w_row.payout_status = 'pending' then
          update public.wallets
          set available_balance = available_balance + w_row.prize_amount_paisa,
              refer_balance = coalesce(refer_balance, 0) + w_row.prize_amount_paisa,
              lifetime_earnings = lifetime_earnings + w_row.prize_amount_paisa,
              updated_at = now()
          where user_id = w_row.user_id;

          insert into public.transaction_ledger (
            user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
          ) values (
            w_row.user_id, w_row.prize_amount_paisa, 'available', 'admin_adjustment',
            'রেফারেল ক্যাম্পেইন পুরস্কার (' || w_row.rank || 'ম স্থান)', w_row.id,
            'campaign-prize:' || w_row.id::text
          ) on conflict (idempotency_key) do nothing;

          insert into public.notifications(user_id, title, body)
          values (
            w_row.user_id, 'অভিনন্দন! ক্যাম্পেইন পুরস্কার পেলেন',
            'রেফারেল ক্যাম্পেইনে আপনি ' || w_row.rank || 'ম স্থান অর্জন করেছেন! ' || w_row.prize_description || ' আপনার Bonus Wallet-এ যুক্ত হয়েছে।'
          );
        end if;

        insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
        values (auth.uid(), 'payout_campaign_winner', 'campaign_winner', p_winner_id, jsonb_build_object('status', p_status, 'note', p_note));
      end;
      $body$;
    $fn$;
    revoke all on function public.admin_payout_campaign_winner(uuid, text, text) from public, anon;
    grant execute on function public.admin_payout_campaign_winner(uuid, text, text) to authenticated;
  end if;
end $$;

-- ============================================================
-- 11. REFERRAL DEEP LINK, PRIVACY & DEFERRED ATTRIBUTION SYSTEM
-- ============================================================
-- Normalize any legacy 'pending' referral_relationships rows to 'registered'
update public.referral_relationships set status = 'registered' where status = 'pending';

create table if not exists public.referral_attributions (
  id uuid primary key default gen_random_uuid(),
  attribution_token text not null unique,
  referral_code text not null,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  install_channel text not null default 'web' check (install_channel in ('web', 'pwa', 'apk', 'deep_link')),
  claimed_by uuid references public.profiles(id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

create index if not exists referral_attributions_referrer_idx on public.referral_attributions(referrer_id, created_at desc);

alter table public.referral_attributions enable row level security;
revoke all on public.referral_attributions from anon;
revoke insert, update, delete on public.referral_attributions from authenticated;
grant select on public.referral_attributions to authenticated;

drop policy if exists referral_attributions_select_own on public.referral_attributions;
create policy referral_attributions_select_own on public.referral_attributions
  for select to authenticated
  using (claimed_by = auth.uid() or referrer_id = auth.uid() or public.is_admin());

-- Privacy-safe invite preview RPC for Welcome Page (exposes inviter name/avatar ONLY when share_referral_identity = true)
create or replace function public.get_referral_invite_preview(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := regexp_replace(upper(trim(coalesce(p_code, ''))), '^HK-', '');
  v_prof public.profiles%rowtype;
  v_comm bigint := 7500;
  v_sup public.support_settings%rowtype;
  v_inviter_visible boolean := false;
begin
  if v_code = '' then
    return jsonb_build_object('valid', false, 'reason', 'empty_code');
  end if;

  select * into v_prof
  from public.profiles
  where upper(referral_code) = v_code
    and coalesce(is_banned, false) = false
  limit 1;

  if not found then
    return jsonb_build_object('valid', false, 'referral_code', v_code, 'reason', 'not_found');
  end if;

  select coalesce(referral_commission_paisa, 7500) into v_comm
  from public.app_business_settings
  where id = 'primary';

  select * into v_sup from public.support_settings where id = 'primary';

  v_inviter_visible := coalesce(v_prof.share_referral_identity, true);

  return jsonb_build_object(
    'valid', true,
    'referral_code', v_prof.referral_code,
    'inviter_visible', v_inviter_visible,
    'inviter_name', case when v_inviter_visible then nullif(trim(v_prof.full_name), '') else null end,
    'inviter_avatar', case when v_inviter_visible then nullif(trim(v_prof.avatar_url), '') else null end,
    'bonus_paisa', coalesce(v_comm, 7500),
    'app_name', coalesce(nullif(trim(v_sup.project_name), ''), 'হাত খরচ'),
    'apk_download_url', coalesce(nullif(trim(v_sup.apk_download_url), ''), ''),
    'apk_latest_version', coalesce(nullif(trim(v_sup.apk_latest_version), ''), '1.0.0'),
    'apk_version_code', coalesce(v_sup.apk_version_code, 1)
  );
end;
$$;

revoke all on function public.get_referral_invite_preview(text) from public;
grant execute on function public.get_referral_invite_preview(text) to anon, authenticated;

-- Track referral visit / PWA install / APK download attribution token
create or replace function public.track_referral_visit(
  p_code text,
  p_channel text default 'web',
  p_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := regexp_replace(upper(trim(coalesce(p_code, ''))), '^HK-', '');
  v_channel text := case when p_channel in ('web', 'pwa', 'apk', 'deep_link') then p_channel else 'web' end;
  v_token text := nullif(trim(coalesce(p_token, '')), '');
  v_referrer_id uuid;
begin
  if v_code = '' then
    return jsonb_build_object('valid', false, 'reason', 'empty_code');
  end if;

  select id into v_referrer_id
  from public.profiles
  where upper(referral_code) = v_code
    and coalesce(is_banned, false) = false
  limit 1;

  if v_referrer_id is null then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;

  if v_token is null then
    v_token := 'ATT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  end if;

  insert into public.referral_attributions (
    attribution_token, referral_code, referrer_id, install_channel, expires_at
  ) values (
    v_token, v_code, v_referrer_id, v_channel, now() + interval '7 days'
  )
  on conflict (attribution_token) do update
  set install_channel = excluded.install_channel,
      expires_at = now() + interval '7 days'
  where public.referral_attributions.claimed_by is null;

  return jsonb_build_object(
    'valid', true,
    'referral_code', v_code,
    'install_channel', v_channel,
    'attribution_token', v_token
  );
end;
$$;

revoke all on function public.track_referral_visit(text, text, text) from public;
grant execute on function public.track_referral_visit(text, text, text) to anon, authenticated;

-- Deferred post-install / post-signup attribution claim (strictly 1-referrer, no self-referral, unactivated within 24h only)
create or replace function public.claim_referral_code(
  p_referral_code text,
  p_attribution_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles%rowtype;
  v_ref public.profiles%rowtype;
  v_code text := regexp_replace(upper(trim(coalesce(p_referral_code, ''))), '^HK-', '');
  v_token text := nullif(trim(coalesce(p_attribution_token, '')), '');
  v_rel_id uuid;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;
  if v_code = '' then
    return jsonb_build_object('claimed', false, 'reason', 'empty_code');
  end if;

  select * into v_me from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found';
  end if;
  if coalesce(v_me.is_banned, false) then
    return jsonb_build_object('claimed', false, 'reason', 'account_banned');
  end if;
  if coalesce(v_me.is_activated, false) then
    return jsonb_build_object('claimed', false, 'reason', 'already_activated');
  end if;
  if v_me.created_at < now() - interval '24 hours' then
    return jsonb_build_object('claimed', false, 'reason', 'claim_window_expired');
  end if;

  if exists (select 1 from public.referral_relationships where referred_id = v_uid) then
    return jsonb_build_object('claimed', false, 'reason', 'already_referred');
  end if;

  select * into v_ref
  from public.profiles
  where upper(referral_code) = v_code
    and id <> v_uid
    and coalesce(phone, '') <> coalesce(nullif(v_me.phone, ''), '__none__')
    and coalesce(is_banned, false) = false
  limit 1;

  if not found then
    return jsonb_build_object('claimed', false, 'reason', 'invalid_or_self_referral');
  end if;

  insert into public.referral_relationships (referrer_id, referred_id, status)
  values (v_ref.id, v_uid, 'registered')
  on conflict (referred_id) do nothing
  returning id into v_rel_id;

  if v_rel_id is null then
    return jsonb_build_object('claimed', false, 'reason', 'already_referred');
  end if;

  if v_token is not null then
    update public.referral_attributions
    set claimed_by = v_uid,
        claimed_at = now()
    where attribution_token = v_token
      and referrer_id = v_ref.id
      and claimed_by is null;
  end if;

  return jsonb_build_object('claimed', true, 'referral_code', v_ref.referral_code);
end;
$$;

revoke all on function public.claim_referral_code(text, text) from public, anon;
grant execute on function public.claim_referral_code(text, text) to authenticated;

-- User privacy toggle for showing name & avatar on Invite Welcome Page
create or replace function public.update_referral_invite_privacy(p_allow boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_allow boolean := coalesce(p_allow, true);
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;

  update public.profiles
  set share_referral_identity = v_allow,
      updated_at = now()
  where id = v_uid;

  return jsonb_build_object('success', true, 'share_referral_identity', v_allow);
end;
$$;

revoke all on function public.update_referral_invite_privacy(boolean) from public, anon;
grant execute on function public.update_referral_invite_privacy(boolean) to authenticated;

commit;
