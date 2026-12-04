-- =============================================================================
-- HAT KHOROCH — VIEW BOOSTER SCALE, INSTANT WATCH CREDIT & CAMPAIGN AUTO-LAUNCH
-- (2026-11-20 Patch Migration — Safe & Idempotent)
-- =============================================================================
-- Run this in Supabase SQL Editor AFTER 20261120_multi_platform_watch_campaigns.sql
-- (or run Hat-Khoroch-Final-Supabase-Migration.sql on a fresh database).
-- Zero existing user data or wallet balances are touched.
-- =============================================================================

-- 1. Allow View Booster scale budgets (up to 1,000,000 points: 1000 views x 600s = 600,000 pts)
update public.platform_settings
set max_campaign_points = greatest(max_campaign_points, 1000000),
    min_campaign_points = least(min_campaign_points, 100),
    updated_at = now()
where platform in ('YouTube', 'Facebook');

-- 2. Add target_views, watch_duration_seconds, delivered_views to creator_campaigns
--    and campaign_id to platform_videos for automatic live delivery tracking
alter table public.creator_campaigns
  add column if not exists target_views integer not null default 10,
  add column if not exists watch_duration_seconds integer not null default 30,
  add column if not exists delivered_views integer not null default 0;

alter table public.platform_videos
  add column if not exists campaign_id uuid references public.creator_campaigns(id) on delete set null;

-- Backfill existing starter videos to 1s = 1 Point (30s -> +30 Points)
update public.platform_videos
set points_reward = 30,
    min_watch_seconds = 30,
    updated_at = now()
where verification_method in ('oembed_seed', 'facebook_url_seed')
  and points_reward < 30;

-- 3. Upsert VIP Point Store Packages aligned with 1s = 1 Point (10 views x 30s = 300 pts)
-- Deactivate legacy low-scale starter names if present so users see the full View Booster tiers
update public.point_packages
set is_active = false,
    updated_at = now()
where name in ('Starter Pack', 'Growth Studio', 'Pro Network')
  and points < 5000;

insert into public.point_packages (name, tagline, points, bonus_points, price_paisa, sort_order, is_popular, is_active)
select v.name, v.tagline, v.points, v.bonus_points, v.price_paisa, v.sort_order, v.is_popular, true
from (
  values
    ('Starter Booster', 'Launch ~400 views', 12000, 0, 7000, 1, false),
    ('Creator Pack', 'Launch ~900 views', 25000, 2000, 15000, 2, true),
    ('Standard Boost', 'Launch ~2000 views', 50000, 10000, 29000, 3, true),
    ('Pro Growth', 'Launch ~5333 views', 135000, 25000, 75000, 4, false),
    ('Super Viral', 'Launch ~11666 views', 280000, 70000, 150000, 5, false),
    ('VIP Elite', 'Launch ~25000 views', 750000, 0, 290000, 6, true),
    ('Agency Pack', 'Launch ~66666 views', 2000000, 0, 740000, 7, false)
) as v(name, tagline, points, bonus_points, price_paisa, sort_order, is_popular)
where not exists (
  select 1 from public.point_packages p where p.name = v.name and p.points = v.points
);

-- Update legacy 'Creator Pack' if it had 500 points so the new 25,000 point tier is active
update public.point_packages
set points = 25000,
    bonus_points = 2000,
    price_paisa = 15000,
    tagline = 'Launch ~900 views',
    sort_order = 2,
    is_popular = true,
    is_active = true,
    updated_at = now()
where name = 'Creator Pack' and points < 5000;

-- 4. Update start_video_watch_session: prevent creators from earning points on their own campaign videos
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

-- 5. Update complete_video_watch_session: instant credit to available_points after real wall-clock check
--    + live campaign view delivery progress & auto-completion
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

  -- Server-side anti-cheat: verify actual wall-clock time elapsed since started_at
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

  -- Update live campaign delivery when watching a creator campaign video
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

-- 6. Update launch_creator_campaign: accept target_views + watch_duration_seconds (backwards compatible)
--    and immediately go live ('running') with escrow lock + linked platform_video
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

  -- Publish directly to platform_videos watch feed linked to this campaign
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

notify pgrst, 'reload schema';
