-- Fix withdrawal cashout charge calculation base & Level 10+ platform charge exemption:
-- 1. Calculate cashout_charge_per_thousand directly on requested p_amount
--    so 1000 BDT withdrawal at 18.5/1000 equals 18.50 BDT.
-- 2. Users up to Level 10 pay platform charge; users above Level 10 (level > 10) pay 0 platform charge.

create or replace function public.request_withdrawal(p_amount bigint)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  w public.wallets%rowtype;
  pa public.payment_accounts%rowtype;
  prof public.profiles%rowtype;
  bs public.app_business_settings%rowtype;
  req_id uuid;
  v_commission bigint := 0;
  v_cashout_charge bigint := 0;
  tax bigint := 0;
  net bigint;
  withdrawable_pool bigint;
  v_refer_before bigint := 0;
  v_refer_after bigint := 0;
  v_target_number text;
  v_user_level integer := 0;
begin
  if uid is null then raise exception 'authentication_required'; end if;
  select * into bs from public.app_business_settings where id='primary';
  if not found then raise exception 'business_settings_missing'; end if;
  if p_amount is null or p_amount < bs.minimum_withdrawal_paisa then raise exception 'minimum_withdrawal_not_met'; end if;
  select * into prof from public.profiles where id=uid for update;
  if not found or not prof.is_activated or prof.is_banned then raise exception 'activation_required'; end if;
  select * into pa from public.payment_accounts where user_id=uid for update;
  if not found then raise exception 'payment_account_required'; end if;

  v_target_number := case pa.provider
    when 'bKash' then coalesce(nullif(pa.bkash_number, ''), pa.account_number)
    when 'Nagad' then coalesce(nullif(pa.nagad_number, ''), pa.account_number)
    when 'Rocket' then coalesce(nullif(pa.rocket_number, ''), pa.account_number)
    else pa.account_number
  end;
  if v_target_number is null or v_target_number !~ '^01[3-9][0-9]{8}$' then
    raise exception 'payment_account_required';
  end if;

  select * into w from public.wallets where user_id=uid for update;
  withdrawable_pool := greatest(0, coalesce(w.available_balance, 0) - coalesce(w.active_balance, 0));
  if not found or w.available_balance < p_amount or withdrawable_pool < p_amount then
    raise exception 'insufficient_balance';
  end if;

  if to_regclass('public.user_referral_level_states') is not null then
    select coalesce(current_level, 0) into v_user_level
    from public.user_referral_level_states
    where user_id = uid;
    v_user_level := coalesce(v_user_level, 0);
  end if;

  v_refer_before := coalesce(w.refer_balance, withdrawable_pool);
  v_refer_after := greatest(0, v_refer_before - p_amount);

  if v_user_level > 10 then
    v_commission := 0;
  else
    v_commission := floor((p_amount::numeric * coalesce(bs.withdrawal_commission_percent, 25.00) / 100.0))::bigint;
  end if;
  v_cashout_charge := round((p_amount::numeric * coalesce(bs.cashout_charge_per_thousand, 18.50) / 1000.0))::bigint;
  tax := v_commission + v_cashout_charge;
  net := p_amount - tax;
  if net <= 0 then raise exception 'net_withdrawal_zero'; end if;

  update public.wallets
  set available_balance=available_balance-p_amount,
      refer_balance=greatest(0, coalesce(refer_balance, 0) - p_amount),
      pending_balance=pending_balance+net,
      updated_at=now()
  where user_id=uid;

  insert into public.withdrawal_requests(
    user_id, amount, provider, account_number, status,
    requested_amount, platform_commission_paisa, cashout_charge_paisa,
    tax_deduction, net_amount, withdrawal_number,
    balance_before_paisa, balance_after_paisa
  )
  values(
    uid, net, pa.provider, v_target_number, 'requested',
    p_amount, v_commission, v_cashout_charge,
    tax, net, (select count(*)+1 from public.withdrawal_requests where user_id=uid),
    v_refer_before, v_refer_after
  ) returning id into req_id;

  insert into public.transaction_ledger(user_id,amount,balance_type,transaction_type,description,reference_id,idempotency_key)
  values(
    uid,
    -p_amount,
    'available',
    'withdrawal',
    'উত্তোলনের অনুরোধ (' || pa.provider || ' - ' || v_target_number || ') • প্ল্যাটফর্ম ও ক্যাশআউট চার্জ বাদে নিট প্রাপ্য ৳' || to_char(net::numeric / 100.0, 'FM999999990.00'),
    req_id,
    'withdrawal-request:'||req_id::text
  );

  return req_id;
end;
$$;

revoke all on function public.request_withdrawal(bigint) from public, anon;
grant execute on function public.request_withdrawal(bigint) to authenticated;

notify pgrst, 'reload schema';
