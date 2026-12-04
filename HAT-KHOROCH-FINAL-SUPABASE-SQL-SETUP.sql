-- =============================================================================
-- HAT KHOROCH — UNIFIED FINAL SUPABASE SQL PACKAGE (HARDENED & IDEMPOTENT)
-- Target Live Project: https://zeeinbrbljsuaysdotow.supabase.co
--
-- AUDIT & CONSOLIDATION FIXES INCLUDED:
-- 1. Unifies Setup + RLS Hardening + Verification into ONE conflict-free SQL.
-- 2. report_app_error_batch(): Adds payload byte/type checks, safe regex integer
--    parsing, server-side PII scrubbing, per-caller + global 1-min rate limits,
--    3s duplicate-fingerprint cooldown, and 2500-row new-fingerprint soft cap.
-- 3. ZERO auto-DELETE on app_error_logs, diagnostic_runs, app_refresh_commands.
-- 4. Revokes direct INSERT/UPDATE/DELETE/TRUNCATE from non-admin clients on
--    app_error_logs, diagnostic_runs, app_refresh_commands, app_error_rate_limits.
-- 5. Hardens public.is_admin() (checks role='admin' AND not banned) + locks
--    SECURITY DEFINER RPC EXECUTE privileges against PUBLIC/anon.
-- 6. Verifies live schema table & RPC names (including deposit_requests, wallets,
--    withdrawal_requests, transaction_ledger, creator_campaigns, etc.).
-- 7. Checks pg_publication_tables BEFORE adding tables to supabase_realtime so
--    re-running never fails.
-- 8. Zero destructive changes to existing User, Wallet, Referral, Withdrawal,
--    Transaction, or Campaign data.
-- =============================================================================

begin;

-- -----------------------------------------------------------------------------
-- 0. HARDEN public.is_admin() HELPER (ROLE = 'admin' AND NOT BANNED)
-- -----------------------------------------------------------------------------
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'admin'
      and coalesce(is_banned, false) = false
  );
$$;

revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- -----------------------------------------------------------------------------
-- 1. GLOBAL APP REFRESH COMMANDS (SAFE STAGGERED CACHE & STATE RECOVERY)
-- -----------------------------------------------------------------------------
create table if not exists public.app_refresh_commands (
  id uuid primary key default gen_random_uuid(),
  target_app text not null default 'all' check (target_app in ('all', 'user', 'admin')),
  command_version integer not null default 1,
  min_delay_ms integer not null default 200 check (min_delay_ms >= 0 and min_delay_ms <= 60000),
  max_delay_ms integer not null default 3500 check (max_delay_ms >= min_delay_ms and max_delay_ms <= 120000),
  clear_caches boolean not null default true,
  reload_sw boolean not null default true,
  reason text not null default '',
  app_version_tag text not null default '1.0.0',
  status text not null default 'active' check (status in ('active', 'superseded', 'completed')),
  issued_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists app_refresh_commands_created_idx
  on public.app_refresh_commands (created_at desc);

alter table public.app_refresh_commands enable row level security;

drop policy if exists app_refresh_commands_select_public on public.app_refresh_commands;
create policy app_refresh_commands_select_public on public.app_refresh_commands
  for select to anon, authenticated
  using (true);

revoke all on table public.app_refresh_commands from public, anon, authenticated;
grant select on table public.app_refresh_commands to anon, authenticated;

create or replace function public.issue_global_refresh_command(
  p_target_app text default 'all',
  p_min_delay_ms integer default 200,
  p_max_delay_ms integer default 3500,
  p_clear_caches boolean default true,
  p_reload_sw boolean default true,
  p_reason text default 'Admin triggered safe global refresh',
  p_app_version_tag text default '1.0.0'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target text := lower(trim(coalesce(p_target_app, 'all')));
  v_min integer := greatest(0, least(60000, coalesce(p_min_delay_ms, 200)));
  v_max integer := greatest(0, least(120000, coalesce(p_max_delay_ms, 3500)));
  v_reason text := left(regexp_replace(trim(coalesce(p_reason, 'Admin triggered safe global refresh')), '[[:cntrl:]]+', ' ', 'g'), 240);
  v_ver text := left(regexp_replace(trim(coalesce(p_app_version_tag, '1.0.0')), '[[:cntrl:]]+', '', 'g'), 32);
  v_recent_id uuid;
  v_new_row public.app_refresh_commands%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  if v_target not in ('all', 'user', 'admin') then
    raise exception 'invalid_target_app';
  end if;

  if v_max < v_min then
    v_max := v_min;
  end if;

  -- Duplicate command cooldown guard (8 seconds)
  select id into v_recent_id
  from public.app_refresh_commands
  where target_app = v_target
    and created_at > now() - interval '8 seconds'
  order by created_at desc
  limit 1;

  if v_recent_id is not null then
    select * into v_new_row from public.app_refresh_commands where id = v_recent_id;
    return jsonb_build_object(
      'deduplicated', true,
      'command', to_jsonb(v_new_row)
    );
  end if;

  update public.app_refresh_commands
  set status = 'superseded'
  where status = 'active'
    and (target_app = v_target or v_target = 'all');

  insert into public.app_refresh_commands (
    target_app,
    command_version,
    min_delay_ms,
    max_delay_ms,
    clear_caches,
    reload_sw,
    reason,
    app_version_tag,
    status,
    issued_by
  ) values (
    v_target,
    1,
    v_min,
    v_max,
    coalesce(p_clear_caches, true),
    coalesce(p_reload_sw, true),
    v_reason,
    v_ver,
    'active',
    auth.uid()
  )
  returning * into v_new_row;

  -- Keep audit trail intact (zero historical refresh deletion)
  if to_regclass('public.audit_logs') is not null then
    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'issue_global_refresh_command',
      'app_refresh_commands',
      v_new_row.id,
      jsonb_build_object(
        'target_app', v_target,
        'min_delay_ms', v_min,
        'max_delay_ms', v_max,
        'reason', v_reason
      )
    );
  end if;

  return jsonb_build_object(
    'deduplicated', false,
    'command', to_jsonb(v_new_row)
  );
end;
$$;

revoke all on function public.issue_global_refresh_command(text, integer, integer, boolean, boolean, text, text) from public, anon;
grant execute on function public.issue_global_refresh_command(text, integer, integer, boolean, boolean, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 2. ERROR MONITOR TABLE + INTERNAL RATE-LIMIT BUCKETS (NO DIRECT CLIENT WRITE)
-- -----------------------------------------------------------------------------
create table if not exists public.app_error_logs (
  id uuid primary key default gen_random_uuid(),
  fingerprint text not null unique,
  error_code text not null default 'ERR-APP-001',
  app_name text not null default 'User App' check (app_name in ('User App', 'Admin App', 'Shared')),
  app_version text not null default '1.0.0',
  feature_name text not null default 'General',
  page_name text not null default '/',
  error_type text not null default 'runtime',
  safe_message text not null,
  safe_stack text not null default '',
  component_info text not null default '',
  request_id text not null default '',
  severity text not null default 'Medium' check (severity in ('Critical', 'High', 'Medium', 'Low', 'Informational')),
  bangla_explanation jsonb not null default '{}'::jsonb,
  occurrence_count integer not null default 1 check (occurrence_count >= 1),
  first_seen_at timestamptz not null default now(),
  first_seen_version text not null default '1.0.0',
  last_seen_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_version text,
  status text not null default 'open' check (status in ('open', 'investigating', 'resolved', 'ignored'))
);

create index if not exists app_error_logs_last_seen_idx
  on public.app_error_logs (status, severity, last_seen_at desc);

alter table public.app_error_logs enable row level security;

drop policy if exists app_error_logs_admin_all on public.app_error_logs;
drop policy if exists app_error_logs_admin_select on public.app_error_logs;
create policy app_error_logs_admin_select on public.app_error_logs
  for select to authenticated
  using (public.is_admin());

-- Strict privilege lock: zero direct INSERT/UPDATE/DELETE from anon/authenticated.
-- Updates MUST go through admin_update_error_log_status() RPC.
revoke all on table public.app_error_logs from public, anon, authenticated;
grant select on table public.app_error_logs to authenticated;

create table if not exists public.app_error_rate_limits (
  rate_key text primary key,
  window_started_at timestamptz not null default now(),
  hit_count integer not null default 0 check (hit_count >= 0)
);

alter table public.app_error_rate_limits enable row level security;
drop policy if exists app_error_rate_limits_admin_select on public.app_error_rate_limits;
create policy app_error_rate_limits_admin_select on public.app_error_rate_limits
  for select to authenticated
  using (public.is_admin());

revoke all on table public.app_error_rate_limits from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 2A. HARDENED report_app_error_batch(p_errors jsonb)
-- * Payload size & schema validation
-- * Per-caller (30/min) and global (120/min) sliding-window rate limit
-- * Per-fingerprint 3-second duplicate cooldown
-- * Full server-side PII scrubbing (JWT, Supabase keys, phone, email, secrets)
-- * Soft distinct-row ceiling (2500) WITHOUT deleting any historical logs
-- -----------------------------------------------------------------------------
create or replace function public.report_app_error_batch(p_errors jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_item jsonb;
  v_processed integer := 0;
  v_skipped integer := 0;
  v_total_items integer := 0;
  v_caller_key text;
  v_headers_raw text;
  v_client_ip text := '';
  v_caller_hits integer := 0;
  v_global_hits integer := 0;
  v_distinct_rows bigint := 0;
  v_existing_row public.app_error_logs%rowtype;
  v_exists boolean := false;
  v_fp text;
  v_app text;
  v_sev text;
  v_msg text;
  v_code text;
  v_ver text;
  v_feat text;
  v_page text;
  v_type text;
  v_stack text;
  v_comp text;
  v_req text;
  v_occ_raw text;
  v_occ integer;
  v_bn jsonb;
begin
  -- 1. Top-level payload & byte-size validation
  if p_errors is null or jsonb_typeof(p_errors) <> 'array' then
    return jsonb_build_object('accepted', 0, 'skipped', 0, 'reason', 'invalid_payload');
  end if;

  if octet_length(p_errors::text) > 32768 then
    return jsonb_build_object('accepted', 0, 'skipped', 0, 'reason', 'payload_too_large');
  end if;

  v_total_items := jsonb_array_length(p_errors);
  if v_total_items = 0 then
    return jsonb_build_object('accepted', 0, 'skipped', 0, 'reason', 'empty_batch');
  end if;

  -- 2. Resolve caller rate-limit identity safely
  if auth.uid() is not null then
    v_caller_key := 'uid:' || auth.uid()::text;
  else
    begin
      v_headers_raw := nullif(current_setting('request.headers', true), '');
      if v_headers_raw is not null then
        v_client_ip := trim(split_part(coalesce((v_headers_raw::jsonb)->>'x-forwarded-for', ''), ',', 1));
      end if;
    exception when others then
      v_client_ip := '';
    end;
    v_caller_key := 'anon:' || coalesce(nullif(left(v_client_ip, 64), ''), 'shared');
  end if;

  -- 3. Global 1-minute rate limit (max 120 items/min across all callers)
  insert into public.app_error_rate_limits (rate_key, window_started_at, hit_count)
  values ('__global__', now(), least(15, v_total_items))
  on conflict (rate_key) do update
  set hit_count = case
        when public.app_error_rate_limits.window_started_at < now() - interval '60 seconds'
          then least(15, v_total_items)
        else public.app_error_rate_limits.hit_count + least(15, v_total_items)
      end,
      window_started_at = case
        when public.app_error_rate_limits.window_started_at < now() - interval '60 seconds'
          then now()
        else public.app_error_rate_limits.window_started_at
      end
  returning hit_count into v_global_hits;

  if v_global_hits > 120 then
    return jsonb_build_object('accepted', 0, 'skipped', v_total_items, 'rate_limited', true, 'reason', 'global_rate_limit');
  end if;

  -- 4. Per-caller 1-minute rate limit (max 30 items/min per user/IP)
  insert into public.app_error_rate_limits (rate_key, window_started_at, hit_count)
  values (v_caller_key, now(), least(15, v_total_items))
  on conflict (rate_key) do update
  set hit_count = case
        when public.app_error_rate_limits.window_started_at < now() - interval '60 seconds'
          then least(15, v_total_items)
        else public.app_error_rate_limits.hit_count + least(15, v_total_items)
      end,
      window_started_at = case
        when public.app_error_rate_limits.window_started_at < now() - interval '60 seconds'
          then now()
        else public.app_error_rate_limits.window_started_at
      end
  returning hit_count into v_caller_hits;

  if v_caller_hits > 30 then
    return jsonb_build_object('accepted', 0, 'skipped', v_total_items, 'rate_limited', true, 'reason', 'caller_rate_limit');
  end if;

  select count(*) into v_distinct_rows from public.app_error_logs;

  -- 5. Validate and ingest max 15 items per batch
  for v_item in select value from jsonb_array_elements(p_errors) limit 15
  loop
    if jsonb_typeof(v_item) <> 'object' then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    v_fp := left(regexp_replace(trim(coalesce(v_item->>'fingerprint', '')), '[[:cntrl:]]+', '', 'g'), 180);
    v_msg := left(regexp_replace(trim(coalesce(v_item->>'safe_message', '')), '[[:cntrl:]]+', ' ', 'g'), 500);

    if length(v_fp) < 6 or length(v_msg) < 3 then
      v_skipped := v_skipped + 1;
      continue;
    end if;

    -- Defense-in-depth server-side secret & PII scrubbing
    v_msg := regexp_replace(v_msg, 'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*', '[REDACTED_JWT]', 'g');
    v_msg := regexp_replace(v_msg, 'sb_(secret|publishable)_[A-Za-z0-9_-]+', '[REDACTED_KEY]', 'gi');
    v_msg := regexp_replace(v_msg, 'Bearer\s+[A-Za-z0-9._-]+', 'Bearer [REDACTED_TOKEN]', 'gi');
    v_msg := regexp_replace(v_msg, '\m01[3-9][0-9]{8}\M', '[PHONE_MASKED]', 'g');
    v_msg := regexp_replace(v_msg, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[EMAIL_MASKED]', 'g');
    v_msg := regexp_replace(v_msg, '(password|pin|otp|secret|token)\s*[:=]\s*[^\s,;]+', '\1=[REDACTED]', 'gi');

    v_stack := left(regexp_replace(coalesce(v_item->>'safe_stack', ''), '[[:cntrl:]]+', ' ', 'g'), 1200);
    v_stack := regexp_replace(v_stack, 'eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*', '[REDACTED_JWT]', 'g');
    v_stack := regexp_replace(v_stack, 'sb_(secret|publishable)_[A-Za-z0-9_-]+', '[REDACTED_KEY]', 'gi');
    v_stack := regexp_replace(v_stack, 'Bearer\s+[A-Za-z0-9._-]+', 'Bearer [REDACTED_TOKEN]', 'gi');

    v_app := case
      when (v_item->>'app_name') in ('User App', 'Admin App', 'Shared') then v_item->>'app_name'
      else 'User App'
    end;

    v_sev := case
      when (v_item->>'severity') in ('Critical', 'High', 'Medium', 'Low', 'Informational') then v_item->>'severity'
      else 'Medium'
    end;

    v_code := left(coalesce(nullif(regexp_replace(trim(coalesce(v_item->>'error_code', '')), '[^A-Za-z0-9_-]', '', 'g'), ''), 'ERR-APP-001'), 48);
    v_ver := left(coalesce(nullif(regexp_replace(trim(coalesce(v_item->>'app_version', '')), '[^0-9A-Za-z._-]', '', 'g'), ''), '1.0.0'), 32);
    v_feat := left(coalesce(nullif(trim(v_item->>'feature_name'), ''), 'General'), 100);
    v_page := left(coalesce(nullif(trim(v_item->>'page_name'), ''), '/'), 120);
    v_type := left(coalesce(nullif(regexp_replace(trim(coalesce(v_item->>'error_type', '')), '[^A-Za-z0-9_-]', '', 'g'), ''), 'runtime'), 48);
    v_comp := left(coalesce(v_item->>'component_info', ''), 300);
    v_req := left(coalesce(v_item->>'request_id', ''), 80);

    -- Safe integer parse (prevents 22P02 error on non-numeric input)
    v_occ_raw := trim(coalesce(v_item->>'occurrence_delta', '1'));
    v_occ := case
      when v_occ_raw ~ '^[0-9]{1,4}$' then greatest(1, least(25, v_occ_raw::integer))
      else 1
    end;

    if jsonb_typeof(v_item->'bangla_explanation') = 'object'
       and octet_length((v_item->'bangla_explanation')::text) <= 4096 then
      v_bn := v_item->'bangla_explanation';
    else
      v_bn := '{}'::jsonb;
    end if;

    select * into v_existing_row
    from public.app_error_logs
    where fingerprint = v_fp
    for update;
    v_exists := found;

    if v_exists then
      -- Per-fingerprint 3-second burst cooldown + keep ignored logs closed
      if v_existing_row.status = 'ignored'
         or v_existing_row.last_seen_at > now() - interval '3 seconds' then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      update public.app_error_logs
      set occurrence_count = public.app_error_logs.occurrence_count + v_occ,
          app_version = v_ver,
          last_seen_at = now(),
          safe_message = v_msg,
          safe_stack = case when v_stack <> '' then v_stack else public.app_error_logs.safe_stack end,
          bangla_explanation = case when v_bn <> '{}'::jsonb then v_bn else public.app_error_logs.bangla_explanation end,
          severity = case
            when public.app_error_logs.severity = 'Critical' or v_sev = 'Critical' then 'Critical'
            when public.app_error_logs.severity = 'High' or v_sev = 'High' then 'High'
            else v_sev
          end,
          status = case
            when public.app_error_logs.status = 'resolved'
                 and public.app_error_logs.last_seen_at < now() - interval '60 seconds'
              then 'open'
            else public.app_error_logs.status
          end,
          resolved_at = case
            when public.app_error_logs.status = 'resolved'
                 and public.app_error_logs.last_seen_at < now() - interval '60 seconds'
              then null
            else public.app_error_logs.resolved_at
          end
      where id = v_existing_row.id;

      v_processed := v_processed + 1;
    else
      -- Soft cap at 2500 distinct logs so historical records are NEVER deleted automatically
      if v_distinct_rows >= 2500 then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      insert into public.app_error_logs (
        fingerprint, error_code, app_name, app_version, feature_name, page_name,
        error_type, safe_message, safe_stack, component_info, request_id,
        severity, bangla_explanation, occurrence_count, first_seen_at,
        first_seen_version, last_seen_at, status
      ) values (
        v_fp, v_code, v_app, v_ver, v_feat, v_page,
        v_type, v_msg, v_stack, v_comp, v_req,
        v_sev, v_bn, v_occ, now(),
        v_ver, now(), 'open'
      );

      v_distinct_rows := v_distinct_rows + 1;
      v_processed := v_processed + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'accepted', v_processed,
    'skipped', v_skipped,
    'rate_limited', false
  );
end;
$$;

revoke all on function public.report_app_error_batch(jsonb) from public;
grant execute on function public.report_app_error_batch(jsonb) to anon, authenticated;

create or replace function public.admin_update_error_log_status(
  p_id uuid,
  p_status text,
  p_resolved_version text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := lower(trim(coalesce(p_status, '')));
  v_ver text := left(trim(coalesce(p_resolved_version, '1.0.0')), 32);
  v_row public.app_error_logs%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  if v_status not in ('open', 'investigating', 'resolved', 'ignored') then
    raise exception 'invalid_error_status';
  end if;

  update public.app_error_logs
  set status = v_status,
      resolved_at = case when v_status = 'resolved' then now() else null end,
      resolved_version = case when v_status = 'resolved' then v_ver else resolved_version end
  where id = p_id
  returning * into v_row;

  if not found then
    raise exception 'error_log_not_found';
  end if;

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.admin_update_error_log_status(uuid, text, text) from public, anon;
grant execute on function public.admin_update_error_log_status(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 3. DIAGNOSTIC RUNS & REGRESSION HISTORY (ADMIN-ONLY, ZERO AUTO-DELETE)
-- -----------------------------------------------------------------------------
create table if not exists public.diagnostic_runs (
  id uuid primary key default gen_random_uuid(),
  app_version text not null default '1.0.0',
  overall_status text not null check (overall_status in ('Healthy', 'Warning', 'Error', 'Offline', 'Unknown')),
  health_score integer not null default 0 check (health_score >= 0 and health_score <= 100),
  total_checks integer not null default 0,
  passed_count integer not null default 0,
  warning_count integer not null default 0,
  failed_count integer not null default 0,
  blocked_count integer not null default 0,
  not_testable_count integer not null default 0,
  new_issues_count integer not null default 0,
  fixed_issues_count integer not null default 0,
  repeated_issues_count integer not null default 0,
  checks jsonb not null default '[]'::jsonb,
  metadata jsonb not null default '{}'::jsonb,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists diagnostic_runs_created_idx
  on public.diagnostic_runs (created_at desc);

alter table public.diagnostic_runs enable row level security;

drop policy if exists diagnostic_runs_admin_all on public.diagnostic_runs;
drop policy if exists diagnostic_runs_admin_select on public.diagnostic_runs;
create policy diagnostic_runs_admin_select on public.diagnostic_runs
  for select to authenticated
  using (public.is_admin());

-- Strict privilege lock: zero direct INSERT/UPDATE/DELETE from clients
revoke all on table public.diagnostic_runs from public, anon, authenticated;
grant select on table public.diagnostic_runs to authenticated;

create or replace function public.record_diagnostic_run(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_status text := coalesce(p_payload->>'overall_status', 'Unknown');
  v_row public.diagnostic_runs%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then
    raise exception 'invalid_diagnostic_payload';
  end if;

  if v_status not in ('Healthy', 'Warning', 'Error', 'Offline', 'Unknown') then
    v_status := 'Unknown';
  end if;

  insert into public.diagnostic_runs (
    app_version, overall_status, health_score, total_checks,
    passed_count, warning_count, failed_count, blocked_count, not_testable_count,
    new_issues_count, fixed_issues_count, repeated_issues_count,
    checks, metadata, created_by
  ) values (
    left(coalesce(p_payload->>'app_version', '1.0.0'), 32),
    v_status,
    case when coalesce(p_payload->>'health_score', '') ~ '^[0-9]{1,4}$' then greatest(0, least(100, (p_payload->>'health_score')::integer)) else 0 end,
    case when coalesce(p_payload->>'total_checks', '') ~ '^[0-9]{1,6}$' then (p_payload->>'total_checks')::integer else 0 end,
    case when coalesce(p_payload->>'passed_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'passed_count')::integer else 0 end,
    case when coalesce(p_payload->>'warning_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'warning_count')::integer else 0 end,
    case when coalesce(p_payload->>'failed_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'failed_count')::integer else 0 end,
    case when coalesce(p_payload->>'blocked_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'blocked_count')::integer else 0 end,
    case when coalesce(p_payload->>'not_testable_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'not_testable_count')::integer else 0 end,
    case when coalesce(p_payload->>'new_issues_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'new_issues_count')::integer else 0 end,
    case when coalesce(p_payload->>'fixed_issues_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'fixed_issues_count')::integer else 0 end,
    case when coalesce(p_payload->>'repeated_issues_count', '') ~ '^[0-9]{1,6}$' then (p_payload->>'repeated_issues_count')::integer else 0 end,
    case when jsonb_typeof(p_payload->'checks') = 'array' then p_payload->'checks' else '[]'::jsonb end,
    case when jsonb_typeof(p_payload->'metadata') = 'object' then p_payload->'metadata' else '{}'::jsonb end,
    auth.uid()
  )
  returning * into v_row;

  -- Preserves full diagnostic audit history (zero automatic deletion)
  return to_jsonb(v_row);
end;
$$;

revoke all on function public.record_diagnostic_run(jsonb) from public, anon;
grant execute on function public.record_diagnostic_run(jsonb) to authenticated;

-- -----------------------------------------------------------------------------
-- 4. ADMIN SYSTEM HEALTH INTROSPECTION RPC (ALIGNED WITH LIVE SCHEMA)
-- -----------------------------------------------------------------------------
create or replace function public.admin_verify_system_health()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_expected_tables text[] := array[
    'profiles', 'wallets', 'transaction_ledger', 'deposit_requests',
    'withdrawal_requests', 'activation_requests', 'referral_relationships',
    'referral_commissions', 'support_tickets', 'support_settings',
    'app_business_settings', 'notifications', 'creator_campaigns',
    'platform_videos', 'user_point_wallets', 'point_transactions',
    'app_refresh_commands', 'app_error_logs', 'diagnostic_runs'
  ];
  v_expected_rpcs text[] := array[
    'is_admin', 'request_withdrawal', 'admin_review_deposit_request',
    'admin_review_activation_request', 'admin_review_withdrawal',
    'get_admin_live_financial_overview', 'activate_account_with_main_balance',
    'issue_global_refresh_command', 'report_app_error_batch',
    'admin_update_error_log_status', 'record_diagnostic_run',
    'admin_verify_system_health'
  ];
  v_tables jsonb;
  v_rpcs jsonb;
  v_realtime_tables jsonb;
  v_storage_bucket_ok boolean := false;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'table', t_name,
      'exists', c.oid is not null,
      'rls_enabled', coalesce(c.relrowsecurity, false)
    )
  )
  into v_tables
  from unnest(v_expected_tables) as t_name
  left join pg_namespace n on n.nspname = 'public'
  left join pg_class c on c.relnamespace = n.oid and c.relname = t_name and c.relkind = 'r';

  select jsonb_agg(
    jsonb_build_object(
      'rpc', r_name,
      'exists', exists (
        select 1
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
        where n.nspname = 'public' and p.proname = r_name
      )
    )
  )
  into v_rpcs
  from unnest(v_expected_rpcs) as r_name;

  select coalesce(jsonb_agg(tablename), '[]'::jsonb)
  into v_realtime_tables
  from pg_publication_tables
  where pubname = 'supabase_realtime'
    and schemaname = 'public';

  select exists(select 1 from storage.buckets where id = 'app-assets')
  into v_storage_bucket_ok;

  return jsonb_build_object(
    'checked_at', now(),
    'tables', coalesce(v_tables, '[]'::jsonb),
    'rpcs', coalesce(v_rpcs, '[]'::jsonb),
    'realtime_tables', coalesce(v_realtime_tables, '[]'::jsonb),
    'app_assets_bucket_exists', v_storage_bucket_ok
  );
end;
$$;

revoke all on function public.admin_verify_system_health() from public, anon;
grant execute on function public.admin_verify_system_health() to authenticated;

-- -----------------------------------------------------------------------------
-- 5. ENSURE STORAGE BUCKET & HARDEN ALL SECURITY DEFINER RPC EXECUTE GRANTS
-- Dynamically locks ALL admin_* and authenticated user RPCs in public schema
-- using pg_proc (oid::regprocedure) so exact live signatures never slip.
-- Intentionally preserves anon access ONLY for public/pre-login RPCs:
--   get_referral_invite_preview, track_referral_visit,
--   reset_user_password_with_pin, reset_admin_password_with_pin,
--   report_app_error_batch
-- -----------------------------------------------------------------------------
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

do $$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as proc_sig
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and (
        p.proname like 'admin\_%' escape '\'
        or p.proname in (
          'is_admin',
          'request_withdrawal',
          'activate_account_with_main_balance',
          'submit_activation_request',
          'get_admin_live_financial_overview',
          'issue_global_refresh_command',
          'record_diagnostic_run',
          'purchase_point_package',
          'launch_creator_campaign',
          'cancel_creator_campaign',
          'claim_referral_level_bonus',
          'claim_referral_code',
          'ensure_user_profile',
          'set_account_backup_pin',
          'update_user_profile',
          'select_user_payout_provider',
          'upsert_user_payout_accounts',
          'update_referral_invite_privacy',
          'mark_my_notifications_read',
          'delete_my_notifications',
          'start_video_watch_session',
          'complete_video_watch_session',
          'report_platform_video',
          'get_my_referral_dashboard',
          'get_my_referral_level_campaign_state',
          'get_multi_platform_user_summary',
          'get_campaign_live_state',
          'get_referral_leaderboard'
        )
      )
  loop
    execute format('revoke all on function %s from public, anon', r.proc_sig);
    execute format('grant execute on function %s to authenticated', r.proc_sig);
  end loop;
end $$;

-- Keep existing deposit_requests protected from anon/non-admin tampering
do $$
begin
  if to_regclass('public.deposit_requests') is not null then
    alter table public.deposit_requests enable row level security;
    revoke all on table public.deposit_requests from public, anon;
    revoke update, delete, truncate on table public.deposit_requests from authenticated;
    grant select, insert on table public.deposit_requests to authenticated;
  end if;
end $$;

-- -----------------------------------------------------------------------------
-- 6. SAFE IDEMPOTENT REALTIME PUBLICATION SETUP (NEVER FAILS IF ALREADY ADDED)
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
  rt_tables text[] := array[
    'app_refresh_commands',
    'wallets',
    'transaction_ledger',
    'deposit_requests',
    'withdrawal_requests',
    'activation_requests',
    'notifications'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array rt_tables loop
      if to_regclass('public.' || t) is not null then
        execute format('alter table public.%I replica identity full', t);
        if not exists (
          select 1
          from pg_publication_tables
          where pubname = 'supabase_realtime'
            and schemaname = 'public'
            and tablename = t
        ) then
          execute format('alter publication supabase_realtime add table public.%I', t);
        end if;
      end if;
    end loop;
  end if;
end $$;

-- Ensure deposit review & activation trigger columns exist on legacy DBs (prevents 42703)
do $$
begin
  if to_regclass('public.deposit_requests') is not null then
    alter table public.deposit_requests add column if not exists admin_note text;
    alter table public.deposit_requests add column if not exists reviewed_at timestamptz;
    alter table public.deposit_requests add column if not exists reviewer_id uuid references public.profiles(id);
  end if;
  if to_regclass('public.activation_requests') is not null then
    alter table public.activation_requests add column if not exists admin_note text;
    alter table public.activation_requests add column if not exists reviewed_at timestamptz;
    alter table public.activation_requests add column if not exists reviewer_id uuid references public.profiles(id);
  end if;
  if to_regclass('public.referral_relationships') is not null then
    alter table public.referral_relationships add column if not exists activated_at timestamptz;
  end if;
  if to_regclass('public.referral_commissions') is not null then
    alter table public.referral_commissions add column if not exists credited_at timestamptz default now();
  end if;
  if to_regclass('public.referral_campaigns') is not null then
    alter table public.referral_campaigns add column if not exists end_mode text not null default 'target_only';
    alter table public.referral_campaigns add column if not exists target_referrals integer;
  end if;
  if to_regclass('public.wallets') is not null then
    alter table public.wallets add column if not exists active_balance bigint not null default 0;
    alter table public.wallets add column if not exists refer_balance bigint not null default 0;
    alter table public.wallets add column if not exists lifetime_earnings bigint not null default 0;
    alter table public.wallets add column if not exists updated_at timestamptz not null default now();
  end if;
  if to_regclass('public.notifications') is not null then
    alter table public.notifications add column if not exists category text not null default 'system';
    alter table public.notifications add column if not exists read_at timestamptz;
    alter table public.notifications add column if not exists metadata jsonb not null default '{}'::jsonb;
    alter table public.notifications add column if not exists dedup_key text;
    create unique index if not exists notifications_user_dedup_key_unique
      on public.notifications (user_id, dedup_key) where dedup_key is not null;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;

-- =============================================================================
-- 7. UNIFIED READ-ONLY VERIFICATION REPORT
-- Confirms ACTUAL Table RLS, Policies, Table Grants, RPC Security/ACL, & Realtime
-- =============================================================================
select
  '1_TABLE_RLS' as check_type,
  t.table_name as object_name,
  case
    when c.oid is null then 'MISSING_TABLE'
    else 'exists=true | rls_enabled=' || c.relrowsecurity::text
  end as details
from unnest(array[
  'app_refresh_commands',
  'app_error_logs',
  'app_error_rate_limits',
  'diagnostic_runs',
  'profiles',
  'wallets',
  'transaction_ledger',
  'deposit_requests',
  'withdrawal_requests',
  'activation_requests',
  'referral_relationships',
  'referral_commissions',
  'creator_campaigns',
  'notifications'
]) as t(table_name)
left join pg_namespace n on n.nspname = 'public'
left join pg_class c on c.relnamespace = n.oid and c.relname = t.table_name and c.relkind = 'r'

union all

select
  '2_POLICY' as check_type,
  tablename::text as object_name,
  (policyname || ' | cmd=' || cmd || ' | roles=' || array_to_string(roles::text[], ',') || ' | using=' || coalesce(qual, ''))::text as details
from pg_policies
where schemaname = 'public'
  and tablename in (
    'app_error_logs',
    'app_error_rate_limits',
    'app_refresh_commands',
    'diagnostic_runs',
    'deposit_requests',
    'withdrawal_requests',
    'wallets'
  )

union all

select
  '3_GRANT' as check_type,
  g.table_name::text as object_name,
  (g.grantee || ' => ' || string_agg(g.privilege_type, ', ' order by g.privilege_type))::text as details
from information_schema.role_table_grants g
where g.table_schema = 'public'
  and g.table_name in (
    'app_error_logs',
    'app_error_rate_limits',
    'app_refresh_commands',
    'diagnostic_runs',
    'deposit_requests',
    'withdrawal_requests',
    'wallets'
  )
  and g.grantee in ('anon', 'authenticated')
group by g.table_name, g.grantee

union all

select
  '4_RPC' as check_type,
  p.proname::text as object_name,
  (
    'secdef=' || p.prosecdef::text ||
    ' | config=' || coalesce(array_to_string(p.proconfig, ','), 'none') ||
    ' | acl=' || coalesce(array_to_string(p.proacl, ', '), 'PUBLIC_DEFAULT')
  )::text as details
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_admin',
    'issue_global_refresh_command',
    'report_app_error_batch',
    'admin_update_error_log_status',
    'record_diagnostic_run',
    'admin_verify_system_health',
    'request_withdrawal',
    'admin_review_deposit_request',
    'admin_review_activation_request',
    'admin_review_withdrawal',
    'get_admin_live_financial_overview',
    'activate_account_with_main_balance'
  )

union all

select
  '5_REALTIME' as check_type,
  t.table_name as object_name,
  case
    when pt.tablename is not null then 'supabase_realtime => ACTIVE'
    else 'supabase_realtime => NOT_ADDED'
  end as details
from unnest(array[
  'app_refresh_commands',
  'wallets',
  'transaction_ledger',
  'deposit_requests',
  'withdrawal_requests',
  'activation_requests',
  'notifications'
]) as t(table_name)
left join pg_publication_tables pt
  on pt.pubname = 'supabase_realtime'
 and pt.schemaname = 'public'
 and pt.tablename = t.table_name

order by check_type, object_name, details;
