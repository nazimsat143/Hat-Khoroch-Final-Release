-- ============================================================================
-- HAT KHOROCH — REMOVE LEGACY TASKS & GAMING + 4-DIGIT BACKUP PIN RECOVERY
-- Target Project: https://zeeinbrbljsuaysdotow.supabase.co
-- Admin Email: nazimsat786@gmail.com
-- Safe & Idempotent: Run directly in Supabase Dashboard -> SQL Editor.
-- Preserves all user profiles, wallets, ledger, referrals, withdrawals, & MediaHub.
-- ============================================================================

begin;

create extension if not exists pgcrypto with schema extensions;

-- ----------------------------------------------------------------------------
-- 1. DROP LEGACY TASK & GAMING RPC FUNCTIONS (ALL OVERLOADS)
-- ----------------------------------------------------------------------------
do $$
declare
  fn record;
begin
  for fn in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'submit_task',
        'admin_review_task_submission',
        'create_owner_task_request',
        'start_marketplace_task',
        'submit_marketplace_proof',
        'admin_review_marketplace_submission',
        'admin_review_owner_task',
        'internal_cancel_task_and_refund',
        'cancel_owner_task',
        'admin_toggle_task_status',
        'get_owner_task_dashboard',
        'admin_get_usage_metrics',
        'reset_password_with_pin',
        'update_admin_security_pin',
        'place_game_entry',
        'settle_game_session',
        'resolve_game_round',
        'spin_wheel',
        'play_game',
        'submit_game_score',
        'claim_game_reward',
        'admin_update_gaming_settings',
        'create_game_session'
      )
  loop
    execute format('drop function if exists %I.%I(%s) cascade;', fn.nspname, fn.proname, fn.args);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 2. CLEANLY REMOVE TASK STORAGE POLICIES & TASK/GAMING TABLES
-- ----------------------------------------------------------------------------
do $$
begin
  drop policy if exists "Workers upload own task proofs" on storage.objects;
  drop policy if exists "Workers and admins view task proofs" on storage.objects;
  drop policy if exists "Workers and admins delete task proofs" on storage.objects;
exception when others then null;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime drop table public.task_categories; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.task_types; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.tasks; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.task_participations; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.task_submissions; exception when others then null; end;
  end if;
end $$;

drop table if exists public.task_participations cascade;
drop table if exists public.task_submissions cascade;
drop table if exists public.tasks cascade;
drop table if exists public.task_types cascade;
drop table if exists public.task_categories cascade;

drop table if exists public.public_game_sessions cascade;
drop table if exists public.public_gaming_system_settings cascade;
drop table if exists public.gaming_financial_ledger cascade;
drop table if exists public.game_entries cascade;
drop table if exists public.game_sessions cascade;
drop table if exists public.gaming_system_settings cascade;
drop table if exists public.games cascade;

alter table public.wallets drop column if exists sandbox_balance;
alter table public.profiles drop column if exists security_pin;

-- Keep historical transaction_type values valid so existing user ledger rows stay intact
alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger add constraint transaction_ledger_transaction_type_check
  check (
    transaction_type in (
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
    )
  );

-- ----------------------------------------------------------------------------
-- 3. FIX get_multi_platform_user_summary() SO IT DOES NOT QUERY task_submissions
-- ----------------------------------------------------------------------------
create or replace function public.get_multi_platform_user_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_pw public.user_point_wallets%rowtype;
  v_w public.wallets%rowtype;
  v_active_paisa bigint := 0;
  v_refer_paisa bigint := 0;
  v_available_paisa bigint := 0;
  v_completed_watches integer := 0;
  v_total_campaigns integer := 0;
  v_running_campaigns integer := 0;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  if to_regclass('public.user_point_wallets') is not null then
    insert into public.user_point_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
    select * into v_pw from public.user_point_wallets where user_id = v_uid;
  end if;

  select * into v_w from public.wallets where user_id = v_uid;
  if found then
    v_available_paisa := greatest(0, coalesce(v_w.available_balance, 0));
    v_active_paisa := greatest(0, coalesce(v_w.active_balance, 0));
    v_refer_paisa := greatest(0, coalesce(v_w.refer_balance, 0));
    if v_refer_paisa = 0 and v_available_paisa > v_active_paisa then
      v_refer_paisa := v_available_paisa - v_active_paisa;
    end if;
    if v_available_paisa < (v_active_paisa + v_refer_paisa) then
      v_available_paisa := v_active_paisa + v_refer_paisa;
    end if;
  end if;

  if to_regclass('public.video_watch_sessions') is not null then
    select count(*)::integer into v_completed_watches
    from public.video_watch_sessions
    where user_id = v_uid and status in ('pending_review', 'approved');
  end if;

  if to_regclass('public.creator_campaigns') is not null then
    select
      count(*)::integer,
      count(*) filter (where status = 'running')::integer
    into v_total_campaigns, v_running_campaigns
    from public.creator_campaigns
    where user_id = v_uid;
  end if;

  return jsonb_build_object(
    'available_points', coalesce(v_pw.available_points, 0),
    'pending_points', coalesce(v_pw.pending_points, 0),
    'used_points', coalesce(v_pw.used_points, 0),
    'purchased_points', coalesce(v_pw.purchased_points, 0),
    'lifetime_earned_points', coalesce(v_pw.lifetime_earned_points, 0),
    'active_balance_paisa', v_active_paisa,
    'bonus_balance_paisa', v_refer_paisa,
    'available_balance_paisa', v_available_paisa,
    'completed_tasks', v_completed_watches,
    'completed_watches', v_completed_watches,
    'total_campaigns', v_total_campaigns,
    'running_campaigns', v_running_campaigns
  );
end;
$$;

revoke all on function public.get_multi_platform_user_summary() from public, anon;
grant execute on function public.get_multi_platform_user_summary() to authenticated;

-- ----------------------------------------------------------------------------
-- 4. SERVER-ONLY HASHED 4-DIGIT BACKUP PIN STORAGE (ZERO CLIENT READ/WRITE)
-- ----------------------------------------------------------------------------
create table if not exists public.account_recovery_secrets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.account_recovery_secrets enable row level security;
revoke all on table public.account_recovery_secrets from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. RPC: AUTHENTICATED USER OR ADMIN SETS / UPDATES 4-DIGIT BACKUP PIN
-- ----------------------------------------------------------------------------
create or replace function public.set_account_backup_pin(p_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_pin text;
  v_banned boolean := false;
begin
  if v_uid is null then
    raise exception 'not_authenticated';
  end if;

  v_pin := translate(trim(coalesce(p_pin, '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_pin !~ '^\d{4}$' then
    raise exception 'invalid_pin_format';
  end if;

  select coalesce(is_banned, false) into v_banned
  from public.profiles
  where id = v_uid;

  if v_banned then
    raise exception 'account_banned';
  end if;

  insert into public.account_recovery_secrets (user_id, pin_hash, failed_attempts, locked_until, updated_at)
  values (v_uid, extensions.crypt(v_pin, extensions.gen_salt('bf', 8)), 0, null, now())
  on conflict (user_id) do update
  set pin_hash = excluded.pin_hash,
      failed_attempts = 0,
      locked_until = null,
      updated_at = now();
end;
$$;

revoke all on function public.set_account_backup_pin(text) from public, anon;
grant execute on function public.set_account_backup_pin(text) to authenticated;

-- ----------------------------------------------------------------------------
-- 6. RPC: USER FORGOT PASSWORD VIA PHONE (01XXXXXXXXX) + 4-DIGIT BACKUP PIN
-- ----------------------------------------------------------------------------
create or replace function public.reset_user_password_with_pin(
  p_phone text,
  p_pin text,
  p_new_password text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_phone text;
  v_pin text;
  v_uid uuid;
  v_secret public.account_recovery_secrets%rowtype;
  v_attempts integer;
begin
  v_phone := regexp_replace(translate(trim(coalesce(p_phone, '')), '০১২৩৪৫৬৭৮৯', '0123456789'), '\D', '', 'g');
  if length(v_phone) = 15 and v_phone like '00880%' then
    v_phone := substring(v_phone from 5);
  elsif length(v_phone) = 13 and v_phone like '880%' then
    v_phone := substring(v_phone from 3);
  end if;

  if v_phone !~ '^01[3-9][0-9]{8}$' then
    raise exception 'invalid_phone_format';
  end if;

  v_pin := translate(trim(coalesce(p_pin, '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_pin !~ '^\d{4}$' then
    raise exception 'invalid_pin_format';
  end if;

  if length(coalesce(p_new_password, '')) < 8 then
    raise exception 'password_too_short';
  end if;

  select u.id into v_uid
  from auth.users u
  join public.profiles p on p.id = u.id
  where coalesce(p.role, 'user') <> 'admin'
    and not coalesce(p.is_banned, false)
    and (
      p.phone = v_phone
      or lower(coalesce(u.email, '')) = lower(v_phone || '@hatkhoroch.app')
      or coalesce(u.phone, '') = ('+88' || v_phone)
    )
  limit 1;

  if v_uid is null then
    raise exception 'invalid_recovery_credentials';
  end if;

  select * into v_secret
  from public.account_recovery_secrets
  where user_id = v_uid
  for update;

  if not found then
    raise exception 'invalid_recovery_credentials';
  end if;

  if v_secret.locked_until is not null and v_secret.locked_until > now() then
    raise exception 'too_many_attempts';
  end if;

  if extensions.crypt(v_pin, v_secret.pin_hash) <> v_secret.pin_hash then
    v_attempts := coalesce(v_secret.failed_attempts, 0) + 1;
    update public.account_recovery_secrets
    set failed_attempts = v_attempts,
        locked_until = case when v_attempts >= 5 then now() + interval '15 minutes' else null end,
        updated_at = now()
    where user_id = v_uid;

    if v_attempts >= 5 then
      raise exception 'too_many_attempts';
    end if;
    raise exception 'invalid_recovery_credentials';
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_uid;

  update public.account_recovery_secrets
  set failed_attempts = 0,
      locked_until = null,
      updated_at = now()
  where user_id = v_uid;
end;
$$;

revoke all on function public.reset_user_password_with_pin(text, text, text) from public;
grant execute on function public.reset_user_password_with_pin(text, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 7. RPC: ADMIN FORGOT PASSWORD VIA GMAIL + 4-DIGIT BACKUP PIN
-- ----------------------------------------------------------------------------
create or replace function public.reset_admin_password_with_pin(
  p_email text,
  p_pin text,
  p_new_password text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_email text;
  v_pin text;
  v_uid uuid;
  v_secret public.account_recovery_secrets%rowtype;
  v_attempts integer;
begin
  v_email := lower(trim(coalesce(p_email, '')));
  if v_email = '' or position('@' in v_email) = 0 then
    raise exception 'invalid_email_format';
  end if;

  v_pin := translate(trim(coalesce(p_pin, '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_pin !~ '^\d{4}$' then
    raise exception 'invalid_pin_format';
  end if;

  if length(coalesce(p_new_password, '')) < 8 then
    raise exception 'password_too_short';
  end if;

  select u.id into v_uid
  from auth.users u
  join public.profiles p on p.id = u.id
  where p.role = 'admin'
    and not coalesce(p.is_banned, false)
    and lower(coalesce(u.email, '')) = v_email
  limit 1;

  if v_uid is null then
    raise exception 'invalid_recovery_credentials';
  end if;

  select * into v_secret
  from public.account_recovery_secrets
  where user_id = v_uid
  for update;

  if not found then
    raise exception 'invalid_recovery_credentials';
  end if;

  if v_secret.locked_until is not null and v_secret.locked_until > now() then
    raise exception 'too_many_attempts';
  end if;

  if extensions.crypt(v_pin, v_secret.pin_hash) <> v_secret.pin_hash then
    v_attempts := coalesce(v_secret.failed_attempts, 0) + 1;
    update public.account_recovery_secrets
    set failed_attempts = v_attempts,
        locked_until = case when v_attempts >= 5 then now() + interval '15 minutes' else null end,
        updated_at = now()
    where user_id = v_uid;

    if v_attempts >= 5 then
      raise exception 'too_many_attempts';
    end if;
    raise exception 'invalid_recovery_credentials';
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_uid;

  update public.account_recovery_secrets
  set failed_attempts = 0,
      locked_until = null,
      updated_at = now()
  where user_id = v_uid;
end;
$$;

revoke all on function public.reset_admin_password_with_pin(text, text, text) from public;
grant execute on function public.reset_admin_password_with_pin(text, text, text) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 8. UPDATE handle_new_user() TRIGGER FOR BACKUP PIN & ADMIN GATING
-- ----------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_name text;
  v_phone text;
  v_ref_code text;
  v_att_token text;
  v_referrer_id uuid;
  v_new_code text;
  v_is_admin_signup boolean := false;
  v_raw_pin text;
begin
  v_is_admin_signup := (
    lower(coalesce(new.email, '')) = lower('nazimsat786@gmail.com')
    or (
      coalesce(new.raw_user_meta_data->>'requested_role', '') = 'admin'
      and not exists (select 1 from public.profiles where role = 'admin')
    )
  );

  v_name := left(
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      case when v_is_admin_signup then 'Super Admin' else split_part(coalesce(new.email, ''), '@', 1) end,
      'ব্যবহারকারী'
    ),
    120
  );

  v_phone := regexp_replace(
    translate(coalesce(nullif(trim(new.raw_user_meta_data->>'phone'), ''), nullif(trim(new.phone), ''), ''), '০১২৩৪৫৬৭৮৯', '0123456789'),
    '\D',
    '',
    'g'
  );
  if length(v_phone) = 15 and v_phone like '00880%' then
    v_phone := substring(v_phone from 5);
  elsif length(v_phone) = 13 and v_phone like '880%' then
    v_phone := substring(v_phone from 3);
  elsif v_phone = '' and coalesce(new.email, '') ~ '^01[3-9][0-9]{8}@hatkhoroch\.app$' then
    v_phone := split_part(new.email, '@', 1);
  end if;

  if v_phone !~ '^01[3-9][0-9]{8}$' or exists (select 1 from public.profiles where phone = v_phone and id <> new.id) then
    v_phone := null;
  end if;

  v_new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.profiles (id, full_name, phone, role, is_activated, is_banned, referral_code)
  values (
    new.id,
    v_name,
    v_phone,
    case when v_is_admin_signup then 'admin' else 'user' end,
    v_is_admin_signup,
    false,
    v_new_code
  )
  on conflict (id) do update
  set full_name = coalesce(nullif(trim(public.profiles.full_name), ''), excluded.full_name),
      phone = coalesce(nullif(trim(public.profiles.phone), ''), excluded.phone),
      role = case when v_is_admin_signup then 'admin' else public.profiles.role end,
      is_activated = case when v_is_admin_signup then true else public.profiles.is_activated end,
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

  v_raw_pin := translate(trim(coalesce(new.raw_user_meta_data->>'backup_pin', '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_raw_pin ~ '^\d{4}$' then
    insert into public.account_recovery_secrets (user_id, pin_hash, failed_attempts, locked_until, updated_at)
    values (new.id, extensions.crypt(v_raw_pin, extensions.gen_salt('bf', 8)), 0, null, now())
    on conflict (user_id) do update
    set pin_hash = excluded.pin_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now();
  end if;

  if coalesce(new.email, '') ~* '^01[3-9][0-9]{8}@hatkhoroch\.app$'
     or lower(coalesce(new.email, '')) = lower('nazimsat786@gmail.com')
     or v_is_admin_signup
     or (coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'backup_pin') then
    update auth.users
    set email_confirmed_at = case
          when coalesce(new.email, '') ~* '^01[3-9][0-9]{8}@hatkhoroch\.app$'
               or lower(coalesce(new.email, '')) = lower('nazimsat786@gmail.com')
               or v_is_admin_signup
          then coalesce(email_confirmed_at, now())
          else email_confirmed_at
        end,
        raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) - 'backup_pin' - 'requested_role'
    where id = new.id;
  end if;

  if not v_is_admin_signup then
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
  end if;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 9. ENSURE EXISTING USERS EMAIL CONFIRMED & ADMIN ACCESS FOR nazimsat786@gmail.com
-- ----------------------------------------------------------------------------
update auth.users
set raw_user_meta_data = raw_user_meta_data - 'backup_pin' - 'requested_role'
where raw_user_meta_data ? 'backup_pin'
   or raw_user_meta_data ? 'requested_role';

do $$
declare
  v_admin_uid uuid;
begin
  select id into v_admin_uid
  from auth.users
  where lower(email) = lower('nazimsat786@gmail.com')
  limit 1;

  if v_admin_uid is not null then
    update auth.users
    set email_confirmed_at = coalesce(email_confirmed_at, now())
    where id = v_admin_uid and email_confirmed_at is null;

    insert into public.profiles (id, full_name, role, is_activated, is_banned)
    values (v_admin_uid, 'Super Admin', 'admin', true, false)
    on conflict (id) do update
    set role = 'admin',
        is_activated = true,
        is_banned = false,
        updated_at = now();

    insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
    values (v_admin_uid, 0, 0, 0, 0, 0)
    on conflict (user_id) do nothing;

    if to_regclass('public.user_point_wallets') is not null then
      insert into public.user_point_wallets (user_id)
      values (v_admin_uid)
      on conflict (user_id) do nothing;
    end if;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
