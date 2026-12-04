-- ============================================================================
-- Hat Khoroch — Allow Inactive Accounts in Video Watch & Earn RPCs
-- Keeps Creator Final Publish (launch_creator_campaign) and Withdrawal
-- (request_withdrawal) Account Activation gates strictly enforced.
-- ============================================================================

begin;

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
  v_ps public.platform_settings%rowtype;
  v_existing public.video_watch_sessions%rowtype;
  v_created public.video_watch_sessions%rowtype;
  v_daily_limit integer;
  v_rule_platform text;
  v_today_count integer := 0;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if p_video_id is null then raise exception 'video_required'; end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or coalesce(v_profile.is_banned, false) then raise exception 'account_banned_or_missing'; end if;

  select * into v_video from public.platform_videos where id = p_video_id;
  if not found or v_video.status <> 'active' then raise exception 'video_not_available'; end if;
  if coalesce(v_video.verification_method, 'creator_campaign') = 'creator_campaign'
     and v_video.submitted_by = v_uid then
    raise exception 'cannot_watch_own_campaign';
  end if;

  select * into v_ps from public.platform_settings where platform = v_video.platform;
  if found and not coalesce(v_ps.is_enabled, true) then
    raise exception 'platform_disabled';
  end if;

  select * into v_existing
  from public.video_watch_sessions
  where user_id = v_uid and video_id = p_video_id
  for update;

  if v_existing.id is not null and v_existing.status in ('pending_review', 'approved', 'fraud_flagged') then
    raise exception 'video_already_watched';
  end if;

  select r.daily_limit, r.platform
  into v_daily_limit, v_rule_platform
  from public.point_reward_rules r
  where r.is_active = true
    and r.is_compliant = true
    and r.platform in (v_video.platform, 'Shared')
    and r.daily_limit is not null
    and r.daily_limit > 0
  order by
    case when r.platform = v_video.platform then 0 else 1 end,
    case when r.rule_slug in ('yt-verified-watch', 'fb-verified-watch') then 0 else 1 end,
    r.daily_limit asc
  limit 1;

  if v_daily_limit is not null then
    select count(*)::integer
    into v_today_count
    from public.video_watch_sessions s
    where s.user_id = v_uid
      and (v_rule_platform = 'Shared' or s.platform = v_video.platform)
      and s.status in ('approved', 'pending_review')
      and (coalesce(s.completed_at, s.created_at) at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date;

    if v_today_count >= v_daily_limit then
      raise exception 'daily_watch_limit_reached';
    end if;
  end if;

  if v_existing.id is not null then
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
  v_ps public.platform_settings%rowtype;
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_elapsed_real integer := 0;
  v_safe_watched integer := 0;
  v_idem text;
  v_new_used integer := 0;
  v_new_rem integer := 0;
  v_new_delivered integer := 0;
  v_daily_limit integer;
  v_rule_platform text;
  v_today_count integer := 0;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_profile from public.profiles where id = v_uid for update;
  if not found or coalesce(v_profile.is_banned, false) then raise exception 'account_banned_or_missing'; end if;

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
  if not found or v_video.status = 'removed' then raise exception 'video_not_available'; end if;

  select * into v_ps from public.platform_settings where platform = v_sess.platform;
  if found and not coalesce(v_ps.is_enabled, true) then
    raise exception 'platform_disabled';
  end if;

  select r.daily_limit, r.platform
  into v_daily_limit, v_rule_platform
  from public.point_reward_rules r
  where r.is_active = true
    and r.is_compliant = true
    and r.platform in (v_sess.platform, 'Shared')
    and r.daily_limit is not null
    and r.daily_limit > 0
  order by
    case when r.platform = v_sess.platform then 0 else 1 end,
    case when r.rule_slug in ('yt-verified-watch', 'fb-verified-watch') then 0 else 1 end,
    r.daily_limit asc
  limit 1;

  if v_daily_limit is not null then
    select count(*)::integer
    into v_today_count
    from public.video_watch_sessions s
    where s.user_id = v_uid
      and (v_rule_platform = 'Shared' or s.platform = v_sess.platform)
      and s.status in ('approved', 'pending_review')
      and (coalesce(s.completed_at, s.created_at) at time zone 'Asia/Dhaka')::date = (now() at time zone 'Asia/Dhaka')::date;

    if v_today_count >= v_daily_limit then
      raise exception 'daily_watch_limit_reached';
    end if;
  end if;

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

notify pgrst, 'reload schema';

commit;
