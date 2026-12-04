-- Hat Khoroch dynamic business controls and server-enforced withdrawal rules.
-- Apply AFTER schema.sql and the existing 20261023_* migrations.
create table if not exists public.app_business_settings (
  id text primary key check (id = 'primary'),
  activation_fee_paisa bigint not null default 10000 check (activation_fee_paisa >= 0),
  referral_commission_paisa bigint not null default 7500 check (referral_commission_paisa >= 0),
  withdrawal_commission_percent numeric(5,2) not null default 25.00 check (withdrawal_commission_percent >= 0 and withdrawal_commission_percent <= 100),
  minimum_withdrawal_paisa bigint not null default 10000 check (minimum_withdrawal_paisa > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);
insert into public.app_business_settings(id) values ('primary') on conflict (id) do nothing;
alter table public.app_business_settings enable row level security;
drop policy if exists business_settings_read on public.app_business_settings;
create policy business_settings_read on public.app_business_settings for select to anon, authenticated using (true);
drop policy if exists business_settings_admin_write on public.app_business_settings;
create policy business_settings_admin_write on public.app_business_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.app_business_settings to anon, authenticated;
grant insert, update on public.app_business_settings to authenticated;

alter table public.support_settings add column if not exists bkash_number text;
alter table public.support_settings add column if not exists nagad_number text;
alter table public.support_settings add column if not exists rocket_number text;
alter table public.support_settings add column if not exists gateway_mode text not null default 'personal';
alter table public.activation_requests drop constraint if exists activation_requests_fee_amount_check;
alter table public.activation_requests add constraint activation_requests_fee_amount_check check (fee_amount >= 0);

-- New requests store gross requested amount, tax and net payout separately. `amount` remains net payout for legacy admin payout code.
alter table public.withdrawal_requests add column if not exists requested_amount bigint;
alter table public.withdrawal_requests add column if not exists tax_deduction bigint not null default 0;
alter table public.withdrawal_requests add column if not exists net_amount bigint;
alter table public.withdrawal_requests add column if not exists withdrawal_number integer;
update public.withdrawal_requests set requested_amount=amount where requested_amount is null;
update public.withdrawal_requests set net_amount=amount where net_amount is null;
alter table public.withdrawal_requests alter column requested_amount set not null;
alter table public.withdrawal_requests alter column net_amount set not null;

-- Dynamic activation fee is captured at request time. Only admins can approve and activate accounts.
drop policy if exists activation_insert_own on public.activation_requests;
create policy activation_insert_own on public.activation_requests for insert to authenticated
with check (user_id = auth.uid() and status = 'pending' and fee_amount = (select activation_fee_paisa from public.app_business_settings where id='primary'));

create or replace function public.request_withdrawal(p_amount bigint)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  w public.wallets%rowtype;
  pa public.payment_accounts%rowtype;
  prof public.profiles%rowtype;
  bs public.app_business_settings%rowtype;
  req_id uuid;
  tax bigint := 0;
  net bigint;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  select * into bs from public.app_business_settings where id='primary';
  if not found then raise exception 'business_settings_missing'; end if;
  if p_amount is null or p_amount < bs.minimum_withdrawal_paisa then raise exception 'minimum_withdrawal_not_met'; end if;
  select * into prof from public.profiles where id=uid for update;
  if not found or not prof.is_activated or prof.is_banned then raise exception 'activation_required'; end if;
  select * into pa from public.payment_accounts where user_id=uid for update;
  if not found then raise exception 'payment_account_required'; end if;
  select * into w from public.wallets where user_id=uid for update;
  if not found or w.available_balance < p_amount then raise exception 'insufficient_balance'; end if;

  -- Commission applies to EVERY withdrawal, including the first.
  tax := floor((p_amount::numeric * bs.withdrawal_commission_percent / 100.0))::bigint;
  net := p_amount - tax;
  if net <= 0 then raise exception 'net_withdrawal_zero'; end if;
  -- Reserve gross from available balance; only net is pending for manual payout; tax remains with site.
  update public.wallets set available_balance=available_balance-p_amount,pending_balance=pending_balance+net,updated_at=now() where user_id=uid;
  insert into public.withdrawal_requests(user_id,amount,provider,account_number,status,requested_amount,tax_deduction,net_amount,withdrawal_number)
  values(uid,net,pa.provider,pa.account_number,'requested',p_amount,tax,net,(select count(*)+1 from public.withdrawal_requests where user_id=uid)) returning id into req_id;
  insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
  values(uid,-p_amount,'available', 'withdrawal','উত্তোলনের অনুরোধে মোট টাকা সংরক্ষণ; কমিশন কাটা হয়েছে',req_id,'withdrawal-request:'||req_id::text);
  if tax>0 then
    insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
    values(uid,tax,'available','admin_adjustment','উত্তোলন কমিশন/ট্যাক্স সাইটে কর্তন',req_id,'withdrawal-tax:'||req_id::text);
  end if;
  return req_id;
end;
$$;
revoke all on function public.request_withdrawal(bigint) from public, anon;
grant execute on function public.request_withdrawal(bigint) to authenticated;

-- Keep activation request amount tied to current admin setting at insertion time.
create or replace function public.submit_activation_request(p_provider text,p_sender_number text,p_trx_id text)
returns uuid language plpgsql security definer set search_path=public as $$
declare uid uuid:=auth.uid(); fee bigint; rid uuid;
begin
 if uid is null then raise exception 'authentication_required'; end if;
 select activation_fee_paisa into fee from public.app_business_settings where id='primary';
 if fee is null then raise exception 'business_settings_missing'; end if;
 if p_provider not in ('bKash','Nagad','Rocket') then raise exception 'invalid_provider'; end if;
 if p_sender_number !~ '^01[3-9][0-9]{8}$' then raise exception 'invalid_sender_number'; end if;
 if p_trx_id !~ '^[A-Za-z0-9-]{6,30}$' then raise exception 'invalid_transaction_id'; end if;
 if exists(select 1 from public.profiles where id=uid and is_activated) then raise exception 'already_activated'; end if;
 insert into public.activation_requests(user_id,fee_amount,provider,sender_number,trx_id,status)
 values(uid,fee,p_provider,p_sender_number,p_trx_id,'pending') returning id into rid;
 return rid;
end $$;
revoke all on function public.submit_activation_request(text,text,text) from public,anon;
grant execute on function public.submit_activation_request(text,text,text) to authenticated;

-- Seed settings with existing defaults; numbers are optional and must be filled by the owner.
update public.support_settings set gateway_mode=coalesce(gateway_mode,'personal') where id='primary';
