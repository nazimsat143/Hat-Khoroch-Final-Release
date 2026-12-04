-- =============================================================================
-- FIX: Direct Campaign Auto-Publish to Watch Feed + Admin Remove & Click Fixes
-- Safe, idempotent migration for live Hat Khoroch Supabase databases
-- =============================================================================

-- 1. Grant admin-RLS-protected write permissions on Multi-Platform tables
grant insert, update, delete on table
  public.platform_categories,
  public.platform_settings,
  public.point_reward_rules,
  public.platform_videos,
  public.point_packages,
  public.video_reports
to authenticated;

-- 2. Ensure schema columns exist for View Booster direct publishing
alter table public.creator_campaigns
  add column if not exists target_views integer not null default 10,
  add column if not exists watch_duration_seconds integer not null default 30,
  add column if not exists delivered_views integer not null default 0;

alter table public.platform_videos
  add column if not exists campaign_id uuid references public.creator_campaigns(id) on delete set null;

-- Update campaign_reviews action check to also permit 'remove'
alter table public.campaign_reviews drop constraint if exists campaign_reviews_action_check;
alter table public.campaign_reviews
  add constraint campaign_reviews_action_check
  check (action in ('approve', 'reject', 'pause', 'resume', 'cancel', 'complete', 'remove'));

-- Ensure campaign budget range accommodates View Booster scale
update public.platform_settings
set max_campaign_points = greatest(max_campaign_points, 1000000),
    min_campaign_points = least(min_campaign_points, 100),
    updated_at = now()
where platform in ('YouTube', 'Facebook');

-- 3. Drop ALL legacy overloads of launch_creator_campaign (e.g. old 14-arg pending_approval)
do $$
declare
  fn record;
begin
  for fn in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'launch_creator_campaign'
  loop
    execute format('drop function if exists %I.%I(%s) cascade;', fn.nspname, fn.proname, fn.args);
  end loop;
end $$;

-- Recreate canonical 16-parameter launch_creator_campaign that publishes DIRECTLY to Watch Feed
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
    left(coalesce(nullif(trim(p_verified_title), ''), trim(p_campaign_name)), 200),
    coalesce(nullif(trim(p_verified_thumbnail_url), ''), '/icons/referral-banner-hero.jpg'),
    left(coalesce(nullif(trim(p_verified_channel_or_page), ''), p_platform || ' Creator'), 140),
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

  -- Immediately publish into platform_videos as 'active' so users see it right away without Admin upload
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
    coalesce(nullif(trim(p_verified_thumbnail_url), ''), '/icons/referral-banner-hero.jpg'),
    left(coalesce(nullif(trim(p_verified_channel_or_page), ''), p_platform || ' Creator'), 140),
    greatest(v_watch_sec, 60),
    v_watch_sec,
    v_watch_sec,
    coalesce(p_is_verified_link, false),
    'creator_campaign',
    'Direct Live Campaign #' || left(v_campaign_id::text, 8),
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
    p_platform || ' ক্যাম্পেইন সরাসরি লাইভ হয়েছে',
    'আপনার "' || left(trim(p_campaign_name), 45) || '" (' || v_views || ' Views · ' || v_watch_sec || 's) ক্যাম্পেইনটি এখন ইউজার Watch ফিডে চলমান।'
  );

  return v_campaign_id;
end;
$$;

revoke all on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean, integer, integer) from public, anon;
grant execute on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean, integer, integer) to authenticated;

-- 4. Auto-promote any previously pending_approval creator campaigns directly to running + active feed
do $$
declare
  c record;
begin
  for c in
    select * from public.creator_campaigns where status = 'pending_approval'
  loop
    update public.creator_campaigns
    set status = 'running',
        started_at = coalesce(started_at, now()),
        ends_at = coalesce(ends_at, now() + make_interval(days => greatest(1, coalesce(duration_days, 30)))),
        updated_at = now()
    where id = c.id;

    if not exists (
      select 1 from public.platform_videos
      where campaign_id = c.id
         or (submitted_by = c.user_id and platform = c.platform and video_url = c.video_url)
    ) then
      insert into public.platform_videos (
        platform, category_id, submitted_by, campaign_id, title, description, video_url,
        video_external_id, thumbnail_url, channel_or_page_name,
        duration_seconds, min_watch_seconds, points_reward,
        is_verified, verification_method, verification_note, status, is_featured
      )
      values (
        c.platform,
        c.category_id,
        c.user_id,
        c.id,
        coalesce(nullif(c.verified_title, ''), c.campaign_name),
        c.description,
        c.video_url,
        c.video_external_id,
        coalesce(nullif(c.verified_thumbnail_url, ''), '/icons/referral-banner-hero.jpg'),
        coalesce(nullif(c.verified_channel_or_page, ''), c.platform || ' Creator'),
        greatest(coalesce(c.watch_duration_seconds, 30), 60),
        greatest(10, coalesce(c.watch_duration_seconds, 30)),
        greatest(10, coalesce(c.watch_duration_seconds, 30)),
        c.is_verified_link,
        'creator_campaign',
        'Direct Live Campaign #' || left(c.id::text, 8),
        'active',
        false
      );
    else
      update public.platform_videos
      set status = 'active',
          campaign_id = coalesce(campaign_id, c.id),
          updated_at = now()
      where campaign_id = c.id
         or (submitted_by = c.user_id and platform = c.platform and video_url = c.video_url);
    end if;
  end loop;
end $$;

-- 5. Fix audit_logs column name (metadata instead of details) + support 'remove' in admin RPCs
create or replace function public.admin_review_creator_campaign(
  p_campaign_id uuid,
  p_action text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_refund integer := 0;
  v_idem text;
  v_clean_note text := left(coalesce(nullif(trim(p_note), ''), 'Admin action: ' || p_action), 400);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action not in ('approve', 'reject', 'pause', 'resume', 'cancel', 'complete', 'remove') then
    raise exception 'invalid_action';
  end if;

  if p_action = 'remove' then
    perform public.admin_remove_creator_campaign(p_campaign_id);
    return;
  end if;

  select * into v_camp from public.creator_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;

  select * into v_budget from public.campaign_budgets where campaign_id = p_campaign_id for update;

  if p_action = 'approve' then
    if v_camp.status not in ('pending_approval', 'paused') then
      raise exception 'invalid_campaign_state';
    end if;
    update public.creator_campaigns
    set status = 'running',
        started_at = coalesce(started_at, now()),
        ends_at = coalesce(ends_at, now() + make_interval(days => duration_days)),
        updated_at = now()
    where id = p_campaign_id;

    if not exists (
      select 1 from public.platform_videos
      where campaign_id = p_campaign_id
         or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url)
    ) then
      insert into public.platform_videos (
        platform, category_id, submitted_by, campaign_id, title, description, video_url,
        video_external_id, thumbnail_url, channel_or_page_name,
        duration_seconds, min_watch_seconds, points_reward,
        is_verified, verification_method, verification_note, status, is_featured
      )
      values (
        v_camp.platform,
        v_camp.category_id,
        v_camp.user_id,
        v_camp.id,
        coalesce(nullif(v_camp.verified_title, ''), v_camp.campaign_name),
        v_camp.description,
        v_camp.video_url,
        v_camp.video_external_id,
        coalesce(nullif(v_camp.verified_thumbnail_url, ''), '/icons/referral-banner-hero.jpg'),
        coalesce(nullif(v_camp.verified_channel_or_page, ''), v_camp.platform || ' Creator'),
        greatest(coalesce(v_camp.watch_duration_seconds, 30), 60),
        greatest(10, coalesce(v_camp.watch_duration_seconds, 30)),
        greatest(10, coalesce(v_camp.watch_duration_seconds, 30)),
        v_camp.is_verified_link,
        'creator_campaign',
        'Campaign #' || left(v_camp.id::text, 8),
        'active',
        false
      );
    else
      update public.platform_videos
      set status = 'active', campaign_id = coalesce(campaign_id, p_campaign_id), updated_at = now()
      where campaign_id = p_campaign_id
         or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url);
    end if;

  elsif p_action = 'pause' then
    update public.creator_campaigns set status = 'paused', updated_at = now() where id = p_campaign_id;
    update public.platform_videos
    set status = 'paused', updated_at = now()
    where campaign_id = p_campaign_id
       or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url);

  elsif p_action = 'resume' then
    update public.creator_campaigns set status = 'running', updated_at = now() where id = p_campaign_id;
    update public.platform_videos
    set status = 'active', updated_at = now()
    where campaign_id = p_campaign_id
       or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url);

  elsif p_action = 'complete' then
    update public.creator_campaigns set status = 'completed', updated_at = now() where id = p_campaign_id;
    update public.platform_videos
    set status = 'paused', updated_at = now()
    where campaign_id = p_campaign_id
       or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url);

  elsif p_action in ('reject', 'cancel') then
    if v_camp.status in ('rejected', 'cancelled', 'completed') then
      raise exception 'campaign_already_closed';
    end if;
    update public.creator_campaigns
    set status = case when p_action = 'reject' then 'rejected' else 'cancelled' end,
        updated_at = now()
    where id = p_campaign_id;

    update public.platform_videos
    set status = 'paused', updated_at = now()
    where campaign_id = p_campaign_id
       or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url);

    v_refund := greatest(0, coalesce(v_budget.remaining_points, 0));
    v_idem := 'campaign-refund:' || p_campaign_id::text;

    if v_refund > 0 and not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
      update public.campaign_budgets
      set remaining_points = 0,
          refunded_points = refunded_points + v_refund,
          updated_at = now()
      where campaign_id = p_campaign_id;

      update public.user_point_wallets
      set available_points = available_points + v_refund,
          used_points = greatest(0, used_points - v_refund),
          updated_at = now()
      where user_id = v_camp.user_id;

      insert into public.point_transactions (
        user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
      )
      values (
        v_camp.user_id,
        v_camp.platform,
        'campaign_refund',
        v_refund,
        'available',
        v_camp.platform || ' ক্যাম্পেইন ' || p_action || ' রিফান্ড: ' || left(v_camp.campaign_name, 70),
        p_campaign_id,
        v_idem
      )
      on conflict (idempotency_key) do nothing;
    end if;
  end if;

  insert into public.campaign_reviews (campaign_id, reviewer_id, action, note)
  values (p_campaign_id, v_admin, p_action, v_clean_note);

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (p_campaign_id, v_admin, v_camp.platform, 'admin_' || p_action, 0, jsonb_build_object('note', v_clean_note, 'refunded_points', v_refund));

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (v_admin, 'creator_campaign_' || p_action, 'creator_campaigns', p_campaign_id, jsonb_build_object('platform', v_camp.platform, 'note', v_clean_note, 'refunded_points', v_refund));

  insert into public.notifications (user_id, title, body)
  values (
    v_camp.user_id,
    v_camp.platform || ' ক্যাম্পেইন আপডেট',
    'আপনার "' || left(v_camp.campaign_name, 50) || '" ক্যাম্পেইন স্ট্যাটাস: ' || p_action || (case when v_refund > 0 then ' (' || v_refund || ' পয়েন্ট ফেরত দেওয়া হয়েছে)' else '' end)
  );
end;
$$;

revoke all on function public.admin_review_creator_campaign(uuid, text, text) from public, anon;
grant execute on function public.admin_review_creator_campaign(uuid, text, text) to authenticated;

-- 6. Dedicated secure RPC to REMOVE a creator campaign completely (+ refund remaining points & hide Watch video)
create or replace function public.admin_remove_creator_campaign(p_campaign_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_refund integer := 0;
  v_idem text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_campaign_id is null then raise exception 'campaign_required'; end if;

  select * into v_camp from public.creator_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;

  select * into v_budget from public.campaign_budgets where campaign_id = p_campaign_id for update;

  if v_camp.status in ('pending_approval', 'running', 'paused') then
    v_refund := greatest(0, coalesce(v_budget.remaining_points, 0));
    v_idem := 'campaign-refund:' || p_campaign_id::text;

    if v_refund > 0 and not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
      update public.user_point_wallets
      set available_points = available_points + v_refund,
          used_points = greatest(0, used_points - v_refund),
          updated_at = now()
      where user_id = v_camp.user_id;

      insert into public.point_transactions (
        user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
      )
      values (
        v_camp.user_id,
        v_camp.platform,
        'campaign_refund',
        v_refund,
        'available',
        v_camp.platform || ' ক্যাম্পেইন রিমুভ ও অব্যবহৃত পয়েন্ট ফেরত: ' || left(v_camp.campaign_name, 65),
        p_campaign_id,
        v_idem
      )
      on conflict (idempotency_key) do nothing;
    end if;
  end if;

  -- Hide linked Watch Feed videos immediately (preserving historical watch session FKs)
  update public.platform_videos
  set status = 'removed',
      campaign_id = null,
      updated_at = now()
  where campaign_id = p_campaign_id
     or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url);

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    'creator_campaign_remove',
    'creator_campaigns',
    p_campaign_id,
    jsonb_build_object('platform', v_camp.platform, 'campaign_name', v_camp.campaign_name, 'refunded_points', v_refund)
  );

  insert into public.notifications (user_id, title, body)
  values (
    v_camp.user_id,
    v_camp.platform || ' ক্যাম্পেইন রিমুভ হয়েছে',
    'অ্যাডমিন "' || left(v_camp.campaign_name, 50) || '" ক্যাম্পেইনটি রিমুভ করেছেন।' || (case when v_refund > 0 then ' অব্যবহৃত ' || v_refund || ' পয়েন্ট ফেরত দেওয়া হয়েছে।' else '' end)
  );

  delete from public.creator_campaigns where id = p_campaign_id;

  return jsonb_build_object(
    'removed', true,
    'campaign_id', p_campaign_id,
    'refunded_points', v_refund
  );
end;
$$;

revoke all on function public.admin_remove_creator_campaign(uuid) from public, anon;
grant execute on function public.admin_remove_creator_campaign(uuid) to authenticated;

-- 7. Dedicated secure RPC to activate / pause / remove a platform video
create or replace function public.admin_manage_platform_video(
  p_video_id uuid,
  p_action text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_video public.platform_videos%rowtype;
  v_next_status text;
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_refund integer := 0;
  v_idem text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_video_id is null then raise exception 'video_required'; end if;
  if p_action not in ('activate', 'pause', 'remove') then raise exception 'invalid_action'; end if;

  select * into v_video from public.platform_videos where id = p_video_id for update;
  if not found then raise exception 'video_not_found'; end if;

  v_next_status := case
    when p_action = 'activate' then 'active'
    when p_action = 'pause' then 'paused'
    else 'removed'
  end;

  update public.platform_videos
  set status = v_next_status,
      is_verified = case when p_action = 'activate' then true else is_verified end,
      updated_at = now()
  where id = p_video_id;

  -- If removing a campaign-backed video, safely close & refund any remaining active campaign budget
  if p_action = 'remove' and v_video.campaign_id is not null then
    select * into v_camp from public.creator_campaigns where id = v_video.campaign_id for update;
    if found and v_camp.status in ('pending_approval', 'running', 'paused') then
      select * into v_budget from public.campaign_budgets where campaign_id = v_camp.id for update;
      v_refund := greatest(0, coalesce(v_budget.remaining_points, 0));
      v_idem := 'campaign-refund:' || v_camp.id::text;

      update public.creator_campaigns
      set status = 'cancelled',
          updated_at = now()
      where id = v_camp.id;

      if v_refund > 0 and not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
        update public.campaign_budgets
        set remaining_points = 0,
            refunded_points = refunded_points + v_refund,
            updated_at = now()
        where campaign_id = v_camp.id;

        update public.user_point_wallets
        set available_points = available_points + v_refund,
            used_points = greatest(0, used_points - v_refund),
            updated_at = now()
        where user_id = v_camp.user_id;

        insert into public.point_transactions (
          user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
        )
        values (
          v_camp.user_id,
          v_camp.platform,
          'campaign_refund',
          v_refund,
          'available',
          v_camp.platform || ' ভিডিও রিমুভ ও ক্যাম্পেইন রিফান্ড: ' || left(v_camp.campaign_name, 65),
          v_camp.id,
          v_idem
        )
        on conflict (idempotency_key) do nothing;
      end if;
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    'platform_video_' || p_action,
    'platform_videos',
    p_video_id,
    jsonb_build_object('platform', v_video.platform, 'status', v_next_status, 'refunded_points', v_refund)
  );

  return jsonb_build_object(
    'ok', true,
    'video_id', p_video_id,
    'status', v_next_status,
    'refunded_points', v_refund
  );
end;
$$;

revoke all on function public.admin_manage_platform_video(uuid, text) from public, anon;
grant execute on function public.admin_manage_platform_video(uuid, text) to authenticated;

-- 8. Fix audit_logs column in admin_review_watch_session & admin_manage_user_points (metadata instead of details)
create or replace function public.admin_review_watch_session(
  p_session_id uuid,
  p_action text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_sess public.video_watch_sessions%rowtype;
  v_idem text;
  v_clean_note text := left(coalesce(nullif(trim(p_note), ''), 'Admin watch review: ' || p_action), 400);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action not in ('approve', 'reject', 'flag_fraud') then raise exception 'invalid_action'; end if;

  select * into v_sess from public.video_watch_sessions where id = p_session_id for update;
  if not found then raise exception 'session_not_found'; end if;
  if v_sess.status <> 'pending_review' then raise exception 'session_already_reviewed'; end if;

  if p_action = 'approve' then
    v_idem := 'watch-approved:' || v_sess.id::text;
    update public.video_watch_sessions
    set status = 'approved', reviewed_by = v_admin, reviewed_at = now(), review_note = v_clean_note
    where id = p_session_id;

    if not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
      update public.user_point_wallets
      set pending_points = greatest(0, pending_points - v_sess.points_awarded),
          available_points = available_points + v_sess.points_awarded,
          lifetime_earned_points = lifetime_earned_points + v_sess.points_awarded,
          updated_at = now()
      where user_id = v_sess.user_id;

      insert into public.point_transactions (
        user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
      )
      values (
        v_sess.user_id, v_sess.platform, 'watch_approved', v_sess.points_awarded, 'available',
        v_sess.platform || ' ভিডিও দেখা অনুমোদিত ও পয়েন্ট যোগ হয়েছে', v_sess.id, v_idem
      )
      on conflict (idempotency_key) do nothing;
    end if;
  else
    v_idem := 'watch-rejected:' || v_sess.id::text;
    update public.video_watch_sessions
    set status = case when p_action = 'flag_fraud' then 'fraud_flagged' else 'rejected' end,
        reviewed_by = v_admin, reviewed_at = now(), review_note = v_clean_note
    where id = p_session_id;

    if not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
      update public.user_point_wallets
      set pending_points = greatest(0, pending_points - v_sess.points_awarded),
          updated_at = now()
      where user_id = v_sess.user_id;

      insert into public.point_transactions (
        user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
      )
      values (
        v_sess.user_id, v_sess.platform, 'watch_rejected', -v_sess.points_awarded, 'pending',
        v_sess.platform || ' ওয়াচ সেশন বাতিল: ' || v_clean_note, v_sess.id, v_idem
      )
      on conflict (idempotency_key) do nothing;
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (v_admin, 'watch_session_' || p_action, 'video_watch_sessions', p_session_id, jsonb_build_object('note', v_clean_note, 'points', v_sess.points_awarded));
end;
$$;

revoke all on function public.admin_review_watch_session(uuid, text, text) from public, anon;
grant execute on function public.admin_review_watch_session(uuid, text, text) to authenticated;

create or replace function public.admin_manage_user_points(
  p_user_id uuid,
  p_delta integer,
  p_note text default 'Admin manual point adjustment'
)
returns public.user_point_wallets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_pw public.user_point_wallets%rowtype;
  v_new_avail integer;
  v_clean_note text := left(coalesce(nullif(trim(p_note), ''), 'Admin manual adjustment'), 300);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null or coalesce(p_delta, 0) = 0 then raise exception 'invalid_point_delta'; end if;

  insert into public.user_point_wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select * into v_pw from public.user_point_wallets where user_id = p_user_id for update;

  v_new_avail := v_pw.available_points + p_delta;
  if v_new_avail < 0 then raise exception 'resulting_points_negative'; end if;

  update public.user_point_wallets
  set available_points = v_new_avail,
      lifetime_earned_points = case when p_delta > 0 then lifetime_earned_points + p_delta else lifetime_earned_points end,
      updated_at = now()
  where user_id = p_user_id
  returning * into v_pw;

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id
  )
  values (
    p_user_id, 'Shared', 'admin_adjustment', p_delta, 'available', v_clean_note, v_admin
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (v_admin, 'admin_point_adjustment', 'user_point_wallets', p_user_id, jsonb_build_object('delta', p_delta, 'note', v_clean_note));

  return v_pw;
end;
$$;

revoke all on function public.admin_manage_user_points(uuid, integer, text) from public, anon;
grant execute on function public.admin_manage_user_points(uuid, integer, text) to authenticated;

-- 9. Ensure Referral Campaign delete RPC exists cleanly
create or replace function public.admin_delete_campaign(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_campaign_id is null then raise exception 'campaign_required'; end if;

  if to_regclass('public.campaign_winners') is not null then
    delete from public.campaign_winners where campaign_id = p_campaign_id;
  end if;
  if to_regclass('public.referral_campaigns') is not null then
    delete from public.referral_campaigns where id = p_campaign_id;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'delete_campaign', 'referral_campaign', p_campaign_id, '{}'::jsonb);
end;
$$;

revoke all on function public.admin_delete_campaign(uuid) from public, anon;
grant execute on function public.admin_delete_campaign(uuid) to authenticated;

-- 10. Ensure Real-Time sync for Campaigns, Videos & Settings across Admin and User apps
do $$
declare
  t text;
  rt_tables text[] := array[
    'referral_campaigns',
    'campaign_winners',
    'creator_campaigns',
    'campaign_budgets',
    'platform_videos',
    'platform_settings',
    'platform_categories',
    'point_reward_rules',
    'video_reports'
  ];
begin
  foreach t in array rt_tables loop
    if to_regclass('public.' || t) is not null then
      execute format('alter table public.%I replica identity full', t);
      begin
        execute format('alter publication supabase_realtime add table public.%I', t);
      exception when others then null;
      end;
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
