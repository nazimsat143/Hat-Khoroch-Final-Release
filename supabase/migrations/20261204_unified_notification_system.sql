-- 20261204_unified_notification_system.sql
-- Complete Unified In-App Notification System (Supabase Only - No Third-Party Push / No Firebase)
-- 1. Upgrades public.notifications to strict per-user rows with read state, category, dedup_key, and RLS (SELECT/UPDATE/DELETE)
-- 2. Enforces automatic server-side 10-message max cap per user via AFTER INSERT trigger
-- 3. Adds public.notification_campaigns for Admin instant broadcasts, scheduled announcements, and targeted multi-user messages
-- 4. Adds user inbox RPCs (mark_my_notifications_read, delete_my_notifications) and dispatch_due_scheduled_notifications
-- 5. Upgrades all 4 automatic event notifications with dynamic amounts & clean Bengali copy:
--    (a) Account Activated Welcome
--    (b) Active Referral Bonus Credited (dynamic app_business_settings.referral_commission_paisa)
--    (c) Withdrawal Paid (exact payout amount & payment method)
--    (d) Monthly / Level Referral Target Reached (exact reward amount & claim reminder)

begin;

-- ============================================================================
-- 1. CLEAN HELPER TO FORMAT PAISA -> TAKA TEXT
-- ============================================================================
create or replace function public.format_taka_from_paisa(p_paisa bigint)
returns text
language sql
immutable
as $$
  select case
    when coalesce(p_paisa, 0) % 100 = 0 then (coalesce(p_paisa, 0) / 100)::text
    else to_char(round(coalesce(p_paisa, 0)::numeric / 100.0, 2), 'FM999999990.00')
  end;
$$;

-- ============================================================================
-- 2. UPGRADE public.notifications SCHEMA & REMOVE LEGACY GLOBAL NULL ROWS
-- ============================================================================
alter table public.notifications
  add column if not exists category text not null default 'system',
  add column if not exists read_at timestamptz,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists dedup_key text;

-- Remove any legacy shared global rows (user_id is null) so every notification is user-owned,
-- independently readable, deletable, and strictly capped at 10 per user.
delete from public.notifications where user_id is null;

-- Keep only the latest 10 notifications per existing user
delete from public.notifications n
where n.id in (
  select id from (
    select
      id,
      row_number() over (partition by user_id order by created_at desc, id desc) as rn
    from public.notifications
  ) ranked
  where ranked.rn > 10
);

create index if not exists notifications_user_created_idx
  on public.notifications (user_id, created_at desc, id desc);

create unique index if not exists notifications_user_dedup_key_unique
  on public.notifications (user_id, dedup_key)
  where dedup_key is not null;

-- Strict RLS on public.notifications
alter table public.notifications enable row level security;

drop policy if exists "notifications_select_own_or_global" on public.notifications;
drop policy if exists notifications_select_own on public.notifications;
create policy notifications_select_own on public.notifications
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists notifications_update_own on public.notifications;
create policy notifications_update_own on public.notifications
  for update to authenticated
  using (user_id = auth.uid())
  with check (user_id = auth.uid());

drop policy if exists notifications_delete_own on public.notifications;
create policy notifications_delete_own on public.notifications
  for delete to authenticated
  using (user_id = auth.uid());

drop policy if exists admin_manage_notifications on public.notifications;
drop policy if exists notifications_admin_all on public.notifications;
create policy notifications_admin_all on public.notifications
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on table public.notifications from public, anon;
grant select, update, delete on table public.notifications to authenticated;
grant insert on table public.notifications to authenticated;

-- Ensure Realtime enabled on notifications
do $$
begin
  alter table public.notifications replica identity full;
  alter publication supabase_realtime add table public.notifications;
exception when others then null;
end $$;

-- ============================================================================
-- 3. SERVER-SIDE AUTO-PRUNE TRIGGER (MAX 10 LATEST MESSAGES PER USER)
-- ============================================================================
create or replace function public.trg_prune_notifications_max_10()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.user_id is not null then
    delete from public.notifications
    where id in (
      select id
      from public.notifications
      where user_id = new.user_id
      order by created_at desc, id desc
      offset 10
    );
  end if;
  return null;
end;
$$;

drop trigger if exists after_insert_prune_notifications on public.notifications;
create trigger after_insert_prune_notifications
  after insert on public.notifications
  for each row
  execute function public.trg_prune_notifications_max_10();

-- ============================================================================
-- 4. ADMIN NOTIFICATION CAMPAIGNS TABLE (INSTANT, SCHEDULED & TARGETED)
-- ============================================================================
create table if not exists public.notification_campaigns (
  id uuid primary key default gen_random_uuid(),
  target_mode text not null check (target_mode in ('all', 'selected')),
  target_user_ids uuid[] not null default '{}'::uuid[],
  title text not null,
  body text not null,
  scheduled_at timestamptz,
  status text not null default 'sent' check (status in ('scheduled', 'sent', 'cancelled')),
  sent_at timestamptz,
  sent_count integer not null default 0,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists notification_campaigns_status_sched_idx
  on public.notification_campaigns (status, scheduled_at, created_at desc);

alter table public.notification_campaigns enable row level security;

drop policy if exists notification_campaigns_admin_all on public.notification_campaigns;
create policy notification_campaigns_admin_all on public.notification_campaigns
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

revoke all on table public.notification_campaigns from public, anon;
grant select, insert, update, delete on table public.notification_campaigns to authenticated;

-- ============================================================================
-- 5. DISPATCH DUE SCHEDULED NOTIFICATIONS & ADMIN SEND/CANCEL RPCs
-- ============================================================================
create or replace function public.dispatch_due_scheduled_notifications()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_camp public.notification_campaigns%rowtype;
  v_total_dispatched integer := 0;
  v_row_count integer := 0;
begin
  if auth.uid() is null then
    return 0;
  end if;

  for v_camp in (
    select *
    from public.notification_campaigns
    where status = 'scheduled'
      and scheduled_at is not null
      and scheduled_at <= now()
    order by scheduled_at asc
    for update skip locked
  ) loop
    v_row_count := 0;

    if v_camp.target_mode = 'all' then
      insert into public.notifications (
        user_id, title, body, category, is_read, metadata, dedup_key, created_at
      )
      select
        p.id,
        v_camp.title,
        v_camp.body,
        'broadcast',
        false,
        jsonb_build_object('campaign_id', v_camp.id, 'scheduled', true),
        'camp:' || v_camp.id::text || ':' || p.id::text,
        coalesce(v_camp.scheduled_at, now())
      from public.profiles p
      where coalesce(p.role, 'user') = 'user'
        and coalesce(p.is_banned, false) = false
      on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

      get diagnostics v_row_count = row_count;
    elsif v_camp.target_mode = 'selected' and coalesce(array_length(v_camp.target_user_ids, 1), 0) > 0 then
      insert into public.notifications (
        user_id, title, body, category, is_read, metadata, dedup_key, created_at
      )
      select
        p.id,
        v_camp.title,
        v_camp.body,
        'personal',
        false,
        jsonb_build_object('campaign_id', v_camp.id, 'scheduled', true),
        'camp:' || v_camp.id::text || ':' || p.id::text,
        coalesce(v_camp.scheduled_at, now())
      from public.profiles p
      where p.id = any(v_camp.target_user_ids)
        and coalesce(p.is_banned, false) = false
      on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

      get diagnostics v_row_count = row_count;
    end if;

    update public.notification_campaigns
    set status = 'sent',
        sent_at = now(),
        sent_count = coalesce(v_row_count, 0)
    where id = v_camp.id;

    v_total_dispatched := v_total_dispatched + 1;
  end loop;

  return v_total_dispatched;
end;
$$;

revoke all on function public.dispatch_due_scheduled_notifications() from public, anon;
grant execute on function public.dispatch_due_scheduled_notifications() to authenticated;

create or replace function public.admin_send_notification(
  p_mode text,
  p_user_ids uuid[],
  p_title text,
  p_body text,
  p_scheduled_at timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_mode text := lower(trim(coalesce(p_mode, 'all')));
  v_title text := left(trim(coalesce(p_title, '')), 180);
  v_body text := left(trim(coalesce(p_body, '')), 1200);
  v_user_ids uuid[] := coalesce(p_user_ids, '{}'::uuid[]);
  v_is_future boolean := (p_scheduled_at is not null and p_scheduled_at > now() + interval '15 seconds');
  v_camp_id uuid;
  v_sent_count integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if v_mode not in ('all', 'selected') then
    raise exception 'invalid_target_mode';
  end if;
  if length(v_title) < 2 or length(v_body) < 2 then
    raise exception 'title_and_body_required';
  end if;
  if v_mode = 'selected' and coalesce(array_length(v_user_ids, 1), 0) = 0 then
    raise exception 'select_at_least_one_user';
  end if;

  -- First dispatch any previously due scheduled campaigns
  perform public.dispatch_due_scheduled_notifications();

  if v_is_future then
    insert into public.notification_campaigns (
      target_mode, target_user_ids, title, body, scheduled_at, status, created_by
    ) values (
      v_mode,
      case when v_mode = 'selected' then v_user_ids else '{}'::uuid[] end,
      v_title,
      v_body,
      p_scheduled_at,
      'scheduled',
      auth.uid()
    )
    returning id into v_camp_id;

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'admin_schedule_notification',
      'notification_campaign',
      v_camp_id,
      jsonb_build_object('mode', v_mode, 'scheduled_at', p_scheduled_at)
    );

    return jsonb_build_object(
      'success', true,
      'status', 'scheduled',
      'campaign_id', v_camp_id,
      'scheduled_at', p_scheduled_at,
      'sent_count', 0
    );
  end if;

  insert into public.notification_campaigns (
    target_mode, target_user_ids, title, body, scheduled_at, status, sent_at, created_by
  ) values (
    v_mode,
    case when v_mode = 'selected' then v_user_ids else '{}'::uuid[] end,
    v_title,
    v_body,
    null,
    'sent',
    now(),
    auth.uid()
  )
  returning id into v_camp_id;

  if v_mode = 'all' then
    insert into public.notifications (
      user_id, title, body, category, is_read, metadata, dedup_key
    )
    select
      p.id,
      v_title,
      v_body,
      'broadcast',
      false,
      jsonb_build_object('campaign_id', v_camp_id),
      'camp:' || v_camp_id::text || ':' || p.id::text
    from public.profiles p
    where coalesce(p.role, 'user') = 'user'
      and coalesce(p.is_banned, false) = false
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

    get diagnostics v_sent_count = row_count;
  else
    insert into public.notifications (
      user_id, title, body, category, is_read, metadata, dedup_key
    )
    select
      p.id,
      v_title,
      v_body,
      'personal',
      false,
      jsonb_build_object('campaign_id', v_camp_id),
      'camp:' || v_camp_id::text || ':' || p.id::text
    from public.profiles p
    where p.id = any(v_user_ids)
      and coalesce(p.is_banned, false) = false
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

    get diagnostics v_sent_count = row_count;
  end if;

  update public.notification_campaigns
  set sent_count = coalesce(v_sent_count, 0)
  where id = v_camp_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'admin_send_notification',
    'notification_campaign',
    v_camp_id,
    jsonb_build_object('mode', v_mode, 'sent_count', v_sent_count)
  );

  return jsonb_build_object(
    'success', true,
    'status', 'sent',
    'campaign_id', v_camp_id,
    'sent_count', v_sent_count
  );
end;
$$;

revoke all on function public.admin_send_notification(text, uuid[], text, text, timestamptz) from public, anon;
grant execute on function public.admin_send_notification(text, uuid[], text, text, timestamptz) to authenticated;

create or replace function public.admin_cancel_scheduled_notification(p_campaign_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  update public.notification_campaigns
  set status = 'cancelled'
  where id = p_campaign_id
    and status = 'scheduled';
  return found;
end;
$$;

revoke all on function public.admin_cancel_scheduled_notification(uuid) from public, anon;
grant execute on function public.admin_cancel_scheduled_notification(uuid) to authenticated;

create or replace function public.admin_delete_notification_campaign(p_campaign_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_deleted boolean := false;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if p_campaign_id is null then
    return false;
  end if;

  delete from public.notifications
  where metadata->>'campaign_id' = p_campaign_id::text;

  delete from public.notification_campaigns
  where id = p_campaign_id;

  v_deleted := found;

  if v_deleted then
    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'admin_delete_notification_campaign',
      'notification_campaign',
      p_campaign_id,
      jsonb_build_object('campaign_id', p_campaign_id)
    );
  end if;

  return v_deleted;
end;
$$;

revoke all on function public.admin_delete_notification_campaign(uuid) from public, anon;
grant execute on function public.admin_delete_notification_campaign(uuid) to authenticated;

-- ============================================================================
-- 6. USER INBOX RPCs (SEEN/READ + MULTI-SELECT DELETE)
-- ============================================================================
create or replace function public.mark_my_notifications_read(p_ids uuid[] default null)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;

  update public.notifications
  set is_read = true,
      read_at = coalesce(read_at, now())
  where user_id = v_uid
    and is_read = false
    and (p_ids is null or id = any(p_ids));

  get diagnostics v_cnt = row_count;
  return v_cnt;
end;
$$;

revoke all on function public.mark_my_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_my_notifications_read(uuid[]) to authenticated;

create or replace function public.delete_my_notifications(p_ids uuid[])
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_cnt integer := 0;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;
  if coalesce(array_length(p_ids, 1), 0) = 0 then
    return 0;
  end if;

  delete from public.notifications
  where user_id = v_uid
    and id = any(p_ids);

  get diagnostics v_cnt = row_count;
  return v_cnt;
end;
$$;

revoke all on function public.delete_my_notifications(uuid[]) from public, anon;
grant execute on function public.delete_my_notifications(uuid[]) to authenticated;

-- ============================================================================
-- 7. UPGRADE ALL 4 AUTOMATIC NOTIFICATION EVENTS (DYNAMIC & IDEMPOTENT)
-- ============================================================================

-- (a) Withdrawal Paid / Rejected -> Exact payout amount & payment method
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
  v_paid_amount bigint;
  v_method text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('paid','rejected') then raise exception 'invalid_action'; end if;
  select * into req from public.withdrawal_requests where id=p_request_id for update;
  if not found then raise exception 'withdrawal_not_found'; end if;
  if req.status not in ('requested','under_review','approved','processing') then raise exception 'withdrawal_already_final'; end if;
  select * into w from public.wallets where user_id=req.user_id for update;
  if not found or w.pending_balance < req.amount then raise exception 'wallet_reservation_mismatch'; end if;
  refund_amount := coalesce(req.requested_amount, req.amount + coalesce(req.tax_deduction, 0));
  v_paid_amount := coalesce(nullif(req.net_amount, 0), req.amount);
  v_method := coalesce(nullif(trim(req.provider), ''), 'মোবাইল ব্যাংকিং');

  if p_action='paid' then
    update public.wallets set pending_balance=pending_balance-req.amount, updated_at=now() where user_id=req.user_id;
    update public.withdrawal_requests set status='paid', admin_note=left(coalesce(p_note,''),500), reviewed_at=now(), reviewer_id=auth.uid() where id=p_request_id;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,-req.amount,'pending','withdrawal','উত্তোলন পেমেন্ট সম্পন্ন',req.id,'withdrawal-paid:'||req.id::text)
    on conflict (idempotency_key) do nothing;

    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (
      req.user_id,
      'উইথড্রয়াল পেমেন্ট সম্পন্ন হয়েছে!',
      'আপনার ৳' || public.format_taka_from_paisa(v_paid_amount) || ' (' || v_method || ') উইথড্রয়াল সফলভাবে পরিশোধ করা হয়েছে।',
      'withdrawal',
      jsonb_build_object('withdrawal_id', req.id, 'amount_paisa', v_paid_amount, 'provider', v_method),
      'withdrawal-paid:' || req.id::text
    )
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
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

    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (
      req.user_id,
      'উইথড্রয়াল বাতিল ও ব্যালেন্স ফেরত',
      'আপনার ৳' || public.format_taka_from_paisa(refund_amount) || ' (' || v_method || ') উইথড্রয়াল অনুরোধ বাতিল হওয়ায় সম্পূর্ণ টাকা আপনার বোনাস ব্যালেন্সে ফেরত দেওয়া হয়েছে।',
      'withdrawal',
      jsonb_build_object('withdrawal_id', req.id, 'refund_paisa', refund_amount, 'provider', v_method),
      'withdrawal-rejected:' || req.id::text
    )
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
  end if;

  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),'withdrawal_'||p_action,'withdrawal_request',req.id,jsonb_build_object('user_id',req.user_id,'amount',req.amount,'refund_amount',refund_amount,'note',left(coalesce(p_note,''),500)));
end;
$$;

revoke all on function public.admin_review_withdrawal(uuid, text, text) from public, anon;
grant execute on function public.admin_review_withdrawal(uuid, text, text) to authenticated;

-- (b) Monthly / Level Referral Target Reached -> exact reward amount & claim reminder
create or replace function public.reconcile_user_referral_progression(p_user_id uuid)
returns public.user_referral_level_states
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prof public.profiles%rowtype;
  v_state public.user_referral_level_states%rowtype;
  v_live_cfg public.referral_live_campaign_config%rowtype;
  v_campaign_running boolean := true;
  v_rel record;
  v_curr_lvl integer := 0;
  v_lifetime integer := 0;
  v_next_cfg public.referral_level_configs%rowtype;
  v_curr_cfg public.referral_level_configs%rowtype;
  v_prog public.user_level_target_progress%rowtype;
  v_quota integer := 0;
  v_alloc_type text;
  v_actual_alloc_count integer := 0;
begin
  if p_user_id is null then
    raise exception 'user_id_required';
  end if;

  select * into v_prof from public.profiles where id = p_user_id;
  if not found then
    return null;
  end if;

  insert into public.user_referral_level_states (user_id)
  values (p_user_id)
  on conflict (user_id) do nothing;

  select * into v_state
  from public.user_referral_level_states
  where user_id = p_user_id
  for update;

  select * into v_live_cfg
  from public.referral_live_campaign_config
  where id = 'primary';

  v_campaign_running := coalesce(v_live_cfg.is_enabled, true) and coalesce(v_live_cfg.is_active, true);

  v_curr_lvl := coalesce(v_state.current_level, 0);
  select count(*)::integer into v_actual_alloc_count
  from public.referral_target_allocations
  where referrer_id = p_user_id;

  v_lifetime := greatest(coalesce(v_state.lifetime_active_referrals, 0), v_actual_alloc_count);

  for v_rel in (
    select
      r.id as rel_id,
      r.referred_id,
      coalesce(r.activated_at, c.credited_at, rp.updated_at, r.created_at, now()) as act_ts
    from public.referral_relationships r
    left join public.profiles rp on rp.id = r.referred_id
    left join public.referral_commissions c
      on c.referral_relationship_id = r.id
     and c.status in ('credited', 'paid', 'approved', 'completed')
    where r.referrer_id = p_user_id
      and r.referred_id <> p_user_id
      and r.status <> 'rejected'
      and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
      and coalesce(rp.is_banned, false) = false
      and not exists (
        select 1
        from public.referral_target_allocations a
        where a.referral_relationship_id = r.id
           or a.referred_id = r.referred_id
      )
    order by coalesce(r.activated_at, c.credited_at, rp.updated_at, r.created_at) asc, r.id asc
  ) loop
    v_lifetime := v_lifetime + 1;

    select * into v_next_cfg
    from public.referral_level_configs
    where is_active = true
      and level_number > v_curr_lvl
      and lifetime_threshold <= v_lifetime
    order by level_number desc
    limit 1;

    if found then
      insert into public.referral_target_allocations (
        referral_relationship_id, referrer_id, referred_id, level_number, allocation_type, activated_at
      ) values (
        v_rel.rel_id, p_user_id, v_rel.referred_id, v_curr_lvl, 'threshold_unlock', v_rel.act_ts
      )
      on conflict do nothing;

      update public.user_level_target_progress
      set status = 'expired',
          expired_at = coalesce(expired_at, now()),
          updated_at = now()
      where user_id = p_user_id
        and status = 'active'
        and level_number < v_next_cfg.level_number;

      v_curr_lvl := v_next_cfg.level_number;
      v_quota := case
        when coalesce(v_next_cfg.levelup_extra_enabled, true)
          then ceil(v_next_cfg.extra_target * coalesce(v_next_cfg.levelup_extra_percent, 20) / 100.0)::integer
        else 0
      end;

      insert into public.user_level_target_progress (
        user_id, level_number, level_name, target_required, bonus_paisa,
        levelup_extra_enabled, levelup_extra_percent, levelup_extra_quota,
        completed_referrals, levelup_extra_used, status, started_at, updated_at
      ) values (
        p_user_id, v_next_cfg.level_number, v_next_cfg.level_name, v_next_cfg.extra_target, v_next_cfg.bonus_paisa,
        coalesce(v_next_cfg.levelup_extra_enabled, true), coalesce(v_next_cfg.levelup_extra_percent, 20), v_quota,
        0, 0, 'active', now(), now()
      )
      on conflict (user_id, level_number) do nothing;

      update public.user_referral_level_states
      set current_level = greatest(current_level, v_curr_lvl),
          current_level_entered_at = now(),
          highest_unlocked_at = now(),
          updated_at = now()
      where user_id = p_user_id;

      insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
      values (
        p_user_id,
        'নতুন পার্মানেন্ট আইডি লেভেল অর্জন!',
        'অভিনন্দন! আপনি ' || v_next_cfg.level_name || ' অর্জন করেছেন। নতুন টার্গেট (' || v_next_cfg.extra_target || ' অ্যাক্টিভ রেফার) পূরণে ৳' || public.format_taka_from_paisa(v_next_cfg.bonus_paisa) || ' পুরস্কার পাবেন!',
        'target',
        jsonb_build_object('level_number', v_curr_lvl, 'bonus_paisa', v_next_cfg.bonus_paisa),
        'level-unlock:' || p_user_id::text || ':L' || v_curr_lvl::text
      )
      on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
    else
      if v_curr_lvl = 0 then
        insert into public.referral_target_allocations (
          referral_relationship_id, referrer_id, referred_id, level_number, allocation_type, activated_at
        ) values (
          v_rel.rel_id, p_user_id, v_rel.referred_id, 0, 'normal_only', v_rel.act_ts
        )
        on conflict do nothing;
      else
        select * into v_curr_cfg
        from public.referral_level_configs
        where level_number = v_curr_lvl;

        if found then
          v_quota := case
            when coalesce(v_curr_cfg.levelup_extra_enabled, true)
              then ceil(v_curr_cfg.extra_target * coalesce(v_curr_cfg.levelup_extra_percent, 20) / 100.0)::integer
            else 0
          end;

          insert into public.user_level_target_progress (
            user_id, level_number, level_name, target_required, bonus_paisa,
            levelup_extra_enabled, levelup_extra_percent, levelup_extra_quota,
            completed_referrals, levelup_extra_used, status, started_at, updated_at
          ) values (
            p_user_id, v_curr_cfg.level_number, v_curr_cfg.level_name, v_curr_cfg.extra_target, v_curr_cfg.bonus_paisa,
            coalesce(v_curr_cfg.levelup_extra_enabled, true), coalesce(v_curr_cfg.levelup_extra_percent, 20), v_quota,
            0, 0, 'active', now(), now()
          )
          on conflict (user_id, level_number) do nothing;
        end if;

        select * into v_prog
        from public.user_level_target_progress
        where user_id = p_user_id and level_number = v_curr_lvl
        for update;

        if found and v_campaign_running and v_prog.status = 'active' and v_prog.completed_referrals < v_prog.target_required then
          v_alloc_type := 'extra_target';
          update public.user_level_target_progress
          set completed_referrals = completed_referrals + 1,
              status = case when completed_referrals + 1 >= target_required then 'completed' else status end,
              completed_at = case when completed_referrals + 1 >= target_required then coalesce(completed_at, now()) else completed_at end,
              updated_at = now()
          where id = v_prog.id;

          if v_prog.completed_referrals + 1 >= v_prog.target_required then
            insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
            values (
              p_user_id,
              'অভিনন্দন! মাসিক / লেভেল রেফারেল টার্গেট পূরণ হয়েছে',
              'আপনার লেভেল ' || v_curr_lvl::text || '-এর ' || v_prog.target_required::text || 'টি অ্যাক্টিভ রেফারেল টার্গেট পূরণ হয়েছে এবং আপনি ৳' || public.format_taka_from_paisa(v_prog.bonus_paisa) || ' পুরস্কার অর্জন করেছেন! অ্যাপের রেফার সেকশন থেকে এখনই Claim Reward করে বোনাস সংগ্রহ করুন।',
              'target',
              jsonb_build_object('level_number', v_curr_lvl, 'target_required', v_prog.target_required, 'bonus_paisa', v_prog.bonus_paisa),
              'target-completed:' || p_user_id::text || ':L' || v_curr_lvl::text
            )
            on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
          end if;
        elsif found and coalesce(v_prog.levelup_extra_enabled, true) and v_prog.levelup_extra_used < coalesce(v_prog.levelup_extra_quota, 0) then
          v_alloc_type := 'levelup_extra_20pct';
          update public.user_level_target_progress
          set levelup_extra_used = levelup_extra_used + 1,
              updated_at = now()
          where id = v_prog.id;
        else
          v_alloc_type := 'normal_only';
        end if;

        insert into public.referral_target_allocations (
          referral_relationship_id, referrer_id, referred_id, level_number, allocation_type, activated_at
        ) values (
          v_rel.rel_id, p_user_id, v_rel.referred_id, v_curr_lvl, v_alloc_type, v_rel.act_ts
        )
        on conflict do nothing;
      end if;
    end if;
  end loop;

  select * into v_next_cfg
  from public.referral_level_configs
  where is_active = true
    and level_number > v_curr_lvl
    and lifetime_threshold <= v_lifetime
  order by level_number desc
  limit 1;

  if found then
    update public.user_level_target_progress
    set status = 'expired',
        expired_at = coalesce(expired_at, now()),
        updated_at = now()
    where user_id = p_user_id
      and status = 'active'
      and level_number < v_next_cfg.level_number;

    v_curr_lvl := v_next_cfg.level_number;
    v_quota := case
      when coalesce(v_next_cfg.levelup_extra_enabled, true)
        then ceil(v_next_cfg.extra_target * coalesce(v_next_cfg.levelup_extra_percent, 20) / 100.0)::integer
      else 0
    end;

    insert into public.user_level_target_progress (
      user_id, level_number, level_name, target_required, bonus_paisa,
      levelup_extra_enabled, levelup_extra_percent, levelup_extra_quota,
      completed_referrals, levelup_extra_used, status, started_at, updated_at
    ) values (
      p_user_id, v_next_cfg.level_number, v_next_cfg.level_name, v_next_cfg.extra_target, v_next_cfg.bonus_paisa,
      coalesce(v_next_cfg.levelup_extra_enabled, true), coalesce(v_next_cfg.levelup_extra_percent, 20), v_quota,
      0, 0, 'active', now(), now()
    )
    on conflict (user_id, level_number) do nothing;
  elsif v_curr_lvl >= 1 then
    select * into v_curr_cfg
    from public.referral_level_configs
    where level_number = v_curr_lvl;

    if found then
      v_quota := case
        when coalesce(v_curr_cfg.levelup_extra_enabled, true)
          then ceil(v_curr_cfg.extra_target * coalesce(v_curr_cfg.levelup_extra_percent, 20) / 100.0)::integer
        else 0
      end;

      insert into public.user_level_target_progress (
        user_id, level_number, level_name, target_required, bonus_paisa,
        levelup_extra_enabled, levelup_extra_percent, levelup_extra_quota,
        completed_referrals, levelup_extra_used, status, started_at, updated_at
      ) values (
        p_user_id, v_curr_cfg.level_number, v_curr_cfg.level_name, v_curr_cfg.extra_target, v_curr_cfg.bonus_paisa,
        coalesce(v_curr_cfg.levelup_extra_enabled, true), coalesce(v_curr_cfg.levelup_extra_percent, 20), v_quota,
        0, 0, 'active', now(), now()
      )
      on conflict (user_id, level_number) do nothing;
    end if;
  end if;

  update public.user_referral_level_states
  set current_level = greatest(current_level, v_curr_lvl),
      lifetime_active_referrals = greatest(lifetime_active_referrals, v_lifetime),
      current_level_entered_at = case
        when v_curr_lvl > coalesce(v_state.current_level, 0) then now()
        else current_level_entered_at
      end,
      highest_unlocked_at = case
        when v_curr_lvl > coalesce(v_state.current_level, 0) then now()
        else highest_unlocked_at
      end,
      updated_at = now()
  where user_id = p_user_id
  returning * into v_state;

  return v_state;
end;
$$;

revoke all on function public.reconcile_user_referral_progression(uuid) from public, anon, authenticated;

-- (c) Account Activated Welcome + Dynamic Active Referral Bonus Trigger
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
  v_camp record;
  v_camp_achieved bigint := 0;
begin
  if coalesce(old.is_activated, false) = false
     and coalesce(new.is_activated, false) = true
     and coalesce(new.is_banned, false) = false then

    -- Welcome congratulatory message for newly activated account
    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (
      new.id,
      'স্বাগতম! আপনার অ্যাকাউন্ট সক্রিয় হয়েছে',
      'অভিনন্দন! আপনার অ্যাকাউন্ট সফলভাবে অ্যাক্টিভ হয়েছে এবং অ্যাপের সকল ফিচার এখন উন্মুক্ত। হাত খরচ পরিবারের সাথে থাকার জন্য আন্তরিক ধন্যবাদ।',
      'activation',
      jsonb_build_object('user_id', new.id),
      'welcome-activation:' || new.id::text
    )
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

    select * into v_rel
    from public.referral_relationships
    where referred_id = new.id
      and status <> 'rejected'
    for update;

    if found and v_rel.referrer_id <> new.id
       and exists (select 1 from public.profiles where id = v_rel.referrer_id and coalesce(is_banned, false) = false) then

      update public.referral_relationships
      set status = 'qualified',
          activated_at = coalesce(activated_at, now())
      where id = v_rel.id
        and (status not in ('qualified', 'rewarded') or activated_at is null);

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

          insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
          values (
            v_rel.referrer_id,
            'অ্যাক্টিভ রেফারেল বোনাস যুক্ত হয়েছে!',
            'অভিনন্দন! আপনার রেফারে একটি অ্যাক্টিভ মেম্বার যুক্ত হয়েছে এবং বোনাস ব্যালেন্সে ৳' || public.format_taka_from_paisa(v_comm) || ' যোগ হয়েছে।',
            'referral',
            jsonb_build_object('referral_relationship_id', v_rel.id, 'bonus_paisa', v_comm),
            'ref-bonus:' || v_rel.id::text
          )
          on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
        end if;
      end if;

      perform public.reconcile_user_referral_progression(v_rel.referrer_id);

      for v_camp in (
        select * from public.referral_campaigns
        where status = 'active'
          and start_time <= now()
          and (end_time is null or end_time >= now())
          and coalesce(end_mode, 'target_only') in ('target_only', 'time_and_target')
          and coalesce(target_referrals, 0) > 0
      ) loop
        select count(r.id)::bigint
          into v_camp_achieved
        from public.referral_relationships r
        join public.profiles p on p.id = r.referrer_id
        left join public.profiles rp on rp.id = r.referred_id
        left join public.referral_commissions c
          on c.referral_relationship_id = r.id
         and c.status in ('credited', 'paid', 'approved', 'completed')
        where coalesce(p.is_activated, false) = true
          and coalesce(p.is_banned, false) = false
          and r.status <> 'rejected'
          and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
          and coalesce(rp.is_banned, false) = false
          and coalesce(r.activated_at, c.credited_at, r.created_at) >= v_camp.start_time
          and (v_camp.end_time is null or coalesce(r.activated_at, c.credited_at, r.created_at) <= v_camp.end_time);

        if v_camp_achieved >= v_camp.target_referrals then
          perform public.finalize_campaign_winners_internal(v_camp.id);
        end if;
      end loop;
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

-- Sync activate_account_with_main_balance notification formatting & dedup_key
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
    update public.activation_requests
    set status = 'approved',
        reviewed_at = coalesce(reviewed_at, now()),
        admin_note = coalesce(nullif(admin_note, ''), 'Auto-resolved: already activated')
    where user_id = v_uid and status = 'pending';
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

  update public.activation_requests
  set status = 'approved',
      reviewed_at = now(),
      admin_note = 'মূল ব্যালেন্স থেকে স্বয়ংক্রিয়ভাবে সক্রিয় হয়েছে'
  where user_id = v_uid and status = 'pending';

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

      update public.referral_relationships
      set status = 'qualified',
          activated_at = coalesce(activated_at, now())
      where id = v_rel.id;

      insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
      values (
        v_rel.referrer_id,
        'অ্যাক্টিভ রেফারেল বোনাস যুক্ত হয়েছে!',
        'অভিনন্দন! আপনার রেফারে একটি অ্যাক্টিভ মেম্বার যুক্ত হয়েছে এবং বোনাস ব্যালেন্সে ৳' || public.format_taka_from_paisa(v_comm) || ' যোগ হয়েছে।',
        'referral',
        jsonb_build_object('referral_relationship_id', v_rel.id, 'bonus_paisa', v_comm),
        'ref-bonus:' || v_rel.id::text
      )
      on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
    end if;
  end if;

  insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
  values (
    v_uid,
    'স্বাগতম! আপনার অ্যাকাউন্ট সক্রিয় হয়েছে',
    'অভিনন্দন! মূল ব্যালেন্স থেকে ৳' || public.format_taka_from_paisa(v_fee) || ' ফি পরিশোধ করে আপনার অ্যাকাউন্ট সক্রিয় হয়েছে ও সকল ফিচার আনলক হয়েছে। হাত খরচ পরিবারের সাথে থাকার জন্য ধন্যবাদ!',
    'activation',
    jsonb_build_object('user_id', v_uid, 'fee_paisa', v_fee),
    'welcome-activation:' || v_uid::text
  )
  on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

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

-- Sync admin_review_activation_request notification formatting & welcome message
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
  v_prof public.profiles%rowtype;
  rel public.referral_relationships%rowtype;
  bonus bigint := 0;
  commission_id uuid;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_request_id is null or p_approve is null then raise exception 'invalid_input'; end if;

  select * into req from public.activation_requests where id = p_request_id for update;
  if not found then raise exception 'activation_request_not_found'; end if;
  if req.status <> 'pending' then raise exception 'activation_request_already_reviewed'; end if;

  select * into v_prof from public.profiles where id = req.user_id for update;
  if p_approve and coalesce(v_prof.is_banned, false) then
    raise exception 'banned_user_cannot_be_activated';
  end if;

  update public.activation_requests
    set status = case when p_approve then 'approved' else 'rejected' end,
        admin_note = left(coalesce(p_note, ''), 500),
        reviewed_at = now(), reviewer_id = auth.uid()
    where id = p_request_id;

  if p_approve then
    if coalesce(v_prof.is_activated, false) = false then
      update public.profiles set is_activated = true, updated_at = now() where id = req.user_id;
    end if;

    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (
      req.user_id,
      'স্বাগতম! আপনার অ্যাকাউন্ট সক্রিয় হয়েছে',
      'অভিনন্দন! আপনার অ্যাকাউন্ট সফলভাবে অ্যাক্টিভ হয়েছে এবং অ্যাপের সকল ফিচার এখন উন্মুক্ত। হাত খরচ পরিবারের সাথে থাকার জন্য আন্তরিক ধন্যবাদ।',
      'activation',
      jsonb_build_object('user_id', req.user_id, 'request_id', p_request_id),
      'welcome-activation:' || req.user_id::text
    )
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

    update public.activation_requests
      set status = 'approved',
          admin_note = coalesce(nullif(admin_note, ''), 'Auto-resolved with user activation'),
          reviewed_at = coalesce(reviewed_at, now()),
          reviewer_id = coalesce(reviewer_id, auth.uid())
      where user_id = req.user_id and id <> p_request_id and status = 'pending';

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

          update public.referral_relationships
          set status = 'qualified',
              activated_at = coalesce(activated_at, now())
          where id = rel.id;

          insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
          values (
            rel.referrer_id,
            'অ্যাক্টিভ রেফারেল বোনাস যুক্ত হয়েছে!',
            'অভিনন্দন! আপনার রেফারে একটি অ্যাক্টিভ মেম্বার যুক্ত হয়েছে এবং বোনাস ব্যালেন্সে ৳' || public.format_taka_from_paisa(bonus) || ' যোগ হয়েছে।',
            'referral',
            jsonb_build_object('referral_relationship_id', rel.id, 'bonus_paisa', bonus),
            'ref-bonus:' || rel.id::text
          )
          on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
        end if;
      end if;
    end if;
  else
    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (
      req.user_id,
      'অ্যাক্টিভেশন অনুরোধ বাতিল হয়েছে',
      'আপনার অ্যাকাউন্ট অ্যাক্টিভেশন অনুরোধ যাচাইয়ে বাতিল হয়েছে। কারণ: ' || coalesce(nullif(trim(p_note), ''), 'তথ্য যাচাই করা যায়নি'),
      'activation',
      jsonb_build_object('request_id', p_request_id),
      'activation-rejected:' || p_request_id::text
    )
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
  end if;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), case when p_approve then 'activation_approved' else 'activation_rejected' end,
          'activation_request', p_request_id,
          jsonb_build_object('user_id', req.user_id, 'provider', req.provider, 'trx_id', req.trx_id));
end;
$$;

revoke all on function public.admin_review_activation_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_activation_request(uuid, boolean, text) to authenticated;

-- Sync admin_resolve_user_referral notification formatting
create or replace function public.admin_resolve_user_referral(
  p_referred_user_id uuid,
  p_referrer_code_or_phone text default null,
  p_credit_bonus boolean default true,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_referred public.profiles%rowtype;
  v_referrer public.profiles%rowtype;
  v_rel public.referral_relationships%rowtype;
  v_lookup text := trim(coalesce(p_referrer_code_or_phone, ''));
  v_clean_phone text;
  v_clean_code text;
  v_bonus bigint := 0;
  v_commission_id uuid;
  v_credited_now bigint := 0;
  v_msg text := 'রেফারেল অবস্থা যাচাই সম্পন্ন।';
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if p_referred_user_id is null then
    raise exception 'user_id_required';
  end if;

  select * into v_referred
  from public.profiles
  where id = p_referred_user_id
  for update;

  if not found then
    raise exception 'referred_user_not_found';
  end if;

  select * into v_rel
  from public.referral_relationships
  where referred_id = p_referred_user_id
    and status <> 'rejected'
  for update;

  if not found then
    if v_lookup = '' then
      raise exception 'no_referrer_linked_provide_code_or_phone';
    end if;

    v_clean_phone := regexp_replace(translate(v_lookup, '০১২৩৪৫৬৭৮৯', '0123456789'), '[\s-]+', '', 'g');
    v_clean_code := upper(regexp_replace(v_lookup, '\s+', '', 'g'));

    select * into v_referrer
    from public.profiles
    where id <> p_referred_user_id
      and (
        upper(coalesce(referral_code, '')) = v_clean_code
        or upper(coalesce(referral_code, '')) = ('HK-' || replace(v_clean_code, 'HK-', ''))
        or (v_clean_phone ~ '^01[3-9][0-9]{8}$' and phone = v_clean_phone)
      )
    limit 1;

    if not found then
      raise exception 'referrer_not_found';
    end if;

    insert into public.referral_relationships (referrer_id, referred_id, status)
    values (v_referrer.id, p_referred_user_id, 'pending')
    on conflict do nothing;

    select * into v_rel
    from public.referral_relationships
    where referred_id = p_referred_user_id
      and status <> 'rejected'
    for update;

    v_msg := 'নতুন রেফারার সংযুক্ত করা হয়েছে।';
  else
    select * into v_referrer
    from public.profiles
    where id = v_rel.referrer_id;
  end if;

  if p_credit_bonus
     and coalesce(v_referred.is_activated, false) = true
     and coalesce(v_referred.is_banned, false) = false
     and v_referrer.id is not null
     and coalesce(v_referrer.is_banned, false) = false
     and v_rel.referrer_id <> p_referred_user_id then

    select coalesce(referral_commission_paisa, 7500) into v_bonus
    from public.app_business_settings
    where id = 'primary';
    v_bonus := coalesce(v_bonus, 7500);

    if v_bonus > 0 then
      insert into public.referral_commissions (
        referral_relationship_id, referrer_id, referred_id, amount, status, credited_at
      )
      values (v_rel.id, v_rel.referrer_id, p_referred_user_id, v_bonus, 'credited', now())
      on conflict (referral_relationship_id) do nothing
      returning id into v_commission_id;

      if v_commission_id is not null
         and not exists (select 1 from public.transaction_ledger where idempotency_key = 'referral-activation:' || v_rel.id::text) then
        insert into public.wallets (user_id) values (v_rel.referrer_id) on conflict (user_id) do nothing;

        update public.wallets
        set available_balance = coalesce(available_balance, 0) + v_bonus,
            refer_balance = coalesce(refer_balance, 0) + v_bonus,
            lifetime_earnings = coalesce(lifetime_earnings, 0) + v_bonus,
            updated_at = now()
        where user_id = v_rel.referrer_id;

        insert into public.transaction_ledger (
          user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
        )
        values (
          v_rel.referrer_id,
          v_bonus,
          'available',
          'referral_commission',
          'অ্যাডমিন সাপোর্ট থেকে রেফারেল বোনাস সমাধান',
          v_commission_id,
          'referral-activation:' || v_rel.id::text
        )
        on conflict (idempotency_key) do nothing;

        update public.referral_relationships
        set status = 'qualified',
            activated_at = coalesce(activated_at, now())
        where id = v_rel.id;

        insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
        values (
          v_rel.referrer_id,
          'অ্যাক্টিভ রেফারেল বোনাস যুক্ত হয়েছে!',
          'অভিনন্দন! আপনার রেফারে একটি অ্যাক্টিভ মেম্বার যুক্ত হয়েছে এবং বোনাস ব্যালেন্সে ৳' || public.format_taka_from_paisa(v_bonus) || ' যোগ হয়েছে।',
          'referral',
          jsonb_build_object('referral_relationship_id', v_rel.id, 'bonus_paisa', v_bonus),
          'ref-bonus:' || v_rel.id::text
        )
        on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

        v_credited_now := v_bonus;
        v_msg := 'রেফারার যাচাই ও ৳' || public.format_taka_from_paisa(v_bonus) || ' বোনাস ক্রেডিট সম্পন্ন হয়েছে!';
      else
        update public.referral_relationships
        set status = 'qualified',
            activated_at = coalesce(activated_at, now())
        where id = v_rel.id and status <> 'qualified';
        v_msg := 'রেফারেল সম্পর্ক সংযুক্ত আছে (বোনাস পূর্বেই ক্রেডিট হয়েছে)।';
      end if;
    end if;

    begin
      perform public.reconcile_user_referral_progression(v_rel.referrer_id);
    exception when undefined_function then
      null;
    end;
  elsif not coalesce(v_referred.is_activated, false) then
    v_msg := 'রেফারার সংযুক্ত হয়েছে। ইউজার অ্যাকাউন্ট সক্রিয় (Active) হলে বোনাস যোগ হবে।';
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'admin_resolve_user_referral',
    'profile',
    p_referred_user_id,
    jsonb_build_object(
      'referrer_id', v_rel.referrer_id,
      'credited_paisa', v_credited_now,
      'note', left(coalesce(p_note, ''), 300)
    )
  );

  return jsonb_build_object(
    'success', true,
    'referrer_id', v_rel.referrer_id,
    'referrer_name', coalesce(v_referrer.full_name, ''),
    'bonus_credited_paisa', v_credited_now,
    'message', v_msg
  );
end;
$$;

revoke all on function public.admin_resolve_user_referral(uuid, text, boolean, text) from public, anon;
grant execute on function public.admin_resolve_user_referral(uuid, text, boolean, text) to authenticated;

-- Sync admin_review_deposit_request deposit notification formatting + welcome trigger safety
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

    select * into v_prof from public.profiles where id = v_req.user_id for update;
    select * into v_wallet from public.wallets where user_id = v_req.user_id for update;
    select coalesce(activation_fee_paisa, 10000)
      into v_fee
    from public.app_business_settings
    where id = 'primary';
    v_fee := coalesce(v_fee, 10000);
    v_act_idem := 'activation:' || v_req.user_id::text;

    if v_prof.id is not null
       and coalesce(v_prof.is_activated, false) = false
       and coalesce(v_prof.is_banned, false) = false
       and coalesce(v_wallet.active_balance, 0) >= v_fee
       and not exists (select 1 from public.transaction_ledger where idempotency_key = v_act_idem) then

      v_new_active := greatest(0, coalesce(v_wallet.active_balance, 0) - v_fee);
      v_new_avail := v_new_active + coalesce(v_wallet.refer_balance, 0);

      update public.wallets
      set active_balance = v_new_active,
          available_balance = v_new_avail,
          updated_at = now()
      where user_id = v_req.user_id;

      update public.profiles
      set is_activated = true,
          updated_at = now()
      where id = v_req.user_id;

      update public.activation_requests
      set status = 'approved',
          reviewed_at = now(),
          reviewer_id = auth.uid(),
          admin_note = 'অ্যাড মানি অনুমোদনে স্বয়ংক্রিয়ভাবে সক্রিয় হয়েছে'
      where user_id = v_req.user_id and status = 'pending';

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
      insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
      values (
        v_req.user_id,
        'স্বাগতম! অ্যাড মানি সফল ও অ্যাকাউন্ট সক্রিয় হয়েছে',
        'আপনার ৳' || public.format_taka_from_paisa(v_req.amount_paisa) || ' অ্যাড মানি সফল হয়েছে এবং ৳' || public.format_taka_from_paisa(v_fee) || ' ফি পরিশোধে আপনার অ্যাকাউন্ট সক্রিয় ও সকল ফিচার আনলক হয়েছে। হাত খরচ পরিবারের সাথে থাকার জন্য ধন্যবাদ!',
        'activation',
        jsonb_build_object('deposit_id', v_req.id, 'amount_paisa', v_req.amount_paisa, 'fee_paisa', v_fee),
        'welcome-activation:' || v_req.user_id::text
      )
      on conflict (user_id, dedup_key) where dedup_key is not null do update
      set title = excluded.title,
          body = excluded.body,
          created_at = now();
    else
      insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
      values (
        v_req.user_id,
        'ডিপোজিট সফল হয়েছে',
        'আপনার ৳' || public.format_taka_from_paisa(v_req.amount_paisa) || ' ডিপোজিট সফলভাবে মূল ব্যালেন্সে যুক্ত করা হয়েছে।',
        'deposit',
        jsonb_build_object('deposit_id', v_req.id, 'amount_paisa', v_req.amount_paisa),
        'deposit-approved:' || v_req.id::text
      )
      on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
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

    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (
      v_req.user_id,
      'ডিপোজিট বাতিল হয়েছে',
      'আপনার ৳' || public.format_taka_from_paisa(v_req.amount_paisa) || ' ডিপোজিট অনুরোধ বাতিল করা হয়েছে। কারণ: ' || coalesce(p_admin_note, 'যাচাই করা যায়নি বা ভুল TrxID'),
      'deposit',
      jsonb_build_object('deposit_id', v_req.id, 'amount_paisa', v_req.amount_paisa),
      'deposit-rejected:' || v_req.id::text
    )
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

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

-- Sync support ticket reply notification with category='support'
create or replace function public.admin_reply_support_ticket(
  p_ticket_id uuid,
  p_status text,
  p_admin_reply text default null,
  p_notify_user boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ticket public.support_tickets%rowtype;
  v_clean_reply text := nullif(trim(coalesce(p_admin_reply, '')), '');
  v_status text := lower(trim(coalesce(p_status, 'replied')));
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if p_ticket_id is null then
    raise exception 'ticket_id_required';
  end if;
  if v_status not in ('open','pending','in_progress','replied','resolved','closed') then
    raise exception 'invalid_ticket_status';
  end if;

  select * into v_ticket
  from public.support_tickets
  where id = p_ticket_id
  for update;

  if not found then
    raise exception 'ticket_not_found';
  end if;

  update public.support_tickets
  set status = v_status,
      admin_reply = coalesce(v_clean_reply, admin_reply),
      updated_at = now()
  where id = p_ticket_id
  returning * into v_ticket;

  if p_notify_user then
    insert into public.notifications (user_id, title, body, category, metadata)
    values (
      v_ticket.user_id,
      case
        when v_status in ('resolved', 'closed') then 'সাপোর্ট টিকেট সমাধান হয়েছে'
        else 'সাপোর্ট টিকেটে অ্যাডমিনের উত্তর এসেছে'
      end,
      coalesce(
        v_clean_reply,
        'আপনার "' || coalesce(v_ticket.subject, 'সাপোর্ট') || '" টিকেটটি পর্যালোচনা করে সমাধান করা হয়েছে।'
      ),
      'support',
      jsonb_build_object('ticket_id', v_ticket.id, 'status', v_status)
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'admin_reply_support_ticket',
    'support_ticket',
    p_ticket_id,
    jsonb_build_object(
      'status', v_status,
      'user_id', v_ticket.user_id
    )
  );

  return jsonb_build_object(
    'success', true,
    'ticket_id', v_ticket.id,
    'status', v_ticket.status
  );
end;
$$;

revoke all on function public.admin_reply_support_ticket(uuid, text, text, boolean) from public, anon;
grant execute on function public.admin_reply_support_ticket(uuid, text, text, boolean) to authenticated;

-- Sync campaign winner & level claim notifications with category='target' and dedup_key
create or replace function public.finalize_campaign_winners_internal(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c_row public.referral_campaigns%rowtype;
  item record;
  p_prize_text text;
  p_amount bigint;
  p_gift_name text;
  p_gift_img text;
  p_gift_desc text;
  v_achieved bigint := 0;
begin
  select * into c_row from public.referral_campaigns where id = p_campaign_id for update;
  if not found then return; end if;

  select count(r.id)::bigint
    into v_achieved
  from public.referral_relationships r
  join public.profiles p on p.id = r.referrer_id
  left join public.profiles rp on rp.id = r.referred_id
  left join public.referral_commissions c
    on c.referral_relationship_id = r.id
   and c.status in ('credited', 'paid', 'approved', 'completed')
  where coalesce(p.is_activated, false) = true
    and coalesce(p.is_banned, false) = false
    and r.status <> 'rejected'
    and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
    and coalesce(rp.is_banned, false) = false
    and coalesce(r.activated_at, c.credited_at, r.created_at) >= c_row.start_time
    and (c_row.end_time is null or coalesce(r.activated_at, c.credited_at, r.created_at) <= c_row.end_time);

  delete from public.campaign_winners
  where campaign_id = p_campaign_id
    and payout_status = 'pending'
    and coalesce(claim_status, 'unclaimed') = 'unclaimed';

  for item in (
    select * from public.get_campaign_leaderboard(p_campaign_id, c_row.total_winners)
  ) loop
    p_prize_text := null;
    p_amount := 0;
    p_gift_name := null;
    p_gift_img := null;
    p_gift_desc := null;

    select
      coalesce(nullif(trim(elem->>'gift_name'), ''), elem->>'prize', 'পুরস্কার'),
      coalesce((elem->>'amount_paisa')::bigint, 0),
      nullif(trim(elem->>'gift_name'), ''),
      nullif(trim(elem->>'gift_image_url'), ''),
      nullif(trim(elem->>'gift_description'), '')
    into p_prize_text, p_amount, p_gift_name, p_gift_img, p_gift_desc
    from jsonb_array_elements(c_row.prizes) as elem
    where (elem->>'rank')::int = item.rank::int
    limit 1;

    insert into public.campaign_winners (
      campaign_id, user_id, rank, referral_count, prize_amount_paisa, prize_description,
      payout_status, winner_name, winner_avatar_url, campaign_number, target_referrals, achieved_referrals, won_at,
      prize_mode, gift_name, gift_image_url, gift_description, claim_status
    )
    values (
      p_campaign_id,
      item.user_id,
      item.rank::int,
      item.verified_count::int,
      case when c_row.prize_mode = 'gift' then 0 else coalesce(p_amount, item.assigned_prize_paisa, 0) end,
      coalesce(p_prize_text, item.assigned_prize, 'বিশেষ পুরস্কার'),
      'pending',
      item.full_name,
      item.avatar_url,
      coalesce(c_row.campaign_number, 1),
      coalesce(c_row.target_referrals, 1000),
      greatest(coalesce(c_row.achieved_referrals, 0), coalesce(v_achieved, 0))::int,
      now(),
      coalesce(c_row.prize_mode, 'cash'),
      coalesce(p_gift_name, case when c_row.prize_mode = 'gift' then coalesce(p_prize_text, 'গিফট পুরস্কার') else null end),
      coalesce(p_gift_img, item.assigned_gift_image_url),
      coalesce(p_gift_desc, item.assigned_gift_description),
      'unclaimed'
    )
    on conflict (campaign_id, rank) do update
    set
      user_id = excluded.user_id,
      referral_count = excluded.referral_count,
      prize_amount_paisa = excluded.prize_amount_paisa,
      prize_description = excluded.prize_description,
      winner_name = excluded.winner_name,
      winner_avatar_url = excluded.winner_avatar_url,
      campaign_number = excluded.campaign_number,
      target_referrals = excluded.target_referrals,
      achieved_referrals = excluded.achieved_referrals,
      won_at = excluded.won_at,
      prize_mode = excluded.prize_mode,
      gift_name = excluded.gift_name,
      gift_image_url = excluded.gift_image_url,
      gift_description = excluded.gift_description
    where public.campaign_winners.payout_status = 'pending'
      and coalesce(public.campaign_winners.claim_status, 'unclaimed') = 'unclaimed';

    if item.user_id is not null then
      insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
      values (
        item.user_id,
        'অভিনন্দন! ক্যাম্পেইন #' || coalesce(c_row.campaign_number, 1)::text || ' বিজয়ী হয়েছেন!',
        case
          when c_row.prize_mode = 'gift' then
            'আপনি "' || coalesce(c_row.title, 'রেফারেল ক্যাম্পেইন') || '"-এ #' || item.rank::text || ' স্থান অর্জন করে "' || coalesce(p_gift_name, p_prize_text, 'গিফট পুরস্কার') || '" জিতেছেন! রেফার পেজ থেকে আপনার ডেলিভারি ঠিকানা জমা দিন।'
          else
            'আপনি "' || coalesce(c_row.title, 'রেফারেল ক্যাম্পেইন') || '"-এ #' || item.rank::text || ' স্থান অর্জন করে ৳' || public.format_taka_from_paisa(coalesce(p_amount, item.assigned_prize_paisa, 0)) || ' পুরস্কার জিতেছেন! অ্যাপ থেকে পুরস্কার সংগ্রহ করুন।'
        end,
        'target',
        jsonb_build_object('campaign_id', p_campaign_id, 'rank', item.rank, 'prize_amount_paisa', coalesce(p_amount, item.assigned_prize_paisa, 0)),
        'campaign-win:' || p_campaign_id::text || ':' || item.user_id::text
      )
      on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
    end if;
  end loop;

  update public.referral_campaigns
  set status = 'completed',
      achieved_referrals = greatest(coalesce(achieved_referrals, 0), coalesce(v_achieved, 0))::int
  where id = p_campaign_id;
end;
$$;

create or replace function public.claim_referral_level_bonus(p_level_number integer)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_live_cfg public.referral_live_campaign_config%rowtype;
  v_prog public.user_level_target_progress%rowtype;
  v_claim_id uuid;
  v_ledger_id uuid;
  v_idem text;
begin
  if v_uid is null then
    raise exception 'auth_required';
  end if;
  if p_level_number is null or p_level_number < 1 then
    raise exception 'invalid_level_number';
  end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found or coalesce(v_prof.is_banned, false) then
    raise exception 'account_banned_or_missing';
  end if;

  select * into v_live_cfg from public.referral_live_campaign_config where id = 'primary';
  if not (coalesce(v_live_cfg.is_enabled, true) and coalesce(v_live_cfg.is_active, true)) then
    raise exception 'live_campaign_disabled';
  end if;

  select * into v_prog
  from public.user_level_target_progress
  where user_id = v_uid and level_number = p_level_number
  for update;

  if not found then
    raise exception 'level_target_not_found';
  end if;
  if v_prog.status = 'claimed' then
    raise exception 'bonus_already_claimed';
  end if;
  if v_prog.status = 'expired' then
    raise exception 'level_target_expired';
  end if;
  if v_prog.status <> 'completed' or v_prog.completed_referrals < v_prog.target_required then
    raise exception 'target_not_completed';
  end if;

  v_idem := 'referral-level-bonus:' || v_uid::text || ':L' || p_level_number::text;

  insert into public.referral_level_bonus_claims (
    user_id, level_number, progress_id, amount_paisa,
    target_required, completed_referrals, idempotency_key, claimed_at
  ) values (
    v_uid, p_level_number, v_prog.id, v_prog.bonus_paisa,
    v_prog.target_required, v_prog.completed_referrals, v_idem, now()
  )
  on conflict (user_id, level_number) do nothing
  returning id into v_claim_id;

  if v_claim_id is null or exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
    raise exception 'bonus_already_claimed';
  end if;

  insert into public.wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  perform 1 from public.wallets where user_id = v_uid for update;

  if v_prog.bonus_paisa > 0 then
    update public.wallets
    set refer_balance = coalesce(refer_balance, 0) + v_prog.bonus_paisa,
        available_balance = coalesce(available_balance, 0) + v_prog.bonus_paisa,
        lifetime_earnings = coalesce(lifetime_earnings, 0) + v_prog.bonus_paisa,
        updated_at = now()
    where user_id = v_uid;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_uid,
      v_prog.bonus_paisa,
      'available',
      'referral_level_bonus',
      'লেভেল ' || p_level_number::text || ' লাইভ ক্যাম্পেইন এক্সট্রা টার্গেট বোনাস (' || v_prog.completed_referrals::text || '/' || v_prog.target_required::text || ')',
      v_claim_id,
      v_idem
    )
    returning id into v_ledger_id;

    update public.referral_level_bonus_claims
    set ledger_id = v_ledger_id
    where id = v_claim_id;
  end if;

  update public.user_level_target_progress
  set status = 'claimed',
      claimed_at = now(),
      claim_tx_id = v_ledger_id,
      updated_at = now()
  where id = v_prog.id;

  insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
  values (
    v_uid,
    'লেভেল ' || p_level_number::text || ' বোনাস ক্লেইম সফল!',
    'অভিনন্দন! আপনার ৳' || public.format_taka_from_paisa(v_prog.bonus_paisa) || ' টার্গেট পুরস্কার সরাসরি বোনাস ব্যালেন্সে যোগ হয়েছে।',
    'target',
    jsonb_build_object('level_number', p_level_number, 'bonus_paisa', v_prog.bonus_paisa),
    'level-bonus-claimed:' || v_uid::text || ':L' || p_level_number::text
  )
  on conflict (user_id, dedup_key) where dedup_key is not null do nothing;

  return jsonb_build_object(
    'success', true,
    'level_number', p_level_number,
    'bonus_paisa', v_prog.bonus_paisa,
    'claim_id', v_claim_id,
    'ledger_id', v_ledger_id
  );
end;
$$;

revoke all on function public.claim_referral_level_bonus(integer) from public, anon;
grant execute on function public.claim_referral_level_bonus(integer) to authenticated;

notify pgrst, 'reload schema';

commit;
