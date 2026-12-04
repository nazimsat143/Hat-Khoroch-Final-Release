-- 20261101_deposit_system_and_settings_fix.sql
-- 1. Fix support_settings constraints and add full admin management policies
alter table public.support_settings drop constraint if exists support_telegram_https;
alter table public.support_settings drop constraint if exists support_whatsapp_https;
alter table public.support_settings drop constraint if exists support_apk_https;

-- Add deposit receiving numbers if not existing
alter table public.support_settings add column if not exists deposit_bkash_number text;
alter table public.support_settings add column if not exists deposit_nagad_number text;
alter table public.support_settings add column if not exists deposit_rocket_number text;

-- Add admin manage policies so admin can directly insert/update settings without permission errors
drop policy if exists admin_manage_support_settings on public.support_settings;
create policy admin_manage_support_settings on public.support_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists admin_manage_business_settings on public.app_business_settings;
create policy admin_manage_business_settings on public.app_business_settings
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 2. Add deposit_requests table for "অ্যাড মানি" (Add Money / Deposit)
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

create unique index if not exists deposit_requests_trx_id_unique on public.deposit_requests (lower(trx_id));
create index if not exists deposit_requests_user_created_idx on public.deposit_requests(user_id, created_at desc);
create index if not exists deposit_requests_status_idx on public.deposit_requests(status);

alter table public.deposit_requests enable row level security;

-- Deposit Requests Policies
drop policy if exists deposit_select_own on public.deposit_requests;
create policy deposit_select_own on public.deposit_requests
  for select to authenticated
  using (user_id = auth.uid());

drop policy if exists deposit_insert_own on public.deposit_requests;
create policy deposit_insert_own on public.deposit_requests
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');

drop policy if exists admin_select_deposit_requests on public.deposit_requests;
create policy admin_select_deposit_requests on public.deposit_requests
  for select to authenticated
  using (public.is_admin());

drop policy if exists admin_all_deposit_requests on public.deposit_requests;
create policy admin_all_deposit_requests on public.deposit_requests
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 3. Function for Admin to Review and Approve / Reject Deposit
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
  v_new_balance bigint;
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

  if p_approved then
    -- Credit user wallet
    update public.wallets
    set available_balance = available_balance + v_req.amount_paisa,
        updated_at = now()
    where user_id = v_req.user_id
    returning available_balance into v_new_balance;

    -- Update deposit request status
    update public.deposit_requests
    set status = 'approved',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        admin_note = coalesce(p_admin_note, 'Approved by Admin')
    where id = p_request_id;

    -- Add to transaction ledger
    insert into public.transaction_ledger (
      user_id, amount, balance_after, description, reference_id, reference_type
    ) values (
      v_req.user_id,
      v_req.amount_paisa,
      coalesce(v_new_balance, v_req.amount_paisa),
      'ডিপোজিট / অ্যাড মানি ক্রেডিট (' || v_req.provider || ' - ' || v_req.trx_id || ')',
      v_req.id,
      'deposit'
    );

    -- Send notification to user
    insert into public.notifications (user_id, title, message)
    values (
      v_req.user_id,
      'ডিপোজিট সফল হয়েছে',
      'আপনার ৳' || (v_req.amount_paisa / 100) || ' ডিপোজিট সফলভাবে ওয়ালেটে যুক্ত করা হয়েছে।'
    );
  else
    -- Reject deposit request
    update public.deposit_requests
    set status = 'rejected',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        admin_note = coalesce(p_admin_note, 'Rejected by Admin')
    where id = p_request_id;

    -- Send notification to user
    insert into public.notifications (user_id, title, message)
    values (
      v_req.user_id,
      'ডিপোজিট বাতিল হয়েছে',
      'আপনার ৳' || (v_req.amount_paisa / 100) || ' ডিপোজিট অনুরোধ বাতিল করা হয়েছে। কারণ: ' || coalesce(p_admin_note, 'যাচাই করা যায়নি বা ভুল TrxID')
    );
  end if;
end;
$$;

grant execute on function public.admin_review_deposit_request(uuid, boolean, text) to authenticated;
