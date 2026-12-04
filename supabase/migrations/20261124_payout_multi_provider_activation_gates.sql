-- 20261124_payout_multi_provider_activation_gates.sql
-- 1. Multi-Provider Payout Numbers (bKash / Nagad / Rocket) editable from Wallet & Settings
-- 2. Mandatory One-Time Account Activation Gate on Video Watch & Campaign Boost RPCs
-- 3. Automatic One-Time Account Activation on Approved Add Money (>= activation_fee) + Single-Time Referrer Bonus

begin;

-- ============================================================================
-- 1. MULTI-PROVIDER PAYOUT ACCOUNTS (bKash, Nagad, Rocket)
-- ============================================================================
alter table public.payment_accounts add column if not exists bkash_number text;
alter table public.payment_accounts add column if not exists nagad_number text;
alter table public.payment_accounts add column if not exists rocket_number text;
alter table public.payment_accounts add column if not exists updated_at timestamptz default now();

-- Backfill existing single-provider rows into per-provider columns
update public.payment_accounts
set
  bkash_number = coalesce(bkash_number, case when provider = 'bKash' then account_number else null end),
  nagad_number = coalesce(nagad_number, case when provider = 'Nagad' then account_number else null end),
  rocket_number = coalesce(rocket_number, case when provider = 'Rocket' then account_number else null end),
  updated_at = coalesce(updated_at, created_at, now())
where bkash_number is null or nagad_number is null or rocket_number is null;

-- Allow authenticated users to upsert all/individual payout numbers & switch active provider
create or replace function public.upsert_user_payout_accounts(
  p_active_provider text default null,
  p_bkash text default null,
  p_nagad text default null,
  p_rocket text default null
)
returns public.payment_accounts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_existing public.payment_accounts%rowtype;
  v_has_existing boolean := false;
  v_bkash text;
  v_nagad text;
  v_rocket text;
  v_clean text;
  v_provider text;
  v_active_num text;
  v_result public.payment_accounts%rowtype;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found or coalesce(v_prof.is_banned, false) then
    raise exception 'account_banned_or_missing';
  end if;

  select * into v_existing
  from public.payment_accounts
  where user_id = v_uid
  for update;
  v_has_existing := found;

  if v_has_existing then
    v_bkash := coalesce(v_existing.bkash_number, case when v_existing.provider = 'bKash' then v_existing.account_number else null end);
    v_nagad := coalesce(v_existing.nagad_number, case when v_existing.provider = 'Nagad' then v_existing.account_number else null end);
    v_rocket := coalesce(v_existing.rocket_number, case when v_existing.provider = 'Rocket' then v_existing.account_number else null end);
  end if;

  if p_bkash is not null then
    v_clean := regexp_replace(trim(p_bkash), '[\s-]+', '', 'g');
    if v_clean = '' then
      v_bkash := null;
    elsif v_clean ~ '^01[3-9][0-9]{8}$' then
      v_bkash := v_clean;
    else
      raise exception 'invalid_bkash_number';
    end if;
  end if;

  if p_nagad is not null then
    v_clean := regexp_replace(trim(p_nagad), '[\s-]+', '', 'g');
    if v_clean = '' then
      v_nagad := null;
    elsif v_clean ~ '^01[3-9][0-9]{8}$' then
      v_nagad := v_clean;
    else
      raise exception 'invalid_nagad_number';
    end if;
  end if;

  if p_rocket is not null then
    v_clean := regexp_replace(trim(p_rocket), '[\s-]+', '', 'g');
    if v_clean = '' then
      v_rocket := null;
    elsif v_clean ~ '^01[3-9][0-9]{8}$' then
      v_rocket := v_clean;
    else
      raise exception 'invalid_rocket_number';
    end if;
  end if;

  if p_active_provider is not null and p_active_provider in ('bKash', 'Nagad', 'Rocket') then
    v_provider := p_active_provider;
  elsif v_has_existing and v_existing.provider in ('bKash', 'Nagad', 'Rocket') then
    v_provider := v_existing.provider;
  else
    v_provider := case
      when v_bkash is not null then 'bKash'
      when v_nagad is not null then 'Nagad'
      when v_rocket is not null then 'Rocket'
      else 'bKash'
    end;
  end if;

  v_active_num := case v_provider
    when 'bKash' then v_bkash
    when 'Nagad' then v_nagad
    else v_rocket
  end;

  if v_active_num is null then
    if v_bkash is not null then
      v_provider := 'bKash';
      v_active_num := v_bkash;
    elsif v_nagad is not null then
      v_provider := 'Nagad';
      v_active_num := v_nagad;
    elsif v_rocket is not null then
      v_provider := 'Rocket';
      v_active_num := v_rocket;
    else
      raise exception 'payout_number_required';
    end if;
  end if;

  insert into public.payment_accounts (
    user_id, provider, account_number, is_locked, bkash_number, nagad_number, rocket_number, updated_at
  ) values (
    v_uid, v_provider, v_active_num, false, v_bkash, v_nagad, v_rocket, now()
  )
  on conflict (user_id) do update
  set provider = excluded.provider,
      account_number = excluded.account_number,
      is_locked = false,
      bkash_number = excluded.bkash_number,
      nagad_number = excluded.nagad_number,
      rocket_number = excluded.rocket_number,
      updated_at = now()
  returning * into v_result;

  return v_result;
end;
$$;

revoke all on function public.upsert_user_payout_accounts(text, text, text, text) from public, anon;
grant execute on function public.upsert_user_payout_accounts(text, text, text, text) to authenticated;

create or replace function public.select_user_payout_provider(p_provider text)
returns public.payment_accounts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_existing public.payment_accounts%rowtype;
  v_num text;
  v_result public.payment_accounts%rowtype;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;
  if p_provider is null or p_provider not in ('bKash', 'Nagad', 'Rocket') then
    raise exception 'invalid_provider';
  end if;

  select * into v_existing
  from public.payment_accounts
  where user_id = v_uid
  for update;

  if not found then
    raise exception 'provider_number_not_set';
  end if;

  v_num := case p_provider
    when 'bKash' then coalesce(v_existing.bkash_number, case when v_existing.provider = 'bKash' then v_existing.account_number else null end)
    when 'Nagad' then coalesce(v_existing.nagad_number, case when v_existing.provider = 'Nagad' then v_existing.account_number else null end)
    else coalesce(v_existing.rocket_number, case when v_existing.provider = 'Rocket' then v_existing.account_number else null end)
  end;

  if v_num is null or v_num !~ '^01[3-9][0-9]{8}$' then
    raise exception 'provider_number_not_set';
  end if;

  update public.payment_accounts
  set provider = p_provider,
      account_number = v_num,
      is_locked = false,
      updated_at = now()
  where user_id = v_uid
  returning * into v_result;

  return v_result;
end;
$$;

revoke all on function public.select_user_payout_provider(text) from public, anon;
grant execute on function public.select_user_payout_provider(text) to authenticated;

-- Sync admin user override RPC with per-provider number columns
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
declare
  v_num text := nullif(regexp_replace(trim(coalesce(p_payment_number, '')), '[\s-]+', '', 'g'), '');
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

  if p_payment_provider is not null and p_payment_provider in ('bKash', 'Nagad', 'Rocket') and v_num is not null then
    insert into public.payment_accounts (
      user_id, provider, account_number, is_locked,
      bkash_number, nagad_number, rocket_number, updated_at
    )
    values (
      p_user_id,
      p_payment_provider,
      v_num,
      false,
      case when p_payment_provider = 'bKash' then v_num else null end,
      case when p_payment_provider = 'Nagad' then v_num else null end,
      case when p_payment_provider = 'Rocket' then v_num else null end,
      now()
    )
    on conflict (user_id) do update
    set provider = excluded.provider,
        account_number = excluded.account_number,
        bkash_number = coalesce(excluded.bkash_number, public.payment_accounts.bkash_number),
        nagad_number = coalesce(excluded.nagad_number, public.payment_accounts.nagad_number),
        rocket_number = coalesce(excluded.rocket_number, public.payment_accounts.rocket_number),
        updated_at = now();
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

-- Keep request_withdrawal 1-arg signature intact while supporting synced multi-provider selection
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
  v_target_number text;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  select * into bs from public.app_business_settings where id='primary';
  if not found then raise exception 'business_settings_missing'; end if;
  if p_amount is null or p_amount < bs.minimum_withdrawal_paisa then raise exception 'minimum_withdrawal_not_met'; end if;
  select * into prof from public.profiles where id=uid for update;
  if not found or not prof.is_activated or prof.is_banned then raise exception 'activation_required'; end if;
  select * into pa from public.payment_accounts where user_id=uid for update;
  if not found then raise exception 'payment_account_required'; end if;

  v_target_number := case pa.provider
    when 'bKash' then coalesce(nullif(pa.bkash_number, ''), pa.account_number)
    when 'Nagad' then coalesce(nullif(pa.nagad_number, ''), pa.account_number)
    when 'Rocket' then coalesce(nullif(pa.rocket_number, ''), pa.account_number)
    else pa.account_number
  end;
  if v_target_number is null or v_target_number !~ '^01[3-9][0-9]{8}$' then
    raise exception 'payment_account_required';
  end if;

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
    uid, net, pa.provider, v_target_number, 'requested',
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
    'উত্তোলনের অনুরোধ (' || pa.provider || ' - ' || v_target_number || ') • কমিশন ও চার্জ বাদে নিট প্রাপ্য ৳' || to_char(net::numeric / 100.0, 'FM999999990.00'),
    req_id,
    'withdrawal-request:'||req_id::text
  );

  return req_id;
end;
$$;

revoke all on function public.request_withdrawal(bigint) from public, anon;
grant execute on function public.request_withdrawal(bigint) to authenticated;

-- ============================================================================
-- 2. MANDATORY ONE-TIME ACTIVATION GATES ON WATCH & CAMPAIGN BOOST RPCs
-- ============================================================================
create or replace function public.start_video_watch_session(p_video_id uuid)
returns public.video_watch_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_video public.platform_videos%rowtype;
  v_existing public.video_watch_sessions%rowtype;
  v_created public.video_watch_sessions%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if p_video_id is null then raise exception 'video_required'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned then raise exception 'account_banned_or_missing'; end if;
  if not coalesce(v_profile.is_activated, false) then raise exception 'activation_required'; end if;

  select * into v_video from public.platform_videos where id = p_video_id;
  if not found or v_video.status <> 'active' then raise exception 'video_not_available'; end if;
  if v_video.submitted_by = v_uid then raise exception 'cannot_watch_own_campaign'; end if;

  select * into v_existing
  from public.video_watch_sessions
  where user_id = v_uid and video_id = p_video_id
  for update;

  if found then
    if v_existing.status in ('pending_review', 'approved', 'fraud_flagged') then
      raise exception 'video_already_watched';
    end if;
    return v_existing;
  end if;

  insert into public.video_watch_sessions (
    user_id, video_id, platform, watched_seconds, required_seconds, points_awarded, status, idempotency_key
  )
  values (
    v_uid,
    v_video.id,
    v_video.platform,
    0,
    v_video.min_watch_seconds,
    v_video.points_reward,
    'started',
    'watch-session:' || v_uid::text || ':' || v_video.id::text
  )
  returning * into v_created;

  return v_created;
end;
$$;

revoke all on function public.start_video_watch_session(uuid) from public, anon;
grant execute on function public.start_video_watch_session(uuid) to authenticated;

create or replace function public.complete_video_watch_session(
  p_session_id uuid,
  p_watched_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_sess public.video_watch_sessions%rowtype;
  v_video public.platform_videos%rowtype;
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_elapsed_real integer := 0;
  v_safe_watched integer := 0;
  v_idem text;
  v_new_used integer := 0;
  v_new_rem integer := 0;
  v_new_delivered integer := 0;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or coalesce(v_profile.is_banned, false) then raise exception 'account_banned_or_missing'; end if;
  if not coalesce(v_profile.is_activated, false) then raise exception 'activation_required'; end if;

  select * into v_sess
  from public.video_watch_sessions
  where id = p_session_id and user_id = v_uid
  for update;

  if not found then raise exception 'session_not_found'; end if;
  if v_sess.status in ('pending_review', 'approved') then
    return jsonb_build_object('status', v_sess.status, 'points_awarded', v_sess.points_awarded, 'already_completed', true);
  end if;
  if v_sess.status in ('rejected', 'fraud_flagged') then
    raise exception 'session_blocked_by_admin';
  end if;

  select * into v_video from public.platform_videos where id = v_sess.video_id;
  if not found then raise exception 'video_not_found'; end if;

  v_elapsed_real := greatest(0, floor(extract(epoch from (now() - v_sess.started_at)))::integer);
  v_safe_watched := least(greatest(0, coalesce(p_watched_seconds, 0)), v_elapsed_real + 3);

  if v_safe_watched < v_sess.required_seconds then
    raise exception 'insufficient_watch_time';
  end if;

  v_idem := 'watch-approved:' || v_sess.id::text;

  update public.video_watch_sessions
  set watched_seconds = v_safe_watched,
      status = 'approved',
      completed_at = now(),
      reviewed_at = now(),
      review_note = 'Auto-verified wall-clock watch timer'
  where id = v_sess.id;

  insert into public.user_point_wallets (
    user_id, available_points, pending_points, used_points, purchased_points, lifetime_earned_points, updated_at
  )
  values (
    v_uid, v_sess.points_awarded, 0, 0, 0, v_sess.points_awarded, now()
  )
  on conflict (user_id) do update
  set available_points = public.user_point_wallets.available_points + v_sess.points_awarded,
      lifetime_earned_points = public.user_point_wallets.lifetime_earned_points + v_sess.points_awarded,
      updated_at = now();

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    v_sess.platform,
    'watch_approved',
    v_sess.points_awarded,
    'available',
    'Watched Video Stream · ' || left(v_video.title, 65),
    v_sess.id,
    v_idem
  )
  on conflict (idempotency_key) do nothing;

  if v_video.campaign_id is not null then
    select * into v_camp from public.creator_campaigns where id = v_video.campaign_id for update;
    if found and v_camp.status = 'running' then
      select * into v_budget from public.campaign_budgets where campaign_id = v_camp.id for update;
      v_new_delivered := coalesce(v_camp.delivered_views, 0) + 1;
      v_new_used := least(coalesce(v_budget.total_points, v_camp.total_budget_points), coalesce(v_budget.used_points, 0) + v_sess.points_awarded);
      v_new_rem := greatest(0, coalesce(v_budget.total_points, v_camp.total_budget_points) - v_new_used);

      update public.campaign_budgets
      set used_points = v_new_used,
          remaining_points = v_new_rem,
          updated_at = now()
      where campaign_id = v_camp.id;

      if v_new_delivered >= coalesce(v_camp.target_views, 1) or v_new_rem <= 0 then
        update public.creator_campaigns
        set delivered_views = v_new_delivered,
            status = 'completed',
            updated_at = now()
        where id = v_camp.id;

        update public.platform_videos
        set status = 'paused', updated_at = now()
        where id = v_video.id;
      else
        update public.creator_campaigns
        set delivered_views = v_new_delivered,
            updated_at = now()
        where id = v_camp.id;
      end if;

      insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
      values (
        v_camp.id,
        v_uid,
        v_camp.platform,
        'view_delivered',
        v_sess.points_awarded,
        jsonb_build_object('delivered_views', v_new_delivered, 'watched_seconds', v_safe_watched)
      );
    end if;
  end if;

  return jsonb_build_object(
    'status', 'approved',
    'points_awarded', v_sess.points_awarded,
    'watched_seconds', v_safe_watched
  );
end;
$$;

revoke all on function public.complete_video_watch_session(uuid, integer) from public, anon;
grant execute on function public.complete_video_watch_session(uuid, integer) to authenticated;

create or replace function public.launch_creator_campaign(
  p_platform text,
  p_category_id uuid,
  p_campaign_name text,
  p_description text,
  p_video_url text,
  p_video_external_id text,
  p_verified_title text,
  p_verified_thumbnail_url text,
  p_verified_channel_or_page text,
  p_duration_days integer,
  p_placement text,
  p_target_audience text,
  p_budget_points integer,
  p_is_verified_link boolean default true,
  p_target_views integer default 10,
  p_watch_duration_seconds integer default 30
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_ps public.platform_settings%rowtype;
  v_pw public.user_point_wallets%rowtype;
  v_campaign_id uuid;
  v_combined text;
  v_cat public.platform_categories%rowtype;
  v_views integer := greatest(1, coalesce(p_target_views, 10));
  v_watch_sec integer := greatest(10, least(600, coalesce(p_watch_duration_seconds, 30)));
  v_clean_budget integer := greatest(coalesce(p_budget_points, 0), v_views * v_watch_sec);
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if p_platform not in ('YouTube', 'Facebook') then raise exception 'invalid_platform'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned then raise exception 'account_banned_or_missing'; end if;
  if not coalesce(v_profile.is_activated, false) then raise exception 'activation_required'; end if;

  select * into v_ps from public.platform_settings where platform = p_platform;
  if found and not v_ps.allow_campaign_creation then
    raise exception 'campaign_creation_disabled';
  end if;
  if found and v_ps.require_link_verification and not coalesce(p_is_verified_link, false) then
    raise exception 'link_verification_required';
  end if;

  if length(trim(coalesce(p_campaign_name, ''))) < 2 then raise exception 'campaign_name_too_short'; end if;
  if length(trim(coalesce(p_video_url, ''))) < 8 then raise exception 'video_url_required'; end if;
  if coalesce(p_duration_days, 0) < 1 or coalesce(p_duration_days, 0) > 90 then raise exception 'invalid_duration_days'; end if;

  if found then
    if v_clean_budget < v_ps.min_campaign_points or v_clean_budget > greatest(v_ps.max_campaign_points, 1000000) then
      raise exception 'campaign_budget_out_of_range';
    end if;
  elsif v_clean_budget < 10 then
    raise exception 'campaign_budget_out_of_range';
  end if;

  if p_category_id is not null then
    select * into v_cat from public.platform_categories where id = p_category_id and platform = p_platform;
    if not found then
      raise exception 'category_platform_mismatch';
    end if;
  end if;

  v_combined := coalesce(p_campaign_name, '') || ' ' || coalesce(p_description, '') || ' ' || coalesce(p_target_audience, '');
  if not public.is_compliant_campaign_text(v_combined) then
    raise exception 'policy_violation_artificial_engagement';
  end if;

  insert into public.user_point_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  select * into v_pw from public.user_point_wallets where user_id = v_uid for update;

  if v_pw.available_points < v_clean_budget then
    raise exception 'insufficient_points';
  end if;

  update public.user_point_wallets
  set available_points = available_points - v_clean_budget,
      used_points = used_points + v_clean_budget,
      updated_at = now()
  where user_id = v_uid;

  insert into public.creator_campaigns (
    user_id, platform, category_id, campaign_name, description,
    video_url, video_external_id, verified_title, verified_thumbnail_url, verified_channel_or_page,
    duration_days, placement, target_audience, total_budget_points,
    target_views, watch_duration_seconds, delivered_views,
    status, is_verified_link, started_at, ends_at
  )
  values (
    v_uid,
    p_platform,
    p_category_id,
    left(trim(p_campaign_name), 140),
    left(coalesce(trim(p_description), ''), 1000),
    trim(p_video_url),
    left(coalesce(trim(p_video_external_id), ''), 120),
    left(coalesce(trim(p_verified_title), trim(p_campaign_name)), 200),
    coalesce(trim(p_verified_thumbnail_url), ''),
    left(coalesce(trim(p_verified_channel_or_page), p_platform || ' Creator'), 140),
    p_duration_days,
    left(coalesce(nullif(trim(p_placement), ''), v_watch_sec::text || 's • ' || v_views::text || ' Views'), 80),
    left(coalesce(nullif(trim(p_target_audience), ''), 'All Verified Members'), 160),
    v_clean_budget,
    v_views,
    v_watch_sec,
    0,
    'running',
    coalesce(p_is_verified_link, false),
    now(),
    now() + make_interval(days => p_duration_days)
  )
  returning id into v_campaign_id;

  insert into public.campaign_budgets (campaign_id, total_points, used_points, remaining_points, refunded_points)
  values (v_campaign_id, v_clean_budget, 0, v_clean_budget, 0);

  insert into public.platform_videos (
    platform, category_id, submitted_by, campaign_id, title, description, video_url,
    video_external_id, thumbnail_url, channel_or_page_name,
    duration_seconds, min_watch_seconds, points_reward,
    is_verified, verification_method, verification_note, status, is_featured
  )
  values (
    p_platform,
    p_category_id,
    v_uid,
    v_campaign_id,
    left(coalesce(nullif(trim(p_verified_title), ''), trim(p_campaign_name)), 200),
    left(coalesce(trim(p_description), ''), 600),
    trim(p_video_url),
    left(coalesce(trim(p_video_external_id), ''), 120),
    coalesce(trim(p_verified_thumbnail_url), '/icons/referral-banner-hero.jpg'),
    left(coalesce(nullif(trim(p_verified_channel_or_page), ''), p_platform || ' Creator'), 140),
    greatest(v_watch_sec, 60),
    v_watch_sec,
    v_watch_sec,
    coalesce(p_is_verified_link, false),
    'creator_campaign',
    'Campaign #' || left(v_campaign_id::text, 8),
    'active',
    false
  );

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    p_platform,
    'campaign_spend',
    -v_clean_budget,
    'used',
    p_platform || ' View Campaign (' || v_views || ' Views · ' || v_watch_sec || 's): ' || left(trim(p_campaign_name), 60),
    v_campaign_id,
    'campaign-launch:' || v_campaign_id::text
  );

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (
    v_campaign_id,
    v_uid,
    p_platform,
    'campaign_launched',
    0,
    jsonb_build_object('budget_points', v_clean_budget, 'target_views', v_views, 'watch_duration_seconds', v_watch_sec)
  );

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    p_platform || ' ক্যাম্পেইন লাইভ হয়েছে',
    'আপনার "' || left(trim(p_campaign_name), 45) || '" (' || v_views || ' Views · ' || v_watch_sec || 's) ক্যাম্পেইনটি এখন চলমান।'
  );

  return v_campaign_id;
end;
$$;

revoke all on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean, integer, integer) from public, anon;
grant execute on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean, integer, integer) to authenticated;

-- ============================================================================
-- 3. ONE-TIME AUTO-ACTIVATION ON APPROVED ADD MONEY + SINGLE REFERRAL BONUS
-- ============================================================================
create or replace function public.trg_qualify_referral_on_activation()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rel public.referral_relationships%rowtype;
  v_comm bigint := 7500;
  v_commission_id uuid;
  v_ref_idem text;
begin
  if coalesce(old.is_activated, false) = false
     and coalesce(new.is_activated, false) = true
     and coalesce(new.is_banned, false) = false then

    select * into v_rel
    from public.referral_relationships
    where referred_id = new.id
      and status <> 'rejected'
    for update;

    if found and v_rel.referrer_id <> new.id
       and exists (select 1 from public.profiles where id = v_rel.referrer_id and coalesce(is_banned, false) = false) then

      update public.referral_relationships
      set status = 'qualified'
      where id = v_rel.id
        and status not in ('qualified', 'rewarded');

      select coalesce(referral_commission_paisa, 7500)
        into v_comm
      from public.app_business_settings
      where id = 'primary';

      v_comm := coalesce(v_comm, 7500);
      v_ref_idem := 'referral-activation:' || v_rel.id::text;

      if v_comm > 0 then
        insert into public.referral_commissions (
          referral_relationship_id, referrer_id, referred_id, amount, status, credited_at
        ) values (
          v_rel.id, v_rel.referrer_id, new.id, v_comm, 'credited', now()
        )
        on conflict (referral_relationship_id) do nothing
        returning id into v_commission_id;

        if v_commission_id is not null
           and not exists (select 1 from public.transaction_ledger where idempotency_key = v_ref_idem) then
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

          insert into public.notifications (user_id, title, body)
          values (
            v_rel.referrer_id,
            'নতুন রেফারেল অ্যাক্টিভ হয়েছে',
            'আপনার রেফার করা ব্যবহারকারীর অ্যাকাউন্ট সক্রিয় হয়েছে। রেফার বোনাস ৳' || (v_comm::numeric / 100)::text || ' আপনার Bonus Wallet-এ যোগ হয়েছে।'
          );
        end if;
      end if;
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists on_profile_activated_qualify_referral on public.profiles;
create trigger on_profile_activated_qualify_referral
  after update of is_activated on public.profiles
  for each row
  when (coalesce(old.is_activated, false) = false and coalesce(new.is_activated, false) = true)
  execute function public.trg_qualify_referral_on_activation();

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
  v_prof public.profiles%rowtype;
  v_wallet public.wallets%rowtype;
  v_idem text;
  v_act_idem text;
  v_fee bigint := 10000;
  v_new_active bigint := 0;
  v_new_avail bigint := 0;
  v_auto_activated boolean := false;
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

    -- One-Time Automatic Account Activation when unactivated user deposits >= activation fee
    select * into v_prof from public.profiles where id = v_req.user_id for update;
    select * into v_wallet from public.wallets where user_id = v_req.user_id for update;
    select coalesce(activation_fee_paisa, 10000)
      into v_fee
    from public.app_business_settings
    where id = 'primary';
    v_fee := coalesce(v_fee, 10000);
    v_act_idem := 'activation:' || v_req.user_id::text;

    if found
       and coalesce(v_prof.is_activated, false) = false
       and coalesce(v_prof.is_banned, false) = false
       and v_req.amount_paisa >= v_fee
       and coalesce(v_wallet.active_balance, 0) >= v_fee
       and not exists (select 1 from public.transaction_ledger where idempotency_key = v_act_idem) then

      v_new_active := greatest(0, coalesce(v_wallet.active_balance, 0) - v_fee);
      v_new_avail := v_new_active + coalesce(v_wallet.refer_balance, 0);

      update public.wallets
      set active_balance = v_new_active,
          available_balance = v_new_avail,
          updated_at = now()
      where user_id = v_req.user_id;

      -- Updating is_activated triggers trg_qualify_referral_on_activation() to qualify referral & credit referrer ONCE
      update public.profiles
      set is_activated = true,
          updated_at = now()
      where id = v_req.user_id;

      insert into public.transaction_ledger (
        user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
      ) values (
        v_req.user_id,
        -v_fee,
        'available',
        'activation',
        'অ্যাড মানি থেকে স্বয়ংক্রিয় অ্যাকাউন্ট অ্যাক্টিভেশন ফি',
        v_req.id,
        v_act_idem
      )
      on conflict (idempotency_key) do nothing;

      v_auto_activated := true;
    end if;

    if v_auto_activated then
      insert into public.notifications (user_id, title, body)
      values (
        v_req.user_id,
        'ডিপোজিট সফল ও অ্যাকাউন্ট অ্যাক্টিভ হয়েছে!',
        'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' অ্যাড মানি সফল হয়েছে এবং এককালীন ৳' || (v_fee::numeric / 100)::text || ' ফি কেটে আপনার অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে সক্রিয় করা হয়েছে।'
      );
    else
      insert into public.notifications (user_id, title, body)
      values (
        v_req.user_id,
        'ডিপোজিট সফল হয়েছে',
        'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' ডিপোজিট সফলভাবে মূল ব্যালেন্সে যুক্ত করা হয়েছে।'
      );
    end if;

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'deposit_approved',
      'deposit_request',
      v_req.id,
      jsonb_build_object(
        'user_id', v_req.user_id,
        'amount_paisa', v_req.amount_paisa,
        'trx_id', v_req.trx_id,
        'auto_activated', v_auto_activated
      )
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

notify pgrst, 'reload schema';

commit;
