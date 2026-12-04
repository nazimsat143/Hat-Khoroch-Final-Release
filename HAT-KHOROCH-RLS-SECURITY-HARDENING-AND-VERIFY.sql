-- =============================================================================
-- HAT KHOROCH — RLS SECURITY HARDENING & LIVE VERIFICATION (COMPANION SCRIPT)
-- Consistent with HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql
--
-- NOTE: If you already ran the unified HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql,
-- this verification/hardening logic is ALREADY included inside it.
-- Safe to run anytime — zero data deletion, zero direct client writes allowed.
-- =============================================================================

begin;

-- 1. Enforce strict read-only / RPC-only access on monitoring & diagnostics
do $$
begin
  if to_regclass('public.app_error_logs') is not null then
    alter table public.app_error_logs enable row level security;
    drop policy if exists app_error_logs_admin_all on public.app_error_logs;
    drop policy if exists app_error_logs_admin_select on public.app_error_logs;
    create policy app_error_logs_admin_select on public.app_error_logs
      for select to authenticated
      using (public.is_admin());
    revoke all on table public.app_error_logs from public, anon, authenticated;
    grant select on table public.app_error_logs to authenticated;
  end if;

  if to_regclass('public.diagnostic_runs') is not null then
    alter table public.diagnostic_runs enable row level security;
    drop policy if exists diagnostic_runs_admin_all on public.diagnostic_runs;
    drop policy if exists diagnostic_runs_admin_select on public.diagnostic_runs;
    create policy diagnostic_runs_admin_select on public.diagnostic_runs
      for select to authenticated
      using (public.is_admin());
    revoke all on table public.diagnostic_runs from public, anon, authenticated;
    grant select on table public.diagnostic_runs to authenticated;
  end if;

  if to_regclass('public.app_refresh_commands') is not null then
    alter table public.app_refresh_commands enable row level security;
    revoke all on table public.app_refresh_commands from public, anon, authenticated;
    grant select on table public.app_refresh_commands to anon, authenticated;
  end if;

  if to_regclass('public.app_error_rate_limits') is not null then
    alter table public.app_error_rate_limits enable row level security;
    revoke all on table public.app_error_rate_limits from public, anon, authenticated;
  end if;

  if to_regclass('public.deposit_requests') is not null then
    alter table public.deposit_requests enable row level security;
    revoke all on table public.deposit_requests from public, anon;
    revoke update, delete, truncate on table public.deposit_requests from authenticated;
    grant select, insert on table public.deposit_requests to authenticated;
  end if;
end $$;

-- 2. Ensure Realtime publication safely (checks pg_publication_tables first)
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

notify pgrst, 'reload schema';

commit;

-- 3. Unified Read-Only Verification Output
select
  '1_TABLE_RLS' as check_type,
  t.table_name as object_name,
  case when c.oid is null then 'MISSING_TABLE' else 'exists=true | rls_enabled=' || c.relrowsecurity::text end as details
from unnest(array[
  'app_refresh_commands', 'app_error_logs', 'app_error_rate_limits', 'diagnostic_runs',
  'profiles', 'wallets', 'transaction_ledger', 'deposit_requests', 'withdrawal_requests'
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
  and tablename in ('app_error_logs', 'app_error_rate_limits', 'app_refresh_commands', 'diagnostic_runs', 'deposit_requests')

union all

select
  '3_GRANT' as check_type,
  table_name::text as object_name,
  (grantee || ' => ' || string_agg(privilege_type, ', ' order by privilege_type))::text as details
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('app_error_logs', 'app_error_rate_limits', 'app_refresh_commands', 'diagnostic_runs', 'deposit_requests')
  and grantee in ('anon', 'authenticated')
group by table_name, grantee

union all

select
  '4_RPC' as check_type,
  p.proname::text as object_name,
  ('secdef=' || p.prosecdef::text || ' | config=' || coalesce(array_to_string(p.proconfig, ','), 'none') || ' | acl=' || coalesce(array_to_string(p.proacl, ', '), 'PUBLIC_DEFAULT'))::text as details
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'is_admin', 'issue_global_refresh_command', 'report_app_error_batch',
    'admin_update_error_log_status', 'record_diagnostic_run', 'admin_verify_system_health',
    'request_withdrawal', 'admin_review_deposit_request', 'admin_review_withdrawal',
    'admin_review_activation_request', 'get_admin_live_financial_overview'
  )

union all

select
  '5_REALTIME' as check_type,
  t.table_name as object_name,
  case when pt.tablename is not null then 'supabase_realtime => ACTIVE' else 'supabase_realtime => NOT_ADDED' end as details
from unnest(array['app_refresh_commands', 'wallets', 'transaction_ledger', 'deposit_requests', 'withdrawal_requests']) as t(table_name)
left join pg_publication_tables pt
  on pt.pubname = 'supabase_realtime' and pt.schemaname = 'public' and pt.tablename = t.table_name

order by check_type, object_name, details;
