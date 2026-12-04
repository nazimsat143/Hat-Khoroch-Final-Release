-- Security hardening follow-up for existing installations.
-- Apply after the base schema and the 20261023_* workflow migrations.
-- This migration is intentionally idempotent; back up production data first.

-- Withdrawals must be created only through request_withdrawal(), which reserves
-- wallet funds and writes the ledger atomically. Remove the legacy direct-insert policy.
drop policy if exists withdrawals_insert_own on public.withdrawal_requests;
drop policy if exists "withdrawals_insert_own" on public.withdrawal_requests;
drop policy if exists withdrawal_insert_own on public.withdrawal_requests;

-- These tables are mutated only by audited server-side SECURITY DEFINER RPCs.
-- RLS policies alone are not a substitute for SQL table privileges.
revoke insert, update, delete, truncate, references, trigger
  on table public.wallets, public.transaction_ledger, public.withdrawal_requests,
  public.referral_commissions, public.referral_relationships, public.audit_logs
  from anon, authenticated;

-- A task submission must pass cooldown, activation and ban checks in submit_task().
revoke insert, update, delete, truncate, references, trigger
  on table public.task_submissions from anon, authenticated;

-- Users may create activation requests, but only the admin RPC may review them.
revoke update, delete, truncate, references, trigger
  on table public.activation_requests from anon, authenticated;

-- Revoke default PUBLIC execution on privileged RPCs explicitly, then grant only
-- authenticated callers. Each admin RPC independently verifies public.is_admin().
revoke all on function public.request_withdrawal(bigint) from public, anon;
grant execute on function public.request_withdrawal(bigint) to authenticated;

revoke all on function public.admin_review_withdrawal(uuid,text,text) from public, anon;
grant execute on function public.admin_review_withdrawal(uuid,text,text) to authenticated;

revoke all on function public.admin_review_activation_request(uuid,boolean,text) from public, anon;
grant execute on function public.admin_review_activation_request(uuid,boolean,text) to authenticated;

revoke all on function public.submit_task(uuid) from public, anon;
grant execute on function public.submit_task(uuid) to authenticated;

revoke all on function public.admin_review_task_submission(uuid,boolean,text) from public, anon;
grant execute on function public.admin_review_task_submission(uuid,boolean,text) to authenticated;

revoke all on function public.admin_set_user_banned(uuid,boolean,text) from public, anon;
grant execute on function public.admin_set_user_banned(uuid,boolean,text) to authenticated;

-- is_admin() reveals only the caller's role status; keep it authenticated-only.
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- The auth trigger is not intended to be called as an RPC.
revoke all on function public.handle_new_user() from public, anon, authenticated;

-- Ensure the client can still read its own wallet/ledger/withdrawal rows through RLS.
grant select on table public.wallets, public.transaction_ledger, public.withdrawal_requests,
  public.referral_commissions, public.referral_relationships, public.audit_logs,
  public.task_submissions, public.activation_requests to authenticated;
