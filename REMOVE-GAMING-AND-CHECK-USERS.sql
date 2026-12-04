-- =============================================================================
-- HAT KHOROCH — COMPLETE GAMING REMOVAL + USER TABLE (PROFILES) VERIFICATION
-- =============================================================================
-- Safe & Idempotent SQL for Supabase SQL Editor.
-- 1. Completely removes all legacy gaming tables, views, RPCs, columns, and types.
-- 2. Removes legacy security_pin column from public.profiles.
-- 3. Verifies & repairs public.profiles, wallets, user_point_wallets, RLS, and
--    handle_new_user() auth trigger without harming any existing user balances.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 1. DROP ALL LEGACY GAMING VIEWS, FUNCTIONS, TABLES & COLUMNS
-- -----------------------------------------------------------------------------
drop view if exists public.public_game_sessions cascade;
drop view if exists public.public_gaming_system_settings cascade;

do $$
declare
  v_proc regprocedure;
begin
  for v_proc in
    select p.oid::regprocedure
    from pg_catalog.pg_proc p
    join pg_catalog.pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'get_session_eligible_player_counts',
        'sync_game_session_status',
        'cron_sync_all_game_sessions',
        'admin_create_game_session',
        'join_game_session',
        'start_game_round',
        'submit_game_score',
        'purchase_game_boost',
        'admin_evaluate_and_complete_session',
        'admin_cancel_and_refund_session',
        'admin_grant_sandbox_credit',
        'claim_sandbox_faucet'
      )
  loop
    execute 'drop function if exists ' || v_proc || ' cascade';
  end loop;
end $$;

drop table if exists public.gaming_financial_ledger cascade;
drop table if exists public.game_entries cascade;
drop table if exists public.game_sessions cascade;
drop table if exists public.gaming_system_settings cascade;
drop table if exists public.games cascade;

alter table if exists public.wallets drop column if exists sandbox_balance;

-- Safely migrate any legacy game_* ledger rows before tightening the check constraint
update public.transaction_ledger
set transaction_type = 'admin_adjustment',
    description = case
      when coalesce(trim(description), '') = '' then 'Legacy entry migrated'
      else description
    end
where transaction_type in ('game_entry', 'game_prize', 'game_refund');

alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger
  add constraint transaction_ledger_transaction_type_check
  check (transaction_type in (
    'task_reward',
    'task_pending',
    'task_pending_reversal',
    'task_budget_reserve',
    'task_budget_refund',
    'referral_commission',
    'withdrawal',
    'withdrawal_reversal',
    'admin_adjustment',
    'deposit',
    'activation',
    'point_purchase'
  ));

-- -----------------------------------------------------------------------------
-- 2. VERIFY & CLEAN USER TABLE (public.profiles) + AUTH TRIGGER
-- -----------------------------------------------------------------------------
alter table public.profiles drop column if exists security_pin;

alter table public.profiles add column if not exists full_name text not null default '';
alter table public.profiles add column if not exists phone text;
alter table public.profiles add column if not exists role text not null default 'user';
alter table public.profiles add column if not exists avatar_url text;
alter table public.profiles add column if not exists bio text default '';
alter table public.profiles add column if not exists referral_code text;
alter table public.profiles add column if not exists share_referral_identity boolean not null default true;
alter table public.profiles add column if not exists is_activated boolean not null default false;
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists created_at timestamptz not null default now();
alter table public.profiles add column if not exists updated_at timestamptz default now();

-- Use built-in gen_random_uuid() so referral_code default never fails on pgcrypto search_path
alter table public.profiles
  alter column referral_code set default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));

update public.profiles
set referral_code = upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8))
where referral_code is null or trim(referral_code) = '';

-- Ensure RLS & grants on public.profiles
alter table public.profiles enable row level security;

revoke insert, delete on public.profiles from anon, authenticated;
revoke update on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
grant update (full_name, avatar_url, bio, share_referral_identity, updated_at) on public.profiles to authenticated;

drop policy if exists profiles_select_own on public.profiles;
create policy profiles_select_own on public.profiles
  for select to authenticated
  using (id = auth.uid());

drop policy if exists admin_select_profiles on public.profiles;
create policy admin_select_profiles on public.profiles
  for select to authenticated
  using (public.is_admin());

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

-- Hardened handle_new_user() trigger: never crashes on duplicate/empty phone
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

  if v_phone = '' or exists (select 1 from public.profiles where phone = v_phone and id <> new.id) then
    v_phone := null;
  end if;

  v_new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.profiles (id, full_name, phone, referral_code)
  values (new.id, v_name, v_phone, v_new_code)
  on conflict (id) do update
  set full_name = coalesce(nullif(trim(public.profiles.full_name), ''), excluded.full_name),
      phone = coalesce(nullif(trim(public.profiles.phone), ''), excluded.phone),
      referral_code = coalesce(nullif(trim(public.profiles.referral_code), ''), excluded.referral_code),
      updated_at = now();

  insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
  values (new.id, 0, 0, 0, 0, 0)
  on conflict (user_id) do nothing;

  if to_regclass('public.user_point_wallets') is not null then
    insert into public.user_point_wallets (user_id)
    values (new.id)
    on conflict (user_id) do nothing;
  end if;

  v_ref_code := regexp_replace(upper(trim(coalesce(new.raw_user_meta_data->>'referral_code', ''))), '^HK-', '');
  v_att_token := trim(coalesce(new.raw_user_meta_data->>'referral_attribution_token', ''));

  if v_ref_code <> '' then
    select id into v_referrer_id
    from public.profiles
    where upper(referral_code) = v_ref_code
      and id <> new.id
      and coalesce(phone, '') <> coalesce(v_phone, '__none__')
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

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Safe self-heal RPC for logged-in users when profile/wallet row is missing
create or replace function public.ensure_user_profile(
  p_full_name text default null,
  p_phone text default null
)
returns public.profiles
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_name text;
  v_phone text;
  v_code text;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  v_name := left(coalesce(nullif(trim(p_full_name), ''), 'ব্যবহারকারী'), 120);
  v_phone := regexp_replace(coalesce(trim(p_phone), ''), '\D', '', 'g');
  if length(v_phone) = 13 and v_phone like '880%' then
    v_phone := substring(v_phone from 3);
  end if;
  if v_phone !~ '^01[3-9][0-9]{8}$' then
    v_phone := null;
  end if;
  if v_phone is not null and exists (select 1 from public.profiles where phone = v_phone and id <> v_uid) then
    v_phone := null;
  end if;

  v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.profiles (id, full_name, phone, referral_code)
  values (v_uid, v_name, v_phone, v_code)
  on conflict (id) do update
  set full_name = coalesce(nullif(trim(public.profiles.full_name), ''), excluded.full_name),
      phone = coalesce(nullif(trim(public.profiles.phone), ''), excluded.phone),
      referral_code = coalesce(nullif(trim(public.profiles.referral_code), ''), excluded.referral_code),
      updated_at = now();

  insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
  values (v_uid, 0, 0, 0, 0, 0)
  on conflict (user_id) do nothing;

  if to_regclass('public.user_point_wallets') is not null then
    insert into public.user_point_wallets (user_id)
    values (v_uid)
    on conflict (user_id) do nothing;
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  return v_prof;
end;
$$;

revoke all on function public.ensure_user_profile(text, text) from public, anon;
grant execute on function public.ensure_user_profile(text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. BACKFILL MISSING PROFILES / WALLETS FOR EXISTING AUTH.USERS
-- -----------------------------------------------------------------------------
do $$
declare
  v_rec record;
  v_phone text;
  v_name text;
begin
  for v_rec in
    select u.id, u.email, u.phone, u.raw_user_meta_data
    from auth.users u
  loop
    v_name := left(coalesce(nullif(trim(v_rec.raw_user_meta_data->>'full_name'), ''), split_part(coalesce(v_rec.email, ''), '@', 1), 'ব্যবহারকারী'), 120);
    v_phone := regexp_replace(coalesce(nullif(trim(v_rec.raw_user_meta_data->>'phone'), ''), nullif(trim(v_rec.phone), ''), ''), '\D', '', 'g');
    if length(v_phone) = 13 and v_phone like '880%' then
      v_phone := substring(v_phone from 3);
    elsif v_phone = '' and coalesce(v_rec.email, '') ~ '^01[3-9][0-9]{8}@hatkhoroch\.app$' then
      v_phone := split_part(v_rec.email, '@', 1);
    end if;
    if v_phone = '' or exists (select 1 from public.profiles where phone = v_phone and id <> v_rec.id) then
      v_phone := null;
    end if;

    insert into public.profiles (id, full_name, phone, referral_code)
    values (v_rec.id, v_name, v_phone, upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)))
    on conflict (id) do update
    set full_name = coalesce(nullif(trim(public.profiles.full_name), ''), excluded.full_name),
        phone = coalesce(nullif(trim(public.profiles.phone), ''), excluded.phone);

    insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
    values (v_rec.id, 0, 0, 0, 0, 0)
    on conflict (user_id) do nothing;

    if to_regclass('public.user_point_wallets') is not null then
      insert into public.user_point_wallets (user_id)
      values (v_rec.id)
      on conflict (user_id) do nothing;
    end if;
  end loop;
end $$;

-- Confirm synthetic phone-as-email users and ensure configured admin role
update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now())
where email_confirmed_at is null
  and (email like '%@hatkhoroch.app' or lower(email) = lower('nazimsat786@gmail.com'));

update public.profiles p
set role = 'admin',
    is_activated = true,
    is_banned = false,
    updated_at = now()
from auth.users u
where u.id = p.id
  and lower(u.email) = lower('nazimsat786@gmail.com');

commit;

notify pgrst, 'reload schema';

-- Verification Summary (read-only output)
select
  (select count(*) from auth.users) as auth_users_count,
  (select count(*) from public.profiles) as profiles_count,
  (select count(*) from public.wallets) as wallets_count,
  (select count(*) from information_schema.tables where table_schema = 'public' and table_name like '%game%') as remaining_gaming_tables,
  (select count(*) from information_schema.columns where table_schema = 'public' and table_name = 'profiles' and column_name = 'security_pin') as legacy_pin_col_count;
