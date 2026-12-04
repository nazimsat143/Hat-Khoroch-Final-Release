-- =============================================================================
-- HAT KHOROCH — ADMIN LIVE BUSINESS FINANCIAL OVERVIEW RPC (2026-12-05)
-- Authoritative lifetime cumulative server-side aggregation for Admin Dashboard.
-- Guarantees zero client-side row truncation and zero double counting.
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

  -- 1. Total Approved Add Money (only status = 'approved', excludes pending/rejected/point purchases)
  select coalesce(sum(greatest(0, coalesce(amount_paisa, 0))), 0)::bigint
  into v_approved_add_money_paisa
  from public.deposit_requests
  where lower(coalesce(status, '')) = 'approved';

  -- 2. Total Paid Withdrawal & Confirmed Withdrawal Commission Income (only paid/completed)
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

  -- 3. Business Cash Remaining (signed; can be negative if payouts exceed approved deposits)
  v_business_cash_remaining_paisa := v_approved_add_money_paisa - v_paid_withdrawal_paisa;

  -- 4. Total Withdrawable Bonus Liability (refer_balance + in-flight pending withdrawal net payout; excludes active_balance)
  -- Pending withdrawals were already deducted from wallets.refer_balance upon request_withdrawal(),
  -- so counting wallets.refer_balance + active withdrawal_requests prevents double counting with wallets.pending_balance.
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

  -- 5. Remaining Business Fund After All Liabilities (signed; never clamped to 0)
  v_remaining_business_fund_paisa := v_business_cash_remaining_paisa - v_withdrawable_bonus_liability_paisa;

  -- 6. Activation Commission Income (net business share per paid-activated user after referral commission, deduplicated)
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

  -- 7. Coin / Point Sales Income (confirmed point_purchase ledger entries; never mixed with Add Money)
  select coalesce(sum(abs(amount)), 0)::bigint
  into v_coin_point_sales_income_paisa
  from public.transaction_ledger
  where transaction_type = 'point_purchase'
    and amount < 0;

  -- 8. Non-admin User Statistics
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

notify pgrst, 'reload schema';
