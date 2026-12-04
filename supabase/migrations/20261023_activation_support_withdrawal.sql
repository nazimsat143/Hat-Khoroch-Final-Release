-- Earn App upgrade migration. Apply once to an existing Supabase database.
-- Review the SQL and back up production data before applying.
alter table public.profiles add column if not exists is_activated boolean not null default false;
alter table public.profiles add column if not exists is_banned boolean not null default false;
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

alter table public.activation_requests enable row level security;
alter table public.support_settings add column if not exists apk_download_url text;
alter table public.support_settings enable row level security;

-- Remove broad legacy admin policies, especially any that allowed direct financial-table writes.
do $$ declare t text; begin
  foreach t in array array['profiles','wallets','tasks','task_submissions','referral_relationships','referral_commissions','transaction_ledger','payment_accounts','withdrawal_requests','support_tickets','notifications','audit_logs','activation_requests','support_settings'] loop
    execute format('drop policy if exists admin_all_%I on public.%I', t, t);
  end loop;
end $$;

drop policy if exists activation_select_own on public.activation_requests;
create policy activation_select_own on public.activation_requests for select to authenticated using (user_id = auth.uid());
drop policy if exists activation_insert_own on public.activation_requests;
create policy activation_insert_own on public.activation_requests for insert to authenticated with check (user_id = auth.uid() and status = 'pending' and fee_amount = 10000);
drop policy if exists support_settings_read on public.support_settings;
create policy support_settings_read on public.support_settings for select to anon, authenticated using (true);
do $$ declare t text; begin
  foreach t in array array['profiles','wallets','task_submissions','referral_relationships','referral_commissions','transaction_ledger','payment_accounts','withdrawal_requests','support_tickets','audit_logs','activation_requests'] loop
    execute format('drop policy if exists admin_select_%I on public.%I', t, t);
    execute format('create policy admin_select_%I on public.%I for select to authenticated using (public.is_admin())', t, t);
  end loop;
end $$;
drop policy if exists admin_manage_tasks on public.tasks;
create policy admin_manage_tasks on public.tasks for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists admin_manage_notifications on public.notifications;
create policy admin_manage_notifications on public.notifications for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists admin_manage_support_settings on public.support_settings;
create policy admin_manage_support_settings on public.support_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;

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
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('paid','rejected') then raise exception 'invalid_action'; end if;
  select * into req from public.withdrawal_requests where id=p_request_id for update;
  if not found then raise exception 'withdrawal_not_found'; end if;
  if req.status not in ('requested','under_review','approved','processing') then raise exception 'withdrawal_already_final'; end if;
  select * into w from public.wallets where user_id=req.user_id for update;
  if not found or w.pending_balance < req.amount then raise exception 'wallet_reservation_mismatch'; end if;
  if p_action='paid' then
    update public.wallets set pending_balance=pending_balance-req.amount, updated_at=now() where user_id=req.user_id;
    update public.withdrawal_requests set status='paid', admin_note=left(coalesce(p_note,''),500), reviewed_at=now(), reviewer_id=auth.uid() where id=p_request_id;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,-req.amount,'pending','withdrawal','উত্তোলন পেমেন্ট সম্পন্ন',req.id,'withdrawal-paid:'||req.id::text)
    on conflict (idempotency_key) do nothing;
  else
    update public.wallets set pending_balance=pending_balance-req.amount, available_balance=available_balance+req.amount, updated_at=now() where user_id=req.user_id;
    update public.withdrawal_requests set status='rejected', admin_note=left(coalesce(p_note,''),500), reviewed_at=now(), reviewer_id=auth.uid() where id=p_request_id;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,req.amount,'available','withdrawal_reversal','প্রত্যাখ্যাত উত্তোলনের অর্থ ফেরত',req.id,'withdrawal-reversal:'||req.id::text)
    on conflict (idempotency_key) do nothing;
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(req.user_id,-req.amount,'pending','withdrawal','প্রত্যাখ্যাত উত্তোলনের pending reserve বাতিল',req.id,'withdrawal-pending-cancel:'||req.id::text)
    on conflict (idempotency_key) do nothing;
  end if;
  insert into public.audit_logs(actor_id,action,target_type,target_id,metadata)
  values(auth.uid(),'withdrawal_'||p_action,'withdrawal_request',req.id,jsonb_build_object('user_id',req.user_id,'amount',req.amount,'note',left(coalesce(p_note,''),500)));
end;
$$;
grant execute on function public.admin_review_withdrawal(uuid,text,text) to authenticated;
