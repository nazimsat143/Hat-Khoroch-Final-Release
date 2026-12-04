-- Baseline Supabase schema for Earn App.
-- Run in Supabase SQL Editor. Review security/financial workflows before production.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  phone text unique,
  role text not null default 'user' check (role in ('user','admin')),
  referral_code text unique default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10)),
  is_activated boolean not null default false,
  is_banned boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.wallets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  available_balance bigint not null default 0 check (available_balance >= 0),
  pending_balance bigint not null default 0 check (pending_balance >= 0),
  lifetime_earnings bigint not null default 0 check (lifetime_earnings >= 0),
  active_balance bigint not null default 0 check (active_balance >= 0),
  refer_balance bigint not null default 0 check (refer_balance >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.wallets add column if not exists active_balance bigint not null default 0;
alter table public.wallets add column if not exists refer_balance bigint not null default 0;

create table if not exists public.tasks (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text not null default '',
  reward_amount bigint not null check (reward_amount >= 0),
  cooldown_hours integer not null default 3 check (cooldown_hours > 0),
  category text not null default 'General',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.task_submissions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  task_id uuid not null references public.tasks(id) on delete restrict,
  status text not null default 'submitted' check (status in ('submitted','under_review','approved','rejected','completed')),
  submitted_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id),
  review_note text
);
create index if not exists task_submissions_user_task_time_idx on public.task_submissions(user_id,task_id,submitted_at desc);

create table if not exists public.referral_relationships (
  id uuid primary key default gen_random_uuid(),
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  referred_id uuid not null unique references public.profiles(id) on delete cascade,
  status text not null default 'registered' check (status in ('registered','qualified','rejected')),
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  check (referrer_id <> referred_id)
);
alter table public.referral_relationships add column if not exists activated_at timestamptz;
create index if not exists referral_relationships_referrer_idx on public.referral_relationships(referrer_id);

create table if not exists public.referral_commissions (
  id uuid primary key default gen_random_uuid(),
  referral_relationship_id uuid not null references public.referral_relationships(id) on delete restrict,
  referrer_id uuid not null references public.profiles(id) on delete restrict,
  referred_id uuid not null references public.profiles(id) on delete restrict,
  amount bigint not null check (amount >= 0),
  status text not null default 'pending' check (status in ('pending','approved','rejected','credited')),
  created_at timestamptz not null default now(),
  credited_at timestamptz,
  unique (referral_relationship_id)
);

create table if not exists public.transaction_ledger (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount bigint not null,
  balance_type text not null check (balance_type in ('available','pending')),
  transaction_type text not null check (transaction_type in ('task_reward','referral_commission','withdrawal','withdrawal_reversal','admin_adjustment')),
  description text not null default '',
  reference_id uuid,
  idempotency_key text unique,
  created_at timestamptz not null default now()
);
create index if not exists transaction_ledger_user_created_idx on public.transaction_ledger(user_id,created_at desc);

create table if not exists public.payment_accounts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('bKash','Nagad','Rocket')),
  account_number text not null,
  is_locked boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists public.withdrawal_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount bigint not null check (amount > 0),
  provider text not null check (provider in ('bKash','Nagad','Rocket')),
  account_number text not null,
  status text not null default 'requested' check (status in ('requested','under_review','approved','processing','paid','rejected','cancelled')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id)
);
create index if not exists withdrawal_requests_user_created_idx on public.withdrawal_requests(user_id,created_at desc);

create table if not exists public.support_tickets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  subject text not null,
  message text not null,
  status text not null default 'open' check (status in ('open','in_progress','resolved','closed')),
  admin_reply text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.activation_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  fee_amount bigint not null default 10000 check (fee_amount = 10000),
  provider text not null check (provider in ('bKash','Nagad','Rocket')),
  sender_number text not null check (sender_number ~ '^01[3-9][0-9]{8}$'),
  trx_id text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id)
);
create unique index if not exists activation_requests_trx_id_unique on public.activation_requests (lower(trx_id));
create index if not exists activation_requests_user_created_idx on public.activation_requests(user_id, created_at desc);

create table if not exists public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_paisa bigint not null check (amount_paisa > 0),
  provider text not null check (provider in ('bKash','Nagad','Rocket')),
  sender_number text not null check (sender_number ~ '^01[3-9][0-9]{8}$'),
  trx_id text not null,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  admin_note text,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id)
);
alter table public.deposit_requests add column if not exists admin_note text;
alter table public.deposit_requests add column if not exists reviewed_at timestamptz;
alter table public.deposit_requests add column if not exists reviewer_id uuid references public.profiles(id);
create unique index if not exists deposit_requests_trx_id_unique on public.deposit_requests (lower(trx_id));
create index if not exists deposit_requests_user_created_idx on public.deposit_requests(user_id, created_at desc);
create index if not exists deposit_requests_status_idx on public.deposit_requests(status);

create table if not exists public.support_settings (
  id text primary key check (id = 'primary'),
  telegram_url text,
  whatsapp_url text,
  apk_download_url text,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  constraint support_telegram_https check (telegram_url is null or telegram_url ~ '^https://'),
  constraint support_whatsapp_https check (whatsapp_url is null or whatsapp_url ~ '^https://'),
  constraint support_apk_https check (apk_download_url is null or apk_download_url ~ '^https://')
);
insert into public.support_settings(id) values ('primary') on conflict (id) do nothing;
alter table public.support_settings add column if not exists referral_share_note text default '';

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  category text not null default 'system',
  is_read boolean not null default false,
  read_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  dedup_key text,
  created_at timestamptz not null default now()
);
create unique index if not exists notifications_user_dedup_key_unique
  on public.notifications (user_id, dedup_key)
  where dedup_key is not null;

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

create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id),
  action text not null,
  target_type text not null,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Profile creation trigger. The referral relationship must be attributed/validated by a trusted
-- server-side signup flow before production; never trust a client to create arbitrary commissions.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  referrer uuid;
  ref_code text;
begin
  ref_code := nullif(upper(trim(coalesce(new.raw_user_meta_data->>'referral_code',''))),'');
  insert into public.profiles(id,full_name,phone)
  values(new.id, coalesce(new.raw_user_meta_data->>'full_name',''), new.phone)
  on conflict (id) do nothing;
  insert into public.wallets(user_id) values(new.id) on conflict (user_id) do nothing;
  if ref_code is not null then
    select id into referrer from public.profiles where referral_code = ref_code and id <> new.id limit 1;
    if referrer is not null then
      insert into public.referral_relationships(referrer_id,referred_id,status)
      values(referrer,new.id,'registered') on conflict (referred_id) do nothing;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.wallets enable row level security;
alter table public.tasks enable row level security;
alter table public.task_submissions enable row level security;
alter table public.referral_relationships enable row level security;
alter table public.referral_commissions enable row level security;
alter table public.transaction_ledger enable row level security;
alter table public.payment_accounts enable row level security;
alter table public.withdrawal_requests enable row level security;
alter table public.support_tickets enable row level security;
alter table public.notifications enable row level security;
alter table public.audit_logs enable row level security;
alter table public.activation_requests enable row level security;
alter table public.support_settings enable row level security;

-- User-owned records only. Admin operations should use carefully scoped server-side functions.
create policy "profiles_select_own" on public.profiles for select to authenticated using (id = auth.uid());
create policy "profiles_update_own_name" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid() and role = 'user');
create policy "wallets_select_own" on public.wallets for select to authenticated using (user_id = auth.uid());
create policy "tasks_read_active" on public.tasks for select to authenticated using (is_active = true);
create policy "submissions_select_own" on public.task_submissions for select to authenticated using (user_id = auth.uid());
-- Task submission inserts are restricted to submit_task() by the workflow migration below.
drop policy if exists "referrals_select_related" on public.referral_relationships;
create policy "referrals_select_related" on public.referral_relationships for select to authenticated using (referrer_id = auth.uid() or referred_id = auth.uid());
drop policy if exists "commissions_select_referrer" on public.referral_commissions;
create policy "commissions_select_referrer" on public.referral_commissions for select to authenticated using (referrer_id = auth.uid());
create policy "ledger_select_own" on public.transaction_ledger for select to authenticated using (user_id = auth.uid());
create policy "payment_accounts_select_own" on public.payment_accounts for select to authenticated using (user_id = auth.uid());
create policy "payment_accounts_insert_own" on public.payment_accounts for insert to authenticated with check (user_id = auth.uid() and is_locked = true);
create policy "withdrawals_select_own" on public.withdrawal_requests for select to authenticated using (user_id = auth.uid());
-- Withdrawal creation is restricted to request_withdrawal() below; no direct INSERT policy.
create policy "support_select_own" on public.support_tickets for select to authenticated using (user_id = auth.uid());
create policy "support_insert_own" on public.support_tickets for insert to authenticated with check (user_id = auth.uid());
create policy "notifications_select_own" on public.notifications for select to authenticated using (user_id = auth.uid());
create policy "notifications_update_own" on public.notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "notifications_delete_own" on public.notifications for delete to authenticated using (user_id = auth.uid());
-- Financial tables are client read-only. Mutations use the audited SECURITY DEFINER RPCs below.


drop policy if exists activation_select_own on public.activation_requests;
create policy activation_select_own on public.activation_requests for select to authenticated using (user_id = auth.uid());
drop policy if exists activation_insert_own on public.activation_requests;
create policy activation_insert_own on public.activation_requests for insert to authenticated with check (user_id = auth.uid() and status = 'pending' and fee_amount = 10000);
drop policy if exists support_settings_read on public.support_settings;
create policy support_settings_read on public.support_settings for select to anon, authenticated using (true);

-- Admin access baseline (review before production). Assign role='admin' manually to trusted profiles.
alter table public.profiles add column if not exists is_banned boolean not null default false;
alter table public.profiles add column if not exists is_activated boolean not null default false;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin' and coalesce(is_banned, false) = false) $$;
revoke all on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- Remove the older broad admin-all policies. Financial tables are read-only in the client;
-- all balance/status transitions must pass through audited SECURITY DEFINER RPCs.
do $$ declare t text; begin
  foreach t in array array['profiles','wallets','tasks','task_submissions','referral_relationships','referral_commissions','transaction_ledger','payment_accounts','withdrawal_requests','support_tickets','notifications','audit_logs','activation_requests','support_settings'] loop
    execute format('drop policy if exists admin_all_%I on public.%I', t, t);
  end loop;
end $$;

do $$ declare t text; begin
  foreach t in array array['profiles','wallets','task_submissions','referral_relationships','referral_commissions','transaction_ledger','payment_accounts','withdrawal_requests','support_tickets','audit_logs','activation_requests'] loop
    execute format('drop policy if exists admin_select_%I on public.%I', t, t);
    execute format('create policy admin_select_%I on public.%I for select to authenticated using (public.is_admin())', t, t);
  end loop;
end $$;
create policy admin_manage_tasks on public.tasks for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_manage_notifications on public.notifications for all to authenticated using (public.is_admin()) with check (public.is_admin());
create policy admin_manage_support_settings on public.support_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Users can change their display name only; never allow client-side role/activation/ban changes.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;


-- Trusted manual-review function: never trust client-submitted approval flags without an admin role.
create or replace function public.admin_review_activation_request(p_request_id uuid, p_approve boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare req public.activation_requests%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  select * into req from public.activation_requests where id = p_request_id for update;
  if not found then raise exception 'activation_request_not_found'; end if;
  if req.status <> 'pending' then raise exception 'activation_request_already_reviewed'; end if;
  -- Never activate a banned account, even when an admin reviews a payment request.
  if p_approve and exists (select 1 from public.profiles where id = req.user_id and is_banned = true) then
    raise exception 'banned_user_cannot_be_activated';
  end if;
  update public.activation_requests set status = case when p_approve then 'approved' else 'rejected' end,
    admin_note = left(coalesce(p_note,''),500), reviewed_at = now(), reviewer_id = auth.uid()
    where id = p_request_id;
  if p_approve then update public.profiles set is_activated = true where id = req.user_id; end if;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),case when p_approve then 'activation_approved' else 'activation_rejected' end,'activation_request',p_request_id,
    jsonb_build_object('user_id',req.user_id,'provider',req.provider,'trx_id',req.trx_id));
end;
$$;
grant execute on function public.admin_review_activation_request(uuid,boolean,text) to authenticated;

-- Atomic withdrawal reservation. A server-side function checks activation and balance before reserving funds.
create or replace function public.request_withdrawal(p_amount bigint)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  w public.wallets%rowtype;
  pa public.payment_accounts%rowtype;
  req_id uuid;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  if p_amount is null or p_amount < 10000 then raise exception 'minimum_withdrawal_100_bdt'; end if;
  if not exists(select 1 from public.profiles where id=uid and is_activated=true and is_banned=false) then raise exception 'activation_required'; end if;
  select * into pa from public.payment_accounts where user_id=uid for update;
  if not found then raise exception 'payment_account_required'; end if;
  select * into w from public.wallets where user_id=uid for update;
  if not found or w.available_balance < p_amount then raise exception 'insufficient_balance'; end if;
  update public.wallets set available_balance=available_balance-p_amount, pending_balance=pending_balance+p_amount, updated_at=now() where user_id=uid;
  insert into public.withdrawal_requests(user_id,amount,provider,account_number,status)
  values(uid,p_amount,pa.provider,pa.account_number,'requested') returning id into req_id;
  insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
  values(uid,-p_amount,'available','withdrawal','উত্তোলনের অনুরোধে অর্থ সংরক্ষণ',req_id,'withdrawal-request:'||req_id::text);
  return req_id;
end;
$$;
grant execute on function public.request_withdrawal(bigint) to authenticated;

-- Admin payout state transition. Provider transfer must be performed and independently confirmed before p_action='paid'.
create or replace function public.admin_review_withdrawal(p_request_id uuid, p_action text, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  req public.withdrawal_requests%rowtype;
  w public.wallets%rowtype;
  refund_amount bigint;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('paid','rejected') then raise exception 'invalid_action'; end if;
  select * into req from public.withdrawal_requests where id=p_request_id for update;
  if not found then raise exception 'withdrawal_not_found'; end if;
  if req.status not in ('requested','under_review','approved','processing') then raise exception 'withdrawal_already_final'; end if;
  select * into w from public.wallets where user_id=req.user_id for update;
  if not found or w.pending_balance < req.amount then raise exception 'wallet_reservation_mismatch'; end if;
  refund_amount := coalesce(req.requested_amount, req.amount + coalesce(req.tax_deduction, 0));
  if p_action='paid' then
    update public.wallets set pending_balance=pending_balance-req.amount, updated_at=now() where user_id=req.user_id;
    update public.withdrawal_requests set status='paid', admin_note=left(coalesce(p_note,''),500), reviewed_at=now(), reviewer_id=auth.uid() where id=p_request_id;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,-req.amount,'pending','withdrawal','উত্তোলন পেমেন্ট সম্পন্ন',req.id,'withdrawal-paid:'||req.id::text)
    on conflict (idempotency_key) do nothing;
  else
    update public.wallets set pending_balance=pending_balance-req.amount, available_balance=available_balance+refund_amount, updated_at=now() where user_id=req.user_id;
    update public.withdrawal_requests set status='rejected', admin_note=left(coalesce(p_note,''),500), reviewed_at=now(), reviewer_id=auth.uid() where id=p_request_id;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,refund_amount,'available','withdrawal_reversal','প্রত্যাখ্যাত উত্তোলনের অর্থ ফেরত (কমিশনসহ)',req.id,'withdrawal-reversal:'||req.id::text)
    on conflict (idempotency_key) do nothing;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,-req.amount,'pending','withdrawal','প্রত্যাখ্যাত উত্তোলনের pending reserve বাতিল',req.id,'withdrawal-pending-cancel:'||req.id::text)
    on conflict (idempotency_key) do nothing;
  end if;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),'withdrawal_'||p_action,'withdrawal_request',req.id,jsonb_build_object('user_id',req.user_id,'amount',req.amount,'refund_amount',refund_amount,'note',left(coalesce(p_note,''),500)));
end;
$$;
grant execute on function public.admin_review_withdrawal(uuid,text,text) to authenticated;

-- Secure task workflow. Direct client inserts are disabled; use submit_task() and admin review RPC.
drop policy if exists submissions_insert_own on public.task_submissions;
create or replace function public.submit_task(p_task_id uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); t public.tasks%rowtype; last_submit timestamptz; submission_id uuid;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  if exists(select 1 from public.profiles where id=uid and is_banned=true) then raise exception 'account_banned'; end if;
  if not exists(select 1 from public.profiles where id=uid and is_activated=true) then raise exception 'account_not_activated'; end if;
  select * into t from public.tasks where id=p_task_id and is_active=true;
  if not found then raise exception 'task_not_active'; end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text || ':' || p_task_id::text, 0));
  select max(submitted_at) into last_submit from public.task_submissions where user_id=uid and task_id=p_task_id and status in ('submitted','under_review','approved','completed');
  if last_submit is not null and last_submit + make_interval(hours => t.cooldown_hours) > now() then raise exception 'task_cooldown_active'; end if;
  insert into public.task_submissions(user_id,task_id,status) values(uid,p_task_id,'submitted') returning id into submission_id;
  return submission_id;
end; $$;
revoke all on function public.submit_task(uuid) from public;
grant execute on function public.submit_task(uuid) to authenticated;
create or replace function public.admin_review_task_submission(p_submission_id uuid,p_approve boolean,p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare sub public.task_submissions%rowtype; t public.tasks%rowtype; uid uuid; idem text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  select * into sub from public.task_submissions where id=p_submission_id for update;
  if not found then raise exception 'task_submission_not_found'; end if;
  if sub.status not in ('submitted','under_review') then raise exception 'task_submission_already_reviewed'; end if;
  select * into t from public.tasks where id=sub.task_id;
  if not found then raise exception 'task_not_found'; end if;
  uid:=sub.user_id; idem:='task-reward:'||sub.id::text;
  update public.task_submissions set status=case when p_approve then 'approved' else 'rejected' end, reviewed_at=now(), reviewer_id=auth.uid(), review_note=left(coalesce(p_note,''),500) where id=sub.id;
  if p_approve then
    if exists(select 1 from public.profiles where id=uid and is_banned=true) then raise exception 'account_banned'; end if;
    if exists(select 1 from public.transaction_ledger where idempotency_key=idem) then raise exception 'task_reward_already_credited'; end if;
    update public.wallets set available_balance=available_balance+t.reward_amount, lifetime_earnings=lifetime_earnings+t.reward_amount, updated_at=now() where user_id=uid;
    if not found then raise exception 'wallet_not_found'; end if;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key) values(uid,t.reward_amount,'available','task_reward','টাস্ক রিওয়ার্ড',sub.id,idem);
  end if;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata) values(auth.uid(),case when p_approve then 'task_submission_approved' else 'task_submission_rejected' end,'task_submission',sub.id,jsonb_build_object('user_id',uid,'task_id',sub.task_id,'reward_amount',case when p_approve then t.reward_amount else 0 end,'note',left(coalesce(p_note,''),500)));
end; $$;
revoke all on function public.admin_review_task_submission(uuid,boolean,text) from public;
grant execute on function public.admin_review_task_submission(uuid,boolean,text) to authenticated;

-- Audited in-app admin user suspension controls. Admins cannot suspend themselves or other admins.
create or replace function public.admin_set_user_banned(p_user_id uuid, p_banned boolean, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare target public.profiles%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null or p_banned is null then raise exception 'invalid_request'; end if;
  if p_user_id = auth.uid() then raise exception 'cannot_change_own_ban_status'; end if;
  select * into target from public.profiles where id=p_user_id for update;
  if not found then raise exception 'user_not_found'; end if;
  if target.role = 'admin' then raise exception 'cannot_change_admin_account'; end if;
  update public.profiles set is_banned=p_banned where id=p_user_id;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),case when p_banned then 'user_banned' else 'user_unbanned' end,'profile',p_user_id,
    jsonb_build_object('note',left(coalesce(p_note,''),500),'previous_status',target.is_banned,'new_status',p_banned));
end; $$;
revoke all on function public.admin_set_user_banned(uuid,boolean,text) from public;
grant execute on function public.admin_set_user_banned(uuid,boolean,text) to authenticated;


-- Security hardening baseline (also available as an upgrade migration).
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

-- SECTION: TASK MARKETPLACE SYSTEM (2026-11-20)
-- =============================================================================
-- HAT KHOROCH — COMPLETE TASK MARKETPLACE MIGRATION (2026-11-20)
-- =============================================================================
-- Safe, idempotent upgrade extending existing tables (tasks, task_submissions,
-- wallets, transaction_ledger, notifications, audit_logs).
-- Zero existing balances, profiles, referrals, or admin accounts are dropped.
-- Run AFTER taking a database backup in Supabase Dashboard -> SQL Editor.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. PRIVATE STORAGE BUCKET FOR WORKER PROOF SCREENSHOTS
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'task-proofs',
  'task-proofs',
  false,
  2097152, -- 2 MB max compressed proof screenshot
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Workers upload own task proofs" on storage.objects;
create policy "Workers upload own task proofs" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'task-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Workers and admins view task proofs" on storage.objects;
create policy "Workers and admins view task proofs" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'task-proofs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin()
    )
  );

drop policy if exists "Workers and admins delete task proofs" on storage.objects;
create policy "Workers and admins delete task proofs" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-proofs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin()
    )
  );

-- -----------------------------------------------------------------------------
-- 2. ADMIN-CONFIGURABLE TASK CATEGORIES & TASK TYPES (POLICY COMPLIANT)
-- -----------------------------------------------------------------------------
create table if not exists public.task_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.task_categories (slug, name, description, sort_order, is_active)
values
  ('youtube', 'YouTube', 'YouTube চ্যানেল ও ভিডিও সংক্রান্ত বৈধ ক্রিয়েটিভ, এডিটিং ও ফিডব্যাক সেবা', 1, true),
  ('facebook', 'Facebook', 'Facebook পেজ ও কন্টেন্ট সংক্রান্ত বৈধ ডিজাইন, ক্যাপশন ও সার্ভে সেবা', 2, true),
  ('tiktok', 'TikTok', 'TikTok শর্ট ভিডিও ও ক্রিয়েটিভ কন্টেন্ট সংক্রান্ত বৈধ সেবা', 3, true)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description;

create table if not exists public.task_types (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.task_categories(id) on delete set null,
  platform text not null check (platform in ('YouTube', 'Facebook', 'TikTok')),
  slug text not null unique,
  title text not null,
  description text not null default '',
  title_rules text not null default 'স্পষ্ট ও নীতিমালা-সম্মত কাজের শিরোনাম দিন',
  proof_type text not null default 'screenshot_and_text'
    check (proof_type in ('screenshot', 'text', 'url', 'screenshot_and_text')),
  proof_requirement_text text not null default 'কাজ সম্পন্ন করার স্ক্রিনশট এবং প্রাসঙ্গিক লিংক বা নোট জমা দিন',
  default_reward_paisa bigint not null default 1000 check (default_reward_paisa >= 100),
  min_reward_paisa bigint not null default 500 check (min_reward_paisa >= 100),
  max_reward_paisa bigint not null default 50000 check (max_reward_paisa >= min_reward_paisa),
  min_quantity integer not null default 5 check (min_quantity >= 1),
  max_quantity integer not null default 1000 check (max_quantity >= min_quantity),
  max_deadline_hours integer not null default 168 check (max_deadline_hours >= 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.task_types (
  category_id, platform, slug, title, description, title_rules,
  proof_type, proof_requirement_text, default_reward_paisa,
  min_reward_paisa, max_reward_paisa, min_quantity, max_quantity, max_deadline_hours, is_active
)
select
  c.id,
  v.platform,
  v.slug,
  v.title,
  v.description,
  v.title_rules,
  v.proof_type,
  v.proof_requirement_text,
  v.default_reward_paisa,
  v.min_reward_paisa,
  v.max_reward_paisa,
  v.min_quantity,
  v.max_quantity,
  v.max_deadline_hours,
  true
from (
  values
    ('youtube', 'YouTube', 'yt_thumbnail_design', 'Thumbnail Design', 'আকর্ষণীয় YouTube থাম্বনেইল ডিজাইন (বৈধ ক্রিয়েটিভ কাজ)', 'চ্যানেলের ধরন ও থাম্বনেইলের বিষয় উল্লেখ করুন', 'screenshot_and_text', 'তৈরি করা থাম্বনেইলের স্ক্রিনশট ও ডিজাইন নোট জমা দিন', 2500, 1000, 50000, 1, 200, 168),
    ('youtube', 'YouTube', 'yt_script_writing', 'Script Writing', 'YouTube ভিডিওর জন্য মৌলিক স্ক্রিপ্ট রাইটিং', 'ভিডিওর টপিক ও শব্দের দৈর্ঘ্য লিখুন', 'text', 'সম্পূর্ণ স্ক্রিপ্ট অথবা গুগল ডক/টেক্সট জমা দিন', 2000, 1000, 50000, 1, 200, 168),
    ('youtube', 'YouTube', 'yt_video_editing', 'Video Editing', 'YouTube ভিডিও এডিটিং ও কালার/সাবটাইটেল সহায়তা', 'ভিডিওর দৈর্ঘ্য ও এডিটিং প্রয়োজনীয়তা লিখুন', 'url', 'এডিট করা প্রিভিউ লিংক বা ফাইল লিংক জমা দিন', 5000, 2000, 100000, 1, 100, 336),
    ('youtube', 'YouTube', 'yt_genuine_feedback', 'Genuine Content Feedback', 'ভিডিওর কন্টেন্ট মান উন্নয়নে বাস্তবসম্মত ও গঠনমূলক মতামত (নীতিমালা-সম্মত)', 'কী বিষয়ে মতামত প্রয়োজন তা স্পষ্ট লিখুন', 'text', 'আপনার বিস্তারিত গঠনমূলক রিভিউ টেক্সট আকারে লিখুন', 500, 300, 10000, 5, 500, 168),
    ('facebook', 'Facebook', 'fb_graphic_design', 'Graphic Design', 'Facebook পেজ পোস্ট, কভার বা ব্যানার ডিজাইন', 'সাইজ ও ডিজাইনের বিষয় স্পষ্ট লিখুন', 'screenshot_and_text', 'ডিজাইনের স্ক্রিনশট ও বিবরণ জমা দিন', 2000, 1000, 50000, 1, 200, 168),
    ('facebook', 'Facebook', 'fb_caption_writing', 'Caption Writing', 'Facebook পোস্ট ও ক্যাম্পেইনের জন্য সৃজনশীল বাংলা ক্যাপশন লেখা', 'পোস্টের বিষয় ও টার্গেট অডিয়েন্স লিখুন', 'text', 'তৈরি করা ক্যাপশনগুলো টেক্সট আকারে জমা দিন', 1000, 500, 20000, 2, 300, 168),
    ('facebook', 'Facebook', 'fb_content_creation', 'Content Creation', 'Facebook পেজের জন্য বৈধ পোস্ট আইডিয়া ও ইনফোগ্রাফিক কন্টেন্ট তৈরি', 'ক্যাটাগরি ও কন্টেন্ট নির্দেশনা স্পষ্ট করুন', 'screenshot_and_text', 'তৈরি করা কন্টেন্টের স্ক্রিনশট ও বিবরণ দিন', 2500, 1000, 50000, 1, 200, 168),
    ('facebook', 'Facebook', 'fb_legitimate_survey', 'Legitimate Survey', 'বৈধ বাজার গবেষণা ও পণ্যের মান যাচাইয়ের সার্ভে সম্পন্ন করা', 'সার্ভের বিষয় ও প্রশ্নের নির্দেশনা লিখুন', 'text', 'সার্ভে সম্পন্ন করার প্রমাণ বা উত্তর লিখুন', 800, 300, 15000, 5, 500, 168),
    ('tiktok', 'TikTok', 'tt_short_video_editing', 'Video Editing (Short / Reel)', 'TikTok বা শর্ট ভিডিওর জন্য ট্রানজিশন ও ক্যাপশন এডিটিং', 'ভিডিওর দৈর্ঘ্য ও ফরম্যাট উল্লেখ করুন', 'url', 'এডিট করা ভিডিওর ডেলিভারি লিংক জমা দিন', 3000, 1000, 50000, 1, 150, 168),
    ('tiktok', 'TikTok', 'tt_caption_writing', 'Caption & Script Writing', 'TikTok শর্ট ভিডিওর জন্য স্ক্রিপ্ট ও হ্যাশট্যাগ ক্যাপশন তৈরি', 'নিশ ও ভাষা স্পষ্টভাবে লিখুন', 'text', 'স্ক্রিপ্ট ও ক্যাপশন টেক্সট আকারে জমা দিন', 1000, 500, 20000, 2, 300, 168),
    ('tiktok', 'TikTok', 'tt_permitted_testing', 'Permitted App / Product Testing', 'অনুমোদিত অ্যাপ, ওয়েবসাইট বা ডিজিটাল প্রোডাক্ট টেস্টিং ও বাগ রিপোর্ট', 'কোন ফিচার টেস্ট করতে হবে তা বিস্তারিত লিখুন', 'screenshot_and_text', 'টেস্টিংয়ের স্ক্রিনশট ও বিস্তারিত রিপোর্ট জমা দিন', 1500, 500, 30000, 5, 300, 168),
    ('tiktok', 'TikTok', 'tt_genuine_feedback', 'Genuine Content Feedback', 'ক্রিয়েটর ভিডিও বা প্রেজেন্টেশন উন্নয়নে বৈধ ও প্রকৃত ফিডব্যাক প্রদান', 'কী বিষয়ে ফিডব্যাক চাইছেন স্পষ্ট করুন', 'text', 'আপনার প্রকৃত মতামত ও উন্নয়ন পরামর্শ লিখুন', 500, 300, 10000, 5, 500, 168)
) as v(cat_slug, platform, slug, title, description, title_rules, proof_type, proof_requirement_text, default_reward_paisa, min_reward_paisa, max_reward_paisa, min_quantity, max_quantity, max_deadline_hours)
join public.task_categories c on c.slug = v.cat_slug
on conflict (slug) do nothing;

-- -----------------------------------------------------------------------------
-- 3. EXTEND EXISTING public.tasks TABLE (ZERO DUPLICATE TABLE)
-- -----------------------------------------------------------------------------
alter table public.tasks add column if not exists task_source text not null default 'admin';
alter table public.tasks add column if not exists owner_id uuid references public.profiles(id) on delete set null;
alter table public.tasks add column if not exists category_id uuid references public.task_categories(id) on delete set null;
alter table public.tasks add column if not exists task_type_id uuid references public.task_types(id) on delete set null;
alter table public.tasks add column if not exists platform text not null default 'General';
alter table public.tasks add column if not exists task_type_name text not null default 'General Task';
alter table public.tasks add column if not exists work_instructions text not null default '';
alter table public.tasks add column if not exists instruction_version integer not null default 1;
alter table public.tasks add column if not exists external_url text;
alter table public.tasks add column if not exists proof_type text not null default 'screenshot_and_text';
alter table public.tasks add column if not exists proof_requirement text not null default '';
alter table public.tasks add column if not exists additional_notes text not null default '';
alter table public.tasks add column if not exists total_quantity integer not null default 1000;
alter table public.tasks add column if not exists started_count integer not null default 0;
alter table public.tasks add column if not exists submitted_count integer not null default 0;
alter table public.tasks add column if not exists approved_count integer not null default 0;
alter table public.tasks add column if not exists rejected_count integer not null default 0;
alter table public.tasks add column if not exists total_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists reserved_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists reserved_from_active_paisa bigint not null default 0;
alter table public.tasks add column if not exists spent_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists refunded_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists deadline_at timestamptz;
alter table public.tasks add column if not exists status text not null default 'active';
alter table public.tasks add column if not exists admin_note text;
alter table public.tasks add column if not exists reviewed_by uuid references public.profiles(id);
alter table public.tasks add column if not exists reviewed_at timestamptz;
alter table public.tasks add column if not exists updated_at timestamptz not null default now();

alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks add constraint tasks_status_check
  check (status in ('pending_approval', 'active', 'paused', 'completed', 'rejected', 'cancelled'));

alter table public.tasks drop constraint if exists tasks_proof_type_check;
alter table public.tasks add constraint tasks_proof_type_check
  check (proof_type in ('screenshot', 'text', 'url', 'screenshot_and_text'));

update public.tasks
set status = case when is_active then 'active' else 'paused' end,
    work_instructions = case when coalesce(work_instructions, '') = '' then coalesce(description, '') else work_instructions end
where task_source = 'admin' and status not in ('pending_approval', 'active', 'paused', 'completed', 'rejected', 'cancelled');

create index if not exists tasks_marketplace_idx on public.tasks (status, platform, is_active, created_at desc);
create index if not exists tasks_owner_idx on public.tasks (owner_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 4. TASK PARTICIPATIONS (ATOMIC START, CONCURRENCY & INSTRUCTION VERSIONING)
-- -----------------------------------------------------------------------------
create table if not exists public.task_participations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  instruction_version integer not null default 1,
  instructions_snapshot text not null default '',
  proof_requirement_snapshot text not null default '',
  status text not null default 'started'
    check (status in ('started', 'submitted', 'under_review', 'approved', 'rejected', 'resubmission_required')),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, user_id)
);

create index if not exists task_participations_task_status_idx on public.task_participations (task_id, status);
create index if not exists task_participations_user_idx on public.task_participations (user_id, started_at desc);

-- -----------------------------------------------------------------------------
-- 5. EXTEND EXISTING public.task_submissions TABLE
-- -----------------------------------------------------------------------------
alter table public.task_submissions add column if not exists participation_id uuid references public.task_participations(id) on delete set null;
alter table public.task_submissions add column if not exists proof_type text not null default 'text';
alter table public.task_submissions add column if not exists proof_text text;
alter table public.task_submissions add column if not exists proof_url text;
alter table public.task_submissions add column if not exists proof_screenshot_path text;
alter table public.task_submissions add column if not exists reward_amount_paisa bigint not null default 0;
alter table public.task_submissions add column if not exists pending_credited boolean not null default false;
alter table public.task_submissions add column if not exists resubmission_count integer not null default 0;
alter table public.task_submissions add column if not exists resubmitted_at timestamptz;

alter table public.task_submissions drop constraint if exists task_submissions_status_check;
alter table public.task_submissions add constraint task_submissions_status_check
  check (status in ('submitted', 'under_review', 'approved', 'rejected', 'resubmission_required', 'completed'));

create index if not exists task_submissions_status_idx on public.task_submissions (status, submitted_at desc);
create index if not exists task_submissions_task_idx on public.task_submissions (task_id, status);

-- -----------------------------------------------------------------------------
-- 6. EXTEND TRANSACTION LEDGER TYPES FOR ESCROW RESERVE, PENDING & REFUND
-- -----------------------------------------------------------------------------
alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger
  add constraint transaction_ledger_transaction_type_check
  check (transaction_type in (
    'task_reward',
    'task_pending',
    'task_pending_reversal',
    'task_budget_reserve',
    'task_budget_refund',
    'referral_commission',
    'withdrawal',
    'withdrawal_reversal',
    'admin_adjustment',
    'deposit',
    'activation'
  ));

-- -----------------------------------------------------------------------------
-- 7. ROW LEVEL SECURITY (STRICT PRIVACY & ADMIN AUTHORIZATION)
-- -----------------------------------------------------------------------------
alter table public.task_categories enable row level security;
alter table public.task_types enable row level security;
alter table public.task_participations enable row level security;
alter table public.tasks enable row level security;
alter table public.task_submissions enable row level security;

drop policy if exists task_categories_select_all on public.task_categories;
create policy task_categories_select_all on public.task_categories
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists task_categories_admin_all on public.task_categories;
create policy task_categories_admin_all on public.task_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists task_types_select_all on public.task_types;
create policy task_types_select_all on public.task_types
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists task_types_admin_all on public.task_types;
create policy task_types_admin_all on public.task_types
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists tasks_select_active on public.tasks;
drop policy if exists tasks_select_marketplace on public.tasks;
create policy tasks_select_marketplace on public.tasks
  for select to authenticated
  using (
    (status = 'active' and is_active = true)
    or owner_id = auth.uid()
    or public.is_admin()
  );

drop policy if exists tasks_admin_all on public.tasks;
create policy tasks_admin_all on public.tasks
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists participations_select_own on public.task_participations;
create policy participations_select_own on public.task_participations
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists submissions_select_own on public.task_submissions;
drop policy if exists submissions_select_own_or_admin on public.task_submissions;
create policy submissions_select_own_or_admin on public.task_submissions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- Direct mutations remain locked; server RPCs control worker & owner actions
revoke insert, update, delete on table public.task_participations from anon, authenticated;
revoke insert, update, delete on table public.task_submissions from anon, authenticated;
grant select on table public.task_categories, public.task_types, public.tasks, public.task_participations, public.task_submissions to authenticated;
grant insert, update, delete on table public.task_categories, public.task_types, public.tasks to authenticated;

-- Enable realtime on marketplace tables safely
do $$ begin alter publication supabase_realtime add table public.task_categories; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_types; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.tasks; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_participations; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_submissions; exception when others then null; end $$;

-- -----------------------------------------------------------------------------
-- 8. HELPER: ADMIN NOTIFICATION FAN-OUT
-- -----------------------------------------------------------------------------
create or replace function public.notify_all_admins(p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, body)
  select p.id, left(p_title, 200), left(p_body, 600)
  from public.profiles p
  where p.role = 'admin';
end;
$$;

revoke all on function public.notify_all_admins(text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 9. TASK OWNER RPC: CREATE TASK REQUEST (PENDING ADMIN APPROVAL, ZERO DEBIT)
-- -----------------------------------------------------------------------------
create or replace function public.create_owner_task_request(
  p_task_type_id uuid,
  p_title text,
  p_description text,
  p_work_instructions text,
  p_external_url text default null,
  p_total_quantity integer default 10,
  p_reward_per_task_paisa bigint default 1000,
  p_proof_requirement text default null,
  p_deadline_at timestamptz default null,
  p_additional_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_tt public.task_types%rowtype;
  v_cat public.task_categories%rowtype;
  v_budget bigint;
  v_task_id uuid;
  v_clean_url text;
  v_clean_inst text;
  v_clean_title text;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'profile_not_found'; end if;
  if v_prof.is_banned then raise exception 'account_banned'; end if;

  select * into v_tt from public.task_types where id = p_task_type_id;
  if not found or not v_tt.is_active then
    raise exception 'task_type_disabled_or_not_found';
  end if;

  if v_tt.category_id is not null then
    select * into v_cat from public.task_categories where id = v_tt.category_id;
    if found and not v_cat.is_active then
      raise exception 'task_category_disabled';
    end if;
  end if;

  v_clean_title := trim(coalesce(p_title, ''));
  v_clean_inst := trim(coalesce(p_work_instructions, ''));
  if length(v_clean_title) < 5 then
    raise exception 'invalid_task_title';
  end if;
  if length(v_clean_inst) < 12 then
    raise exception 'unclear_work_instructions';
  end if;

  -- Enforce Policy Compliance (§12): reject banned manipulation terms even if submitted directly
  if (v_clean_title || ' ' || coalesce(p_description, '') || ' ' || v_clean_inst) ~* '(fake\s*follower|buy\s*follower|fake\s*like|fake\s*subscriber|bot\s*activity|fake\s*review|artificial\s*view|ফেক\s*ফলোয়ার|ভুয়া\s*সাবস্ক্রাইবার|ভুয়া\s*লাইক)' then
    raise exception 'policy_violation_prohibited_task';
  end if;

  if p_total_quantity is null or p_total_quantity < v_tt.min_quantity or p_total_quantity > v_tt.max_quantity then
    raise exception 'quantity_out_of_allowed_range';
  end if;

  if p_reward_per_task_paisa is null or p_reward_per_task_paisa < v_tt.min_reward_paisa or p_reward_per_task_paisa > v_tt.max_reward_paisa then
    raise exception 'reward_out_of_allowed_range';
  end if;

  v_clean_url := nullif(trim(coalesce(p_external_url, '')), '');
  if v_clean_url is not null and v_clean_url !~* '^https?://' then
    raise exception 'invalid_external_url';
  end if;

  if p_deadline_at is not null and p_deadline_at <= now() then
    raise exception 'deadline_must_be_in_future';
  end if;

  -- Pure Method A/B budget calculation with zero service fee (§5.2)
  v_budget := p_total_quantity::bigint * p_reward_per_task_paisa;

  insert into public.tasks (
    task_source, owner_id, category_id, task_type_id, platform, category, task_type_name,
    title, description, work_instructions, instruction_version, external_url,
    proof_type, proof_requirement, additional_notes,
    reward_amount, cooldown_hours, total_quantity, total_budget_paisa,
    deadline_at, is_active, status
  ) values (
    'marketplace', v_uid, v_tt.category_id, v_tt.id, v_tt.platform, v_tt.platform, v_tt.title,
    left(v_clean_title, 140),
    left(trim(coalesce(p_description, '')), 1000),
    left(v_clean_inst, 2000),
    1,
    left(v_clean_url, 500),
    v_tt.proof_type,
    left(coalesce(nullif(trim(coalesce(p_proof_requirement, '')), ''), v_tt.proof_requirement_text), 500),
    left(trim(coalesce(p_additional_notes, '')), 500),
    p_reward_per_task_paisa,
    24,
    p_total_quantity,
    v_budget,
    coalesce(p_deadline_at, now() + make_interval(hours => least(v_tt.max_deadline_hours, 72))),
    false,
    'pending_approval'
  ) returning id into v_task_id;

  -- Owner notification (No wallet deduction happens before Admin approval)
  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'কাজের অনুরোধ জমা হয়েছে (Pending Admin Approval)',
    format('“%s” (মোট বাজেট ৳%s) অ্যাডমিন অনুমোদনের জন্য পাঠানো হয়েছে। অনুমোদন না হওয়া পর্যন্ত ওয়ালেট থেকে কোনো টাকা কাটা হবে না।',
      left(v_clean_title, 80), to_char(v_budget / 100.0, 'FM999999990'))
  );

  perform public.notify_all_admins(
    'নতুন Task Request অপেক্ষমাণ',
    format('%s একটি নতুন %s (%s) কাজ পোস্টের অনুরোধ করেছেন (বাজেট: ৳%s)।',
      coalesce(nullif(v_prof.full_name, ''), 'ইউজার'), v_tt.platform, v_tt.title, to_char(v_budget / 100.0, 'FM999999990'))
  );

  return jsonb_build_object(
    'task_id', v_task_id,
    'status', 'pending_approval',
    'total_budget_paisa', v_budget
  );
end;
$$;

revoke all on function public.create_owner_task_request(uuid, text, text, text, text, integer, bigint, text, timestamptz, text) from public, anon;
grant execute on function public.create_owner_task_request(uuid, text, text, text, text, integer, bigint, text, timestamptz, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 10. WORKER RPC: ATOMIC TASK START (PREVENTS CONCURRENCY OVERFLOW & DUPLICATES)
-- -----------------------------------------------------------------------------
create or replace function public.start_marketplace_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_task public.tasks%rowtype;
  v_part public.task_participations%rowtype;
  v_occupied integer;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'profile_not_found'; end if;
  if v_prof.is_banned then raise exception 'account_banned'; end if;

  -- Lock task row FOR UPDATE so concurrent start calls serialize safely
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if v_task.task_source = 'marketplace' and v_task.owner_id = v_uid then
    raise exception 'cannot_work_own_task';
  end if;

  if v_task.status <> 'active' or not v_task.is_active then
    raise exception 'task_not_active';
  end if;

  if v_task.deadline_at is not null and v_task.deadline_at <= now() then
    raise exception 'task_deadline_expired';
  end if;

  if length(trim(coalesce(v_task.work_instructions, v_task.description, ''))) < 5 then
    raise exception 'unclear_work_instructions';
  end if;

  -- Existing participation for this worker? Return it idempotently
  select * into v_part from public.task_participations where task_id = p_task_id and user_id = v_uid;
  if found then
    return jsonb_build_object(
      'participation_id', v_part.id,
      'status', v_part.status,
      'instruction_version', v_part.instruction_version,
      'instructions_snapshot', v_part.instructions_snapshot,
      'already_started', true
    );
  end if;

  -- Count all active / occupied slots (started + submitted + under_review + resubmission_required + approved)
  select count(*)::integer into v_occupied
  from public.task_participations
  where task_id = p_task_id
    and status in ('started', 'submitted', 'under_review', 'resubmission_required', 'approved');

  if v_occupied >= v_task.total_quantity then
    raise exception 'task_quantity_full';
  end if;

  insert into public.task_participations (
    task_id, user_id, instruction_version, instructions_snapshot, proof_requirement_snapshot, status
  ) values (
    p_task_id,
    v_uid,
    v_task.instruction_version,
    coalesce(nullif(v_task.work_instructions, ''), v_task.description),
    coalesce(v_task.proof_requirement, ''),
    'started'
  ) returning * into v_part;

  update public.tasks
  set started_count = v_occupied + 1,
      updated_at = now()
  where id = p_task_id;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'কাজ শুরু হয়েছে',
    format('আপনি “%s” কাজটি শুরু করেছেন। নির্দেশনা অনুযায়ী কাজ সম্পন্ন করে প্রমাণ জমা দিন।', left(v_task.title, 80))
  );

  return jsonb_build_object(
    'participation_id', v_part.id,
    'status', v_part.status,
    'instruction_version', v_part.instruction_version,
    'instructions_snapshot', v_part.instructions_snapshot,
    'already_started', false
  );
end;
$$;

revoke all on function public.start_marketplace_task(uuid) from public, anon;
grant execute on function public.start_marketplace_task(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 11. WORKER RPC: SUBMIT PROOF (VALIDATES PROOF, CREDITS PENDING BALANCE ONCE)
-- -----------------------------------------------------------------------------
create or replace function public.submit_marketplace_proof(
  p_task_id uuid,
  p_proof_text text default null,
  p_proof_url text default null,
  p_screenshot_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_task public.tasks%rowtype;
  v_part public.task_participations%rowtype;
  v_sub public.task_submissions%rowtype;
  v_wallet public.wallets%rowtype;
  v_text text := nullif(trim(coalesce(p_proof_text, '')), '');
  v_url text := nullif(trim(coalesce(p_proof_url, '')), '');
  v_shot text := nullif(trim(coalesce(p_screenshot_path, '')), '');
  v_idem text;
  v_reward bigint;
  v_is_resubmit boolean := false;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'profile_not_found'; end if;
  if v_prof.is_banned then raise exception 'account_banned'; end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if v_task.task_source = 'marketplace' and v_task.owner_id = v_uid then
    raise exception 'cannot_work_own_task';
  end if;

  -- Check existing participation (or start automatically if slots available and task active)
  select * into v_part from public.task_participations where task_id = p_task_id and user_id = v_uid for update;
  if not found then
    if v_task.status <> 'active' or not v_task.is_active then
      raise exception 'task_not_active';
    end if;
    if v_task.deadline_at is not null and v_task.deadline_at <= now() then
      raise exception 'task_deadline_expired';
    end if;
    if (select count(*) from public.task_participations where task_id = p_task_id and status in ('started','submitted','under_review','resubmission_required','approved')) >= v_task.total_quantity then
      raise exception 'task_quantity_full';
    end if;
    insert into public.task_participations (
      task_id, user_id, instruction_version, instructions_snapshot, proof_requirement_snapshot, status
    ) values (
      p_task_id, v_uid, v_task.instruction_version,
      coalesce(nullif(v_task.work_instructions, ''), v_task.description),
      coalesce(v_task.proof_requirement, ''), 'started'
    ) returning * into v_part;
  end if;

  -- Check proof requirement validation
  if v_task.proof_type = 'screenshot' and v_shot is null then
    raise exception 'screenshot_proof_required';
  elsif v_task.proof_type = 'text' and v_text is null then
    raise exception 'text_proof_required';
  elsif v_task.proof_type = 'url' and (v_url is null or v_url !~* '^https?://') then
    raise exception 'valid_url_proof_required';
  elsif v_task.proof_type = 'screenshot_and_text' and (v_shot is null or v_text is null) then
    raise exception 'screenshot_and_text_proof_required';
  end if;

  if v_shot is not null and split_part(v_shot, '/', 1) <> v_uid::text then
    raise exception 'invalid_screenshot_path';
  end if;

  v_reward := coalesce(v_task.reward_amount, 0);

  -- Check existing submission for this marketplace task
  select * into v_sub from public.task_submissions
  where task_id = p_task_id and user_id = v_uid
  order by submitted_at desc
  limit 1
  for update;

  if found then
    if v_sub.status in ('submitted', 'under_review', 'approved', 'completed') then
      raise exception 'duplicate_task_submission_not_allowed';
    elsif v_sub.status = 'rejected' then
      raise exception 'rejected_submission_cannot_resubmit_unless_allowed';
    elsif v_sub.status = 'resubmission_required' then
      v_is_resubmit := true;
      update public.task_submissions
      set proof_type = v_task.proof_type,
          proof_text = coalesce(v_text, proof_text),
          proof_url = coalesce(v_url, proof_url),
          proof_screenshot_path = coalesce(v_shot, proof_screenshot_path),
          status = 'submitted',
          resubmission_count = resubmission_count + 1,
          resubmitted_at = now(),
          submitted_at = now()
      where id = v_sub.id
      returning * into v_sub;
    end if;
  else
    -- New submission can only happen if task is still active or participation already existed while active/paused
    if v_task.status not in ('active') then
      raise exception 'task_not_active';
    end if;
    insert into public.task_submissions (
      user_id, task_id, participation_id, status, proof_type,
      proof_text, proof_url, proof_screenshot_path, reward_amount_paisa, pending_credited
    ) values (
      v_uid, p_task_id, v_part.id, 'submitted', v_task.proof_type,
      v_text, v_url, v_shot, v_reward, false
    ) returning * into v_sub;

    update public.tasks
    set submitted_count = submitted_count + 1,
        updated_at = now()
    where id = p_task_id;
  end if;

  update public.task_participations
  set status = 'submitted', updated_at = now()
  where id = v_part.id;

  -- Lock wallet & credit pending_balance ONCE (only when pending_credited = false)
  if not v_sub.pending_credited and v_reward > 0 then
    v_idem := 'task-pending:' || v_sub.id::text;
    select * into v_wallet from public.wallets where user_id = v_uid for update;
    if not found then
      insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
      values (v_uid, 0, 0, 0, 0, 0)
      returning * into v_wallet;
    end if;

    if not exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      update public.wallets
      set pending_balance = pending_balance + v_reward,
          updated_at = now()
      where user_id = v_uid;

      insert into public.transaction_ledger (
        user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
      ) values (
        v_uid, v_reward, 'pending', 'task_pending',
        format('পেন্ডিং টাস্ক রিওয়ার্ড: %s', left(v_task.title, 70)),
        v_sub.id, v_idem
      );
    end if;

    update public.task_submissions set pending_credited = true where id = v_sub.id;
  end if;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    case when v_is_resubmit then 'সংশোধিত প্রমাণ জমা হয়েছে' else 'কাজের প্রমাণ জমা হয়েছে' end,
    format('“%s” কাজের প্রমাণ জমা হয়েছে (৳%s Pending)। অ্যাডমিন যাচাই করে অনুমোদন দিলে আপনার Available ব্যালেন্সে যোগ হবে।',
      left(v_task.title, 80), to_char(v_reward / 100.0, 'FM999999990.##'))
  );

  perform public.notify_all_admins(
    'নতুন টাস্ক প্রমাণ জমা হয়েছে',
    format('%s “%s” কাজের প্রমাণ জমা দিয়েছেন। রিভিউ করে অনুমোদন দিন।',
      coalesce(nullif(v_prof.full_name, ''), 'ইউজার'), left(v_task.title, 80))
  );

  return jsonb_build_object(
    'submission_id', v_sub.id,
    'status', v_sub.status,
    'reward_paisa', v_reward,
    'resubmitted', v_is_resubmit
  );
end;
$$;

revoke all on function public.submit_marketplace_proof(uuid, text, text, text) from public, anon;
grant execute on function public.submit_marketplace_proof(uuid, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 12. ADMIN RPC: WORKER SUBMISSION REVIEW (APPROVE / REJECT / RESUBMISSION)
-- -----------------------------------------------------------------------------
create or replace function public.admin_review_marketplace_submission(
  p_submission_id uuid,
  p_action text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.task_submissions%rowtype;
  v_task public.tasks%rowtype;
  v_wallet public.wallets%rowtype;
  v_uid uuid;
  v_reward bigint;
  v_idem text;
  v_rev_idem text;
  v_note text := left(trim(coalesce(p_note, '')), 500);
  v_new_approved integer;
  v_pending_remaining integer;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('approve', 'reject', 'resubmission_required') then
    raise exception 'invalid_action';
  end if;

  if p_action in ('reject', 'resubmission_required') and length(v_note) < 3 then
    raise exception 'reason_note_required';
  end if;

  select * into v_sub from public.task_submissions where id = p_submission_id for update;
  if not found then raise exception 'task_submission_not_found'; end if;
  if v_sub.status not in ('submitted', 'under_review', 'resubmission_required') then
    raise exception 'task_submission_already_reviewed';
  end if;

  select * into v_task from public.tasks where id = v_sub.task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  v_uid := v_sub.user_id;
  v_reward := coalesce(nullif(v_sub.reward_amount_paisa, 0), v_task.reward_amount, 0);

  if p_action = 'approve' then
    if exists (select 1 from public.profiles where id = v_uid and is_banned = true) then
      raise exception 'account_banned';
    end if;

    v_idem := 'task-reward:' || v_sub.id::text;
    if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'task_reward_already_credited';
    end if;

    select * into v_wallet from public.wallets where user_id = v_uid for update;
    if not found then raise exception 'wallet_not_found'; end if;

    update public.task_submissions
    set status = 'approved',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        review_note = coalesce(nullif(v_note, ''), 'Approved by Admin')
    where id = v_sub.id;

    if v_sub.participation_id is not null then
      update public.task_participations set status = 'approved', updated_at = now() where id = v_sub.participation_id;
    else
      update public.task_participations set status = 'approved', updated_at = now() where task_id = v_task.id and user_id = v_uid;
    end if;

    update public.wallets
    set pending_balance = case when v_sub.pending_credited then greatest(0, pending_balance - v_reward) else pending_balance end,
        available_balance = available_balance + v_reward,
        refer_balance = coalesce(refer_balance, 0) + v_reward,
        lifetime_earnings = lifetime_earnings + v_reward,
        updated_at = now()
    where user_id = v_uid;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_uid, v_reward, 'available', 'task_reward',
      format('টাস্ক রিওয়ার্ড অনুমোদিত: %s', left(v_task.title, 70)),
      v_sub.id, v_idem
    );

    -- Update task approved progress and auto-complete if all slots fulfilled
    v_new_approved := coalesce(v_task.approved_count, 0) + 1;
    select count(*)::integer into v_pending_remaining
    from public.task_submissions
    where task_id = v_task.id and status in ('submitted', 'under_review', 'resubmission_required') and id <> v_sub.id;

    update public.tasks
    set approved_count = v_new_approved,
        spent_budget_paisa = spent_budget_paisa + v_reward,
        status = case
          when v_task.task_source = 'marketplace' and v_new_approved >= v_task.total_quantity and v_pending_remaining = 0 then 'completed'
          else status
        end,
        is_active = case
          when v_task.task_source = 'marketplace' and v_new_approved >= v_task.total_quantity and v_pending_remaining = 0 then false
          else is_active
        end,
        updated_at = now()
    where id = v_task.id;

    insert into public.notifications (user_id, title, body)
    values (
      v_uid,
      'টাস্ক অনুমোদিত ও টাকা যুক্ত হয়েছে!',
      format('“%s” কাজের ৳%s আপনার ওয়ালেটে যুক্ত হয়েছে।',
        left(v_task.title, 80), to_char(v_reward / 100.0, 'FM999999990.##'))
    );

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (
        v_task.owner_id,
        case when v_new_approved >= v_task.total_quantity and v_pending_remaining = 0 then 'আপনার কাজ সম্পূর্ণ হয়েছে!' else 'কাজের অগ্রগতি আপডেট' end,
        format('“%s” কাজে %s/%s টি সম্পন্ন হয়েছে।', left(v_task.title, 70), v_new_approved, v_task.total_quantity)
      );
    end if;

  elsif p_action = 'reject' then
    update public.task_submissions
    set status = 'rejected',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        review_note = v_note
    where id = v_sub.id;

    if v_sub.participation_id is not null then
      update public.task_participations set status = 'rejected', updated_at = now() where id = v_sub.participation_id;
    else
      update public.task_participations set status = 'rejected', updated_at = now() where task_id = v_task.id and user_id = v_uid;
    end if;

    if v_sub.pending_credited and v_reward > 0 then
      v_rev_idem := 'task-pending-rev:' || v_sub.id::text;
      if not exists (select 1 from public.transaction_ledger where idempotency_key = v_rev_idem) then
        update public.wallets
        set pending_balance = greatest(0, pending_balance - v_reward),
            updated_at = now()
        where user_id = v_uid;

        insert into public.transaction_ledger (
          user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
        ) values (
          v_uid, -v_reward, 'pending', 'task_pending_reversal',
          format('টাস্ক বাতিল (পেন্ডিং রিভার্সাল): %s', left(v_task.title, 65)),
          v_sub.id, v_rev_idem
        );
      end if;
    end if;

    update public.tasks
    set rejected_count = rejected_count + 1,
        updated_at = now()
    where id = v_task.id;

    insert into public.notifications (user_id, title, body)
    values (
      v_uid,
      'টাস্ক সাবমিশন বাতিল হয়েছে',
      format('“%s” বাতিল হয়েছে। কারণ: %s', left(v_task.title, 70), v_note)
    );

  elsif p_action = 'resubmission_required' then
    update public.task_submissions
    set status = 'resubmission_required',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        review_note = v_note
    where id = v_sub.id;

    if v_sub.participation_id is not null then
      update public.task_participations set status = 'resubmission_required', updated_at = now() where id = v_sub.participation_id;
    else
      update public.task_participations set status = 'resubmission_required', updated_at = now() where task_id = v_task.id and user_id = v_uid;
    end if;

    insert into public.notifications (user_id, title, body)
    values (
      v_uid,
      'পুনরায় প্রমাণ জমা দেওয়া প্রয়োজন',
      format('“%s” কাজের প্রমাণ পুনরায় জমা দিন। অ্যাডমিন নোট: %s', left(v_task.title, 70), v_note)
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'marketplace_submission_' || p_action,
    'task_submission',
    v_sub.id,
    jsonb_build_object(
      'user_id', v_uid,
      'task_id', v_sub.task_id,
      'reward_amount', case when p_action = 'approve' then v_reward else 0 end,
      'note', v_note
    )
  );

  return jsonb_build_object('submission_id', v_sub.id, 'action', p_action);
end;
$$;

revoke all on function public.admin_review_marketplace_submission(uuid, text, text) from public, anon;
grant execute on function public.admin_review_marketplace_submission(uuid, text, text) to authenticated;

-- Keep legacy 3-param signature synced cleanly with marketplace review logic
create or replace function public.admin_review_task_submission(
  p_submission_id uuid,
  p_approve boolean,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.admin_review_marketplace_submission(
    p_submission_id,
    case when p_approve then 'approve' else 'reject' end,
    coalesce(nullif(trim(coalesce(p_note, '')), ''), case when p_approve then 'Approved by Admin' else 'Rejected by Admin' end)
  );
end;
$$;

revoke all on function public.admin_review_task_submission(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_task_submission(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 13. SHARED INTERNAL BUDGET RECONCILIATION & CANCEL HELPER
-- -----------------------------------------------------------------------------
create or replace function public.internal_cancel_task_and_refund(
  p_task_id uuid,
  p_actor_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_wallet public.wallets%rowtype;
  v_pending_subs integer;
  v_approved_cost bigint;
  v_refund bigint;
  v_refund_active bigint;
  v_refund_refer bigint;
  v_idem text;
begin
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if v_task.status in ('cancelled', 'completed', 'rejected') then
    raise exception 'task_already_finalized';
  end if;

  -- If pending_approval, nothing was reserved yet -> mark cancelled with 0 refund
  if v_task.status = 'pending_approval' then
    update public.tasks
    set status = 'cancelled',
        is_active = false,
        admin_note = coalesce(nullif(trim(coalesce(p_note, '')), ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'কাজের অনুরোধ বাতিল হয়েছে', format('“%s” অনুরোধটি অনুমোদনের আগেই বাতিল করা হয়েছে।', left(v_task.title, 80)));
    end if;

    return jsonb_build_object('task_id', v_task.id, 'status', 'cancelled', 'refunded_paisa', 0);
  end if;

  -- Must settle any pending submissions BEFORE refunding unused budget (§7)
  select count(*)::integer into v_pending_subs
  from public.task_submissions
  where task_id = v_task.id and status in ('submitted', 'under_review', 'resubmission_required');

  if v_pending_subs > 0 then
    raise exception 'pending_submissions_must_be_resolved_first:%', v_pending_subs;
  end if;

  v_approved_cost := coalesce(v_task.approved_count, 0)::bigint * coalesce(v_task.reward_amount, 0)::bigint;
  v_refund := greatest(0, coalesce(v_task.reserved_budget_paisa, 0) - v_approved_cost - coalesce(v_task.refunded_budget_paisa, 0));
  v_idem := 'task-refund:' || v_task.id::text;

  if v_refund > 0 and v_task.owner_id is not null then
    if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'task_already_refunded';
    end if;

    select * into v_wallet from public.wallets where user_id = v_task.owner_id for update;
    if not found then raise exception 'owner_wallet_not_found'; end if;

    v_refund_active := least(v_refund, greatest(0, coalesce(v_task.reserved_from_active_paisa, 0)));
    v_refund_refer := v_refund - v_refund_active;

    update public.wallets
    set available_balance = available_balance + v_refund,
        active_balance = coalesce(active_balance, 0) + v_refund_active,
        refer_balance = coalesce(refer_balance, 0) + v_refund_refer,
        updated_at = now()
    where user_id = v_task.owner_id;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_task.owner_id, v_refund, 'available', 'task_budget_refund',
      format('কাজ বাতিলের অব্যবহৃত বাজেট রিফান্ড: %s', left(v_task.title, 70)),
      v_task.id, v_idem
    );
  end if;

  update public.tasks
  set status = 'cancelled',
      is_active = false,
      spent_budget_paisa = v_approved_cost,
      refunded_budget_paisa = coalesce(refunded_budget_paisa, 0) + v_refund,
      admin_note = coalesce(nullif(trim(coalesce(p_note, '')), ''), admin_note),
      updated_at = now()
  where id = v_task.id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    p_actor_id, 'task_cancelled_with_refund', 'task', v_task.id,
    jsonb_build_object('approved_cost_paisa', v_approved_cost, 'refunded_paisa', v_refund, 'note', coalesce(p_note, ''))
  );

  if v_task.owner_id is not null then
    insert into public.notifications (user_id, title, body)
    values (
      v_task.owner_id,
      'কাজ বাতিল ও অব্যবহৃত বাজেট ফেরত',
      format('“%s” বাতিল হয়েছে। অনুমোদিত কাজের খরচ ৳%s ও রিফান্ড ৳%s আপনার ওয়ালেটে যুক্ত হয়েছে।',
        left(v_task.title, 70),
        to_char(v_approved_cost / 100.0, 'FM999999990.##'),
        to_char(v_refund / 100.0, 'FM999999990.##'))
    );
  end if;

  return jsonb_build_object(
    'task_id', v_task.id,
    'status', 'cancelled',
    'approved_work_cost_paisa', v_approved_cost,
    'refunded_paisa', v_refund
  );
end;
$$;

revoke all on function public.internal_cancel_task_and_refund(uuid, uuid, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 14. TASK OWNER CANCEL RPC
-- -----------------------------------------------------------------------------
create or replace function public.cancel_owner_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'task_not_found'; end if;
  if v_task.owner_id is distinct from v_uid then
    raise exception 'not_task_owner';
  end if;
  return public.internal_cancel_task_and_refund(p_task_id, v_uid, 'Cancelled by Task Owner');
end;
$$;

revoke all on function public.cancel_owner_task(uuid) from public, anon;
grant execute on function public.cancel_owner_task(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 15. ADMIN RPC: TASK OWNER REQUEST REVIEW & LIVE CONTROL (APPROVE/REJECT/PAUSE/RESUME/CANCEL)
-- -----------------------------------------------------------------------------
create or replace function public.admin_review_owner_task(
  p_task_id uuid,
  p_action text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_wallet public.wallets%rowtype;
  v_budget bigint;
  v_avail bigint;
  v_active_cur bigint;
  v_refer_cur bigint;
  v_deduct_active bigint;
  v_deduct_refer bigint;
  v_idem text;
  v_note text := left(trim(coalesce(p_note, '')), 500);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('approve', 'reject', 'pause', 'resume', 'cancel', 'note') then
    raise exception 'invalid_action';
  end if;

  if p_action = 'reject' and length(v_note) < 3 then
    raise exception 'reject_reason_required';
  end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if p_action = 'approve' then
    if v_task.status <> 'pending_approval' then
      raise exception 'task_not_pending_approval';
    end if;

    v_budget := coalesce(v_task.total_budget_paisa, v_task.total_quantity::bigint * v_task.reward_amount);
    v_idem := 'task-reserve:' || v_task.id::text;

    if v_task.reserved_budget_paisa > 0 or exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'task_budget_already_reserved';
    end if;

    if v_task.owner_id is not null and v_budget > 0 then
      select * into v_wallet from public.wallets where user_id = v_task.owner_id for update;
      if not found then raise exception 'owner_wallet_not_found'; end if;

      v_avail := coalesce(v_wallet.available_balance, 0);
      if v_avail < v_budget then
        raise exception 'insufficient_owner_wallet_balance';
      end if;

      v_active_cur := coalesce(v_wallet.active_balance, 0);
      v_refer_cur := greatest(coalesce(v_wallet.refer_balance, 0), greatest(0, v_avail - v_active_cur));
      v_deduct_active := least(v_active_cur, v_budget);
      v_deduct_refer := v_budget - v_deduct_active;

      update public.wallets
      set available_balance = available_balance - v_budget,
          active_balance = greatest(0, v_active_cur - v_deduct_active),
          refer_balance = greatest(0, v_refer_cur - v_deduct_refer),
          updated_at = now()
      where user_id = v_task.owner_id;

      insert into public.transaction_ledger (
        user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
      ) values (
        v_task.owner_id, -v_budget, 'available', 'task_budget_reserve',
        format('টাস্ক ক্যাম্পেইন বাজেট রিজার্ভ: %s', left(v_task.title, 70)),
        v_task.id, v_idem
      );
    else
      v_deduct_active := 0;
    end if;

    update public.tasks
    set status = 'active',
        is_active = true,
        total_budget_paisa = v_budget,
        reserved_budget_paisa = v_budget,
        reserved_from_active_paisa = v_deduct_active,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        admin_note = coalesce(nullif(v_note, ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (
        v_task.owner_id,
        'আপনার কাজ অনুমোদিত ও প্রকাশিত হয়েছে!',
        format('“%s” অনুমোদিত হয়ে মার্কেটপ্লেসে লাইভ হয়েছে (৳%s রিজার্ভ করা হয়েছে)।',
          left(v_task.title, 70), to_char(v_budget / 100.0, 'FM999999990.##'))
      );
    end if;

  elsif p_action = 'reject' then
    if v_task.status <> 'pending_approval' then
      raise exception 'only_pending_task_can_be_rejected';
    end if;
    update public.tasks
    set status = 'rejected',
        is_active = false,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        admin_note = v_note,
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (
        v_task.owner_id,
        'কাজের অনুরোধ প্রত্যাখ্যান হয়েছে',
        format('“%s” প্রকাশিত হয়নি। কারণ: %s (ওয়ালেট থেকে টাকা কাটা হয়নি)।', left(v_task.title, 70), v_note)
      );
    end if;

  elsif p_action = 'pause' then
    if v_task.status <> 'active' then raise exception 'task_not_active'; end if;
    update public.tasks
    set status = 'paused',
        is_active = false,
        admin_note = coalesce(nullif(v_note, ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'কাজ সাময়িকভাবে বিরতি (Paused)', format('“%s” অ্যাডমিন কর্তৃক সাময়িকভাবে বিরতি দেওয়া হয়েছে।', left(v_task.title, 80)));
    end if;

  elsif p_action = 'resume' then
    if v_task.status <> 'paused' then raise exception 'task_not_paused'; end if;
    update public.tasks
    set status = 'active',
        is_active = true,
        admin_note = coalesce(nullif(v_note, ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'কাজ পুনরায় চালু হয়েছে (Resumed)', format('“%s” আবার মার্কেটপ্লেসে চালু হয়েছে।', left(v_task.title, 80)));
    end if;

  elsif p_action = 'cancel' then
    return public.internal_cancel_task_and_refund(p_task_id, auth.uid(), coalesce(nullif(v_note, ''), 'Cancelled by Admin'));

  elsif p_action = 'note' then
    if length(v_note) < 1 then raise exception 'note_required'; end if;
    update public.tasks set admin_note = v_note, updated_at = now() where id = v_task.id;
    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'অ্যাডমিন বার্তা', format('কাজ “%s”: %s', left(v_task.title, 60), v_note));
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'owner_task_' || p_action, 'task', v_task.id,
    jsonb_build_object('owner_id', v_task.owner_id, 'note', v_note)
  );

  return jsonb_build_object('task_id', v_task.id, 'action', p_action);
end;
$$;

revoke all on function public.admin_review_owner_task(uuid, text, text) from public, anon;
grant execute on function public.admin_review_owner_task(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 16. ADMIN RPC: UPDATE TASK INSTRUCTIONS WITH VERSIONING (PRESERVES ACTIVE SNAPSHOT)
-- -----------------------------------------------------------------------------
create or replace function public.admin_update_task_instructions(
  p_task_id uuid,
  p_work_instructions text,
  p_proof_requirement text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_new_ver integer;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if length(trim(coalesce(p_work_instructions, ''))) < 10 then
    raise exception 'unclear_work_instructions';
  end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  v_new_ver := coalesce(v_task.instruction_version, 1) + 1;
  update public.tasks
  set work_instructions = left(trim(p_work_instructions), 2000),
      proof_requirement = coalesce(nullif(trim(coalesce(p_proof_requirement, '')), ''), proof_requirement),
      instruction_version = v_new_ver,
      updated_at = now()
  where id = p_task_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'task_instructions_versioned', 'task', p_task_id, jsonb_build_object('new_version', v_new_ver));

  return jsonb_build_object('task_id', p_task_id, 'instruction_version', v_new_ver);
end;
$$;

revoke all on function public.admin_update_task_instructions(uuid, text, text) from public, anon;
grant execute on function public.admin_update_task_instructions(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 17. TASK OWNER PRIVATE DASHBOARD AGGREGATE RPC (STRICT PRIVACY ISOLATION)
-- -----------------------------------------------------------------------------
create or replace function public.get_owner_task_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tasks jsonb;
  v_summary jsonb;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select coalesce(jsonb_agg(row_to_json(t_row) order by t_row.created_at desc), '[]'::jsonb)
  into v_tasks
  from (
    select
      t.id,
      t.title,
      t.description,
      t.platform,
      t.task_type_name,
      t.work_instructions,
      t.instruction_version,
      t.external_url,
      t.proof_type,
      t.proof_requirement,
      t.additional_notes,
      t.reward_amount,
      t.total_quantity,
      t.approved_count,
      t.rejected_count,
      t.submitted_count,
      t.total_budget_paisa,
      t.reserved_budget_paisa,
      t.spent_budget_paisa,
      t.refunded_budget_paisa,
      t.deadline_at,
      t.status,
      t.admin_note,
      t.created_at,
      t.updated_at,
      coalesce((select count(*)::integer from public.task_submissions s where s.task_id = t.id and s.status in ('submitted', 'under_review', 'resubmission_required')), 0) as pending_review_count,
      greatest(0, t.total_quantity - coalesce(t.approved_count, 0) - coalesce((select count(*)::integer from public.task_submissions s where s.task_id = t.id and s.status in ('submitted', 'under_review', 'resubmission_required')), 0)) as remaining_quantity
    from public.tasks t
    where t.owner_id = v_uid
    order by t.created_at desc
  ) t_row;

  select jsonb_build_object(
    'total_created', count(*)::integer,
    'pending_approval', count(*) filter (where status = 'pending_approval')::integer,
    'approved_tasks', count(*) filter (where status in ('active', 'paused', 'completed'))::integer,
    'active_tasks', count(*) filter (where status = 'active')::integer,
    'paused_tasks', count(*) filter (where status = 'paused')::integer,
    'completed_tasks', count(*) filter (where status = 'completed')::integer,
    'rejected_tasks', count(*) filter (where status = 'rejected')::integer,
    'cancelled_tasks', count(*) filter (where status = 'cancelled')::integer,
    'total_budget_paisa', coalesce(sum(total_budget_paisa), 0)::bigint,
    'reserved_budget_paisa', coalesce(sum(reserved_budget_paisa), 0)::bigint,
    'approved_work_cost_paisa', coalesce(sum(approved_count::bigint * reward_amount), 0)::bigint,
    'refunded_amount_paisa', coalesce(sum(refunded_budget_paisa), 0)::bigint
  ) into v_summary
  from public.tasks
  where owner_id = v_uid;

  return jsonb_build_object('summary', v_summary, 'tasks', v_tasks);
end;
$$;

revoke all on function public.get_owner_task_dashboard() from public, anon;
grant execute on function public.get_owner_task_dashboard() to authenticated;

-- -----------------------------------------------------------------------------
-- 18. ADMIN REAL USAGE MONITORING RPC (FREE PLAN LIMITS: 500MB DB / 1GB STORAGE)
-- -----------------------------------------------------------------------------
create or replace function public.admin_get_usage_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_db_bytes bigint := 0;
  v_storage_bytes bigint := 0;
  v_storage_files bigint := 0;
  v_profiles_cnt bigint := 0;
  v_tasks_cnt bigint := 0;
  v_subs_cnt bigint := 0;
  v_ledger_cnt bigint := 0;
  v_notif_cnt bigint := 0;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;

  select pg_database_size(current_database()) into v_db_bytes;
  select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0), count(*)
  into v_storage_bytes, v_storage_files
  from storage.objects;

  select count(*) into v_profiles_cnt from public.profiles;
  select count(*) into v_tasks_cnt from public.tasks;
  select count(*) into v_subs_cnt from public.task_submissions;
  select count(*) into v_ledger_cnt from public.transaction_ledger;
  select count(*) into v_notif_cnt from public.notifications;

  return jsonb_build_object(
    'db_bytes', v_db_bytes,
    'db_limit_bytes', 524288000, -- 500 MB Supabase Free Plan limit
    'storage_bytes', v_storage_bytes,
    'storage_limit_bytes', 1073741824, -- 1 GB Supabase Free Plan limit
    'storage_files', v_storage_files,
    'profiles_count', v_profiles_cnt,
    'tasks_count', v_tasks_cnt,
    'submissions_count', v_subs_cnt,
    'ledger_count', v_ledger_cnt,
    'notifications_count', v_notif_cnt,
    'measured_at', now()
  );
end;
$$;

revoke all on function public.admin_get_usage_metrics() from public, anon;
grant execute on function public.admin_get_usage_metrics() to authenticated;


-- =============================================================================
-- HAT KHOROCH — MULTI-PLATFORM VIDEO WATCH & CREATOR CAMPAIGN SYSTEM (2026-11-20)
-- =============================================================================
-- Safe, idempotent migration integrating YouTube & Facebook Watch, VIP Point
-- Store (dual-balance Active/Bonus wallet purchase), Creator Campaign Studio,
-- Campaign Dashboard, and Admin Multi-Platform controls into existing Hat Khoroch
-- profiles, wallets, transaction_ledger, and notifications.
-- Zero existing user data or wallet balances are dropped.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. EXTEND TRANSACTION LEDGER TYPES FOR POINT STORE PURCHASES
-- -----------------------------------------------------------------------------
alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger
  add constraint transaction_ledger_transaction_type_check
  check (transaction_type in (
    'task_reward',
    'task_pending',
    'task_pending_reversal',
    'task_budget_reserve',
    'task_budget_refund',
    'referral_commission',
    'withdrawal',
    'withdrawal_reversal',
    'admin_adjustment',
    'deposit',
    'activation',
    'point_purchase'
  ));

-- -----------------------------------------------------------------------------
-- 2. PLATFORM CATEGORIES (SEPARATE YOUTUBE & FACEBOOK)
-- -----------------------------------------------------------------------------
create table if not exists public.platform_categories (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('YouTube', 'Facebook')),
  slug text not null unique,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.platform_categories (platform, slug, name, description, sort_order, is_active)
values
  ('YouTube', 'yt-tech-tutorial', 'Tech & Tutorial', 'প্রযুক্তি বিষয়ক শিক্ষা ও সফটওয়্যার টিউটোরিয়াল ভিডিও', 1, true),
  ('YouTube', 'yt-education', 'Education & Career', 'শিক্ষামূলক কন্টেন্ট, ক্যারিয়ার গাইড ও দক্ষতা উন্নয়ন', 2, true),
  ('YouTube', 'yt-creator-showcase', 'Creator Showcase', 'অনুমোদিত ক্রিয়েটর স্টোরি, ডকুমেন্টারি ও রিভিউ', 3, true),
  ('YouTube', 'yt-product-walkthrough', 'App & Product Demo', 'বৈধ অ্যাপ বা ডিজিটাল প্রোডাক্ট ব্যবহার নির্দেশিকা', 4, true),
  ('Facebook', 'fb-page-showcase', 'Brand & Page Showcase', 'ব্যবসায়িক পেজ পরিচিতি ও বৈধ ব্র্যান্ড কন্টেন্ট', 1, true),
  ('Facebook', 'fb-reel-story', 'Reels & Short Story', 'তথ্যবহুল ও সৃজনশীল ফেসবুক শর্ট ভিডিও', 2, true),
  ('Facebook', 'fb-community-guide', 'Community Guide', 'শিক্ষামূলক ও সচেতনতামূলক কমিউনিটি ভিডিও', 3, true),
  ('Facebook', 'fb-product-review', 'Product Walkthrough', 'বৈধ পণ্য বা সেবার ব্যবহারিক ডেমো ভিডিও', 4, true)
on conflict (slug) do update
  set platform = excluded.platform,
      name = excluded.name,
      description = excluded.description,
      sort_order = excluded.sort_order;

-- -----------------------------------------------------------------------------
-- 3. PLATFORM SETTINGS (PER-PLATFORM ISOLATED CONTROLS)
-- -----------------------------------------------------------------------------
create table if not exists public.platform_settings (
  platform text primary key check (platform in ('YouTube', 'Facebook')),
  is_enabled boolean not null default true,
  auto_play_default boolean not null default true,
  countdown_seconds integer not null default 5 check (countdown_seconds >= 2 and countdown_seconds <= 30),
  min_watch_seconds integer not null default 30 check (min_watch_seconds >= 10 and min_watch_seconds <= 600),
  min_campaign_points integer not null default 100 check (min_campaign_points >= 10),
  max_campaign_points integer not null default 50000 check (max_campaign_points >= min_campaign_points),
  allow_campaign_creation boolean not null default true,
  require_link_verification boolean not null default true,
  placement_options jsonb not null default '["Watch Feed Hero","Category Spotlight","Recommended Next"]'::jsonb,
  policy_notice text not null default 'নীতিমালা: ভিউ, লাইক, সাবস্ক্রাইব, ফলো, কমেন্ট বা শেয়ার কেনাবেচা সম্পূর্ণ নিষিদ্ধ। শুধুমাত্র বৈধ কন্টেন্ট রিভিউ ও শিক্ষামূলক ভিডিও অনুমোদিত।',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);

insert into public.platform_settings (
  platform, is_enabled, auto_play_default, countdown_seconds, min_watch_seconds,
  min_campaign_points, max_campaign_points, allow_campaign_creation, require_link_verification, placement_options, policy_notice
)
values
  (
    'YouTube',
    true,
    true,
    5,
    30,
    100,
    50000,
    true,
    true,
    '["YouTube Watch Feed","Tech & Education Spotlight","Auto-Play Queue"]'::jsonb,
    'YouTube নীতিমালা: ভিউ, লাইক, সাবস্ক্রাইব, কমেন্ট বা ওয়াচ-আওয়ার বিনিময়ে পয়েন্ট দেওয়া হয় না। শুধুমাত্র বৈধ কন্টেন্ট ও শিক্ষামূলক ভিডিও অনুমোদিত।'
  ),
  (
    'Facebook',
    true,
    true,
    5,
    30,
    100,
    50000,
    true,
    true,
    '["Facebook Watch Feed","Reels Spotlight","Creator Feed Featured"]'::jsonb,
    'Facebook নীতিমালা: ফলোয়ার, লাইক, শেয়ার, কমেন্ট বা কৃত্রিম ভিউ ক্যাম্পেইন সম্পূর্ণ নিষিদ্ধ। বৈধ ক্রিয়েটর প্রেজেন্টেশন ও রিভিউ অনুমোদিত।'
  )
on conflict (platform) do nothing;

-- -----------------------------------------------------------------------------
-- 4. POINT REWARD RULES (ADMIN-CONTROLLED & POLICY-COMPLIANT)
-- -----------------------------------------------------------------------------
create table if not exists public.point_reward_rules (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('YouTube', 'Facebook', 'Shared')),
  rule_slug text not null unique,
  title text not null,
  description text not null default '',
  points_per_action integer not null default 15 check (points_per_action >= 0),
  min_watch_seconds integer not null default 30 check (min_watch_seconds >= 5),
  daily_limit integer not null default 20 check (daily_limit >= 1),
  is_compliant boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.point_reward_rules (platform, rule_slug, title, description, points_per_action, min_watch_seconds, daily_limit, is_compliant, is_active)
values
  ('YouTube', 'yt-verified-watch', 'YouTube শিক্ষামূলক ভিডিও দেখা', 'অ্যাডমিন-অনুমোদিত YouTube ভিডিও ন্যূনতম সময় মনোযোগসহ দেখে সম্পন্ন করলে পয়েন্ট অর্জিত হয় (রিভিউ সাপেক্ষ)।', 20, 30, 25, true, true),
  ('YouTube', 'yt-content-qa', 'YouTube কন্টেন্ট মান যাচাই', 'ক্রিয়েটর ভিডিওর অডিও/ভিজ্যুয়াল মান ও শিক্ষণীয় দিক যাচাইয়ের বৈধ পয়েন্ট পুরস্কার।', 25, 45, 15, true, true),
  ('Facebook', 'fb-verified-watch', 'Facebook ক্রিয়েটর ভিডিও দেখা', 'অ্যাডমিন-অনুমোদিত Facebook ভিডিও নির্ধারিত সময় দেখে সম্পন্ন করলে পয়েন্ট পাওয়া যায়।', 20, 30, 25, true, true),
  ('Facebook', 'fb-showcase-review', 'Facebook প্রোডাক্ট ও পেজ রিভিউ', 'বৈধ ব্র্যান্ড বা পণ্যের পরিচিতি ভিডিও সম্পূর্ণ দেখার জন্য পয়েন্ট পুরস্কার।', 25, 40, 15, true, true)
on conflict (rule_slug) do nothing;

-- -----------------------------------------------------------------------------
-- 5. PLATFORM VIDEOS (ADMIN & CAMPAIGN VERIFIED VIDEOS PER PLATFORM)
-- -----------------------------------------------------------------------------
create table if not exists public.platform_videos (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('YouTube', 'Facebook')),
  category_id uuid references public.platform_categories(id) on delete set null,
  submitted_by uuid references public.profiles(id) on delete set null,
  title text not null,
  description text not null default '',
  video_url text not null,
  video_external_id text not null default '',
  thumbnail_url text not null default '',
  channel_or_page_name text not null default 'Hat Khoroch Verified Creator',
  duration_seconds integer not null default 60 check (duration_seconds >= 10),
  min_watch_seconds integer not null default 30 check (min_watch_seconds >= 10),
  points_reward integer not null default 20 check (points_reward >= 1),
  is_verified boolean not null default false,
  verification_method text not null default 'manual',
  verification_note text not null default '',
  status text not null default 'active' check (status in ('active', 'paused', 'pending_verification', 'rejected', 'removed')),
  is_featured boolean not null default false,
  report_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_videos_platform_status_idx on public.platform_videos (platform, status, created_at desc);

-- Seed starter verified educational/platform showcase videos when table is empty
insert into public.platform_videos (
  platform, category_id, title, description, video_url, video_external_id,
  thumbnail_url, channel_or_page_name, duration_seconds, min_watch_seconds,
  points_reward, is_verified, verification_method, verification_note, status, is_featured
)
select
  v.platform,
  c.id,
  v.title,
  v.description,
  v.video_url,
  v.video_external_id,
  v.thumbnail_url,
  v.channel_or_page_name,
  v.duration_seconds,
  v.min_watch_seconds,
  v.points_reward,
  true,
  v.verification_method,
  'Initial platform verified content',
  'active',
  true
from (
  values
    (
      'YouTube',
      'yt-tech-tutorial',
      'ফ্রিল্যান্সিং ও ডিজিটাল স্কিল পরিচিতি — নতুনদের গাইডলাইন',
      'অনলাইন কাজের মৌলিক ধারণা, সময় ব্যবস্থাপনা এবং নিরাপদ ডিজিটাল প্ল্যাটফর্ম ব্যবহারের নির্দেশনা।',
      'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      'M7lc1UVf-VE',
      'https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg',
      'YouTube Developers',
      90,
      30,
      20,
      'oembed_seed'
    ),
    (
      'YouTube',
      'yt-education',
      'মোবাইল ওয়েব অ্যাপ ও নিরাপদ ডিজিটাল কর্মদক্ষতা টিউটোরিয়াল',
      'কীভাবে স্মার্টফোন ব্যবহার করে সৃজনশীল ডিজাইন ও ক্রিয়েটর কন্টেন্ট তৈরি করতে হয় তার অনুশীলনমূলক পাঠ।',
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      'aqz-KE-bpKQ',
      'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
      'Blender Foundation Showcase',
      120,
      30,
      25,
      'oembed_seed'
    ),
    (
      'Facebook',
      'fb-page-showcase',
      'ফেসবুক ক্রিয়েটর পেজ প্রেজেন্টেশন ও ডিজিটাল বিজনেস পরিচিতি',
      'বৈধ ফেসবুক ক্রিয়েটর পেজের গঠন, কন্টেন্ট পরিকল্পনা এবং নিরাপদ কমিউনিটি গাইডলাইন সম্পর্কিত ভিডিও।',
      'https://www.facebook.com/facebook/videos/10153231379946729/',
      '10153231379946729',
      '/icons/referral-banner-hero.jpg',
      'Meta Official Showcase',
      75,
      30,
      20,
      'facebook_url_seed'
    )
) as v(platform, cat_slug, title, description, video_url, video_external_id, thumbnail_url, channel_or_page_name, duration_seconds, min_watch_seconds, points_reward, verification_method)
join public.platform_categories c on c.slug = v.cat_slug
where not exists (select 1 from public.platform_videos);

-- -----------------------------------------------------------------------------
-- 6. USER POINT WALLETS & POINT TRANSACTIONS
-- -----------------------------------------------------------------------------
create table if not exists public.user_point_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  available_points integer not null default 0 check (available_points >= 0),
  pending_points integer not null default 0 check (pending_points >= 0),
  used_points integer not null default 0 check (used_points >= 0),
  purchased_points integer not null default 0 check (purchased_points >= 0),
  lifetime_earned_points integer not null default 0 check (lifetime_earned_points >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null default 'Shared' check (platform in ('YouTube', 'Facebook', 'Shared')),
  tx_type text not null check (tx_type in (
    'watch_pending',
    'watch_approved',
    'watch_rejected',
    'package_purchase',
    'campaign_spend',
    'campaign_refund',
    'admin_adjustment'
  )),
  points_delta integer not null,
  balance_bucket text not null default 'available' check (balance_bucket in ('available', 'pending', 'used', 'purchased')),
  description text not null default '',
  reference_id uuid,
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create index if not exists point_transactions_user_idx on public.point_transactions (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 7. VIP POINT PACKAGES (ADMIN-MANAGED, BOUGHT FROM ACTIVE OR BONUS WALLET)
-- -----------------------------------------------------------------------------
create table if not exists public.point_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tagline text not null default '',
  points integer not null check (points > 0),
  bonus_points integer not null default 0 check (bonus_points >= 0),
  price_paisa bigint not null check (price_paisa > 0),
  sort_order integer not null default 0,
  is_popular boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.point_packages (name, tagline, points, bonus_points, price_paisa, sort_order, is_popular, is_active)
select v.name, v.tagline, v.points, v.bonus_points, v.price_paisa, v.sort_order, v.is_popular, true
from (
  values
    ('Starter Pack', 'প্রথম ক্যাম্পেইনের জন্য সাশ্রয়ী প্যাক', 100, 10, 2500, 1, false),
    ('Creator Pack', 'জনপ্রিয় স্ট্যান্ডার্ড ক্রিয়েটর প্যাক', 500, 75, 11000, 2, true),
    ('Growth Studio', 'বড় ক্যাম্পেইনের জন্য বোনাস প্যাক', 1200, 250, 24000, 3, false),
    ('Pro Network', 'সর্বোচ্চ ভ্যালু ক্রিয়েটর প্যাকেজ', 3000, 750, 55000, 4, false)
) as v(name, tagline, points, bonus_points, price_paisa, sort_order, is_popular)
where not exists (select 1 from public.point_packages);

-- -----------------------------------------------------------------------------
-- 8. VIDEO WATCH SESSIONS (ANTI-DUPLICATE & FRAUD VERIFICATION)
-- -----------------------------------------------------------------------------
create table if not exists public.video_watch_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_id uuid not null references public.platform_videos(id) on delete cascade,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  watched_seconds integer not null default 0 check (watched_seconds >= 0),
  required_seconds integer not null default 30 check (required_seconds >= 5),
  points_awarded integer not null default 0 check (points_awarded >= 0),
  status text not null default 'started' check (status in ('started', 'pending_review', 'approved', 'rejected', 'fraud_flagged')),
  idempotency_key text unique,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  unique (user_id, video_id)
);

create index if not exists video_watch_sessions_user_idx on public.video_watch_sessions (user_id, created_at desc);
create index if not exists video_watch_sessions_status_idx on public.video_watch_sessions (status, created_at desc);

create table if not exists public.video_reports (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.platform_videos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  reason text not null,
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (video_id, user_id)
);

-- -----------------------------------------------------------------------------
-- 9. CREATOR CAMPAIGNS, BUDGETS, EVENTS & REVIEWS
-- -----------------------------------------------------------------------------
create table if not exists public.creator_campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  category_id uuid references public.platform_categories(id) on delete set null,
  campaign_name text not null,
  description text not null default '',
  video_url text not null,
  video_external_id text not null default '',
  verified_title text not null default '',
  verified_thumbnail_url text not null default '',
  verified_channel_or_page text not null default '',
  duration_days integer not null default 7 check (duration_days >= 1 and duration_days <= 90),
  placement text not null default 'Watch Feed',
  target_audience text not null default 'All Verified Members',
  total_budget_points integer not null check (total_budget_points > 0),
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'running', 'paused', 'completed', 'rejected', 'cancelled')),
  is_verified_link boolean not null default false,
  started_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists creator_campaigns_user_platform_idx on public.creator_campaigns (user_id, platform, created_at desc);
create index if not exists creator_campaigns_status_idx on public.creator_campaigns (platform, status, created_at desc);

create table if not exists public.campaign_budgets (
  campaign_id uuid primary key references public.creator_campaigns(id) on delete cascade,
  total_points integer not null check (total_points >= 0),
  used_points integer not null default 0 check (used_points >= 0),
  remaining_points integer not null check (remaining_points >= 0),
  refunded_points integer not null default 0 check (refunded_points >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.campaign_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_campaigns(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  event_type text not null,
  points_used integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists campaign_events_campaign_idx on public.campaign_events (campaign_id, created_at desc);

create table if not exists public.campaign_reviews (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_campaigns(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('approve', 'reject', 'pause', 'resume', 'cancel', 'complete')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 10. POLICY SAFETY CHECK HELPER (NO ARTIFICIAL ENGAGEMENT)
-- -----------------------------------------------------------------------------
create or replace function public.is_compliant_campaign_text(p_text text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_text, '') !~* '(buy\s+(views|likes|subscribers|followers|comments|shares)|view\s+exchange|sub\s*4\s*sub|follow\s*4\s*follow|like\s*4\s*like|fake\s+(views|followers|subscribers|likes)|watch\s*hour\s*bot|ভিউ\s*কিনুন|সাবস্ক্রাইবার\s*কিনুন|ফলোয়ার\s*কিনুন|লাইক\s*কিনুন)';
$$;

-- -----------------------------------------------------------------------------
-- 11. ROW LEVEL SECURITY & GRANTS
-- -----------------------------------------------------------------------------
alter table public.platform_categories enable row level security;
alter table public.platform_settings enable row level security;
alter table public.point_reward_rules enable row level security;
alter table public.platform_videos enable row level security;
alter table public.user_point_wallets enable row level security;
alter table public.point_transactions enable row level security;
alter table public.point_packages enable row level security;
alter table public.video_watch_sessions enable row level security;
alter table public.video_reports enable row level security;
alter table public.creator_campaigns enable row level security;
alter table public.campaign_budgets enable row level security;
alter table public.campaign_events enable row level security;
alter table public.campaign_reviews enable row level security;

grant select on table
  public.platform_categories,
  public.platform_settings,
  public.point_reward_rules,
  public.platform_videos,
  public.user_point_wallets,
  public.point_transactions,
  public.point_packages,
  public.video_watch_sessions,
  public.video_reports,
  public.creator_campaigns,
  public.campaign_budgets,
  public.campaign_events,
  public.campaign_reviews
to authenticated;

-- Public/Authenticated read policies
drop policy if exists platform_categories_select on public.platform_categories;
create policy platform_categories_select on public.platform_categories
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists platform_categories_admin_all on public.platform_categories;
create policy platform_categories_admin_all on public.platform_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists platform_settings_select on public.platform_settings;
create policy platform_settings_select on public.platform_settings
  for select to authenticated using (true);

drop policy if exists platform_settings_admin_all on public.platform_settings;
create policy platform_settings_admin_all on public.platform_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists point_reward_rules_select on public.point_reward_rules;
create policy point_reward_rules_select on public.point_reward_rules
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists point_reward_rules_admin_all on public.point_reward_rules;
create policy point_reward_rules_admin_all on public.point_reward_rules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists platform_videos_select on public.platform_videos;
create policy platform_videos_select on public.platform_videos
  for select to authenticated using (status = 'active' or submitted_by = auth.uid() or public.is_admin());

drop policy if exists platform_videos_admin_all on public.platform_videos;
create policy platform_videos_admin_all on public.platform_videos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists user_point_wallets_select on public.user_point_wallets;
create policy user_point_wallets_select on public.user_point_wallets
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists point_transactions_select on public.point_transactions;
create policy point_transactions_select on public.point_transactions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists point_packages_select on public.point_packages;
create policy point_packages_select on public.point_packages
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists point_packages_admin_all on public.point_packages;
create policy point_packages_admin_all on public.point_packages
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists video_watch_sessions_select on public.video_watch_sessions;
create policy video_watch_sessions_select on public.video_watch_sessions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists video_reports_select on public.video_reports;
create policy video_reports_select on public.video_reports
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists video_reports_admin_all on public.video_reports;
create policy video_reports_admin_all on public.video_reports
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists creator_campaigns_select on public.creator_campaigns;
create policy creator_campaigns_select on public.creator_campaigns
  for select to authenticated using (user_id = auth.uid() or status = 'running' or public.is_admin());

drop policy if exists campaign_budgets_select on public.campaign_budgets;
create policy campaign_budgets_select on public.campaign_budgets
  for select to authenticated using (
    exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id and (c.user_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists campaign_events_select on public.campaign_events;
create policy campaign_events_select on public.campaign_events
  for select to authenticated using (
    exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id and (c.user_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists campaign_reviews_select on public.campaign_reviews;
create policy campaign_reviews_select on public.campaign_reviews
  for select to authenticated using (
    exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id and (c.user_id = auth.uid() or public.is_admin())
    )
  );

-- Direct write privileges locked down; mutations happen through SECURITY DEFINER RPCs or Admin RLS
revoke insert, update, delete on table
  public.user_point_wallets,
  public.point_transactions,
  public.video_watch_sessions,
  public.creator_campaigns,
  public.campaign_budgets,
  public.campaign_events,
  public.campaign_reviews
from public, anon, authenticated;

grant insert, update, delete on table
  public.platform_categories,
  public.platform_settings,
  public.point_reward_rules,
  public.platform_videos,
  public.point_packages,
  public.video_reports
to authenticated;

-- -----------------------------------------------------------------------------
-- 12. RPC: INIT POINT WALLET & MULTI-PLATFORM USER SUMMARY
-- -----------------------------------------------------------------------------
create or replace function public.get_or_init_point_wallet()
returns public.user_point_wallets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.user_point_wallets%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  insert into public.user_point_wallets (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;

  select * into v_row from public.user_point_wallets where user_id = v_uid;
  return v_row;
end;
$$;

revoke all on function public.get_or_init_point_wallet() from public, anon;
grant execute on function public.get_or_init_point_wallet() to authenticated;

create or replace function public.get_multi_platform_user_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_pw public.user_point_wallets%rowtype;
  v_w public.wallets%rowtype;
  v_active_paisa bigint := 0;
  v_refer_paisa bigint := 0;
  v_available_paisa bigint := 0;
  v_completed_watches integer := 0;
  v_total_campaigns integer := 0;
  v_running_campaigns integer := 0;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  insert into public.user_point_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  select * into v_pw from public.user_point_wallets where user_id = v_uid;

  select * into v_w from public.wallets where user_id = v_uid;
  if found then
    v_available_paisa := greatest(0, coalesce(v_w.available_balance, 0));
    v_active_paisa := greatest(0, coalesce(v_w.active_balance, 0));
    v_refer_paisa := greatest(0, coalesce(v_w.refer_balance, 0));
    -- Legacy reconciliation when refer_balance was not separated yet
    if v_refer_paisa = 0 and v_available_paisa > v_active_paisa then
      v_refer_paisa := v_available_paisa - v_active_paisa;
    end if;
    if v_available_paisa < (v_active_paisa + v_refer_paisa) then
      v_available_paisa := v_active_paisa + v_refer_paisa;
    end if;
  end if;

  select count(*)::integer into v_completed_watches
  from public.video_watch_sessions
  where user_id = v_uid and status in ('pending_review', 'approved');

  select
    count(*)::integer,
    count(*) filter (where status = 'running')::integer
  into v_total_campaigns, v_running_campaigns
  from public.creator_campaigns
  where user_id = v_uid;

  return jsonb_build_object(
    'available_points', v_pw.available_points,
    'pending_points', v_pw.pending_points,
    'used_points', v_pw.used_points,
    'purchased_points', v_pw.purchased_points,
    'lifetime_earned_points', v_pw.lifetime_earned_points,
    'active_balance_paisa', v_active_paisa,
    'bonus_balance_paisa', v_refer_paisa,
    'available_balance_paisa', v_available_paisa,
    'completed_tasks', v_completed_watches,
    'completed_watches', v_completed_watches,
    'total_campaigns', v_total_campaigns,
    'running_campaigns', v_running_campaigns
  );
end;
$$;

revoke all on function public.get_multi_platform_user_summary() from public, anon;
grant execute on function public.get_multi_platform_user_summary() to authenticated;

-- -----------------------------------------------------------------------------
-- 13. RPC: DUAL-BALANCE ATOMIC POINT PACKAGE PURCHASE (ACTIVE OR BONUS BALANCE)
-- -----------------------------------------------------------------------------
create or replace function public.purchase_point_package(
  p_package_id uuid,
  p_balance_source text,
  p_client_tx_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_pkg public.point_packages%rowtype;
  v_w public.wallets%rowtype;
  v_active bigint := 0;
  v_refer bigint := 0;
  v_avail bigint := 0;
  v_total_points integer := 0;
  v_tx_key text;
  v_ledger_idem text;
  v_point_idem text;
  v_source_label text;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if p_package_id is null then raise exception 'package_required'; end if;
  if p_balance_source is null or p_balance_source not in ('active', 'bonus') then
    raise exception 'invalid_balance_source';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned then
    raise exception 'account_banned_or_missing';
  end if;

  select * into v_pkg from public.point_packages where id = p_package_id and is_active = true;
  if not found then
    raise exception 'package_not_found_or_inactive';
  end if;

  v_total_points := coalesce(v_pkg.points, 0) + coalesce(v_pkg.bonus_points, 0);
  if coalesce(v_pkg.price_paisa, 0) <= 0 or v_total_points <= 0 then
    raise exception 'invalid_package';
  end if;

  v_tx_key := coalesce(nullif(trim(p_client_tx_key), ''), v_uid::text || ':' || p_package_id::text || ':' || extract(epoch from now())::bigint::text);
  v_ledger_idem := 'point-purchase-wallet:' || v_tx_key;
  v_point_idem := 'point-purchase-pts:' || v_tx_key;

  insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
  values (v_uid, 0, 0, 0, 0, 0)
  on conflict (user_id) do nothing;

  -- Acquire row lock BEFORE idempotency check to serialize concurrent duplicate calls
  select * into v_w from public.wallets where user_id = v_uid for update;

  if exists (select 1 from public.transaction_ledger where idempotency_key = v_ledger_idem)
     or exists (select 1 from public.point_transactions where idempotency_key = v_point_idem) then
    return public.get_multi_platform_user_summary();
  end if;

  v_avail := greatest(0, coalesce(v_w.available_balance, 0));
  v_active := greatest(0, coalesce(v_w.active_balance, 0));
  v_refer := greatest(0, coalesce(v_w.refer_balance, 0));
  if v_refer = 0 and v_avail > v_active then
    v_refer := v_avail - v_active;
  end if;
  if v_avail < (v_active + v_refer) then
    v_avail := v_active + v_refer;
  end if;

  if v_active < v_pkg.price_paisa and v_refer < v_pkg.price_paisa then
    raise exception 'insufficient_all_balances';
  end if;

  if p_balance_source = 'active' then
    if v_active < v_pkg.price_paisa then
      raise exception 'insufficient_active_balance';
    end if;
    v_active := v_active - v_pkg.price_paisa;
    v_source_label := 'Active Balance (কারেন্ট ব্যালেন্স)';
  else
    if v_refer < v_pkg.price_paisa then
      raise exception 'insufficient_bonus_balance';
    end if;
    v_refer := v_refer - v_pkg.price_paisa;
    v_source_label := 'Bonus Balance (বোনাস/রেফার ব্যালেন্স)';
  end if;

  v_avail := greatest(0, v_active + v_refer);

  update public.wallets
  set active_balance = v_active,
      refer_balance = v_refer,
      available_balance = v_avail,
      updated_at = now()
  where user_id = v_uid;

  insert into public.transaction_ledger (
    user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    -v_pkg.price_paisa,
    'available',
    'point_purchase',
    'VIP Point Store (' || v_pkg.name || ' - ' || v_total_points || ' pts) · ' || v_source_label,
    v_pkg.id,
    v_ledger_idem
  )
  on conflict (idempotency_key) do nothing;

  insert into public.user_point_wallets (
    user_id, available_points, pending_points, used_points, purchased_points, lifetime_earned_points, updated_at
  )
  values (
    v_uid, v_total_points, 0, 0, v_total_points, v_total_points, now()
  )
  on conflict (user_id) do update
  set available_points = public.user_point_wallets.available_points + v_total_points,
      purchased_points = public.user_point_wallets.purchased_points + v_total_points,
      lifetime_earned_points = public.user_point_wallets.lifetime_earned_points + v_total_points,
      updated_at = now();

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    'Shared',
    'package_purchase',
    v_total_points,
    'purchased',
    v_pkg.name || ' ক্রয় (' || v_source_label || ' থেকে ৳' || (v_pkg.price_paisa::numeric / 100)::text || ')',
    v_pkg.id,
    v_point_idem
  )
  on conflict (idempotency_key) do nothing;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'VIP পয়েন্ট ক্রয় সফল হয়েছে',
    v_pkg.name || ' থেকে ' || v_total_points || ' পয়েন্ট (' || v_source_label || ') আপনার পয়েন্ট ওয়ালেটে যুক্ত হয়েছে।'
  );

  return public.get_multi_platform_user_summary();
end;
$$;

revoke all on function public.purchase_point_package(uuid, text, text) from public, anon;
grant execute on function public.purchase_point_package(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 14. RPC: WATCH & EARN (ANTI-DUPLICATE SESSION START, COMPLETE & REPORT)
-- -----------------------------------------------------------------------------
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
  v_elapsed_real integer := 0;
  v_safe_watched integer := 0;
  v_idem text;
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

  -- Server-side anti-cheat: verify actual wall clock time elapsed since started_at
  v_elapsed_real := greatest(0, floor(extract(epoch from (now() - v_sess.started_at)))::integer);
  v_safe_watched := least(greatest(0, coalesce(p_watched_seconds, 0)), v_elapsed_real + 3);

  if v_safe_watched < v_sess.required_seconds then
    raise exception 'insufficient_watch_time';
  end if;

  v_idem := 'watch-pending:' || v_sess.id::text;

  update public.video_watch_sessions
  set watched_seconds = v_safe_watched,
      status = 'pending_review',
      completed_at = now()
  where id = v_sess.id;

  insert into public.user_point_wallets (user_id, pending_points, updated_at)
  values (v_uid, v_sess.points_awarded, now())
  on conflict (user_id) do update
  set pending_points = public.user_point_wallets.pending_points + v_sess.points_awarded,
      updated_at = now();

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    v_sess.platform,
    'watch_pending',
    v_sess.points_awarded,
    'pending',
    v_sess.platform || ' ভিডিও দেখা সম্পন্ন (যাচাই অপেক্ষমাণ): ' || left(v_video.title, 70),
    v_sess.id,
    v_idem
  )
  on conflict (idempotency_key) do nothing;

  return jsonb_build_object(
    'status', 'pending_review',
    'points_awarded', v_sess.points_awarded,
    'watched_seconds', v_safe_watched
  );
end;
$$;

revoke all on function public.complete_video_watch_session(uuid, integer) from public, anon;
grant execute on function public.complete_video_watch_session(uuid, integer) to authenticated;

create or replace function public.report_platform_video(
  p_video_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_video public.platform_videos%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if length(trim(coalesce(p_reason, ''))) < 4 then raise exception 'report_reason_required'; end if;

  select * into v_video from public.platform_videos where id = p_video_id;
  if not found then raise exception 'video_not_found'; end if;

  insert into public.video_reports (video_id, user_id, platform, reason)
  values (p_video_id, v_uid, v_video.platform, left(trim(p_reason), 400))
  on conflict (video_id, user_id) do update
    set reason = excluded.reason;

  update public.platform_videos
  set report_count = (select count(*)::integer from public.video_reports where video_id = p_video_id),
      updated_at = now()
  where id = p_video_id;
end;
$$;

revoke all on function public.report_platform_video(uuid, text) from public, anon;
grant execute on function public.report_platform_video(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 15. RPC: CREATOR CAMPAIGN STUDIO LAUNCH & OWNER CANCEL/REFUND
-- -----------------------------------------------------------------------------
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
  p_is_verified_link boolean default true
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

  if length(trim(coalesce(p_campaign_name, ''))) < 4 then raise exception 'campaign_name_too_short'; end if;
  if length(trim(coalesce(p_video_url, ''))) < 8 then raise exception 'video_url_required'; end if;
  if coalesce(p_duration_days, 0) < 1 or coalesce(p_duration_days, 0) > 90 then raise exception 'invalid_duration_days'; end if;

  if found then
    if coalesce(p_budget_points, 0) < v_ps.min_campaign_points or coalesce(p_budget_points, 0) > v_ps.max_campaign_points then
      raise exception 'campaign_budget_out_of_range';
    end if;
  elsif coalesce(p_budget_points, 0) < 10 then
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

  if v_pw.available_points < p_budget_points then
    raise exception 'insufficient_points';
  end if;

  update public.user_point_wallets
  set available_points = available_points - p_budget_points,
      used_points = used_points + p_budget_points,
      updated_at = now()
  where user_id = v_uid;

  insert into public.creator_campaigns (
    user_id, platform, category_id, campaign_name, description,
    video_url, video_external_id, verified_title, verified_thumbnail_url, verified_channel_or_page,
    duration_days, placement, target_audience, total_budget_points,
    status, is_verified_link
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
    left(coalesce(nullif(trim(p_placement), ''), 'Watch Feed'), 80),
    left(coalesce(nullif(trim(p_target_audience), ''), 'All Verified Members'), 160),
    p_budget_points,
    'pending_approval',
    coalesce(p_is_verified_link, false)
  )
  returning id into v_campaign_id;

  insert into public.campaign_budgets (campaign_id, total_points, used_points, remaining_points, refunded_points)
  values (v_campaign_id, p_budget_points, 0, p_budget_points, 0);

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    p_platform,
    'campaign_spend',
    -p_budget_points,
    'used',
    p_platform || ' ক্যাম্পেইন লঞ্চ বাজেট: ' || left(trim(p_campaign_name), 80),
    v_campaign_id,
    'campaign-launch:' || v_campaign_id::text
  );

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (
    v_campaign_id,
    v_uid,
    p_platform,
    'campaign_submitted',
    0,
    jsonb_build_object('budget_points', p_budget_points, 'duration_days', p_duration_days)
  );

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    p_platform || ' ক্যাম্পেইন জমা হয়েছে',
    'আপনার "' || left(trim(p_campaign_name), 50) || '" ক্যাম্পেইন (' || p_budget_points || ' পয়েন্ট) অ্যাডমিন অনুমোদনের জন্য পাঠানো হয়েছে।'
  );

  return v_campaign_id;
end;
$$;

revoke all on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean) from public, anon;
grant execute on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean) to authenticated;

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

-- -----------------------------------------------------------------------------
-- 16. ADMIN RPCS: CAMPAIGN REVIEW, WATCH SESSION REVIEW, POINT ADJUSTMENT
-- -----------------------------------------------------------------------------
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

    -- Publish or reactivate linked video in the platform watch feed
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
        'Approved campaign #' || left(v_camp.id::text, 8),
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
  values (p_campaign_id, v_admin, v_camp.platform, 'admin_' || p_action, 0, jsonb_build_object('note', v_clean_note, 'refunded_points', v_refund, 'completed_views', v_completed_views));

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (v_admin, 'creator_campaign_' || p_action, 'creator_campaigns', p_campaign_id, jsonb_build_object('platform', v_camp.platform, 'note', v_clean_note, 'refunded_points', v_refund, 'completed_views', v_completed_views));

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

  insert into public.notifications (user_id, title, body)
  values (
    p_user_id,
    case when p_delta > 0 then 'অ্যাডমিন থেকে পয়েন্ট যোগ হয়েছে' else 'অ্যাডমিন পয়েন্ট সমন্বয় করেছেন' end,
    case
      when p_delta > 0 then 'আপনার পয়েন্ট ওয়ালেটে +' || p_delta::text || ' পয়েন্ট যোগ করা হয়েছে। নোট: ' || v_clean_note
      else 'আপনার পয়েন্ট ওয়ালেট থেকে ' || abs(p_delta)::text || ' পয়েন্ট সমন্বয় করা হয়েছে। নোট: ' || v_clean_note
    end
  );

  return v_pw;
end;
$$;

revoke all on function public.admin_manage_user_points(uuid, integer, text) from public, anon;
grant execute on function public.admin_manage_user_points(uuid, integer, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 17. SUPABASE REALTIME PUBLICATION FOR MULTI-PLATFORM TABLES
-- -----------------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.platform_categories;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.platform_settings;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.point_reward_rules;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.platform_videos;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.user_point_wallets;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.point_transactions;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.point_packages;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.video_watch_sessions;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.creator_campaigns;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.campaign_budgets;
exception when others then null;
end $$;

-- =============================================================================
-- VIEW BOOSTER SCALE, INSTANT WATCH CREDIT & CAMPAIGN AUTO-LAUNCH PATCH
-- =============================================================================
update public.platform_settings
set max_campaign_points = greatest(max_campaign_points, 1000000),
    min_campaign_points = least(min_campaign_points, 100),
    updated_at = now()
where platform in ('YouTube', 'Facebook');

alter table public.creator_campaigns
  add column if not exists target_views integer not null default 10,
  add column if not exists watch_duration_seconds integer not null default 30,
  add column if not exists delivered_views integer not null default 0;

alter table public.platform_videos
  add column if not exists campaign_id uuid references public.creator_campaigns(id) on delete set null;

update public.platform_videos
set points_reward = 30,
    min_watch_seconds = 30,
    updated_at = now()
where verification_method in ('oembed_seed', 'facebook_url_seed')
  and points_reward < 30;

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
  if not coalesce(v_profile.is_activated, false) then raise exception 'activation_required'; end if;

  select * into v_ps from public.platform_settings where platform = p_platform;
  if found and not coalesce(v_ps.is_enabled, true) then
    raise exception 'platform_disabled';
  end if;
  if found and not v_ps.allow_campaign_creation then
    raise exception 'campaign_creation_disabled';
  end if;
  if found and v_ps.require_link_verification and not coalesce(p_is_verified_link, false) then
    raise exception 'link_verification_required';
  end if;

  if length(trim(coalesce(p_campaign_name, ''))) < 2 then raise exception 'campaign_name_too_short'; end if;
  if length(trim(coalesce(p_video_url, ''))) < 8 then raise exception 'video_url_required'; end if;
  if p_platform = 'YouTube' and not (trim(p_video_url) ~* '^https?://([a-z0-9-]+\.)?(youtube\.com|youtu\.be)/') then
    raise exception 'invalid_video_url';
  end if;
  if p_platform = 'Facebook' and not (trim(p_video_url) ~* '^https?://([a-z0-9-]+\.)?(facebook\.com|fb\.watch|fb\.gg|fb\.com)/') then
    raise exception 'invalid_video_url';
  end if;
  if coalesce(p_duration_days, 0) < 1 or coalesce(p_duration_days, 0) > 90 then raise exception 'invalid_duration_days'; end if;

  if found then
    if v_clean_budget < v_ps.min_campaign_points or v_clean_budget > greatest(v_ps.max_campaign_points, 1000000) then
      raise exception 'campaign_budget_out_of_range';
    end if;
  elsif v_clean_budget < 10 then
    raise exception 'campaign_budget_out_of_range';
  end if;

  if p_category_id is not null then
    select * into v_cat from public.platform_categories where id = p_category_id and platform = p_platform and is_active = true;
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

  -- Prevent accidental double-submit / retry duplicate deduction within 10s
  select c.id into v_campaign_id
  from public.creator_campaigns c
  where c.user_id = v_uid
    and c.platform = p_platform
    and c.video_url = trim(p_video_url)
    and c.total_budget_points = v_clean_budget
    and c.campaign_name = left(trim(p_campaign_name), 140)
    and c.created_at >= now() - interval '10 seconds'
  order by c.created_at desc
  limit 1;

  if v_campaign_id is not null then
    return v_campaign_id;
  end if;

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

notify pgrst, 'reload schema';

-- ============================================================================
-- FINAL CLEANUP OF LEGACY TASKS/GAMING + 4-DIGIT BACKUP PIN RECOVERY
-- ============================================================================
create extension if not exists pgcrypto with schema extensions;

do $$
declare
  fn record;
begin
  for fn in
    select n.nspname, p.proname, pg_get_function_identity_arguments(p.oid) as args
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in (
        'submit_task',
        'admin_review_task_submission',
        'create_owner_task_request',
        'start_marketplace_task',
        'submit_marketplace_proof',
        'admin_review_marketplace_submission',
        'admin_review_owner_task',
        'internal_cancel_task_and_refund',
        'cancel_owner_task',
        'admin_toggle_task_status',
        'get_owner_task_dashboard',
        'admin_get_usage_metrics',
        'reset_password_with_pin',
        'update_admin_security_pin',
        'place_game_entry',
        'settle_game_session',
        'resolve_game_round',
        'spin_wheel',
        'play_game',
        'submit_game_score',
        'claim_game_reward',
        'admin_update_gaming_settings',
        'create_game_session'
      )
  loop
    execute format('drop function if exists %I.%I(%s) cascade;', fn.nspname, fn.proname, fn.args);
  end loop;
end $$;

do $$
begin
  drop policy if exists "Workers upload own task proofs" on storage.objects;
  drop policy if exists "Workers and admins view task proofs" on storage.objects;
  drop policy if exists "Workers and admins delete task proofs" on storage.objects;
exception when others then null;
end $$;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime drop table public.task_categories; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.task_types; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.tasks; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.task_participations; exception when others then null; end;
    begin alter publication supabase_realtime drop table public.task_submissions; exception when others then null; end;
  end if;
end $$;

drop table if exists public.task_participations cascade;
drop table if exists public.task_submissions cascade;
drop table if exists public.tasks cascade;
drop table if exists public.task_types cascade;
drop table if exists public.task_categories cascade;
drop table if exists public.public_game_sessions cascade;
drop table if exists public.public_gaming_system_settings cascade;
drop table if exists public.gaming_financial_ledger cascade;
drop table if exists public.game_entries cascade;
drop table if exists public.game_sessions cascade;
drop table if exists public.gaming_system_settings cascade;
drop table if exists public.games cascade;

alter table public.wallets drop column if exists sandbox_balance;
alter table public.profiles drop column if exists security_pin;

create table if not exists public.account_recovery_secrets (
  user_id uuid primary key references auth.users(id) on delete cascade,
  pin_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts >= 0),
  locked_until timestamptz,
  updated_at timestamptz not null default now()
);

alter table public.account_recovery_secrets enable row level security;
revoke all on table public.account_recovery_secrets from public, anon, authenticated;

create or replace function public.set_account_backup_pin(p_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_uid uuid := auth.uid();
  v_pin text;
  v_banned boolean := false;
begin
  if v_uid is null then raise exception 'not_authenticated'; end if;
  v_pin := translate(trim(coalesce(p_pin, '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_pin !~ '^\d{4}$' then raise exception 'invalid_pin_format'; end if;

  select coalesce(is_banned, false) into v_banned from public.profiles where id = v_uid;
  if v_banned then raise exception 'account_banned'; end if;

  insert into public.account_recovery_secrets (user_id, pin_hash, failed_attempts, locked_until, updated_at)
  values (v_uid, extensions.crypt(v_pin, extensions.gen_salt('bf', 8)), 0, null, now())
  on conflict (user_id) do update
  set pin_hash = excluded.pin_hash,
      failed_attempts = 0,
      locked_until = null,
      updated_at = now();
end;
$$;

revoke all on function public.set_account_backup_pin(text) from public, anon;
grant execute on function public.set_account_backup_pin(text) to authenticated;

create or replace function public.reset_user_password_with_pin(
  p_phone text,
  p_pin text,
  p_new_password text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_phone text;
  v_pin text;
  v_uid uuid;
  v_secret public.account_recovery_secrets%rowtype;
  v_attempts integer;
begin
  v_phone := regexp_replace(translate(trim(coalesce(p_phone, '')), '০১২৩৪৫৬৭৮৯', '0123456789'), '\D', '', 'g');
  if length(v_phone) = 15 and v_phone like '00880%' then
    v_phone := substring(v_phone from 5);
  elsif length(v_phone) = 13 and v_phone like '880%' then
    v_phone := substring(v_phone from 3);
  end if;
  if v_phone !~ '^01[3-9][0-9]{8}$' then raise exception 'invalid_phone_format'; end if;

  v_pin := translate(trim(coalesce(p_pin, '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_pin !~ '^\d{4}$' then raise exception 'invalid_pin_format'; end if;

  if length(coalesce(p_new_password, '')) < 8 then raise exception 'password_too_short'; end if;

  select u.id into v_uid
  from auth.users u
  join public.profiles p on p.id = u.id
  where coalesce(p.role, 'user') <> 'admin'
    and not coalesce(p.is_banned, false)
    and (
      p.phone = v_phone
      or lower(coalesce(u.email, '')) = lower(v_phone || '@hatkhoroch.app')
      or coalesce(u.phone, '') = ('+88' || v_phone)
    )
  limit 1;

  if v_uid is null then raise exception 'invalid_recovery_credentials'; end if;

  select * into v_secret from public.account_recovery_secrets where user_id = v_uid for update;
  if not found then raise exception 'invalid_recovery_credentials'; end if;
  if v_secret.locked_until is not null and v_secret.locked_until > now() then raise exception 'too_many_attempts'; end if;

  if extensions.crypt(v_pin, v_secret.pin_hash) <> v_secret.pin_hash then
    v_attempts := coalesce(v_secret.failed_attempts, 0) + 1;
    update public.account_recovery_secrets
    set failed_attempts = v_attempts,
        locked_until = case when v_attempts >= 5 then now() + interval '15 minutes' else null end,
        updated_at = now()
    where user_id = v_uid;
    if v_attempts >= 5 then raise exception 'too_many_attempts'; end if;
    raise exception 'invalid_recovery_credentials';
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_uid;

  update public.account_recovery_secrets
  set failed_attempts = 0, locked_until = null, updated_at = now()
  where user_id = v_uid;
end;
$$;

revoke all on function public.reset_user_password_with_pin(text, text, text) from public;
grant execute on function public.reset_user_password_with_pin(text, text, text) to anon, authenticated;

create or replace function public.reset_admin_password_with_pin(
  p_email text,
  p_pin text,
  p_new_password text
)
returns void
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_email text;
  v_pin text;
  v_uid uuid;
  v_secret public.account_recovery_secrets%rowtype;
  v_attempts integer;
begin
  v_email := lower(trim(coalesce(p_email, '')));
  if v_email = '' or position('@' in v_email) = 0 then raise exception 'invalid_email_format'; end if;

  v_pin := translate(trim(coalesce(p_pin, '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_pin !~ '^\d{4}$' then raise exception 'invalid_pin_format'; end if;

  if length(coalesce(p_new_password, '')) < 8 then raise exception 'password_too_short'; end if;

  select u.id into v_uid
  from auth.users u
  join public.profiles p on p.id = u.id
  where p.role = 'admin'
    and not coalesce(p.is_banned, false)
    and lower(coalesce(u.email, '')) = v_email
  limit 1;

  if v_uid is null then raise exception 'invalid_recovery_credentials'; end if;

  select * into v_secret from public.account_recovery_secrets where user_id = v_uid for update;
  if not found then raise exception 'invalid_recovery_credentials'; end if;
  if v_secret.locked_until is not null and v_secret.locked_until > now() then raise exception 'too_many_attempts'; end if;

  if extensions.crypt(v_pin, v_secret.pin_hash) <> v_secret.pin_hash then
    v_attempts := coalesce(v_secret.failed_attempts, 0) + 1;
    update public.account_recovery_secrets
    set failed_attempts = v_attempts,
        locked_until = case when v_attempts >= 5 then now() + interval '15 minutes' else null end,
        updated_at = now()
    where user_id = v_uid;
    if v_attempts >= 5 then raise exception 'too_many_attempts'; end if;
    raise exception 'invalid_recovery_credentials';
  end if;

  update auth.users
  set encrypted_password = extensions.crypt(p_new_password, extensions.gen_salt('bf')),
      email_confirmed_at = coalesce(email_confirmed_at, now()),
      updated_at = now()
  where id = v_uid;

  update public.account_recovery_secrets
  set failed_attempts = 0, locked_until = null, updated_at = now()
  where user_id = v_uid;
end;
$$;

revoke all on function public.reset_admin_password_with_pin(text, text, text) from public;
grant execute on function public.reset_admin_password_with_pin(text, text, text) to anon, authenticated;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_name text;
  v_phone text;
  v_ref_code text;
  v_att_token text;
  v_referrer_id uuid;
  v_new_code text;
  v_is_admin_signup boolean := false;
  v_raw_pin text;
begin
  v_is_admin_signup := (
    lower(coalesce(new.email, '')) = lower('nazimsat786@gmail.com')
    or (
      coalesce(new.raw_user_meta_data->>'requested_role', '') = 'admin'
      and not exists (select 1 from public.profiles where role = 'admin')
    )
  );

  v_name := left(
    coalesce(
      nullif(trim(new.raw_user_meta_data->>'full_name'), ''),
      case when v_is_admin_signup then 'Super Admin' else split_part(coalesce(new.email, ''), '@', 1) end,
      'ব্যবহারকারী'
    ),
    120
  );

  v_phone := regexp_replace(
    translate(coalesce(nullif(trim(new.raw_user_meta_data->>'phone'), ''), nullif(trim(new.phone), ''), ''), '০১২৩৪৫৬৭৮৯', '0123456789'),
    '\D', '', 'g'
  );
  if length(v_phone) = 15 and v_phone like '00880%' then
    v_phone := substring(v_phone from 5);
  elsif length(v_phone) = 13 and v_phone like '880%' then
    v_phone := substring(v_phone from 3);
  elsif v_phone = '' and coalesce(new.email, '') ~ '^01[3-9][0-9]{8}@hatkhoroch\.app$' then
    v_phone := split_part(new.email, '@', 1);
  end if;

  if v_phone !~ '^01[3-9][0-9]{8}$' or exists (select 1 from public.profiles where phone = v_phone and id <> new.id) then
    v_phone := null;
  end if;

  v_new_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));

  insert into public.profiles (id, full_name, phone, role, is_activated, is_banned, referral_code)
  values (
    new.id, v_name, v_phone,
    case when v_is_admin_signup then 'admin' else 'user' end,
    v_is_admin_signup, false, v_new_code
  )
  on conflict (id) do update
  set full_name = coalesce(nullif(trim(public.profiles.full_name), ''), excluded.full_name),
      phone = coalesce(nullif(trim(public.profiles.phone), ''), excluded.phone),
      role = case when v_is_admin_signup then 'admin' else public.profiles.role end,
      is_activated = case when v_is_admin_signup then true else public.profiles.is_activated end,
      referral_code = coalesce(nullif(trim(public.profiles.referral_code), ''), excluded.referral_code),
      updated_at = now();

  insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
  values (new.id, 0, 0, 0, 0, 0)
  on conflict (user_id) do nothing;

  if to_regclass('public.user_point_wallets') is not null then
    insert into public.user_point_wallets (user_id) values (new.id) on conflict (user_id) do nothing;
  end if;

  v_raw_pin := translate(trim(coalesce(new.raw_user_meta_data->>'backup_pin', '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  if v_raw_pin ~ '^\d{4}$' then
    insert into public.account_recovery_secrets (user_id, pin_hash, failed_attempts, locked_until, updated_at)
    values (new.id, extensions.crypt(v_raw_pin, extensions.gen_salt('bf', 8)), 0, null, now())
    on conflict (user_id) do update
    set pin_hash = excluded.pin_hash, failed_attempts = 0, locked_until = null, updated_at = now();
  end if;

  if coalesce(new.email, '') ~* '^01[3-9][0-9]{8}@hatkhoroch\.app$'
     or lower(coalesce(new.email, '')) = lower('nazimsat786@gmail.com')
     or v_is_admin_signup
     or (coalesce(new.raw_user_meta_data, '{}'::jsonb) ? 'backup_pin') then
    update auth.users
    set email_confirmed_at = case
          when coalesce(new.email, '') ~* '^01[3-9][0-9]{8}@hatkhoroch\.app$'
               or lower(coalesce(new.email, '')) = lower('nazimsat786@gmail.com')
               or v_is_admin_signup
          then coalesce(email_confirmed_at, now())
          else email_confirmed_at
        end,
        raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) - 'backup_pin' - 'requested_role'
    where id = new.id;
  end if;

  if not v_is_admin_signup then
    v_ref_code := regexp_replace(upper(trim(coalesce(new.raw_user_meta_data->>'referral_code', ''))), '^HK-', '');
    v_att_token := trim(coalesce(new.raw_user_meta_data->>'referral_attribution_token', ''));

    if v_ref_code <> '' then
      select id into v_referrer_id from public.profiles
      where upper(referral_code) = v_ref_code and id <> new.id
        and coalesce(phone, '') <> coalesce(v_phone, '__none__')
        and coalesce(is_banned, false) = false
      limit 1;

      if v_referrer_id is not null then
        insert into public.referral_relationships (referrer_id, referred_id, status)
        values (v_referrer_id, new.id, 'registered')
        on conflict (referred_id) do nothing;

        if v_att_token <> '' and to_regclass('public.referral_attributions') is not null then
          update public.referral_attributions
          set claimed_by = coalesce(claimed_by, new.id),
              claimed_at = coalesce(claimed_at, now())
          where attribution_token = v_att_token and referrer_id = v_referrer_id and claimed_by is null;
        end if;
      end if;
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

alter table public.profiles add column if not exists share_referral_identity boolean not null default true;

create table if not exists public.referral_attributions (
  id uuid primary key default gen_random_uuid(),
  attribution_token text not null unique,
  referral_code text not null,
  referrer_id uuid not null references public.profiles(id) on delete cascade,
  install_channel text not null default 'web' check (install_channel in ('web', 'pwa', 'apk', 'deep_link')),
  claimed_by uuid references public.profiles(id) on delete set null,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '7 days')
);

create index if not exists referral_attributions_referrer_idx on public.referral_attributions(referrer_id, created_at desc);

alter table public.referral_attributions enable row level security;
revoke all on public.referral_attributions from anon;
revoke insert, update, delete on public.referral_attributions from authenticated;
grant select on public.referral_attributions to authenticated;

drop policy if exists referral_attributions_select_own on public.referral_attributions;
create policy referral_attributions_select_own on public.referral_attributions
  for select to authenticated
  using (claimed_by = auth.uid() or referrer_id = auth.uid() or public.is_admin());

alter table public.support_settings add column if not exists project_name text default 'হাত খরচ';
alter table public.support_settings add column if not exists apk_latest_version text default '1.0.0';
alter table public.support_settings add column if not exists apk_version_code integer not null default 1;

create or replace function public.get_referral_invite_preview(p_code text)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := regexp_replace(upper(trim(coalesce(p_code, ''))), '^HK-', '');
  v_prof public.profiles%rowtype;
  v_comm bigint := 7500;
  v_sup public.support_settings%rowtype;
  v_inviter_visible boolean := false;
begin
  if v_code = '' then
    return jsonb_build_object('valid', false, 'reason', 'empty_code');
  end if;

  select * into v_prof
  from public.profiles
  where upper(referral_code) = v_code
    and coalesce(is_banned, false) = false
  limit 1;

  if not found then
    return jsonb_build_object('valid', false, 'referral_code', v_code, 'reason', 'not_found');
  end if;

  select coalesce(referral_commission_paisa, 7500) into v_comm
  from public.app_business_settings
  where id = 'primary';

  select * into v_sup from public.support_settings where id = 'primary';

  v_inviter_visible := coalesce(v_prof.share_referral_identity, true);

  return jsonb_build_object(
    'valid', true,
    'referral_code', v_prof.referral_code,
    'inviter_visible', v_inviter_visible,
    'inviter_name', case when v_inviter_visible then nullif(trim(v_prof.full_name), '') else null end,
    'inviter_avatar', case when v_inviter_visible then nullif(trim(v_prof.avatar_url), '') else null end,
    'bonus_paisa', coalesce(v_comm, 7500),
    'app_name', coalesce(nullif(trim(v_sup.project_name), ''), 'হাত খরচ'),
    'apk_download_url', coalesce(nullif(trim(v_sup.apk_download_url), ''), ''),
    'apk_latest_version', coalesce(nullif(trim(v_sup.apk_latest_version), ''), '1.0.0'),
    'apk_version_code', coalesce(v_sup.apk_version_code, 1)
  );
end;
$$;

revoke all on function public.get_referral_invite_preview(text) from public;
grant execute on function public.get_referral_invite_preview(text) to anon, authenticated;

create or replace function public.track_referral_visit(
  p_code text,
  p_channel text default 'web',
  p_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text := regexp_replace(upper(trim(coalesce(p_code, ''))), '^HK-', '');
  v_channel text := case when p_channel in ('web', 'pwa', 'apk', 'deep_link') then p_channel else 'web' end;
  v_token text := nullif(trim(coalesce(p_token, '')), '');
  v_referrer_id uuid;
begin
  if v_code = '' then
    return jsonb_build_object('valid', false, 'reason', 'empty_code');
  end if;

  select id into v_referrer_id
  from public.profiles
  where upper(referral_code) = v_code
    and coalesce(is_banned, false) = false
  limit 1;

  if v_referrer_id is null then
    return jsonb_build_object('valid', false, 'reason', 'not_found');
  end if;

  if v_token is null then
    v_token := 'ATT-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16));
  end if;

  insert into public.referral_attributions (
    attribution_token, referral_code, referrer_id, install_channel, expires_at
  ) values (
    v_token, v_code, v_referrer_id, v_channel, now() + interval '7 days'
  )
  on conflict (attribution_token) do update
  set install_channel = excluded.install_channel,
      expires_at = now() + interval '7 days'
  where public.referral_attributions.claimed_by is null;

  return jsonb_build_object(
    'valid', true,
    'referral_code', v_code,
    'install_channel', v_channel,
    'attribution_token', v_token
  );
end;
$$;

revoke all on function public.track_referral_visit(text, text, text) from public;
grant execute on function public.track_referral_visit(text, text, text) to anon, authenticated;

create or replace function public.claim_referral_code(
  p_referral_code text,
  p_attribution_token text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_me public.profiles%rowtype;
  v_ref public.profiles%rowtype;
  v_code text := regexp_replace(upper(trim(coalesce(p_referral_code, ''))), '^HK-', '');
  v_token text := nullif(trim(coalesce(p_attribution_token, '')), '');
  v_rel_id uuid;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;
  if v_code = '' then
    return jsonb_build_object('claimed', false, 'reason', 'empty_code');
  end if;

  select * into v_me from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found';
  end if;
  if coalesce(v_me.is_banned, false) then
    return jsonb_build_object('claimed', false, 'reason', 'account_banned');
  end if;
  if coalesce(v_me.is_activated, false) then
    return jsonb_build_object('claimed', false, 'reason', 'already_activated');
  end if;
  if v_me.created_at < now() - interval '24 hours' then
    return jsonb_build_object('claimed', false, 'reason', 'claim_window_expired');
  end if;

  if exists (select 1 from public.referral_relationships where referred_id = v_uid) then
    return jsonb_build_object('claimed', false, 'reason', 'already_referred');
  end if;

  select * into v_ref
  from public.profiles
  where upper(referral_code) = v_code
    and id <> v_uid
    and coalesce(phone, '') <> coalesce(nullif(v_me.phone, ''), '__none__')
    and coalesce(is_banned, false) = false
  limit 1;

  if not found then
    return jsonb_build_object('claimed', false, 'reason', 'invalid_or_self_referral');
  end if;

  insert into public.referral_relationships (referrer_id, referred_id, status)
  values (v_ref.id, v_uid, 'registered')
  on conflict (referred_id) do nothing
  returning id into v_rel_id;

  if v_rel_id is null then
    return jsonb_build_object('claimed', false, 'reason', 'already_referred');
  end if;

  if v_token is not null then
    update public.referral_attributions
    set claimed_by = v_uid,
        claimed_at = now()
    where attribution_token = v_token
      and referrer_id = v_ref.id
      and claimed_by is null;
  end if;

  return jsonb_build_object('claimed', true, 'referral_code', v_ref.referral_code);
end;
$$;

revoke all on function public.claim_referral_code(text, text) from public, anon;
grant execute on function public.claim_referral_code(text, text) to authenticated;

create or replace function public.update_referral_invite_privacy(p_allow boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_allow boolean := coalesce(p_allow, true);
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;

  update public.profiles
  set share_referral_identity = v_allow,
      updated_at = now()
  where id = v_uid;

  return jsonb_build_object('share_referral_identity', v_allow);
end;
$$;

revoke all on function public.update_referral_invite_privacy(boolean) from public, anon;
grant execute on function public.update_referral_invite_privacy(boolean) to authenticated;

-- Direct Campaign Publish + Admin Remove & Table Grants Patch
grant insert, update, delete on table
  public.platform_categories,
  public.platform_settings,
  public.point_reward_rules,
  public.platform_videos,
  public.point_packages,
  public.video_reports
to authenticated;

alter table public.campaign_reviews drop constraint if exists campaign_reviews_action_check;
alter table public.campaign_reviews
  add constraint campaign_reviews_action_check
  check (action in ('approve', 'reject', 'pause', 'resume', 'cancel', 'complete', 'remove'));

drop function if exists public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean) cascade;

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

-- Ensure active verified Facebook Watch videos & running campaigns stay live in platform_videos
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

-- =============================================================================
-- Permanent ID Level System, Per-Level Extra Target & Live Bonus Campaign
-- =============================================================================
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

-- ----------------------------------------------------------------------------
-- 16. ADMIN SUPPORT & FULL ACCOUNT TROUBLESHOOTING RPCs
-- ----------------------------------------------------------------------------
create or replace function public.admin_recover_user_account(
  p_user_id uuid,
  p_new_password text default null,
  p_new_pin text default null,
  p_unlock_lockout boolean default true,
  p_confirm_auth boolean default true,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions, auth
as $$
declare
  v_profile public.profiles%rowtype;
  v_pass text := coalesce(p_new_password, '');
  v_pin text := translate(trim(coalesce(p_new_pin, '')), '০১২৩৪৫৬৭৮৯', '0123456789');
  v_password_updated boolean := false;
  v_pin_updated boolean := false;
  v_lockout_cleared boolean := false;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if p_user_id is null then
    raise exception 'user_id_required';
  end if;

  select * into v_profile
  from public.profiles
  where id = p_user_id
  for update;

  if not found then
    raise exception 'user_not_found';
  end if;

  if coalesce(v_profile.role, 'user') = 'admin' then
    raise exception 'cannot_modify_admin_via_user_recovery';
  end if;

  if trim(v_pass) <> '' then
    if length(v_pass) < 8 then
      raise exception 'password_too_short';
    end if;

    update auth.users
    set encrypted_password = extensions.crypt(v_pass, extensions.gen_salt('bf')),
        email_confirmed_at = coalesce(email_confirmed_at, now()),
        banned_until = null,
        updated_at = now()
    where id = p_user_id;

    if not found then
      raise exception 'auth_user_not_found';
    end if;
    v_password_updated := true;
  elsif p_confirm_auth then
    update auth.users
    set email_confirmed_at = coalesce(email_confirmed_at, now()),
        banned_until = null,
        updated_at = now()
    where id = p_user_id;
  end if;

  if v_pin <> '' then
    if v_pin !~ '^\d{4}$' then
      raise exception 'invalid_pin_format';
    end if;

    insert into public.account_recovery_secrets (user_id, pin_hash, failed_attempts, locked_until, updated_at)
    values (p_user_id, extensions.crypt(v_pin, extensions.gen_salt('bf', 8)), 0, null, now())
    on conflict (user_id) do update
    set pin_hash = excluded.pin_hash,
        failed_attempts = 0,
        locked_until = null,
        updated_at = now();

    v_pin_updated := true;
    v_lockout_cleared := true;
  elsif p_unlock_lockout then
    update public.account_recovery_secrets
    set failed_attempts = 0,
        locked_until = null,
        updated_at = now()
    where user_id = p_user_id;
    v_lockout_cleared := true;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'admin_recover_user_account',
    'profile',
    p_user_id,
    jsonb_build_object(
      'password_updated', v_password_updated,
      'pin_updated', v_pin_updated,
      'lockout_cleared', v_lockout_cleared,
      'auth_confirmed', p_confirm_auth,
      'note', left(coalesce(p_note, ''), 300)
    )
  );

  insert into public.notifications (user_id, title, body)
  values (
    p_user_id,
    'অ্যাকাউন্ট রিকভারি সম্পন্ন',
    case
      when v_password_updated and v_pin_updated then 'অ্যাডমিন আপনার লগইন পাসওয়ার্ড ও ৪-ডিজিট ব্যাকআপ পিন রিসেট করে দিয়েছেন।'
      when v_password_updated then 'অ্যাডমিন আপনার লগইন পাসওয়ার্ড রিসেট করে দিয়েছেন। নতুন পাসওয়ার্ড দিয়ে লগইন করুন।'
      when v_pin_updated then 'অ্যাডমিন আপনার ৪-ডিজিট ব্যাকআপ পিন আপডেট ও রিকভারি লক আনলক করে দিয়েছেন।'
      else 'অ্যাডমিন আপনার অ্যাকাউন্টের লগইন ও রিকভারি স্ট্যাটাস সচল করে দিয়েছেন।'
    end
  );

  return jsonb_build_object(
    'success', true,
    'user_id', p_user_id,
    'password_updated', v_password_updated,
    'pin_updated', v_pin_updated,
    'lockout_cleared', v_lockout_cleared
  );
end;
$$;

revoke all on function public.admin_recover_user_account(uuid, text, text, boolean, boolean, text) from public, anon;
grant execute on function public.admin_recover_user_account(uuid, text, text, boolean, boolean, text) to authenticated;

create or replace function public.admin_update_user_profile(
  p_user_id uuid,
  p_full_name text,
  p_phone text,
  p_is_activated boolean,
  p_is_banned boolean,
  p_payment_provider text default null,
  p_payment_number text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean_phone text;
  v_clean_pay text;
  v_prov text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null then raise exception 'user_id_required'; end if;

  v_clean_phone := nullif(regexp_replace(translate(trim(coalesce(p_phone, '')), '০১২৩৪৫৬৭৮৯', '0123456789'), '[\s-]+', '', 'g'), '');

  update public.profiles
  set full_name = coalesce(nullif(trim(p_full_name), ''), full_name),
      phone = coalesce(v_clean_phone, phone),
      is_activated = coalesce(p_is_activated, is_activated),
      is_banned = coalesce(p_is_banned, is_banned),
      updated_at = now()
  where id = p_user_id;

  if p_payment_provider is not null and p_payment_number is not null and trim(p_payment_number) <> '' then
    v_prov := case
      when p_payment_provider in ('bKash', 'Nagad', 'Rocket') then p_payment_provider
      else 'bKash'
    end;
    v_clean_pay := regexp_replace(translate(trim(p_payment_number), '০১২৩৪৫৬৭৮৯', '0123456789'), '[\s-]+', '', 'g');
    if v_clean_pay !~ '^01[3-9][0-9]{8}$' then
      raise exception 'invalid_payout_number';
    end if;

    insert into public.payment_accounts (
      user_id, provider, account_number, is_locked,
      bkash_number, nagad_number, rocket_number, updated_at
    )
    values (
      p_user_id,
      v_prov,
      v_clean_pay,
      false,
      case when v_prov = 'bKash' then v_clean_pay else null end,
      case when v_prov = 'Nagad' then v_clean_pay else null end,
      case when v_prov = 'Rocket' then v_clean_pay else null end,
      now()
    )
    on conflict (user_id) do update
    set provider = excluded.provider,
        account_number = excluded.account_number,
        is_locked = false,
        bkash_number = case when excluded.provider = 'bKash' then excluded.account_number else public.payment_accounts.bkash_number end,
        nagad_number = case when excluded.provider = 'Nagad' then excluded.account_number else public.payment_accounts.nagad_number end,
        rocket_number = case when excluded.provider = 'Rocket' then excluded.account_number else public.payment_accounts.rocket_number end,
        updated_at = now();
  end if;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'admin_override_user', 'profile', p_user_id, jsonb_build_object(
    'full_name', p_full_name,
    'phone', v_clean_phone,
    'is_activated', p_is_activated,
    'is_banned', p_is_banned,
    'payment_provider', p_payment_provider
  ));
end;
$$;

revoke all on function public.admin_update_user_profile(uuid, text, text, boolean, boolean, text, text) from public, anon;
grant execute on function public.admin_update_user_profile(uuid, text, text, boolean, boolean, text, text) to authenticated;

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
    values (v_referrer.id, p_referred_user_id, 'registered')
    on conflict (referred_id) do nothing;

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

        insert into public.notifications (user_id, title, body)
        values (
          v_rel.referrer_id,
          'রেফারেল বোনাস যোগ হয়েছে',
          'আপনার রেফার করা সদস্যের অ্যাক্টিভেশন বোনাস ৳' || (v_bonus::numeric / 100)::text || ' আপনার বোনাস ওয়ালেটে যোগ করা হয়েছে।'
        );

        v_credited_now := v_bonus;
        v_msg := 'রেফারার যাচাই ও ৳' || (v_bonus::numeric / 100)::text || ' বোনাস ক্রেডিট সম্পন্ন হয়েছে!';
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
    insert into public.notifications (user_id, title, body)
    values (
      v_ticket.user_id,
      case
        when v_status in ('resolved', 'closed') then 'সাপোর্ট টিকেট সমাধান হয়েছে'
        else 'সাপোর্ট টিকেটে অ্যাডমিনের উত্তর এসেছে'
      end,
      coalesce(
        v_clean_reply,
        'আপনার "' || coalesce(v_ticket.subject, 'সাপোর্ট') || '" টিকেটটি পর্যালোচনা করে সমাধান করা হয়েছে।'
      )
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

do $$
begin
  alter table public.support_tickets replica identity full;
  alter publication supabase_realtime add table public.support_tickets;
exception when others then null;
end $$;

-- =============================================================================
-- HAT KHOROCH — ADMIN LIVE BUSINESS FINANCIAL OVERVIEW RPC (2026-12-05)
-- =============================================================================
create or replace function public.get_admin_live_financial_overview()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_approved_add_money_paisa bigint := 0;
  v_paid_withdrawal_paisa bigint := 0;
  v_business_cash_remaining_paisa bigint := 0;
  v_wallet_bonus_balance_paisa bigint := 0;
  v_pending_withdrawal_liability_paisa bigint := 0;
  v_withdrawable_bonus_liability_paisa bigint := 0;
  v_remaining_business_fund_paisa bigint := 0;
  v_withdrawal_commission_income_paisa bigint := 0;
  v_activation_commission_income_paisa bigint := 0;
  v_coin_point_sales_income_paisa bigint := 0;
  v_total_users bigint := 0;
  v_total_active_users bigint := 0;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select coalesce(sum(greatest(0, coalesce(amount_paisa, 0))), 0)::bigint
  into v_approved_add_money_paisa
  from public.deposit_requests
  where lower(coalesce(status, '')) = 'approved';

  select
    coalesce(sum(greatest(0, coalesce(nullif(net_amount, 0), amount, 0))), 0)::bigint,
    coalesce(sum(
      greatest(
        0,
        coalesce(
          platform_commission_paisa,
          greatest(0, coalesce(tax_deduction, 0) - coalesce(cashout_charge_paisa, 0))
        )
      )
    ), 0)::bigint
  into
    v_paid_withdrawal_paisa,
    v_withdrawal_commission_income_paisa
  from public.withdrawal_requests
  where lower(coalesce(status, '')) in ('paid', 'completed');

  v_business_cash_remaining_paisa := v_approved_add_money_paisa - v_paid_withdrawal_paisa;

  select coalesce(sum(
    case
      when coalesce(w.refer_balance, 0) > 0 then w.refer_balance
      when coalesce(w.available_balance, 0) > coalesce(w.active_balance, 0)
        then greatest(0, coalesce(w.available_balance, 0) - coalesce(w.active_balance, 0))
      else 0
    end
  ), 0)::bigint
  into v_wallet_bonus_balance_paisa
  from public.wallets w
  join public.profiles p on p.id = w.user_id
  where lower(coalesce(p.role, 'user')) <> 'admin';

  select coalesce(sum(greatest(0, coalesce(nullif(net_amount, 0), amount, 0))), 0)::bigint
  into v_pending_withdrawal_liability_paisa
  from public.withdrawal_requests
  where lower(coalesce(status, '')) in ('requested', 'under_review', 'approved', 'processing');

  v_withdrawable_bonus_liability_paisa := v_wallet_bonus_balance_paisa + v_pending_withdrawal_liability_paisa;
  v_remaining_business_fund_paisa := v_business_cash_remaining_paisa - v_withdrawable_bonus_liability_paisa;

  with activation_ledger as (
    select
      user_id,
      coalesce(sum(abs(amount)), 0)::bigint as ledger_fee_paisa
    from public.transaction_ledger
    where transaction_type = 'activation'
      and amount < 0
    group by user_id
  ),
  activation_req as (
    select
      user_id,
      coalesce(max(fee_amount), 0)::bigint as req_fee_paisa
    from public.activation_requests
    where lower(coalesce(status, '')) = 'approved'
    group by user_id
  ),
  paid_activated_users as (
    select
      u.user_id,
      case
        when coalesce(al.ledger_fee_paisa, 0) > 0 then al.ledger_fee_paisa
        else coalesce(ar.req_fee_paisa, 0)
      end::bigint as gross_fee_paisa
    from (
      select user_id from activation_ledger
      union
      select user_id from activation_req
    ) u
    left join activation_ledger al on al.user_id = u.user_id
    left join activation_req ar on ar.user_id = u.user_id
  ),
  referred_comm as (
    select
      referred_id as user_id,
      coalesce(sum(greatest(0, coalesce(amount, 0))), 0)::bigint as comm_paisa
    from public.referral_commissions
    where lower(coalesce(status, '')) in ('credited', 'paid', 'approved', 'completed')
    group by referred_id
  )
  select coalesce(sum(greatest(0, p.gross_fee_paisa - coalesce(rc.comm_paisa, 0))), 0)::bigint
  into v_activation_commission_income_paisa
  from paid_activated_users p
  left join referred_comm rc on rc.user_id = p.user_id;

  select coalesce(sum(abs(amount)), 0)::bigint
  into v_coin_point_sales_income_paisa
  from public.transaction_ledger
  where transaction_type = 'point_purchase'
    and amount < 0;

  select
    count(*) filter (where lower(coalesce(role, 'user')) <> 'admin')::bigint,
    count(*) filter (
      where lower(coalesce(role, 'user')) <> 'admin'
        and coalesce(is_activated, false) = true
        and coalesce(is_banned, false) = false
    )::bigint
  into
    v_total_users,
    v_total_active_users
  from public.profiles;

  return jsonb_build_object(
    'approved_add_money_paisa', v_approved_add_money_paisa,
    'paid_withdrawal_paisa', v_paid_withdrawal_paisa,
    'business_cash_remaining_paisa', v_business_cash_remaining_paisa,
    'wallet_bonus_balance_paisa', v_wallet_bonus_balance_paisa,
    'pending_withdrawal_liability_paisa', v_pending_withdrawal_liability_paisa,
    'withdrawable_bonus_liability_paisa', v_withdrawable_bonus_liability_paisa,
    'remaining_business_fund_paisa', v_remaining_business_fund_paisa,
    'withdrawal_commission_income_paisa', v_withdrawal_commission_income_paisa,
    'activation_commission_income_paisa', v_activation_commission_income_paisa,
    'coin_point_sales_income_paisa', v_coin_point_sales_income_paisa,
    'total_users', v_total_users,
    'total_active_users', v_total_active_users,
    'computed_at', now()
  );
end;
$$;

revoke all on function public.get_admin_live_financial_overview() from public, anon;
grant execute on function public.get_admin_live_financial_overview() to authenticated;

do $$
begin
  alter table public.transaction_ledger replica identity full;
  alter publication supabase_realtime add table public.transaction_ledger;
exception when others then null;
end $$;

-- =============================================================================
-- HAT KHOROCH — GLOBAL REFRESH, ERROR MONITORING & DIAGNOSTIC SYSTEM (2026-12-06)
-- Hardened, rate-limited, zero auto-delete, idempotent Realtime & RPC security.
-- =============================================================================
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
    target_app, command_version, min_delay_ms, max_delay_ms,
    clear_caches, reload_sw, reason, app_version_tag, status, issued_by
  ) values (
    v_target, 1, v_min, v_max,
    coalesce(p_clear_caches, true), coalesce(p_reload_sw, true), v_reason, v_ver, 'active', auth.uid()
  )
  returning * into v_new_row;

  if to_regclass('public.audit_logs') is not null then
    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'issue_global_refresh_command',
      'app_refresh_commands',
      v_new_row.id,
      jsonb_build_object('target_app', v_target, 'min_delay_ms', v_min, 'max_delay_ms', v_max, 'reason', v_reason)
    );
  end if;

  return jsonb_build_object('deduplicated', false, 'command', to_jsonb(v_new_row));
end;
$$;

revoke all on function public.issue_global_refresh_command(text, integer, integer, boolean, boolean, text, text) from public, anon;
grant execute on function public.issue_global_refresh_command(text, integer, integer, boolean, boolean, text, text) to authenticated;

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

    v_app := case when (v_item->>'app_name') in ('User App', 'Admin App', 'Shared') then v_item->>'app_name' else 'User App' end;
    v_sev := case when (v_item->>'severity') in ('Critical', 'High', 'Medium', 'Low', 'Informational') then v_item->>'severity' else 'Medium' end;
    v_code := left(coalesce(nullif(regexp_replace(trim(coalesce(v_item->>'error_code', '')), '[^A-Za-z0-9_-]', '', 'g'), ''), 'ERR-APP-001'), 48);
    v_ver := left(coalesce(nullif(regexp_replace(trim(coalesce(v_item->>'app_version', '')), '[^0-9A-Za-z._-]', '', 'g'), ''), '1.0.0'), 32);
    v_feat := left(coalesce(nullif(trim(v_item->>'feature_name'), ''), 'General'), 100);
    v_page := left(coalesce(nullif(trim(v_item->>'page_name'), ''), '/'), 120);
    v_type := left(coalesce(nullif(regexp_replace(trim(coalesce(v_item->>'error_type', '')), '[^A-Za-z0-9_-]', '', 'g'), ''), 'runtime'), 48);
    v_comp := left(coalesce(v_item->>'component_info', ''), 300);
    v_req := left(coalesce(v_item->>'request_id', ''), 80);

    v_occ_raw := trim(coalesce(v_item->>'occurrence_delta', '1'));
    v_occ := case when v_occ_raw ~ '^[0-9]{1,4}$' then greatest(1, least(25, v_occ_raw::integer)) else 1 end;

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
      if v_distinct_rows >= 2500 then
        v_skipped := v_skipped + 1;
        continue;
      end if;

      insert into public.app_error_logs (
        fingerprint, error_code, app_name, app_version, feature_name, page_name,
        error_type, safe_message, safe_stack, component_info, request_id,
        severity, bangla_explanation, occurrence_count, first_seen_at, first_seen_version, last_seen_at, status
      ) values (
        v_fp, v_code, v_app, v_ver, v_feat, v_page,
        v_type, v_msg, v_stack, v_comp, v_req,
        v_sev, v_bn, v_occ, now(), v_ver, now(), 'open'
      );

      v_distinct_rows := v_distinct_rows + 1;
      v_processed := v_processed + 1;
    end if;
  end loop;

  return jsonb_build_object('accepted', v_processed, 'skipped', v_skipped, 'rate_limited', false);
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
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if v_status not in ('open', 'investigating', 'resolved', 'ignored') then raise exception 'invalid_error_status'; end if;

  update public.app_error_logs
  set status = v_status,
      resolved_at = case when v_status = 'resolved' then now() else null end,
      resolved_version = case when v_status = 'resolved' then v_ver else resolved_version end
  where id = p_id
  returning * into v_row;

  if not found then raise exception 'error_log_not_found'; end if;
  return to_jsonb(v_row);
end;
$$;

revoke all on function public.admin_update_error_log_status(uuid, text, text) from public, anon;
grant execute on function public.admin_update_error_log_status(uuid, text, text) to authenticated;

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
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_payload is null or jsonb_typeof(p_payload) <> 'object' then raise exception 'invalid_diagnostic_payload'; end if;
  if v_status not in ('Healthy', 'Warning', 'Error', 'Offline', 'Unknown') then v_status := 'Unknown'; end if;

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

  return to_jsonb(v_row);
end;
$$;

revoke all on function public.record_diagnostic_run(jsonb) from public, anon;
grant execute on function public.record_diagnostic_run(jsonb) to authenticated;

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
  if not public.is_admin() then raise exception 'admin_required'; end if;

  select jsonb_agg(jsonb_build_object('table', t_name, 'exists', c.oid is not null, 'rls_enabled', coalesce(c.relrowsecurity, false)))
  into v_tables
  from unnest(v_expected_tables) as t_name
  left join pg_namespace n on n.nspname = 'public'
  left join pg_class c on c.relnamespace = n.oid and c.relname = t_name and c.relkind = 'r';

  select jsonb_agg(jsonb_build_object('rpc', r_name, 'exists', exists (
    select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = r_name
  )))
  into v_rpcs
  from unnest(v_expected_rpcs) as r_name;

  select coalesce(jsonb_agg(tablename), '[]'::jsonb)
  into v_realtime_tables
  from pg_publication_tables
  where pubname = 'supabase_realtime' and schemaname = 'public';

  select exists(select 1 from storage.buckets where id = 'app-assets') into v_storage_bucket_ok;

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

-- ============================================================================
-- STEP 8/10: ADMIN CONTROLS, VIDEO EDITING, REPORT MODERATION & RULE/PACKAGE AUDIT RPCS
-- ============================================================================
create or replace function public.admin_save_platform_video(
  p_video_id uuid default null,
  p_platform text default 'YouTube',
  p_category_id uuid default null,
  p_title text default '',
  p_description text default '',
  p_video_url text default '',
  p_video_external_id text default '',
  p_thumbnail_url text default '',
  p_channel_or_page_name text default '',
  p_duration_seconds integer default 60,
  p_min_watch_seconds integer default 30,
  p_points_reward integer default 30,
  p_is_verified boolean default true,
  p_verification_method text default 'manual',
  p_status text default 'active',
  p_is_featured boolean default true
)
returns public.platform_videos
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_clean_url text := trim(coalesce(p_video_url, ''));
  v_clean_title text := left(trim(coalesce(p_title, '')), 180);
  v_clean_desc text := left(trim(coalesce(p_description, '')), 600);
  v_clean_channel text := left(coalesce(nullif(trim(coalesce(p_channel_or_page_name, '')), ''), p_platform || ' Creator'), 120);
  v_clean_thumb text := coalesce(nullif(trim(coalesce(p_thumbnail_url, '')), ''), '/icons/referral-banner-hero.jpg');
  v_min_watch integer := greatest(10, least(600, coalesce(p_min_watch_seconds, 30)));
  v_duration integer := greatest(greatest(10, least(600, coalesce(p_min_watch_seconds, 30))), coalesce(p_duration_seconds, 60));
  v_points integer := greatest(1, coalesce(p_points_reward, 30));
  v_status text := coalesce(nullif(trim(p_status), ''), 'active');
  v_cat public.platform_categories%rowtype;
  v_row public.platform_videos%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_platform not in ('YouTube', 'Facebook') then raise exception 'invalid_platform'; end if;
  if v_status not in ('active', 'paused', 'pending_verification', 'rejected', 'removed') then
    raise exception 'invalid_action';
  end if;
  if length(v_clean_title) < 2 then raise exception 'video_title_required'; end if;
  if length(v_clean_url) < 8 then raise exception 'video_url_required'; end if;
  if p_platform = 'YouTube' and not (v_clean_url ~* '^https?://([a-z0-9-]+\.)?(youtube\.com|youtu\.be)/') then
    raise exception 'invalid_video_url';
  end if;
  if p_platform = 'Facebook' and not (v_clean_url ~* '^https?://([a-z0-9-]+\.)?(facebook\.com|fb\.watch|fb\.gg|fb\.com)/') then
    raise exception 'invalid_video_url';
  end if;

  if p_category_id is not null then
    select * into v_cat from public.platform_categories where id = p_category_id and platform = p_platform;
    if not found then raise exception 'category_platform_mismatch'; end if;
  end if;

  if p_video_id is null then
    insert into public.platform_videos (
      platform, category_id, submitted_by, title, description, video_url,
      video_external_id, thumbnail_url, channel_or_page_name,
      duration_seconds, min_watch_seconds, points_reward,
      is_verified, verification_method, status, is_featured
    )
    values (
      p_platform,
      p_category_id,
      v_admin,
      v_clean_title,
      v_clean_desc,
      v_clean_url,
      left(trim(coalesce(p_video_external_id, '')), 120),
      v_clean_thumb,
      v_clean_channel,
      v_duration,
      v_min_watch,
      v_points,
      coalesce(p_is_verified, true),
      left(coalesce(nullif(trim(p_verification_method), ''), 'admin_verified'), 60),
      v_status,
      coalesce(p_is_featured, true)
    )
    returning * into v_row;

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      v_admin,
      'platform_video_added',
      'platform_videos',
      v_row.id,
      jsonb_build_object('platform', p_platform, 'title', v_clean_title, 'points_reward', v_points, 'min_watch_seconds', v_min_watch, 'status', v_status)
    );
  else
    select * into v_row from public.platform_videos where id = p_video_id for update;
    if not found then raise exception 'video_not_found'; end if;

    update public.platform_videos
    set category_id = p_category_id,
        title = v_clean_title,
        description = v_clean_desc,
        video_url = v_clean_url,
        video_external_id = coalesce(nullif(left(trim(coalesce(p_video_external_id, '')), 120), ''), video_external_id),
        thumbnail_url = v_clean_thumb,
        channel_or_page_name = v_clean_channel,
        duration_seconds = v_duration,
        min_watch_seconds = v_min_watch,
        points_reward = v_points,
        is_verified = coalesce(p_is_verified, is_verified),
        verification_method = coalesce(nullif(left(trim(coalesce(p_verification_method, '')), 60), ''), verification_method),
        status = v_status,
        is_featured = coalesce(p_is_featured, is_featured),
        updated_at = now()
    where id = p_video_id
    returning * into v_row;

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      v_admin,
      'platform_video_edited',
      'platform_videos',
      v_row.id,
      jsonb_build_object('platform', v_row.platform, 'title', v_clean_title, 'points_reward', v_points, 'min_watch_seconds', v_min_watch, 'status', v_status)
    );
  end if;

  return v_row;
end;
$$;

revoke all on function public.admin_save_platform_video(uuid, text, uuid, text, text, text, text, text, text, integer, integer, integer, boolean, text, text, boolean) from public, anon;
grant execute on function public.admin_save_platform_video(uuid, text, uuid, text, text, text, text, text, text, integer, integer, integer, boolean, text, text, boolean) to authenticated;

create or replace function public.admin_moderate_video_report(
  p_report_id uuid,
  p_report_status text,
  p_video_action text default null,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_rep public.video_reports%rowtype;
  v_clean_note text := left(coalesce(nullif(trim(p_note), ''), 'Report moderation: ' || p_report_status), 400);
  v_clean_video_action text := nullif(trim(coalesce(p_video_action, '')), '');
  v_video_res jsonb := '{}'::jsonb;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_report_id is null then raise exception 'report_not_found'; end if;
  if p_report_status not in ('open', 'reviewed', 'dismissed') then raise exception 'invalid_report_status'; end if;
  if v_clean_video_action is not null and v_clean_video_action not in ('activate', 'pause', 'remove') then
    raise exception 'invalid_action';
  end if;

  select * into v_rep from public.video_reports where id = p_report_id for update;
  if not found then raise exception 'report_not_found'; end if;

  update public.video_reports
  set status = p_report_status
  where id = p_report_id;

  if v_clean_video_action is not null then
    v_video_res := public.admin_manage_platform_video(v_rep.video_id, v_clean_video_action);
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    'video_report_moderated',
    'video_reports',
    p_report_id,
    jsonb_build_object(
      'platform', v_rep.platform,
      'video_id', v_rep.video_id,
      'report_status', p_report_status,
      'video_action', v_clean_video_action,
      'note', v_clean_note
    )
  );

  return jsonb_build_object(
    'ok', true,
    'report_id', p_report_id,
    'report_status', p_report_status,
    'video_action', v_clean_video_action,
    'video_result', v_video_res
  );
end;
$$;

revoke all on function public.admin_moderate_video_report(uuid, text, text, text) from public, anon;
grant execute on function public.admin_moderate_video_report(uuid, text, text, text) to authenticated;

create or replace function public.admin_save_platform_settings(
  p_platform text,
  p_is_enabled boolean,
  p_auto_play_default boolean,
  p_countdown_seconds integer,
  p_min_watch_seconds integer,
  p_min_campaign_points integer,
  p_max_campaign_points integer,
  p_allow_campaign_creation boolean,
  p_require_link_verification boolean,
  p_policy_notice text default ''
)
returns public.platform_settings
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_countdown integer := greatest(2, least(30, coalesce(p_countdown_seconds, 12)));
  v_min_watch integer := greatest(10, least(600, coalesce(p_min_watch_seconds, 30)));
  v_min_camp integer := greatest(10, coalesce(p_min_campaign_points, 100));
  v_max_camp integer := greatest(greatest(10, coalesce(p_min_campaign_points, 100)), coalesce(p_max_campaign_points, 1000000));
  v_row public.platform_settings%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_platform not in ('YouTube', 'Facebook') then raise exception 'invalid_platform'; end if;

  insert into public.platform_settings (
    platform, is_enabled, auto_play_default, countdown_seconds, min_watch_seconds,
    min_campaign_points, max_campaign_points, allow_campaign_creation, require_link_verification,
    policy_notice, updated_at, updated_by
  )
  values (
    p_platform, coalesce(p_is_enabled, true), coalesce(p_auto_play_default, true),
    v_countdown, v_min_watch, v_min_camp, v_max_camp,
    coalesce(p_allow_campaign_creation, true), coalesce(p_require_link_verification, true),
    left(trim(coalesce(p_policy_notice, '')), 600), now(), v_admin
  )
  on conflict (platform) do update
  set is_enabled = excluded.is_enabled,
      auto_play_default = excluded.auto_play_default,
      countdown_seconds = excluded.countdown_seconds,
      min_watch_seconds = excluded.min_watch_seconds,
      min_campaign_points = excluded.min_campaign_points,
      max_campaign_points = excluded.max_campaign_points,
      allow_campaign_creation = excluded.allow_campaign_creation,
      require_link_verification = excluded.require_link_verification,
      policy_notice = excluded.policy_notice,
      updated_at = now(),
      updated_by = v_admin
  returning * into v_row;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    'platform_settings_updated',
    'platform_settings',
    null,
    jsonb_build_object(
      'platform', p_platform,
      'is_enabled', v_row.is_enabled,
      'auto_play_default', v_row.auto_play_default,
      'countdown_seconds', v_row.countdown_seconds,
      'min_watch_seconds', v_row.min_watch_seconds,
      'allow_campaign_creation', v_row.allow_campaign_creation
    )
  );

  return v_row;
end;
$$;

revoke all on function public.admin_save_platform_settings(text, boolean, boolean, integer, integer, integer, integer, boolean, boolean, text) from public, anon;
grant execute on function public.admin_save_platform_settings(text, boolean, boolean, integer, integer, integer, integer, boolean, boolean, text) to authenticated;

create or replace function public.admin_save_platform_category(
  p_category_id uuid default null,
  p_platform text default 'YouTube',
  p_name text default '',
  p_description text default '',
  p_is_active boolean default true,
  p_sort_order integer default null
)
returns public.platform_categories
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_clean_name text := left(trim(coalesce(p_name, '')), 80);
  v_clean_desc text := left(trim(coalesce(p_description, '')), 260);
  v_slug text;
  v_sort integer;
  v_row public.platform_categories%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_platform not in ('YouTube', 'Facebook') then raise exception 'invalid_platform'; end if;
  if length(v_clean_name) < 2 then raise exception 'category_name_required'; end if;

  if p_category_id is null then
    v_slug := lower(p_platform) || '-' || coalesce(nullif(regexp_replace(lower(v_clean_name), '[^a-z0-9]+', '-', 'g'), ''), 'cat') || '-' || substr(gen_random_uuid()::text, 1, 6);
    select coalesce(max(sort_order), 0) + 1 into v_sort from public.platform_categories where platform = p_platform;
    insert into public.platform_categories (platform, slug, name, description, sort_order, is_active)
    values (p_platform, v_slug, v_clean_name, v_clean_desc, coalesce(p_sort_order, v_sort), coalesce(p_is_active, true))
    returning * into v_row;
  else
    update public.platform_categories
    set name = v_clean_name,
        description = v_clean_desc,
        is_active = coalesce(p_is_active, is_active),
        sort_order = coalesce(p_sort_order, sort_order),
        updated_at = now()
    where id = p_category_id and platform = p_platform
    returning * into v_row;
    if not found then raise exception 'category_platform_mismatch'; end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    case when p_category_id is null then 'platform_category_added' else 'platform_category_updated' end,
    'platform_categories',
    v_row.id,
    jsonb_build_object('platform', v_row.platform, 'name', v_row.name, 'is_active', v_row.is_active)
  );

  return v_row;
end;
$$;

revoke all on function public.admin_save_platform_category(uuid, text, text, text, boolean, integer) from public, anon;
grant execute on function public.admin_save_platform_category(uuid, text, text, text, boolean, integer) to authenticated;

create or replace function public.admin_save_point_package(
  p_package_id uuid default null,
  p_name text default '',
  p_tagline text default '',
  p_points integer default 100,
  p_bonus_points integer default 0,
  p_price_paisa bigint default 1000,
  p_sort_order integer default 1,
  p_is_popular boolean default false,
  p_is_active boolean default true
)
returns public.point_packages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_clean_name text := left(trim(coalesce(p_name, '')), 80);
  v_clean_tag text := left(coalesce(nullif(trim(coalesce(p_tagline, '')), ''), 'VIP Point Store Package'), 160);
  v_pts integer := greatest(1, coalesce(p_points, 100));
  v_bonus integer := greatest(0, coalesce(p_bonus_points, 0));
  v_price bigint := greatest(100, coalesce(p_price_paisa, 1000));
  v_row public.point_packages%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if length(v_clean_name) < 2 then raise exception 'package_name_required'; end if;

  if p_package_id is null then
    insert into public.point_packages (name, tagline, points, bonus_points, price_paisa, sort_order, is_popular, is_active)
    values (v_clean_name, v_clean_tag, v_pts, v_bonus, v_price, greatest(0, coalesce(p_sort_order, 1)), coalesce(p_is_popular, false), coalesce(p_is_active, true))
    returning * into v_row;
  else
    update public.point_packages
    set name = v_clean_name,
        tagline = v_clean_tag,
        points = v_pts,
        bonus_points = v_bonus,
        price_paisa = v_price,
        sort_order = greatest(0, coalesce(p_sort_order, sort_order)),
        is_popular = coalesce(p_is_popular, is_popular),
        is_active = coalesce(p_is_active, is_active),
        updated_at = now()
    where id = p_package_id
    returning * into v_row;
    if not found then raise exception 'package_not_found'; end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    case when p_package_id is null then 'point_package_added' else 'point_package_updated' end,
    'point_packages',
    v_row.id,
    jsonb_build_object('name', v_row.name, 'points', v_row.points, 'bonus_points', v_row.bonus_points, 'price_paisa', v_row.price_paisa, 'is_active', v_row.is_active)
  );

  return v_row;
end;
$$;

revoke all on function public.admin_save_point_package(uuid, text, text, integer, integer, bigint, integer, boolean, boolean) from public, anon;
grant execute on function public.admin_save_point_package(uuid, text, text, integer, integer, bigint, integer, boolean, boolean) to authenticated;

create or replace function public.admin_save_point_reward_rule(
  p_rule_id uuid,
  p_title text,
  p_description text default '',
  p_points_per_action integer default 20,
  p_min_watch_seconds integer default 30,
  p_daily_limit integer default 20,
  p_is_active boolean default true
)
returns public.point_reward_rules
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_clean_title text := left(trim(coalesce(p_title, '')), 120);
  v_clean_desc text := left(trim(coalesce(p_description, '')), 300);
  v_row public.point_reward_rules%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_rule_id is null then raise exception 'rule_not_found'; end if;
  if length(v_clean_title) < 2 then raise exception 'rule_title_required'; end if;

  update public.point_reward_rules
  set title = v_clean_title,
      description = v_clean_desc,
      points_per_action = greatest(0, coalesce(p_points_per_action, points_per_action)),
      min_watch_seconds = greatest(5, least(600, coalesce(p_min_watch_seconds, min_watch_seconds))),
      daily_limit = greatest(1, coalesce(p_daily_limit, daily_limit)),
      is_active = coalesce(p_is_active, is_active),
      updated_at = now()
  where id = p_rule_id
  returning * into v_row;

  if not found then raise exception 'rule_not_found'; end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_admin,
    'point_rule_updated',
    'point_reward_rules',
    v_row.id,
    jsonb_build_object(
      'platform', v_row.platform,
      'rule_slug', v_row.rule_slug,
      'points_per_action', v_row.points_per_action,
      'min_watch_seconds', v_row.min_watch_seconds,
      'daily_limit', v_row.daily_limit,
      'is_active', v_row.is_active
    )
  );

  return v_row;
end;
$$;

revoke all on function public.admin_save_point_reward_rule(uuid, text, text, integer, integer, integer, boolean) from public, anon;
grant execute on function public.admin_save_point_reward_rule(uuid, text, text, integer, integer, integer, boolean) to authenticated;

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
          'is_admin', 'request_withdrawal', 'activate_account_with_main_balance',
          'submit_activation_request', 'get_admin_live_financial_overview',
          'issue_global_refresh_command', 'record_diagnostic_run',
          'purchase_point_package', 'launch_creator_campaign', 'cancel_creator_campaign',
          'claim_referral_level_bonus', 'claim_referral_code', 'ensure_user_profile',
          'set_account_backup_pin', 'update_user_profile', 'select_user_payout_provider',
          'upsert_user_payout_accounts', 'update_referral_invite_privacy',
          'mark_my_notifications_read', 'delete_my_notifications',
          'start_video_watch_session', 'complete_video_watch_session', 'report_platform_video',
          'get_my_referral_dashboard', 'get_my_referral_level_campaign_state',
          'get_multi_platform_user_summary', 'get_campaign_live_state', 'get_referral_leaderboard'
        )
      )
  loop
    execute format('revoke all on function %s from public, anon', r.proc_sig);
    execute format('grant execute on function %s to authenticated', r.proc_sig);
  end loop;
end $$;

grant usage on schema public to anon, authenticated;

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

  if p_request_id is null or p_approved is null then
    raise exception 'invalid_input';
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
    set available_balance = coalesce(public.wallets.available_balance, 0) + v_req.amount_paisa,
        active_balance = coalesce(public.wallets.active_balance, 0) + v_req.amount_paisa,
        updated_at = now();

    update public.deposit_requests
    set status = 'approved',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        admin_note = left(coalesce(nullif(trim(p_admin_note), ''), 'Approved by Admin'), 500)
    where id = p_request_id;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_req.user_id,
      v_req.amount_paisa,
      'available',
      'deposit',
      'ডিপোজিট / অ্যাড মানি ক্রেডিট (' || coalesce(v_req.provider, 'Payment') || ' - ' || coalesce(v_req.trx_id, '') || ')',
      v_req.id,
      v_idem
    );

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
        admin_note = left(coalesce(nullif(trim(p_admin_note), ''), 'Rejected by Admin'), 500)
    where id = p_request_id;

    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (
      v_req.user_id,
      'ডিপোজিট বাতিল হয়েছে',
      'আপনার ৳' || public.format_taka_from_paisa(v_req.amount_paisa) || ' ডিপোজিট অনুরোধ বাতিল করা হয়েছে। কারণ: ' || coalesce(nullif(trim(p_admin_note), ''), 'যাচাই করা যায়নি বা ভুল TrxID'),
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

do $$
begin
  if to_regclass('public.deposit_requests') is not null then
    alter table public.deposit_requests enable row level security;
    revoke all on table public.deposit_requests from public, anon;
    revoke update, delete, truncate on table public.deposit_requests from authenticated;
    grant select, insert on table public.deposit_requests to authenticated;

    drop policy if exists deposit_select_own on public.deposit_requests;
    create policy deposit_select_own on public.deposit_requests
      for select to authenticated using (user_id = auth.uid());

    drop policy if exists deposit_insert_own on public.deposit_requests;
    create policy deposit_insert_own on public.deposit_requests
      for insert to authenticated
      with check (
        user_id = auth.uid()
        and status = 'pending'
        and reviewed_at is null
        and reviewer_id is null
        and admin_note is null
        and amount_paisa > 0
      );

    drop policy if exists admin_select_deposit_requests on public.deposit_requests;
    create policy admin_select_deposit_requests on public.deposit_requests
      for select to authenticated using (public.is_admin());

    drop policy if exists admin_all_deposit_requests on public.deposit_requests;
  end if;
end $$;

do $$
declare
  t text;
  rt_tables text[] := array[
    'app_refresh_commands', 'wallets', 'transaction_ledger',
    'deposit_requests', 'withdrawal_requests', 'activation_requests', 'notifications'
  ];
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array rt_tables loop
      if to_regclass('public.' || t) is not null then
        execute format('alter table public.%I replica identity full', t);
        if not exists (
          select 1 from pg_publication_tables
          where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
        ) then
          execute format('alter publication supabase_realtime add table public.%I', t);
        end if;
      end if;
    end loop;
  end if;
end $$;

notify pgrst, 'reload schema';


