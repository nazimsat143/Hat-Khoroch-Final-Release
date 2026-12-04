-- =============================================================================
-- FIX: Facebook Watch & Campaign Parity + Admin Campaign Studio RPC + Complete Sync
-- Safe, idempotent SQL Editor migration for Hat Khoroch live Supabase database
-- =============================================================================

-- 1. Ensure YouTube & Facebook platform settings & categories are properly enabled
insert into public.platform_settings (
  platform, is_enabled, auto_play_default, countdown_seconds, min_watch_seconds,
  min_campaign_points, max_campaign_points, allow_campaign_creation, require_link_verification, policy_notice
)
values
  ('YouTube', true, true, 12, 30, 100, 1000000, true, true, 'শুধুমাত্র নীতিমালা-সম্মত বৈধ YouTube ভিডিও ও ক্যাম্পেইন।'),
  ('Facebook', true, true, 12, 30, 100, 1000000, true, true, 'শুধুমাত্র নীতিমালা-সম্মত বৈধ Facebook ভিডিও, রিলস ও ক্যাম্পেইন।')
on conflict (platform) do update
set is_enabled = true,
    allow_campaign_creation = true,
    min_campaign_points = least(public.platform_settings.min_campaign_points, 100),
    max_campaign_points = greatest(public.platform_settings.max_campaign_points, 1000000),
    updated_at = now();

insert into public.platform_categories (platform, slug, name, description, sort_order, is_active)
values
  ('YouTube', 'yt-education', 'Education & Tech', 'টিউটোরিয়াল, স্কিল ও এডুকেশনাল ভিডিও', 1, true),
  ('YouTube', 'yt-entertainment', 'Entertainment & Vlog', 'বিনোদন, ভ্লগ ও ক্রিয়েটিভ কন্টেন্ট', 2, true),
  ('Facebook', 'fb-reels', 'Facebook Reels & Shorts', 'ফেসবুক রিলস ও শর্ট ভিডিও', 1, true),
  ('Facebook', 'fb-creator', 'Creator Stories & Pages', 'অফিশিয়াল ফেসবুক পেজ ও ভিডিও', 2, true)
on conflict (slug) do update
set is_active = true;

-- 2. Ensure View Booster columns exist cleanly
alter table public.creator_campaigns
  add column if not exists target_views integer not null default 10,
  add column if not exists watch_duration_seconds integer not null default 30,
  add column if not exists delivered_views integer not null default 0;

alter table public.platform_videos
  add column if not exists campaign_id uuid references public.creator_campaigns(id) on delete set null;

-- 3. New Admin RPC: Create & Live-Publish YouTube or Facebook Video Campaign
--    with explicit Target Views, Watch Seconds & Points Per View calculation
create or replace function public.admin_create_creator_campaign(
  p_platform text,
  p_category_id uuid default null,
  p_campaign_name text default '',
  p_description text default '',
  p_video_url text default '',
  p_video_external_id text default '',
  p_verified_title text default '',
  p_verified_thumbnail_url text default '',
  p_verified_channel_or_page text default '',
  p_target_views integer default 100,
  p_watch_duration_seconds integer default 30,
  p_points_per_view integer default 30,
  p_duration_days integer default 30,
  p_is_verified_link boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_campaign_id uuid;
  v_views integer := greatest(1, least(100000, coalesce(p_target_views, 100)));
  v_watch_sec integer := greatest(10, least(600, coalesce(p_watch_duration_seconds, 30)));
  v_pts_per_view integer := greatest(1, coalesce(p_points_per_view, v_watch_sec));
  v_days integer := greatest(1, least(90, coalesce(p_duration_days, 30)));
  v_total_points integer := v_views * v_pts_per_view;
  v_clean_title text := left(coalesce(nullif(trim(p_campaign_name), ''), nullif(trim(p_verified_title), ''), p_platform || ' Official Campaign'), 140);
  v_clean_thumb text := coalesce(nullif(trim(p_verified_thumbnail_url), ''), '/icons/referral-banner-hero.jpg');
  v_clean_channel text := left(coalesce(nullif(trim(p_verified_channel_or_page), ''), p_platform || ' Official'), 140);
  v_cat_id uuid := p_category_id;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_platform not in ('YouTube', 'Facebook') then raise exception 'invalid_platform'; end if;
  if length(trim(coalesce(p_video_url, ''))) < 6 then raise exception 'video_url_required'; end if;

  if v_cat_id is not null then
    select id into v_cat_id from public.platform_categories where id = v_cat_id and platform = p_platform;
  end if;
  if v_cat_id is null then
    select id into v_cat_id from public.platform_categories where platform = p_platform and is_active = true order by sort_order asc limit 1;
  end if;

  insert into public.creator_campaigns (
    user_id, platform, category_id, campaign_name, description,
    video_url, video_external_id, verified_title, verified_thumbnail_url, verified_channel_or_page,
    duration_days, placement, target_audience, total_budget_points,
    target_views, watch_duration_seconds, delivered_views,
    status, is_verified_link, started_at, ends_at
  )
  values (
    v_admin,
    p_platform,
    v_cat_id,
    v_clean_title,
    left(coalesce(nullif(trim(p_description), ''), 'Admin Official Campaign • ' || v_views || ' Views × ' || v_watch_sec || 's'), 1000),
    trim(p_video_url),
    left(coalesce(trim(p_video_external_id), ''), 120),
    left(coalesce(nullif(trim(p_verified_title), ''), v_clean_title), 200),
    v_clean_thumb,
    v_clean_channel,
    v_days,
    left(v_watch_sec::text || 's • ' || v_views::text || ' Views', 80),
    'All Verified Members',
    v_total_points,
    v_views,
    v_watch_sec,
    0,
    'running',
    coalesce(p_is_verified_link, true),
    now(),
    now() + make_interval(days => v_days)
  )
  returning id into v_campaign_id;

  insert into public.campaign_budgets (campaign_id, total_points, used_points, remaining_points, refunded_points)
  values (v_campaign_id, v_total_points, 0, v_total_points, 0);

  insert into public.platform_videos (
    platform, category_id, submitted_by, campaign_id, title, description, video_url,
    video_external_id, thumbnail_url, channel_or_page_name,
    duration_seconds, min_watch_seconds, points_reward,
    is_verified, verification_method, verification_note, status, is_featured
  )
  values (
    p_platform,
    v_cat_id,
    v_admin,
    v_campaign_id,
    left(coalesce(nullif(trim(p_verified_title), ''), v_clean_title), 200),
    left(coalesce(nullif(trim(p_description), ''), 'Official ' || p_platform || ' Campaign'), 600),
    trim(p_video_url),
    left(coalesce(trim(p_video_external_id), ''), 120),
    v_clean_thumb,
    v_clean_channel,
    greatest(v_watch_sec, 60),
    v_watch_sec,
    v_pts_per_view,
    coalesce(p_is_verified_link, true),
    'admin_campaign',
    'Admin Live Campaign #' || left(v_campaign_id::text, 8),
    'active',
    true
  );

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (
    v_campaign_id,
    v_admin,
    p_platform,
    'admin_campaign_created',
    0,
    jsonb_build_object(
      'target_views', v_views,
      'watch_duration_seconds', v_watch_sec,
      'points_per_view', v_pts_per_view,
      'total_budget_points', v_total_points
    )
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    'admin_create_creator_campaign',
    'creator_campaigns',
    v_campaign_id,
    jsonb_build_object(
      'platform', p_platform,
      'target_views', v_views,
      'watch_duration_seconds', v_watch_sec,
      'points_per_view', v_pts_per_view,
      'total_budget_points', v_total_points
    )
  );

  return v_campaign_id;
end;
$$;

revoke all on function public.admin_create_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, integer, integer, integer, boolean) from public, anon;
grant execute on function public.admin_create_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, integer, integer, integer, boolean) to authenticated;

-- 4. Update launch_creator_campaign so empty thumbnail falls back to clean default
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
  v_clean_thumb text := coalesce(nullif(trim(p_verified_thumbnail_url), ''), '/icons/referral-banner-hero.jpg');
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
    left(coalesce(nullif(trim(p_verified_title), ''), trim(p_campaign_name)), 200),
    v_clean_thumb,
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
    v_clean_thumb,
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

-- 5. Update cancel_creator_campaign so linked Watch Feed video also pauses cleanly
create or replace function public.cancel_creator_campaign(p_campaign_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_refund integer := 0;
  v_idem text;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_camp from public.creator_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;
  if not public.is_admin() then raise exception 'user_cancel_disabled'; end if;
  if v_camp.status in ('cancelled', 'rejected', 'completed') then
    raise exception 'campaign_already_closed';
  end if;

  select * into v_budget from public.campaign_budgets where campaign_id = p_campaign_id for update;
  v_refund := greatest(0, coalesce(v_budget.remaining_points, 0));
  v_idem := 'campaign-refund:' || p_campaign_id::text;

  update public.creator_campaigns
  set status = 'cancelled',
      updated_at = now()
  where id = p_campaign_id;

  update public.platform_videos
  set status = 'paused',
      updated_at = now()
  where campaign_id = p_campaign_id
     or (submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url);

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
      v_camp.platform || ' ক্যাম্পেইন বাতিল ও অব্যবহৃত পয়েন্ট ফেরত: ' || left(v_camp.campaign_name, 70),
      p_campaign_id,
      v_idem
    )
    on conflict (idempotency_key) do nothing;
  end if;

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (p_campaign_id, v_uid, v_camp.platform, 'campaign_cancelled', 0, jsonb_build_object('refunded_points', v_refund));

  return v_refund;
end;
$$;

revoke all on function public.cancel_creator_campaign(uuid) from public, anon;
grant execute on function public.cancel_creator_campaign(uuid) to authenticated;

-- 6. Update admin_review_creator_campaign: when p_action = 'complete',
--    mark required target views delivered (100%) and budget fully utilized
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
  v_completed_views integer := 0;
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
    v_completed_views := greatest(coalesce(v_camp.delivered_views, 0), coalesce(v_camp.target_views, 10));

    update public.creator_campaigns
    set status = 'completed',
        delivered_views = v_completed_views,
        updated_at = now()
    where id = p_campaign_id;

    update public.campaign_budgets
    set used_points = total_points,
        remaining_points = 0,
        updated_at = now()
    where campaign_id = p_campaign_id;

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
  values (
    p_campaign_id,
    v_admin,
    v_camp.platform,
    'admin_' || p_action,
    0,
    jsonb_build_object('note', v_clean_note, 'refunded_points', v_refund, 'completed_views', v_completed_views)
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    'creator_campaign_' || p_action,
    'creator_campaigns',
    p_campaign_id,
    jsonb_build_object('platform', v_camp.platform, 'note', v_clean_note, 'refunded_points', v_refund, 'completed_views', v_completed_views)
  );

  insert into public.notifications (user_id, title, body)
  values (
    v_camp.user_id,
    v_camp.platform || ' ক্যাম্পেইন আপডেট',
    case
      when p_action = 'complete' then
        'আপনার "' || left(v_camp.campaign_name, 50) || '" ক্যাম্পেইনটি সম্পন্ন হয়েছে (' || v_completed_views || '/' || greatest(coalesce(v_camp.target_views, 10), v_completed_views) || ' Views পূরণ হয়েছে)।'
      else
        'আপনার "' || left(v_camp.campaign_name, 50) || '" ক্যাম্পেইন স্ট্যাটাস: ' || p_action || (case when v_refund > 0 then ' (' || v_refund || ' পয়েন্ট ফেরত দেওয়া হয়েছে)' else '' end)
    end
  );
end;
$$;

revoke all on function public.admin_review_creator_campaign(uuid, text, text) from public, anon;
grant execute on function public.admin_review_creator_campaign(uuid, text, text) to authenticated;

-- 7. Sync any already completed campaigns so delivered_views = target_views & budget matches
update public.creator_campaigns
set delivered_views = greatest(coalesce(delivered_views, 0), coalesce(target_views, 10)),
    updated_at = now()
where status = 'completed'
  and coalesce(delivered_views, 0) < coalesce(target_views, 10);

update public.campaign_budgets b
set used_points = b.total_points,
    remaining_points = 0,
    updated_at = now()
from public.creator_campaigns c
where b.campaign_id = c.id
  and c.status = 'completed'
  and b.remaining_points > 0;

-- 8. Auto-promote any leftover pending_approval creator campaigns directly to running + active Watch Feed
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

-- 9. Update start_video_watch_session: protect against watching own user-created campaign,
--    while allowing Admin official showcase/campaign videos across both YouTube & Facebook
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

  if coalesce(v_video.verification_method, 'creator_campaign') = 'creator_campaign'
     and v_video.submitted_by = v_uid then
    raise exception 'cannot_watch_own_campaign';
  end if;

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

-- 10. Ensure active verified Facebook Watch videos & all running Facebook/YouTube campaigns
--     are live in platform_videos so Facebook Watch & Earn works identically to YouTube
update public.platform_videos
set status = 'active',
    submitted_by = null,
    is_verified = true,
    min_watch_seconds = greatest(coalesce(min_watch_seconds, 30), 30),
    points_reward = greatest(coalesce(points_reward, 30), 30),
    updated_at = now()
where platform = 'Facebook'
  and verification_method = 'facebook_url_seed';

insert into public.platform_videos (
  platform, category_id, submitted_by, title, description, video_url, video_external_id,
  thumbnail_url, channel_or_page_name, duration_seconds, min_watch_seconds,
  points_reward, is_verified, verification_method, verification_note, status, is_featured
)
select
  'Facebook',
  (select id from public.platform_categories where platform = 'Facebook' and is_active = true order by sort_order asc limit 1),
  null,
  'ফেসবুক ক্রিয়েটর পেজ প্রেজেন্টেশন ও ডিজিটাল বিজনেস পরিচিতি',
  'বৈধ ফেসবুক ক্রিয়েটর পেজের গঠন, কন্টেন্ট পরিকল্পনা এবং নিরাপদ কমিউনিটি গাইডলাইন সম্পর্কিত ভিডিও।',
  'https://www.facebook.com/facebook/videos/10153231379946729/',
  '10153231379946729',
  '/icons/referral-banner-hero.jpg',
  'Meta Official Showcase',
  75,
  30,
  30,
  true,
  'facebook_url_seed',
  'Active Facebook Watch Starter Video',
  'active',
  true
where not exists (
  select 1 from public.platform_videos
  where platform = 'Facebook'
    and video_external_id = '10153231379946729'
    and status = 'active'
);

do $$
declare
  c record;
begin
  for c in
    select * from public.creator_campaigns where status = 'running'
  loop
    if not exists (
      select 1 from public.platform_videos
      where campaign_id = c.id
         or (platform = c.platform and video_url = c.video_url and status = 'active')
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

notify pgrst, 'reload schema';
