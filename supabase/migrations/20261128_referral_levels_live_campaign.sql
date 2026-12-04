-- =============================================================================
-- 20261128_referral_levels_live_campaign.sql
-- হাত খরচ (Hat Khoroch) — Complete Permanent ID Level System,
-- Per-Level Extra Target & Bonus Rewards, 20% Level-Up Rule,
-- Admin-Controlled Live Bonus Campaign, and Centralized Referral Management
-- =============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 0. EXTEND transaction_ledger ALLOWED TRANSACTION TYPES SAFELY
-- ----------------------------------------------------------------------------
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
      'referral_level_bonus',
      'withdrawal',
      'withdrawal_reversal',
      'admin_adjustment',
      'deposit',
      'activation',
      'point_purchase'
    )
  );

-- ----------------------------------------------------------------------------
-- 1. DYNAMIC UNLIMITED REFERRAL LEVEL CONFIGS (NO HARDCODED CAP)
-- ----------------------------------------------------------------------------
create table if not exists public.referral_level_configs (
  id uuid primary key default gen_random_uuid(),
  level_number integer not null unique check (level_number >= 1),
  level_name text not null,
  lifetime_threshold integer not null check (lifetime_threshold >= 1),
  extra_target integer not null check (extra_target >= 1),
  bonus_paisa bigint not null check (bonus_paisa >= 0),
  levelup_extra_enabled boolean not null default true,
  levelup_extra_percent numeric(5,2) not null default 20 check (levelup_extra_percent >= 0 and levelup_extra_percent <= 100),
  is_active boolean not null default true,
  is_visible boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists referral_level_configs_order_idx
  on public.referral_level_configs(level_number asc, is_active);

-- Default Levels 1..10 (Admin can add Level 11, 12, ... unlimitedly & edit all fields)
insert into public.referral_level_configs (
  level_number, level_name, lifetime_threshold, extra_target, bonus_paisa,
  levelup_extra_enabled, levelup_extra_percent, is_active, is_visible
)
values
  (1,  'লেভেল ১ — স্টার্টার',      5,   5,   2500,  true, 20, true, true),
  (2,  'লেভেল ২ — রাইজিং',       15,  10,  5000,  true, 20, true, true),
  (3,  'লেভেল ৩ — বিল্ডার',      35,  15,  7500,  true, 20, true, true),
  (4,  'লেভেল ৪ — কানেক্টর',     65,  20,  10000, true, 20, true, true),
  (5,  'লেভেল ৫ — লিডার',        110, 25,  12500, true, 20, true, true),
  (6,  'লেভেল ৬ — অ্যাচিভার',    170, 30,  15000, true, 20, true, true),
  (7,  'লেভেল ৭ — চ্যাম্পিয়ন',   250, 35,  17500, true, 20, true, true),
  (8,  'লেভেল ৮ — মাস্টার',      340, 45,  22500, true, 20, true, true),
  (9,  'লেভেল ৯ — লিজেন্ড',      425, 50,  25000, true, 20, true, true),
  (10, 'লেভেল ১০ — ক্রাউন',      500, 65,  32500, true, 20, true, true)
on conflict (level_number) do nothing;

-- ----------------------------------------------------------------------------
-- 2. ADMIN-CONTROLLED LIVE BONUS CAMPAIGN CONFIG (SINGLETON)
-- ----------------------------------------------------------------------------
create table if not exists public.referral_live_campaign_config (
  id text primary key default 'primary' check (id = 'primary'),
  is_enabled boolean not null default true,
  is_active boolean not null default true,
  show_in_user_app boolean not null default true,
  title text not null default 'লাইভ বোনাস ক্যাম্পেইন',
  subtitle text not null default 'প্রতিটি পার্মানেন্ট আইডি লেভেলের এক্সট্রা টার্গেট পূরণ করে নগদ বোনাস নিন!',
  banner_url text not null default '/icons/referral-banner-hero.jpg',
  description text not null default 'আপনার বর্তমান পার্মানেন্ট আইডি লেভেলের নির্ধারিত ডাইরেক্ট অ্যাক্টিভ রেফারেল টার্গেট পূরণ করলেই Claim Reward বাটনের মাধ্যমে সরাসরি Bonus Wallet-এ নগদ রিওয়ার্ড যুক্ত হবে। নতুন লেভেলে প্রবেশ করলে পরবর্তী লেভেলের টার্গেট ০ থেকে শুরু হবে।',
  rules_text text not null default E'১. শুধুমাত্র ১-লেভেল ডাইরেক্ট অ্যাক্টিভ রেফারেল (সাইন-আপ + অ্যাকাউন্ট অ্যাক্টিভেশন সম্পন্ন) গণনা হবে।\n২. প্রতিটি অ্যাক্টিভ রেফারেল সর্বোচ্চ একটি লেভেলের এক্সট্রা টার্গেটেই গণনা হবে।\n৩. এক্সট্রা টার্গেট পূরণের পর অতিরিক্ত ২০% রেফারেল কেবল লেভেল-আপ থ্রেশহোল্ডের জন্য গণনা হবে (স্বাভাবিক রেফার বোনাস নিয়মিত যোগ হবে)।\n৪. টার্গেট পূরণের আগেই লাইফটাইম থ্রেশহোল্ড পূর্ণ হয়ে নতুন লেভেলে উঠলে পুরোনো অসম্পূর্ণ টার্গেট বাতিল হবে ও নতুন লেভেল ০ থেকে শুরু হবে।\n৫. বোনাস ক্লেইম করলে আপনার লাইফটাইম অ্যাক্টিভ রেফারেল বা পার্মানেন্ট আইডি লেভেল কখনো কমবে না।',
  updated_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.referral_live_campaign_config (id)
values ('primary')
on conflict (id) do nothing;

-- ----------------------------------------------------------------------------
-- 3. PERMANENT USER ID LEVEL STATE & LIFETIME COUNTER
-- ----------------------------------------------------------------------------
create table if not exists public.user_referral_level_states (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  current_level integer not null default 0 check (current_level >= 0),
  lifetime_active_referrals integer not null default 0 check (lifetime_active_referrals >= 0),
  current_level_entered_at timestamptz,
  highest_unlocked_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists user_referral_level_states_lvl_idx
  on public.user_referral_level_states(current_level desc, lifetime_active_referrals desc);

-- ----------------------------------------------------------------------------
-- 4. PER-LEVEL EXTRA TARGET PROGRESS (STARTS AT 0 ON NEW LEVEL ENTRY)
-- ----------------------------------------------------------------------------
create table if not exists public.user_level_target_progress (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  level_number integer not null check (level_number >= 1),
  level_name text not null default '',
  target_required integer not null check (target_required >= 1),
  bonus_paisa bigint not null check (bonus_paisa >= 0),
  levelup_extra_enabled boolean not null default true,
  levelup_extra_percent numeric(5,2) not null default 20,
  levelup_extra_quota integer not null default 0 check (levelup_extra_quota >= 0),
  completed_referrals integer not null default 0 check (completed_referrals >= 0),
  levelup_extra_used integer not null default 0 check (levelup_extra_used >= 0),
  status text not null default 'active' check (status in ('active', 'completed', 'claimed', 'expired')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  claimed_at timestamptz,
  expired_at timestamptz,
  claim_tx_id uuid,
  updated_at timestamptz not null default now(),
  unique (user_id, level_number)
);

create index if not exists user_level_target_progress_user_idx
  on public.user_level_target_progress(user_id, status, level_number desc);

-- ----------------------------------------------------------------------------
-- 5. REFERRAL ALLOCATION LEDGER (GUARANTEES ZERO DOUBLE-COUNTING)
-- ----------------------------------------------------------------------------
create table if not exists public.referral_target_allocations (
  id uuid primary key default gen_random_uuid(),
  referral_relationship_id uuid not null unique references public.referral_relationships(id) on delete cascade,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null unique references public.profiles(id) on delete cascade,
  level_number integer not null default 0 check (level_number >= 0),
  allocation_type text not null check (allocation_type in ('extra_target', 'levelup_extra_20pct', 'threshold_unlock', 'normal_only')),
  activated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists referral_target_allocations_referrer_idx
  on public.referral_target_allocations(referrer_id, level_number, allocation_type);

-- ----------------------------------------------------------------------------
-- 6. EXTRA LEVEL BONUS CLAIMS (ATOMIC + IDEMPOTENT PAYOUT RECORD)
-- ----------------------------------------------------------------------------
create table if not exists public.referral_level_bonus_claims (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  level_number integer not null check (level_number >= 1),
  progress_id uuid references public.user_level_target_progress(id) on delete set null,
  amount_paisa bigint not null check (amount_paisa >= 0),
  target_required integer not null,
  completed_referrals integer not null,
  idempotency_key text not null unique,
  ledger_id uuid,
  claimed_at timestamptz not null default now(),
  unique (user_id, level_number)
);

create index if not exists referral_level_bonus_claims_user_idx
  on public.referral_level_bonus_claims(user_id, claimed_at desc);

-- ----------------------------------------------------------------------------
-- 7. AUDIT LOGS FOR CONFIG CHANGES & ADMIN REFERRAL ACTIONS
-- ----------------------------------------------------------------------------
create table if not exists public.referral_config_audit_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  entity_type text not null,
  entity_id text not null,
  action text not null,
  before_data jsonb,
  after_data jsonb,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists referral_config_audit_logs_created_idx
  on public.referral_config_audit_logs(created_at desc);

create table if not exists public.admin_referral_action_logs (
  id uuid primary key default gen_random_uuid(),
  admin_id uuid references public.profiles(id) on delete set null,
  target_user_id uuid references public.profiles(id) on delete set null,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  note text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists admin_referral_action_logs_created_idx
  on public.admin_referral_action_logs(created_at desc);

-- ----------------------------------------------------------------------------
-- 8. STRICT RLS POLICIES & WRITE REVOKES (ZERO CLIENT TAMPERING)
-- ----------------------------------------------------------------------------
alter table public.referral_level_configs enable row level security;
alter table public.referral_live_campaign_config enable row level security;
alter table public.user_referral_level_states enable row level security;
alter table public.user_level_target_progress enable row level security;
alter table public.referral_target_allocations enable row level security;
alter table public.referral_level_bonus_claims enable row level security;
alter table public.referral_config_audit_logs enable row level security;
alter table public.admin_referral_action_logs enable row level security;

revoke insert, update, delete on table
  public.referral_level_configs,
  public.referral_live_campaign_config,
  public.user_referral_level_states,
  public.user_level_target_progress,
  public.referral_target_allocations,
  public.referral_level_bonus_claims,
  public.referral_config_audit_logs,
  public.admin_referral_action_logs
from public, anon, authenticated;

grant select on table
  public.referral_level_configs,
  public.referral_live_campaign_config,
  public.user_referral_level_states,
  public.user_level_target_progress,
  public.referral_target_allocations,
  public.referral_level_bonus_claims
to authenticated;

grant select on table
  public.referral_config_audit_logs,
  public.admin_referral_action_logs
to authenticated;

drop policy if exists ref_level_cfg_select on public.referral_level_configs;
create policy ref_level_cfg_select
  on public.referral_level_configs for select to authenticated
  using ((is_active = true and is_visible = true) or public.is_admin());

drop policy if exists ref_live_camp_cfg_select on public.referral_live_campaign_config;
create policy ref_live_camp_cfg_select
  on public.referral_live_campaign_config for select to authenticated
  using (true);

drop policy if exists user_ref_lvl_state_select on public.user_referral_level_states;
create policy user_ref_lvl_state_select
  on public.user_referral_level_states for select to authenticated
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists user_lvl_target_prog_select on public.user_level_target_progress;
create policy user_lvl_target_prog_select
  on public.user_level_target_progress for select to authenticated
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists ref_target_alloc_select on public.referral_target_allocations;
create policy ref_target_alloc_select
  on public.referral_target_allocations for select to authenticated
  using (auth.uid() = referrer_id or public.is_admin());

drop policy if exists ref_lvl_claims_select on public.referral_level_bonus_claims;
create policy ref_lvl_claims_select
  on public.referral_level_bonus_claims for select to authenticated
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists ref_cfg_audit_select on public.referral_config_audit_logs;
create policy ref_cfg_audit_select
  on public.referral_config_audit_logs for select to authenticated
  using (public.is_admin());

drop policy if exists admin_ref_logs_select on public.admin_referral_action_logs;
create policy admin_ref_logs_select
  on public.admin_referral_action_logs for select to authenticated
  using (public.is_admin());

-- ----------------------------------------------------------------------------
-- 9. CORE SERVER-SIDE PROGRESSION & ALLOCATION ENGINE
-- ----------------------------------------------------------------------------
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

  -- Process each unallocated active direct 1-level referral chronologically (strictly 1 count per user)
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

    -- Check if lifetime active referrals unlocks a higher level than current permanent level
    select * into v_next_cfg
    from public.referral_level_configs
    where is_active = true
      and level_number > v_curr_lvl
      and lifetime_threshold <= v_lifetime
    order by level_number desc
    limit 1;

    if found then
      -- This referral triggered Level-Up! Consume it on previous level as threshold_unlock.
      -- New level starts cleanly at 0 progress (previous referrals never leak into new level target).
      insert into public.referral_target_allocations (
        referral_relationship_id, referrer_id, referred_id, level_number, allocation_type, activated_at
      ) values (
        v_rel.rel_id, p_user_id, v_rel.referred_id, v_curr_lvl, 'threshold_unlock', v_rel.act_ts
      )
      on conflict do nothing;

      -- Any incomplete ('active') target from earlier levels expires cleanly upon Level-Up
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

      insert into public.notifications (user_id, title, body)
      values (
        p_user_id,
        'নতুন পার্মানেন্ট আইডি লেভেল অর্জন!',
        'অভিনন্দন! আপনি ' || v_next_cfg.level_name || ' অর্জন করেছেন। নতুন এক্সট্রা টার্গেট (' || v_next_cfg.extra_target || ' অ্যাক্টিভ রেফার) ০ থেকে শুরু হয়েছে!'
      );
    else
      -- Remains on current level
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
            insert into public.notifications (user_id, title, body)
            values (
              p_user_id,
              'লেভেল ' || v_curr_lvl::text || ' বোনাস টার্গেট পূরণ!',
              'আপনার লেভেল ' || v_curr_lvl::text || '-এর এক্সট্রা টার্গেট (' || v_prog.target_required::text || ') সম্পন্ন হয়েছে! রেফার পেজ থেকে Claim Reward চাপুন।'
            );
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

  -- Also check if config threshold edits unlocked a higher permanent level without a new activation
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
    -- Ensure current level has a target progress row initialized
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

-- ----------------------------------------------------------------------------
-- 10. TRIGGER SYNC ON PROFILE ACTIVATION & REFERRAL RELATIONSHIP QUALIFY
-- ----------------------------------------------------------------------------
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

          insert into public.notifications (user_id, title, body)
          values (
            v_rel.referrer_id,
            'নতুন রেফারেল অ্যাক্টিভ হয়েছে',
            'আপনার রেফার করা ব্যবহারকারীর অ্যাকাউন্ট সক্রিয় হয়েছে। রেফার বোনাস ৳' || (v_comm::numeric / 100)::text || ' আপনার Bonus Wallet-এ যোগ হয়েছে।'
          );
        end if;
      end if;

      -- Update permanent ID level, lifetime counter, and per-level extra target atomically
      perform public.reconcile_user_referral_progression(v_rel.referrer_id);

      -- Preserve mega campaign auto-finalize check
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

create or replace function public.trg_sync_referral_level_on_rel_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.referrer_id is not null and new.status in ('qualified', 'rewarded') then
    perform public.reconcile_user_referral_progression(new.referrer_id);
  end if;
  return new;
end;
$$;

drop trigger if exists on_referral_rel_qualified_sync_level on public.referral_relationships;
create trigger on_referral_rel_qualified_sync_level
  after insert or update of status on public.referral_relationships
  for each row
  when (new.status in ('qualified', 'rewarded'))
  execute function public.trg_sync_referral_level_on_rel_change();

-- Safe backfill for all existing referrers on migration execution
do $$
declare
  v_ref_id uuid;
begin
  for v_ref_id in (
    select distinct referrer_id
    from public.referral_relationships
    where referrer_id is not null
  ) loop
    perform public.reconcile_user_referral_progression(v_ref_id);
  end loop;
end $$;

-- ----------------------------------------------------------------------------
-- 11. USER RPC: GET FULL LEVEL, LIVE CAMPAIGN, TARGET & ROADMAP STATE
-- ----------------------------------------------------------------------------
create or replace function public.get_my_referral_level_campaign_state()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_state public.user_referral_level_states%rowtype;
  v_live_cfg public.referral_live_campaign_config%rowtype;
  v_comm_paisa bigint := 7500;
  v_total_refs integer := 0;
  v_active_refs integer := 0;
  v_inactive_refs integer := 0;
  v_curr_lvl_cfg public.referral_level_configs%rowtype;
  v_next_lvl_cfg public.referral_level_configs%rowtype;
  v_active_prog public.user_level_target_progress%rowtype;
  v_curr_threshold integer := 0;
  v_next_threshold integer := 0;
  v_lvl_pct numeric := 0;
  v_is_live boolean := false;
  v_roadmap jsonb := '[]'::jsonb;
  v_prev_targets jsonb := '[]'::jsonb;
  v_claims jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'auth_required';
  end if;

  v_state := public.reconcile_user_referral_progression(v_uid);

  select coalesce(referral_commission_paisa, 7500)
    into v_comm_paisa
  from public.app_business_settings
  where id = 'primary';
  v_comm_paisa := coalesce(v_comm_paisa, 7500);

  select * into v_live_cfg
  from public.referral_live_campaign_config
  where id = 'primary';

  v_is_live := coalesce(v_live_cfg.is_enabled, true) and coalesce(v_live_cfg.is_active, true);

  select
    count(*) filter (where r.status <> 'rejected')::integer,
    count(*) filter (where r.status <> 'rejected' and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true) and coalesce(rp.is_banned, false) = false)::integer,
    count(*) filter (where r.status <> 'rejected' and r.status not in ('qualified', 'rewarded') and coalesce(rp.is_activated, false) = false)::integer
  into v_total_refs, v_active_refs, v_inactive_refs
  from public.referral_relationships r
  left join public.profiles rp on rp.id = r.referred_id
  where r.referrer_id = v_uid;

  if coalesce(v_state.current_level, 0) > 0 then
    select * into v_curr_lvl_cfg
    from public.referral_level_configs
    where level_number = v_state.current_level;
    v_curr_threshold := coalesce(v_curr_lvl_cfg.lifetime_threshold, 0);

    select * into v_active_prog
    from public.user_level_target_progress
    where user_id = v_uid
      and level_number = v_state.current_level;
  end if;

  select * into v_next_lvl_cfg
  from public.referral_level_configs
  where is_active = true
    and level_number > coalesce(v_state.current_level, 0)
  order by level_number asc
  limit 1;

  if v_next_lvl_cfg.id is not null then
    v_next_threshold := greatest(1, v_next_lvl_cfg.lifetime_threshold);
    if v_next_threshold > v_curr_threshold then
      v_lvl_pct := least(
        100,
        greatest(
          0,
          round(((coalesce(v_state.lifetime_active_referrals, 0) - v_curr_threshold)::numeric / (v_next_threshold - v_curr_threshold)::numeric) * 100, 1)
        )
      );
    else
      v_lvl_pct := 100;
    end if;
  else
    v_lvl_pct := 100;
  end if;

  -- Vertical Roadmap Nodes (ordered ascending; UI renders bottom-to-top Level 1 -> Level N)
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'level_number', cfg.level_number,
        'level_name', cfg.level_name,
        'lifetime_threshold', cfg.lifetime_threshold,
        'extra_target', coalesce(prog.target_required, cfg.extra_target),
        'bonus_paisa', coalesce(prog.bonus_paisa, cfg.bonus_paisa),
        'levelup_extra_enabled', coalesce(prog.levelup_extra_enabled, cfg.levelup_extra_enabled),
        'levelup_extra_percent', coalesce(prog.levelup_extra_percent, cfg.levelup_extra_percent),
        'completed_referrals', coalesce(prog.completed_referrals, 0),
        'levelup_extra_used', coalesce(prog.levelup_extra_used, 0),
        'levelup_extra_quota', coalesce(prog.levelup_extra_quota, case when cfg.levelup_extra_enabled then ceil(cfg.extra_target * cfg.levelup_extra_percent / 100.0)::int else 0 end),
        'progress_status', coalesce(prog.status, case when coalesce(v_state.current_level, 0) >= cfg.level_number then 'active' else 'locked' end),
        'roadmap_state', case
          when cl.id is not null or prog.status = 'claimed' then 'claimed'
          when prog.status = 'completed' then 'completed_unclaimed'
          when coalesce(v_state.current_level, 0) = cfg.level_number then 'current'
          when coalesce(v_state.current_level, 0) > cfg.level_number and prog.status = 'expired' then 'expired'
          when coalesce(v_state.current_level, 0) > cfg.level_number then 'unlocked'
          else 'locked'
        end,
        'can_claim', (v_is_live and prog.status = 'completed' and cl.id is null),
        'claimed_at', coalesce(cl.claimed_at, prog.claimed_at)
      )
      order by cfg.level_number asc
    ),
    '[]'::jsonb
  )
  into v_roadmap
  from public.referral_level_configs cfg
  left join public.user_level_target_progress prog
    on prog.user_id = v_uid and prog.level_number = cfg.level_number
  left join public.referral_level_bonus_claims cl
    on cl.user_id = v_uid and cl.level_number = cfg.level_number
  where (cfg.is_active = true and cfg.is_visible = true)
     or prog.id is not null
     or cl.id is not null;

  -- Previous Level Campaign History
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', prog.id,
        'level_number', prog.level_number,
        'level_name', prog.level_name,
        'target_required', prog.target_required,
        'completed_referrals', prog.completed_referrals,
        'bonus_paisa', prog.bonus_paisa,
        'status', prog.status,
        'started_at', prog.started_at,
        'completed_at', prog.completed_at,
        'claimed_at', prog.claimed_at,
        'expired_at', prog.expired_at,
        'can_claim', (v_is_live and prog.status = 'completed' and cl.id is null)
      )
      order by prog.level_number desc
    ),
    '[]'::jsonb
  )
  into v_prev_targets
  from public.user_level_target_progress prog
  left join public.referral_level_bonus_claims cl
    on cl.user_id = prog.user_id and cl.level_number = prog.level_number
  where prog.user_id = v_uid
    and prog.level_number < coalesce(v_state.current_level, 0);

  -- Claimed Bonus History
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', cl.id,
        'level_number', cl.level_number,
        'level_name', coalesce(cfg.level_name, 'Level ' || cl.level_number::text),
        'amount_paisa', cl.amount_paisa,
        'target_required', cl.target_required,
        'completed_referrals', cl.completed_referrals,
        'claimed_at', cl.claimed_at
      )
      order by cl.claimed_at desc
    ),
    '[]'::jsonb
  )
  into v_claims
  from public.referral_level_bonus_claims cl
  left join public.referral_level_configs cfg on cfg.level_number = cl.level_number
  where cl.user_id = v_uid;

  return jsonb_build_object(
    'overview', jsonb_build_object(
      'total_referrals', coalesce(v_total_refs, 0),
      'active_referrals', coalesce(v_active_refs, 0),
      'inactive_referrals', coalesce(v_inactive_refs, 0),
      'lifetime_active_referrals', greatest(coalesce(v_state.lifetime_active_referrals, 0), coalesce(v_active_refs, 0)),
      'current_level', coalesce(v_state.current_level, 0),
      'current_level_name', coalesce(v_curr_lvl_cfg.level_name, case when coalesce(v_state.current_level, 0) = 0 then 'লেভেল ০ — নতুন সদস্য' else 'Level ' || v_state.current_level::text end),
      'current_level_threshold', v_curr_threshold,
      'referral_bonus_paisa', v_comm_paisa,
      'next_level', case
        when v_next_lvl_cfg.id is not null then jsonb_build_object(
          'level_number', v_next_lvl_cfg.level_number,
          'level_name', v_next_lvl_cfg.level_name,
          'lifetime_threshold', v_next_lvl_cfg.lifetime_threshold,
          'remaining_referrals', greatest(0, v_next_lvl_cfg.lifetime_threshold - greatest(coalesce(v_state.lifetime_active_referrals, 0), coalesce(v_active_refs, 0))),
          'progress_percent', v_lvl_pct
        )
        else null
      end
    ),
    'live_campaign', jsonb_build_object(
      'is_enabled', coalesce(v_live_cfg.is_enabled, true),
      'is_active', coalesce(v_live_cfg.is_active, true),
      'show_in_user_app', coalesce(v_live_cfg.show_in_user_app, true),
      'is_live', v_is_live,
      'title', coalesce(v_live_cfg.title, 'লাইভ বোনাস ক্যাম্পেইন'),
      'subtitle', coalesce(v_live_cfg.subtitle, ''),
      'banner_url', coalesce(v_live_cfg.banner_url, '/icons/referral-banner-hero.jpg'),
      'description', coalesce(v_live_cfg.description, ''),
      'rules_text', coalesce(v_live_cfg.rules_text, '')
    ),
    'active_target', case
      when v_active_prog.id is not null then jsonb_build_object(
        'id', v_active_prog.id,
        'level_number', v_active_prog.level_number,
        'level_name', v_active_prog.level_name,
        'target_required', v_active_prog.target_required,
        'completed_referrals', v_active_prog.completed_referrals,
        'remaining_referrals', greatest(0, v_active_prog.target_required - v_active_prog.completed_referrals),
        'completion_percent', least(100, round((v_active_prog.completed_referrals::numeric / greatest(1, v_active_prog.target_required)::numeric) * 100, 1)),
        'bonus_paisa', v_active_prog.bonus_paisa,
        'levelup_extra_enabled', v_active_prog.levelup_extra_enabled,
        'levelup_extra_percent', v_active_prog.levelup_extra_percent,
        'levelup_extra_quota', v_active_prog.levelup_extra_quota,
        'levelup_extra_used', v_active_prog.levelup_extra_used,
        'status', v_active_prog.status,
        'can_claim', (v_is_live and v_active_prog.status = 'completed'),
        'started_at', v_active_prog.started_at,
        'completed_at', v_active_prog.completed_at,
        'claimed_at', v_active_prog.claimed_at
      )
      else null
    end,
    'previous_targets', coalesce(v_prev_targets, '[]'::jsonb),
    'claimed_bonuses', coalesce(v_claims, '[]'::jsonb),
    'roadmap', coalesce(v_roadmap, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_my_referral_level_campaign_state() from public, anon;
grant execute on function public.get_my_referral_level_campaign_state() to authenticated;

-- ----------------------------------------------------------------------------
-- 12. ATOMIC IDEMPOTENT USER BONUS CLAIM RPC (NO DOUBLE CLAIM, NO LEVEL DROP)
-- ----------------------------------------------------------------------------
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

  -- Lock target progress row FOR UPDATE to neutralize race conditions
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

  -- Ensure wallet row exists and lock it FOR UPDATE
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

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'লেভেল ' || p_level_number::text || ' বোনাস ক্লেইম সফল!',
    'অভিনন্দন! আপনার ৳' || (v_prog.bonus_paisa::numeric / 100)::text || ' এক্সট্রা ক্যাম্পেইন বোনাস সরাসরি Bonus Wallet-এ যোগ হয়েছে।'
  );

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

-- ----------------------------------------------------------------------------
-- 13. ADMIN CENTRALIZED REFERRAL MANAGEMENT RPCs
-- ----------------------------------------------------------------------------
create or replace function public.admin_upsert_referral_level(
  p_id uuid default null,
  p_level_number integer default 1,
  p_level_name text default '',
  p_lifetime_threshold integer default 5,
  p_extra_target integer default 5,
  p_bonus_paisa bigint default 2500,
  p_levelup_extra_enabled boolean default true,
  p_levelup_extra_percent numeric default 20,
  p_is_active boolean default true,
  p_is_visible boolean default true
)
returns public.referral_level_configs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before jsonb := null;
  v_existing public.referral_level_configs%rowtype;
  v_row public.referral_level_configs%rowtype;
  v_lvl integer := greatest(1, coalesce(p_level_number, 1));
  v_thresh integer := greatest(1, coalesce(p_lifetime_threshold, 5));
  v_target integer := greatest(1, coalesce(p_extra_target, 5));
  v_bonus bigint := greatest(0, coalesce(p_bonus_paisa, 0));
  v_pct numeric(5,2) := greatest(0, least(100, coalesce(p_levelup_extra_percent, 20)));
  v_name text := left(coalesce(nullif(trim(p_level_name), ''), 'লেভেল ' || v_lvl::text), 80);
  v_quota integer := case when coalesce(p_levelup_extra_enabled, true) then ceil(v_target * v_pct / 100.0)::integer else 0 end;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  if p_id is not null then
    select * into v_existing from public.referral_level_configs where id = p_id for update;
  else
    select * into v_existing from public.referral_level_configs where level_number = v_lvl for update;
  end if;

  if v_existing.id is not null then
    v_before := to_jsonb(v_existing);
    update public.referral_level_configs
    set level_number = v_lvl,
        level_name = v_name,
        lifetime_threshold = v_thresh,
        extra_target = v_target,
        bonus_paisa = v_bonus,
        levelup_extra_enabled = coalesce(p_levelup_extra_enabled, true),
        levelup_extra_percent = v_pct,
        is_active = coalesce(p_is_active, true),
        is_visible = coalesce(p_is_visible, true),
        updated_at = now()
    where id = v_existing.id
    returning * into v_row;

    -- Safely update ongoing INCOMPLETE ('active') progress rows without touching 'claimed', 'completed', or 'expired'
    update public.user_level_target_progress
    set level_name = v_row.level_name,
        target_required = v_row.extra_target,
        bonus_paisa = v_row.bonus_paisa,
        levelup_extra_enabled = v_row.levelup_extra_enabled,
        levelup_extra_percent = v_row.levelup_extra_percent,
        levelup_extra_quota = v_quota,
        status = case when completed_referrals >= v_row.extra_target then 'completed' else 'active' end,
        completed_at = case when completed_referrals >= v_row.extra_target then coalesce(completed_at, now()) else completed_at end,
        updated_at = now()
    where level_number = v_row.level_number
      and status = 'active';
  else
    insert into public.referral_level_configs (
      level_number, level_name, lifetime_threshold, extra_target, bonus_paisa,
      levelup_extra_enabled, levelup_extra_percent, is_active, is_visible
    ) values (
      v_lvl, v_name, v_thresh, v_target, v_bonus,
      coalesce(p_levelup_extra_enabled, true), v_pct,
      coalesce(p_is_active, true), coalesce(p_is_visible, true)
    )
    returning * into v_row;
  end if;

  insert into public.referral_config_audit_logs (
    admin_id, entity_type, entity_id, action, before_data, after_data, note
  ) values (
    auth.uid(),
    'referral_level_config',
    v_row.level_number::text,
    case when v_before is null then 'create_level' else 'update_level' end,
    v_before,
    to_jsonb(v_row),
    'Admin saved Level ' || v_row.level_number::text || ' (' || v_row.level_name || ')'
  );

  return v_row;
end;
$$;

revoke all on function public.admin_upsert_referral_level(uuid, integer, text, integer, integer, bigint, boolean, numeric, boolean, boolean) from public, anon;
grant execute on function public.admin_upsert_referral_level(uuid, integer, text, integer, integer, bigint, boolean, numeric, boolean, boolean) to authenticated;

create or replace function public.admin_toggle_referral_level_flags(
  p_level_id uuid,
  p_is_active boolean default null,
  p_is_visible boolean default null
)
returns public.referral_level_configs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before public.referral_level_configs%rowtype;
  v_after public.referral_level_configs%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select * into v_before from public.referral_level_configs where id = p_level_id for update;
  if not found then
    raise exception 'level_not_found';
  end if;

  update public.referral_level_configs
  set is_active = coalesce(p_is_active, is_active),
      is_visible = coalesce(p_is_visible, is_visible),
      updated_at = now()
  where id = p_level_id
  returning * into v_after;

  insert into public.referral_config_audit_logs (
    admin_id, entity_type, entity_id, action, before_data, after_data, note
  ) values (
    auth.uid(), 'referral_level_config', v_after.level_number::text, 'toggle_level_flags',
    to_jsonb(v_before), to_jsonb(v_after), 'Admin toggled Level ' || v_after.level_number::text || ' status/visibility'
  );

  return v_after;
end;
$$;

revoke all on function public.admin_toggle_referral_level_flags(uuid, boolean, boolean) from public, anon;
grant execute on function public.admin_toggle_referral_level_flags(uuid, boolean, boolean) to authenticated;

create or replace function public.admin_save_live_bonus_campaign(
  p_is_enabled boolean default true,
  p_is_active boolean default true,
  p_show_in_user_app boolean default true,
  p_title text default '',
  p_subtitle text default '',
  p_banner_url text default '',
  p_description text default '',
  p_rules_text text default ''
)
returns public.referral_live_campaign_config
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before jsonb;
  v_row public.referral_live_campaign_config%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select to_jsonb(c) into v_before from public.referral_live_campaign_config c where c.id = 'primary';

  insert into public.referral_live_campaign_config (
    id, is_enabled, is_active, show_in_user_app,
    title, subtitle, banner_url, description, rules_text, updated_by, updated_at
  ) values (
    'primary',
    coalesce(p_is_enabled, true),
    coalesce(p_is_active, true),
    coalesce(p_show_in_user_app, true),
    left(coalesce(nullif(trim(p_title), ''), 'লাইভ বোনাস ক্যাম্পেইন'), 140),
    left(coalesce(trim(p_subtitle), ''), 240),
    coalesce(nullif(trim(p_banner_url), ''), '/icons/referral-banner-hero.jpg'),
    left(coalesce(trim(p_description), ''), 1200),
    left(coalesce(trim(p_rules_text), ''), 2500),
    auth.uid(),
    now()
  )
  on conflict (id) do update
  set is_enabled = excluded.is_enabled,
      is_active = excluded.is_active,
      show_in_user_app = excluded.show_in_user_app,
      title = excluded.title,
      subtitle = excluded.subtitle,
      banner_url = excluded.banner_url,
      description = excluded.description,
      rules_text = excluded.rules_text,
      updated_by = auth.uid(),
      updated_at = now()
  returning * into v_row;

  insert into public.referral_config_audit_logs (
    admin_id, entity_type, entity_id, action, before_data, after_data, note
  ) values (
    auth.uid(), 'live_bonus_campaign', 'primary', 'update_live_campaign',
    v_before, to_jsonb(v_row),
    'Admin updated Live Bonus Campaign (enabled=' || v_row.is_enabled::text || ', active=' || v_row.is_active::text || ', show=' || v_row.show_in_user_app::text || ')'
  );

  return v_row;
end;
$$;

revoke all on function public.admin_save_live_bonus_campaign(boolean, boolean, boolean, text, text, text, text, text) from public, anon;
grant execute on function public.admin_save_live_bonus_campaign(boolean, boolean, boolean, text, text, text, text, text) to authenticated;

create or replace function public.admin_sync_all_referral_levels(p_note text default 'Manual Admin full level & referral reconciliation')
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
  v_synced integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  for v_uid in (
    select id from public.profiles
  ) loop
    perform public.reconcile_user_referral_progression(v_uid);
    v_synced := v_synced + 1;
  end loop;

  insert into public.admin_referral_action_logs (
    admin_id, target_user_id, action, details, note
  ) values (
    auth.uid(), null, 'sync_all_referral_levels',
    jsonb_build_object('users_synced', v_synced),
    left(coalesce(p_note, ''), 300)
  );

  return jsonb_build_object('success', true, 'users_synced', v_synced);
end;
$$;

revoke all on function public.admin_sync_all_referral_levels(text) from public, anon;
grant execute on function public.admin_sync_all_referral_levels(text) to authenticated;

create or replace function public.admin_get_user_referral_detail(p_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_prof public.profiles%rowtype;
  v_state public.user_referral_level_states%rowtype;
  v_curr_prog jsonb;
  v_targets jsonb := '[]'::jsonb;
  v_claims jsonb := '[]'::jsonb;
  v_history jsonb := '[]'::jsonb;
  v_payments jsonb := '[]'::jsonb;
  v_pending_bonus bigint := 0;
  v_claimed_bonus bigint := 0;
  v_total_refs integer := 0;
  v_active_refs integer := 0;
  v_inactive_refs integer := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if p_user_id is null then
    raise exception 'user_id_required';
  end if;

  select * into v_prof from public.profiles where id = p_user_id;
  if not found then
    raise exception 'user_not_found';
  end if;

  v_state := public.reconcile_user_referral_progression(p_user_id);

  select
    count(*) filter (where r.status <> 'rejected')::integer,
    count(*) filter (where r.status <> 'rejected' and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true))::integer,
    count(*) filter (where r.status <> 'rejected' and r.status not in ('qualified', 'rewarded') and coalesce(rp.is_activated, false) = false)::integer
  into v_total_refs, v_active_refs, v_inactive_refs
  from public.referral_relationships r
  left join public.profiles rp on rp.id = r.referred_id
  where r.referrer_id = p_user_id;

  select to_jsonb(p) into v_curr_prog
  from public.user_level_target_progress p
  where p.user_id = p_user_id
    and p.level_number = coalesce(v_state.current_level, 0);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'level_number', p.level_number,
        'level_name', p.level_name,
        'target_required', p.target_required,
        'completed_referrals', p.completed_referrals,
        'bonus_paisa', p.bonus_paisa,
        'levelup_extra_used', p.levelup_extra_used,
        'levelup_extra_quota', p.levelup_extra_quota,
        'status', p.status,
        'started_at', p.started_at,
        'completed_at', p.completed_at,
        'claimed_at', p.claimed_at,
        'expired_at', p.expired_at
      )
      order by p.level_number desc
    ),
    '[]'::jsonb
  )
  into v_targets
  from public.user_level_target_progress p
  where p.user_id = p_user_id;

  select coalesce(sum(bonus_paisa), 0)::bigint into v_pending_bonus
  from public.user_level_target_progress
  where user_id = p_user_id and status = 'completed';

  select coalesce(sum(amount_paisa), 0)::bigint,
         coalesce(jsonb_agg(to_jsonb(c) order by c.claimed_at desc), '[]'::jsonb)
  into v_claimed_bonus, v_claims
  from public.referral_level_bonus_claims c
  where c.user_id = p_user_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', r.id,
        'referred_id', r.referred_id,
        'referred_name', coalesce(nullif(trim(rp.full_name), ''), 'সদস্য'),
        'is_activated', (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true),
        'status', r.status,
        'allocation_level', a.level_number,
        'allocation_type', a.allocation_type,
        'normal_bonus_paisa', coalesce(cm.amount, 0),
        'created_at', r.created_at,
        'activated_at', coalesce(r.activated_at, cm.credited_at)
      )
      order by r.created_at desc
    ),
    '[]'::jsonb
  )
  into v_history
  from public.referral_relationships r
  left join public.profiles rp on rp.id = r.referred_id
  left join public.referral_target_allocations a on a.referral_relationship_id = r.id
  left join public.referral_commissions cm
    on cm.referral_relationship_id = r.id
   and cm.status in ('credited', 'paid', 'approved', 'completed')
  where r.referrer_id = p_user_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', pay.id,
        'payment_type', pay.payment_type,
        'title', pay.title,
        'amount_paisa', pay.amount_paisa,
        'created_at', pay.created_at
      )
      order by pay.created_at desc
    ),
    '[]'::jsonb
  )
  into v_payments
  from (
    select
      cm.id::text as id,
      'direct_referral'::text as payment_type,
      ('ডাইরেক্ট রেফার বোনাস — ' || coalesce(nullif(trim(rp.full_name), ''), 'সদস্য')) as title,
      coalesce(cm.amount, 0)::bigint as amount_paisa,
      coalesce(cm.credited_at, cm.created_at) as created_at
    from public.referral_commissions cm
    left join public.profiles rp on rp.id = cm.referred_id
    where cm.referrer_id = p_user_id
      and cm.status in ('credited', 'paid', 'approved', 'completed')
    union all
    select
      cl.id::text as id,
      'level_bonus_claim'::text as payment_type,
      ('লেভেল ' || cl.level_number::text || ' এক্সট্রা ক্যাম্পেইন বোনাস ক্লেইম') as title,
      coalesce(cl.amount_paisa, 0)::bigint as amount_paisa,
      cl.claimed_at as created_at
    from public.referral_level_bonus_claims cl
    where cl.user_id = p_user_id
  ) pay;

  return jsonb_build_object(
    'user', jsonb_build_object(
      'id', v_prof.id,
      'full_name', coalesce(nullif(trim(v_prof.full_name), ''), 'সদস্য'),
      'phone', v_prof.phone,
      'referral_code', v_prof.referral_code,
      'is_activated', coalesce(v_prof.is_activated, false),
      'is_banned', coalesce(v_prof.is_banned, false)
    ),
    'total_referrals', coalesce(v_total_refs, 0),
    'active_referrals', coalesce(v_active_refs, 0),
    'inactive_referrals', coalesce(v_inactive_refs, 0),
    'current_level', coalesce(v_state.current_level, 0),
    'lifetime_active_referrals', greatest(coalesce(v_state.lifetime_active_referrals, 0), coalesce(v_active_refs, 0)),
    'current_target', v_curr_prog,
    'pending_bonus_paisa', coalesce(v_pending_bonus, 0),
    'claimed_bonus_paisa', coalesce(v_claimed_bonus, 0),
    'targets', coalesce(v_targets, '[]'::jsonb),
    'claims', coalesce(v_claims, '[]'::jsonb),
    'referral_history', coalesce(v_history, '[]'::jsonb),
    'bonus_payment_history', coalesce(v_payments, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.admin_get_user_referral_detail(uuid) from public, anon;
grant execute on function public.admin_get_user_referral_detail(uuid) to authenticated;

create or replace function public.admin_get_referral_management_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_total_users bigint := 0;
  v_total_refs bigint := 0;
  v_active_refs bigint := 0;
  v_inactive_refs bigint := 0;
  v_normal_bonus_paid bigint := 0;
  v_extra_bonus_paid bigint := 0;
  v_total_claims bigint := 0;
  v_levels jsonb := '[]'::jsonb;
  v_live_campaign jsonb;
  v_level_dist jsonb := '[]'::jsonb;
  v_top_referrers jsonb := '[]'::jsonb;
  v_recent_claims jsonb := '[]'::jsonb;
  v_user_summaries jsonb := '[]'::jsonb;
  v_recent_activities jsonb := '[]'::jsonb;
  v_audit_logs jsonb := '[]'::jsonb;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select count(*)::bigint into v_total_users from public.profiles;

  select
    count(*) filter (where r.status <> 'rejected')::bigint,
    count(*) filter (where r.status <> 'rejected' and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true))::bigint,
    count(*) filter (where r.status <> 'rejected' and r.status not in ('qualified', 'rewarded') and coalesce(rp.is_activated, false) = false)::bigint
  into v_total_refs, v_active_refs, v_inactive_refs
  from public.referral_relationships r
  left join public.profiles rp on rp.id = r.referred_id;

  select coalesce(sum(amount), 0)::bigint
    into v_normal_bonus_paid
  from public.referral_commissions
  where status in ('credited', 'paid', 'approved', 'completed');

  select count(*)::bigint, coalesce(sum(amount_paisa), 0)::bigint
    into v_total_claims, v_extra_bonus_paid
  from public.referral_level_bonus_claims;

  select coalesce(jsonb_agg(to_jsonb(c) order by c.level_number asc), '[]'::jsonb)
    into v_levels
  from public.referral_level_configs c;

  select to_jsonb(lc)
    into v_live_campaign
  from public.referral_live_campaign_config lc
  where lc.id = 'primary';

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'level_number', d.lvl,
        'user_count', d.cnt
      )
      order by d.lvl asc
    ),
    '[]'::jsonb
  )
  into v_level_dist
  from (
    select coalesce(s.current_level, 0) as lvl, count(*)::bigint as cnt
    from public.profiles p
    left join public.user_referral_level_states s on s.user_id = p.id
    group by coalesce(s.current_level, 0)
  ) d;

  with user_ref_agg as (
    select
      r.referrer_id,
      count(*) filter (where r.status <> 'rejected')::integer as total_refs,
      count(*) filter (where r.status <> 'rejected' and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true))::integer as active_refs
    from public.referral_relationships r
    left join public.profiles rp on rp.id = r.referred_id
    group by r.referrer_id
  ),
  base_users as (
    select
      p.id as user_id,
      coalesce(nullif(trim(p.full_name), ''), 'সদস্য') as full_name,
      p.phone,
      p.avatar_url,
      p.referral_code,
      coalesce(s.current_level, 0) as current_level,
      greatest(coalesce(s.lifetime_active_referrals, 0), coalesce(ua.active_refs, 0)) as lifetime_active_referrals,
      coalesce(ua.total_refs, 0) as total_referrals,
      coalesce(ua.active_refs, 0) as active_referrals,
      greatest(0, coalesce(ua.total_refs, 0) - coalesce(ua.active_refs, 0)) as inactive_referrals,
      coalesce(tp.completed_referrals, 0) as completed_referrals,
      coalesce(tp.target_required, 0) as target_required,
      coalesce(tp.status, 'none') as target_status,
      coalesce((select sum(cl.amount_paisa) from public.referral_level_bonus_claims cl where cl.user_id = p.id), 0)::bigint as claimed_bonus_paisa,
      coalesce((select sum(pr.bonus_paisa) from public.user_level_target_progress pr where pr.user_id = p.id and pr.status = 'completed'), 0)::bigint as pending_bonus_paisa,
      p.created_at
    from public.profiles p
    left join user_ref_agg ua on ua.referrer_id = p.id
    left join public.user_referral_level_states s on s.user_id = p.id
    left join public.user_level_target_progress tp on tp.user_id = p.id and tp.level_number = s.current_level
  )
  select
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'user_id', t.user_id,
            'full_name', t.full_name,
            'phone', t.phone,
            'avatar_url', t.avatar_url,
            'referral_code', t.referral_code,
            'total_referrals', t.total_referrals,
            'active_referrals', t.active_referrals,
            'inactive_referrals', t.inactive_referrals,
            'current_level', t.current_level,
            'lifetime_active_referrals', t.lifetime_active_referrals,
            'current_target_completed', t.completed_referrals,
            'current_target_required', t.target_required,
            'current_target_status', t.target_status,
            'claimed_bonus_paisa', t.claimed_bonus_paisa,
            'pending_bonus_paisa', t.pending_bonus_paisa
          )
          order by t.lifetime_active_referrals desc, t.current_level desc, t.total_referrals desc
        )
        from (
          select * from base_users
          where lifetime_active_referrals > 0 or total_referrals > 0
          order by lifetime_active_referrals desc, current_level desc, total_referrals desc
          limit 50
        ) t
      ),
      '[]'::jsonb
    ),
    coalesce(
      (
        select jsonb_agg(
          jsonb_build_object(
            'user_id', u.user_id,
            'full_name', u.full_name,
            'phone', u.phone,
            'avatar_url', u.avatar_url,
            'referral_code', u.referral_code,
            'total_referrals', u.total_referrals,
            'active_referrals', u.active_referrals,
            'inactive_referrals', u.inactive_referrals,
            'current_level', u.current_level,
            'lifetime_active_referrals', u.lifetime_active_referrals,
            'current_target_completed', u.completed_referrals,
            'current_target_required', u.target_required,
            'current_target_status', u.target_status,
            'claimed_bonus_paisa', u.claimed_bonus_paisa,
            'pending_bonus_paisa', u.pending_bonus_paisa
          )
          order by u.lifetime_active_referrals desc, u.total_referrals desc, u.created_at desc
        )
        from (
          select * from base_users
          order by lifetime_active_referrals desc, total_referrals desc, created_at desc
          limit 250
        ) u
      ),
      '[]'::jsonb
    )
  into v_top_referrers, v_user_summaries;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', cl.id,
        'user_id', cl.user_id,
        'full_name', coalesce(nullif(trim(p.full_name), ''), 'সদস্য'),
        'level_number', cl.level_number,
        'amount_paisa', cl.amount_paisa,
        'target_required', cl.target_required,
        'completed_referrals', cl.completed_referrals,
        'claimed_at', cl.claimed_at
      )
      order by cl.claimed_at desc
    ),
    '[]'::jsonb
  )
  into v_recent_claims
  from (
    select * from public.referral_level_bonus_claims order by claimed_at desc limit 50
  ) cl
  left join public.profiles p on p.id = cl.user_id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', act.id,
        'activity_type', act.activity_type,
        'actor_name', act.actor_name,
        'target_name', act.target_name,
        'amount_paisa', act.amount_paisa,
        'level_number', act.level_number,
        'status', act.status,
        'created_at', act.created_at
      )
      order by act.created_at desc
    ),
    '[]'::jsonb
  )
  into v_recent_activities
  from (
    select
      'rel-' || r.id::text as id,
      case when (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true) then 'referral_activated' else 'referral_registered' end as activity_type,
      coalesce(nullif(trim(pr.full_name), ''), 'রেফারার') as actor_name,
      coalesce(nullif(trim(rp.full_name), ''), 'নতুন সদস্য') as target_name,
      coalesce(cm.amount, 0)::bigint as amount_paisa,
      a.level_number as level_number,
      r.status as status,
      coalesce(r.activated_at, r.created_at) as created_at
    from public.referral_relationships r
    left join public.profiles pr on pr.id = r.referrer_id
    left join public.profiles rp on rp.id = r.referred_id
    left join public.referral_commissions cm on cm.referral_relationship_id = r.id and cm.status in ('credited', 'paid', 'approved', 'completed')
    left join public.referral_target_allocations a on a.referral_relationship_id = r.id
    where r.status <> 'rejected'
    union all
    select
      'claim-' || cl.id::text as id,
      'level_bonus_claimed'::text as activity_type,
      coalesce(nullif(trim(p.full_name), ''), 'সদস্য') as actor_name,
      ('লেভেল ' || cl.level_number::text || ' বোনাস ক্লেইম') as target_name,
      coalesce(cl.amount_paisa, 0)::bigint as amount_paisa,
      cl.level_number as level_number,
      'claimed'::text as status,
      cl.claimed_at as created_at
    from public.referral_level_bonus_claims cl
    left join public.profiles p on p.id = cl.user_id
    order by created_at desc
    limit 30
  ) act;

  select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc), '[]'::jsonb)
    into v_audit_logs
  from (
    select * from public.referral_config_audit_logs order by created_at desc limit 40
  ) a;

  return jsonb_build_object(
    'metrics', jsonb_build_object(
      'total_registered_users', v_total_users,
      'total_referrals', v_total_refs,
      'total_active_referrals', v_active_refs,
      'total_inactive_referrals', v_inactive_refs,
      'total_referral_bonus_paid_paisa', v_normal_bonus_paid,
      'total_extra_campaign_bonus_paid_paisa', v_extra_bonus_paid,
      'total_campaign_claims', v_total_claims
    ),
    'levels', v_levels,
    'live_campaign', v_live_campaign,
    'level_distribution', v_level_dist,
    'top_referrers', v_top_referrers,
    'user_summaries', v_user_summaries,
    'recent_claims', v_recent_claims,
    'recent_activities', v_recent_activities,
    'audit_logs', v_audit_logs
  );
end;
$$;

revoke all on function public.admin_get_referral_management_dashboard() from public, anon;
grant execute on function public.admin_get_referral_management_dashboard() to authenticated;

-- ----------------------------------------------------------------------------
-- 14. LIFETIME DIRECT ACTIVE REFERRAL LEADERBOARD RPC (ZERO PHONE EXPOSURE)
-- ----------------------------------------------------------------------------
drop function if exists public.get_referral_leaderboard(integer);
create or replace function public.get_referral_leaderboard(p_limit integer default 100)
returns table (
  rank bigint,
  user_id uuid,
  full_name text,
  phone_masked text,
  avatar_url text,
  verified_count bigint,
  current_level integer,
  total_bonus_paisa bigint,
  is_current_user boolean
)
language plpgsql security definer set search_path = public as $$
declare
  current_uid uuid := auth.uid();
begin
  return query
  with referral_stats as (
    select
      r.referrer_id,
      count(r.id)::bigint as v_count,
      coalesce(sum(c.amount), 0)::bigint as total_bonus
    from public.referral_relationships r
    left join public.profiles rp on rp.id = r.referred_id
    left join public.referral_commissions c
      on c.referral_relationship_id = r.id
     and c.status in ('credited', 'paid', 'approved', 'completed')
    where r.status <> 'rejected'
      and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
    group by r.referrer_id
  ),
  ranked as (
    select
      row_number() over (
        order by
          greatest(coalesce(s.lifetime_active_referrals, 0)::bigint, coalesce(rs.v_count, 0)) desc,
          coalesce(s.current_level, 0) desc,
          coalesce(rs.total_bonus, 0) desc,
          p.id asc
      ) as r_num,
      p.id as u_id,
      coalesce(nullif(trim(p.full_name), ''), 'সদস্য') as u_name,
      ''::text as u_phone,
      p.avatar_url as u_avatar,
      greatest(coalesce(s.lifetime_active_referrals, 0)::bigint, coalesce(rs.v_count, 0)) as v_count,
      coalesce(s.current_level, 0) as u_level,
      coalesce(rs.total_bonus, 0)::bigint as total_bonus,
      (p.id = current_uid) as is_me
    from public.profiles p
    left join referral_stats rs on rs.referrer_id = p.id
    left join public.user_referral_level_states s on s.user_id = p.id
    where coalesce(p.is_banned, false) = false
      and (coalesce(rs.v_count, 0) > 0 or coalesce(s.lifetime_active_referrals, 0) > 0 or p.id = current_uid)
  )
  select
    r_num as rank,
    u_id as user_id,
    u_name as full_name,
    u_phone as phone_masked,
    u_avatar as avatar_url,
    v_count as verified_count,
    u_level as current_level,
    total_bonus as total_bonus_paisa,
    is_me as is_current_user
  from ranked
  order by rank asc
  limit coalesce(p_limit, 100);
end;
$$;

revoke all on function public.get_referral_leaderboard(integer) from public, anon;
grant execute on function public.get_referral_leaderboard(integer) to authenticated;

-- ----------------------------------------------------------------------------
-- 15. ENABLE REALTIME SYNC ON NEW TABLES
-- ----------------------------------------------------------------------------
do $$
declare
  t text;
  rt_tables text[] := array[
    'referral_level_configs',
    'referral_live_campaign_config',
    'user_referral_level_states',
    'user_level_target_progress',
    'referral_level_bonus_claims'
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

commit;
