-- READ-ONLY diagnostics for an existing Supabase project.
-- Run ONE query section at a time in the SQL Editor.
-- These queries inspect metadata only; they do not modify tables or data.

-- QUERY 1: list public tables and whether Row Level Security is enabled.
SELECT
  n.nspname AS schema_name,
  c.relname AS table_name,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_forced
FROM pg_catalog.pg_class AS c
JOIN pg_catalog.pg_namespace AS n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind IN ('r', 'p')
ORDER BY c.relname;

-- QUERY 2: list columns for all public tables.
SELECT
  c.table_name,
  c.ordinal_position,
  c.column_name,
  c.data_type,
  c.is_nullable,
  c.column_default
FROM information_schema.columns AS c
WHERE c.table_schema = 'public'
ORDER BY c.table_name, c.ordinal_position;

-- QUERY 3: list RLS policies on public tables.
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual,
  with_check
FROM pg_catalog.pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- QUERY 4: list foreign-key constraints on public tables.
SELECT
  tc.table_name,
  kcu.column_name,
  ccu.table_name AS referenced_table,
  ccu.column_name AS referenced_column,
  tc.constraint_name
FROM information_schema.table_constraints AS tc
JOIN information_schema.key_column_usage AS kcu
  ON tc.constraint_name = kcu.constraint_name
 AND tc.constraint_schema = kcu.constraint_schema
JOIN information_schema.constraint_column_usage AS ccu
  ON ccu.constraint_name = tc.constraint_name
 AND ccu.constraint_schema = tc.constraint_schema
WHERE tc.constraint_type = 'FOREIGN KEY'
  AND tc.table_schema = 'public'
ORDER BY tc.table_name, tc.constraint_name;

-- QUERY 5: expected application tables that are missing from public schema.
WITH expected(table_name) AS (
  VALUES ('profiles'),('wallets'),('tasks'),('task_submissions'),
         ('referral_relationships'),('referral_commissions'),('transaction_ledger'),
         ('payment_accounts'),('withdrawal_requests'),('support_tickets'),
         ('notifications'),('audit_logs'),('activation_requests'),
         ('support_settings'),('app_business_settings')
)
SELECT e.table_name AS missing_table
FROM expected e
LEFT JOIN information_schema.tables t
  ON t.table_schema='public' AND t.table_name=e.table_name
WHERE t.table_name IS NULL
ORDER BY e.table_name;

-- QUERY 6: expected server-side RPC functions that are missing.
WITH expected(function_name) AS (
  VALUES ('handle_new_user'),('is_admin'),('submit_task'),
         ('admin_review_task_submission'),('request_withdrawal'),
         ('admin_review_withdrawal'),('submit_activation_request'),
         ('admin_review_activation_request'),('admin_set_user_banned')
)
SELECT e.function_name AS missing_function
FROM expected e
WHERE NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid=p.pronamespace
  WHERE n.nspname='public' AND p.proname=e.function_name
)
ORDER BY e.function_name;

-- QUERY 7: confirm the configured admin profile exists (read-only).
SELECT p.id, p.phone, p.role, p.is_activated, p.is_banned, u.email
FROM public.profiles p
JOIN auth.users u ON u.id=p.id
WHERE lower(u.email)=lower('nazimsat786@gmail.com');
