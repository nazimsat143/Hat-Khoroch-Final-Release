-- Hat Khoroch: Dynamic Withdrawal Commission, Cashout Charge Breakdown, Balance Snapshot & Admin Visibility
-- Safe & idempotent incremental migration for Supabase SQL Editor.

alter table public.app_business_settings add column if not exists cashout_charge_per_thousand numeric default 18.50;
alter table public.support_settings add column if not exists referral_poster_url text default '';

alter table public.withdrawal_requests add column if not exists platform_commission_paisa bigint not null default 0;
alter table public.withdrawal_requests add column if not exists cashout_charge_paisa bigint not null default 0;
alter table public.withdrawal_requests add column if not exists balance_before_paisa bigint;
alter table public.withdrawal_requests add column if not exists balance_after_paisa bigint;

update public.withdrawal_requests
set platform_commission_paisa = coalesce(tax_deduction, 0)
where platform_commission_paisa = 0 and coalesce(tax_deduction, 0) > 0;

-- Ensure Admins can read withdrawal_requests, payment_accounts (locked numbers), and wallets (before/after balance)
grant select on public.withdrawal_requests, public.payment_accounts, public.wallets to authenticated;

drop policy if exists admin_select_withdrawal_requests on public.withdrawal_requests;
create policy admin_select_withdrawal_requests on public.withdrawal_requests
  for select to authenticated
  using (public.is_admin());

drop policy if exists admin_select_payment_accounts on public.payment_accounts;
create policy admin_select_payment_accounts on public.payment_accounts
  for select to authenticated
  using (public.is_admin());

drop policy if exists admin_select_wallets on public.wallets;
create policy admin_select_wallets on public.wallets
  for select to authenticated
  using (public.is_admin());

-- Ensure deposit_requests table & Admin RLS + Realtime exist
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
alter table public.deposit_requests enable row level security;
grant select, insert on public.deposit_requests to authenticated;

drop policy if exists deposit_select_own on public.deposit_requests;
create policy deposit_select_own on public.deposit_requests
  for select to authenticated using (user_id = auth.uid());

drop policy if exists deposit_insert_own on public.deposit_requests;
create policy deposit_insert_own on public.deposit_requests
  for insert to authenticated with check (user_id = auth.uid() and status = 'pending');

drop policy if exists admin_select_deposit_requests on public.deposit_requests;
create policy admin_select_deposit_requests on public.deposit_requests
  for select to authenticated using (public.is_admin());

drop policy if exists admin_all_deposit_requests on public.deposit_requests;
create policy admin_all_deposit_requests on public.deposit_requests
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

alter table public.wallets add column if not exists active_balance bigint not null default 0;
alter table public.wallets add column if not exists refer_balance bigint not null default 0;

alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger
  add constraint transaction_ledger_transaction_type_check
  check (transaction_type in (
    'task_reward',
    'referral_commission',
    'withdrawal',
    'withdrawal_reversal',
    'admin_adjustment',
    'deposit',
    'activation'
  ));

do $$
begin
  alter publication supabase_realtime add table public.deposit_requests;
exception when others then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.wallets;
exception when others then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.withdrawal_requests;
exception when others then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception when others then null;
end $$;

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
  v_idem text;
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
    set available_balance = public.wallets.available_balance + v_req.amount_paisa,
        active_balance = coalesce(public.wallets.active_balance, 0) + v_req.amount_paisa,
        updated_at = now();

    update public.deposit_requests
    set status = 'approved',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        admin_note = left(coalesce(p_admin_note, 'Approved & Paid by Admin'), 500)
    where id = p_request_id;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_req.user_id,
      v_req.amount_paisa,
      'available',
      'deposit',
      'ডিপোজিট / অ্যাড মানি ক্রেডিট (' || v_req.provider || ' - ' || v_req.trx_id || ')',
      v_req.id,
      v_idem
    )
    on conflict (idempotency_key) do nothing;

    insert into public.notifications (user_id, title, body)
    values (
      v_req.user_id,
      'ডিপোজিট সফল হয়েছে',
      'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' ডিপোজিট সফলভাবে মূল ব্যালেন্সে যুক্ত করা হয়েছে।'
    );

    insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
    values (
      auth.uid(),
      'deposit_approved',
      'deposit_request',
      v_req.id,
      jsonb_build_object('user_id', v_req.user_id, 'amount_paisa', v_req.amount_paisa, 'trx_id', v_req.trx_id)
    );
  else
    update public.deposit_requests
    set status = 'rejected',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        admin_note = left(coalesce(p_admin_note, 'Rejected by Admin'), 500)
    where id = p_request_id;

    insert into public.notifications (user_id, title, body)
    values (
      v_req.user_id,
      'ডিপোজিট বাতিল হয়েছে',
      'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' ডিপোজিট অনুরোধ বাতিল করা হয়েছে। কারণ: ' || coalesce(p_admin_note, 'যাচাই করা যায়নি বা ভুল TrxID')
    );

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
  v_after_commission bigint := 0;
  v_cashout_charge bigint := 0;
  tax bigint := 0;
  net bigint;
  withdrawable_pool bigint;
  v_refer_before bigint := 0;
  v_refer_after bigint := 0;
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
  withdrawable_pool := greatest(0, coalesce(w.available_balance, 0) - coalesce(w.active_balance, 0));
  if not found or w.available_balance < p_amount or withdrawable_pool < p_amount then
    raise exception 'insufficient_balance';
  end if;

  v_refer_before := coalesce(w.refer_balance, withdrawable_pool);
  v_refer_after := greatest(0, v_refer_before - p_amount);

  -- Dynamic rates read directly from app_business_settings (never fixed; Admin can update anytime)
  v_commission := floor((p_amount::numeric * coalesce(bs.withdrawal_commission_percent, 25.00) / 100.0))::bigint;
  v_after_commission := greatest(0, p_amount - v_commission);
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
    uid, net, pa.provider, pa.account_number, 'requested',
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
    'উত্তোলনের অনুরোধ (' || pa.provider || ') • কমিশন ও চার্জ বাদে নিট প্রাপ্য ৳' || to_char(net::numeric / 100.0, 'FM999999990.00'),
    req_id,
    'withdrawal-request:'||req_id::text
  );

  return req_id;
end;
$$;

revoke all on function public.request_withdrawal(bigint) from public, anon;
grant execute on function public.request_withdrawal(bigint) to authenticated;

drop function if exists public.admin_save_all_settings(jsonb);

create function public.admin_save_all_settings(p_payload jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_biz public.app_business_settings%rowtype;
  v_sup public.support_settings%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  select * into v_biz from public.app_business_settings where id = 'primary';
  select * into v_sup from public.support_settings where id = 'primary';

  insert into public.app_business_settings (
    id, activation_fee_paisa, referral_commission_paisa,
    withdrawal_commission_percent, minimum_withdrawal_paisa,
    cashout_charge_per_thousand, maintenance_mode, updated_at, updated_by
  )
  values (
    'primary',
    case when p_payload ? 'activation_fee_paisa' then coalesce((p_payload->>'activation_fee_paisa')::bigint, 10000) else coalesce(v_biz.activation_fee_paisa, 10000) end,
    case when p_payload ? 'referral_commission_paisa' then coalesce((p_payload->>'referral_commission_paisa')::bigint, 7500) else coalesce(v_biz.referral_commission_paisa, 7500) end,
    case when p_payload ? 'withdrawal_commission_percent' then coalesce((p_payload->>'withdrawal_commission_percent')::numeric, 25) else coalesce(v_biz.withdrawal_commission_percent, 25) end,
    case when p_payload ? 'minimum_withdrawal_paisa' then coalesce((p_payload->>'minimum_withdrawal_paisa')::bigint, 10000) else coalesce(v_biz.minimum_withdrawal_paisa, 10000) end,
    case when p_payload ? 'cashout_charge_per_thousand' then coalesce((p_payload->>'cashout_charge_per_thousand')::numeric, 18.50) else coalesce(v_biz.cashout_charge_per_thousand, 18.50) end,
    case when p_payload ? 'maintenance_mode' then coalesce((p_payload->>'maintenance_mode')::boolean, false) else coalesce(v_biz.maintenance_mode, false) end,
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set activation_fee_paisa = excluded.activation_fee_paisa,
      referral_commission_paisa = excluded.referral_commission_paisa,
      withdrawal_commission_percent = excluded.withdrawal_commission_percent,
      minimum_withdrawal_paisa = excluded.minimum_withdrawal_paisa,
      cashout_charge_per_thousand = excluded.cashout_charge_per_thousand,
      maintenance_mode = excluded.maintenance_mode,
      updated_at = now(),
      updated_by = auth.uid();

  insert into public.support_settings (
    id, bkash_number, nagad_number, rocket_number,
    deposit_bkash_number, deposit_nagad_number, deposit_rocket_number,
    gateway_mode, activation_instruction_text,
    telegram_url, whatsapp_url, apk_download_url,
    developer_name, developer_title, developer_bio, developer_email,
    developer_photo_url, developer_youtube_url, developer_facebook_url,
    developer_whatsapp_url, developer_telegram_url, developer_tiktok_url, developer_website_url,
    project_name, project_version, project_location, project_mission,
    support_notice_text, support_whatsapp_number, support_telegram_username, support_email, support_phone,
    footer_text, footer_subtext,
    app_logo_url, app_icon_url, app_tagline, referral_poster_url,
    pwa_latest_version, pwa_update_title, pwa_update_description,
    pwa_new_features, pwa_bug_fixes, pwa_update_url, pwa_update_mandatory, pwa_update_published, pwa_updated_at,
    apk_latest_version, apk_version_code, apk_update_title, apk_update_description,
    apk_update_mandatory, apk_update_published, apk_updated_at,
    admin_latest_version, admin_apk_version_code, admin_update_title, admin_update_description,
    admin_update_url, admin_apk_download_url, admin_update_mandatory, admin_update_published, admin_updated_at,
    more_apps, updated_at, updated_by
  )
  values (
    'primary',
    case when p_payload ? 'bkash_number' then nullif(trim(p_payload->>'bkash_number'), '') else v_sup.bkash_number end,
    case when p_payload ? 'nagad_number' then nullif(trim(p_payload->>'nagad_number'), '') else v_sup.nagad_number end,
    case when p_payload ? 'rocket_number' then nullif(trim(p_payload->>'rocket_number'), '') else v_sup.rocket_number end,
    case when p_payload ? 'deposit_bkash_number' then nullif(trim(p_payload->>'deposit_bkash_number'), '') else coalesce(v_sup.deposit_bkash_number, nullif(trim(p_payload->>'bkash_number'), '')) end,
    case when p_payload ? 'deposit_nagad_number' then nullif(trim(p_payload->>'deposit_nagad_number'), '') else coalesce(v_sup.deposit_nagad_number, nullif(trim(p_payload->>'nagad_number'), '')) end,
    case when p_payload ? 'deposit_rocket_number' then nullif(trim(p_payload->>'deposit_rocket_number'), '') else coalesce(v_sup.deposit_rocket_number, nullif(trim(p_payload->>'rocket_number'), '')) end,
    case when p_payload ? 'gateway_mode' then coalesce(nullif(trim(p_payload->>'gateway_mode'), ''), 'personal') else coalesce(v_sup.gateway_mode, 'personal') end,
    case when p_payload ? 'activation_instruction_text' then coalesce(nullif(trim(p_payload->>'activation_instruction_text'), ''), 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।') else coalesce(v_sup.activation_instruction_text, 'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।') end,
    case when p_payload ? 'telegram_url' then nullif(trim(p_payload->>'telegram_url'), '') else v_sup.telegram_url end,
    case when p_payload ? 'whatsapp_url' then nullif(trim(p_payload->>'whatsapp_url'), '') else v_sup.whatsapp_url end,
    case when p_payload ? 'apk_download_url' then nullif(trim(p_payload->>'apk_download_url'), '') else v_sup.apk_download_url end,
    case when p_payload ? 'developer_name' then coalesce(nullif(trim(p_payload->>'developer_name'), ''), 'মোঃ নাজিম হোসেন') else coalesce(v_sup.developer_name, 'মোঃ নাজিম হোসেন') end,
    case when p_payload ? 'developer_title' then coalesce(nullif(trim(p_payload->>'developer_title'), ''), 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার') else coalesce(v_sup.developer_title, 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার') end,
    case when p_payload ? 'developer_bio' then coalesce(nullif(trim(p_payload->>'developer_bio'), ''), 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা।') else coalesce(v_sup.developer_bio, 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা।') end,
    case when p_payload ? 'developer_email' then nullif(trim(p_payload->>'developer_email'), '') else v_sup.developer_email end,
    case when p_payload ? 'developer_photo_url' then nullif(trim(p_payload->>'developer_photo_url'), '') else v_sup.developer_photo_url end,
    case when p_payload ? 'developer_youtube_url' then nullif(trim(p_payload->>'developer_youtube_url'), '') else v_sup.developer_youtube_url end,
    case when p_payload ? 'developer_facebook_url' then nullif(trim(p_payload->>'developer_facebook_url'), '') else v_sup.developer_facebook_url end,
    case when p_payload ? 'developer_whatsapp_url' then nullif(trim(p_payload->>'developer_whatsapp_url'), '') else v_sup.developer_whatsapp_url end,
    case when p_payload ? 'developer_telegram_url' then nullif(trim(p_payload->>'developer_telegram_url'), '') else v_sup.developer_telegram_url end,
    case when p_payload ? 'developer_tiktok_url' then nullif(trim(p_payload->>'developer_tiktok_url'), '') else v_sup.developer_tiktok_url end,
    case when p_payload ? 'developer_website_url' then nullif(trim(p_payload->>'developer_website_url'), '') else v_sup.developer_website_url end,
    case when p_payload ? 'project_name' then coalesce(nullif(trim(p_payload->>'project_name'), ''), 'হাত খরচ') else coalesce(v_sup.project_name, 'হাত খরচ') end,
    case when p_payload ? 'project_version' then coalesce(nullif(trim(p_payload->>'project_version'), ''), 'v1.0.0') else coalesce(v_sup.project_version, 'v1.0.0') end,
    case when p_payload ? 'project_location' then coalesce(nullif(trim(p_payload->>'project_location'), ''), 'Bangladesh') else coalesce(v_sup.project_location, 'Bangladesh') end,
    case when p_payload ? 'project_mission' then coalesce(nullif(trim(p_payload->>'project_mission'), ''), 'Better Earning for All') else coalesce(v_sup.project_mission, 'Better Earning for All') end,
    case when p_payload ? 'support_notice_text' then coalesce(nullif(trim(p_payload->>'support_notice_text'), ''), 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।') else coalesce(v_sup.support_notice_text, 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।') end,
    case when p_payload ? 'support_whatsapp_number' then nullif(trim(p_payload->>'support_whatsapp_number'), '') else v_sup.support_whatsapp_number end,
    case when p_payload ? 'support_telegram_username' then nullif(trim(p_payload->>'support_telegram_username'), '') else v_sup.support_telegram_username end,
    case when p_payload ? 'support_email' then nullif(trim(p_payload->>'support_email'), '') else v_sup.support_email end,
    case when p_payload ? 'support_phone' then nullif(trim(p_payload->>'support_phone'), '') else v_sup.support_phone end,
    case when p_payload ? 'footer_text' then coalesce(nullif(trim(p_payload->>'footer_text'), ''), 'Hat Khoroch - Pocket Money') else coalesce(v_sup.footer_text, 'Hat Khoroch - Pocket Money') end,
    case when p_payload ? 'footer_subtext' then coalesce(nullif(trim(p_payload->>'footer_subtext'), ''), 'স্মার্ট অ্যাপ, স্মার্ট উপার্জন!') else coalesce(v_sup.footer_subtext, 'স্মার্ট অ্যাপ, স্মার্ট উপার্জন!') end,
    case when p_payload ? 'app_logo_url' then nullif(trim(p_payload->>'app_logo_url'), '') else v_sup.app_logo_url end,
    case when p_payload ? 'app_icon_url' then nullif(trim(p_payload->>'app_icon_url'), '') else v_sup.app_icon_url end,
    case when p_payload ? 'app_tagline' then coalesce(nullif(trim(p_payload->>'app_tagline'), ''), 'কাজ করুন, শিখুন, আয় করুন') else coalesce(v_sup.app_tagline, 'কাজ করুন, শিখুন, আয় করুন') end,
    case when p_payload ? 'referral_poster_url' then nullif(trim(p_payload->>'referral_poster_url'), '') else v_sup.referral_poster_url end,
    case when p_payload ? 'pwa_latest_version' then coalesce(nullif(trim(p_payload->>'pwa_latest_version'), ''), '1.0.0') else coalesce(v_sup.pwa_latest_version, '1.0.0') end,
    case when p_payload ? 'pwa_update_title' then coalesce(p_payload->>'pwa_update_title', '') else coalesce(v_sup.pwa_update_title, '') end,
    case when p_payload ? 'pwa_update_description' then coalesce(p_payload->>'pwa_update_description', '') else coalesce(v_sup.pwa_update_description, '') end,
    case when p_payload ? 'pwa_new_features' then coalesce(p_payload->>'pwa_new_features', '') else coalesce(v_sup.pwa_new_features, '') end,
    case when p_payload ? 'pwa_bug_fixes' then coalesce(p_payload->>'pwa_bug_fixes', '') else coalesce(v_sup.pwa_bug_fixes, '') end,
    case when p_payload ? 'pwa_update_url' then coalesce(nullif(trim(p_payload->>'pwa_update_url'), ''), '') else coalesce(v_sup.pwa_update_url, '') end,
    case when p_payload ? 'pwa_update_mandatory' then coalesce((p_payload->>'pwa_update_mandatory')::boolean, false) else coalesce(v_sup.pwa_update_mandatory, false) end,
    case when p_payload ? 'pwa_update_published' then coalesce((p_payload->>'pwa_update_published')::boolean, false) else coalesce(v_sup.pwa_update_published, false) end,
    case when p_payload ? 'pwa_updated_at' then now() else coalesce(v_sup.pwa_updated_at, now()) end,
    case when p_payload ? 'apk_latest_version' then coalesce(nullif(trim(p_payload->>'apk_latest_version'), ''), '1.0.0') else coalesce(v_sup.apk_latest_version, '1.0.0') end,
    case when p_payload ? 'apk_version_code' then greatest(1, coalesce((p_payload->>'apk_version_code')::integer, 1)) else greatest(1, coalesce(v_sup.apk_version_code, 1)) end,
    case when p_payload ? 'apk_update_title' then coalesce(p_payload->>'apk_update_title', '') else coalesce(v_sup.apk_update_title, '') end,
    case when p_payload ? 'apk_update_description' then coalesce(p_payload->>'apk_update_description', '') else coalesce(v_sup.apk_update_description, '') end,
    case when p_payload ? 'apk_update_mandatory' then coalesce((p_payload->>'apk_update_mandatory')::boolean, false) else coalesce(v_sup.apk_update_mandatory, false) end,
    case when p_payload ? 'apk_update_published' then coalesce((p_payload->>'apk_update_published')::boolean, false) else coalesce(v_sup.apk_update_published, false) end,
    case when p_payload ? 'apk_updated_at' then now() else coalesce(v_sup.apk_updated_at, now()) end,
    case when p_payload ? 'admin_latest_version' then coalesce(nullif(trim(p_payload->>'admin_latest_version'), ''), '1.0.0') else coalesce(v_sup.admin_latest_version, '1.0.0') end,
    case when p_payload ? 'admin_apk_version_code' then greatest(1, coalesce((p_payload->>'admin_apk_version_code')::integer, 1)) else greatest(1, coalesce(v_sup.admin_apk_version_code, 1)) end,
    case when p_payload ? 'admin_update_title' then coalesce(p_payload->>'admin_update_title', '') else coalesce(v_sup.admin_update_title, '') end,
    case when p_payload ? 'admin_update_description' then coalesce(p_payload->>'admin_update_description', '') else coalesce(v_sup.admin_update_description, '') end,
    case when p_payload ? 'admin_update_url' then coalesce(nullif(trim(p_payload->>'admin_update_url'), ''), '') else coalesce(v_sup.admin_update_url, '') end,
    case when p_payload ? 'admin_apk_download_url' then coalesce(nullif(trim(p_payload->>'admin_apk_download_url'), ''), '') else coalesce(v_sup.admin_apk_download_url, '') end,
    case when p_payload ? 'admin_update_mandatory' then coalesce((p_payload->>'admin_update_mandatory')::boolean, false) else coalesce(v_sup.admin_update_mandatory, false) end,
    case when p_payload ? 'admin_update_published' then coalesce((p_payload->>'admin_update_published')::boolean, false) else coalesce(v_sup.admin_update_published, false) end,
    case when p_payload ? 'admin_updated_at' then now() else coalesce(v_sup.admin_updated_at, now()) end,
    case when p_payload ? 'more_apps' then coalesce(p_payload->'more_apps', '[]'::jsonb) else coalesce(v_sup.more_apps, '[]'::jsonb) end,
    now(),
    auth.uid()
  )
  on conflict (id) do update
  set bkash_number = excluded.bkash_number,
      nagad_number = excluded.nagad_number,
      rocket_number = excluded.rocket_number,
      deposit_bkash_number = excluded.deposit_bkash_number,
      deposit_nagad_number = excluded.deposit_nagad_number,
      deposit_rocket_number = excluded.deposit_rocket_number,
      gateway_mode = excluded.gateway_mode,
      activation_instruction_text = excluded.activation_instruction_text,
      telegram_url = excluded.telegram_url,
      whatsapp_url = excluded.whatsapp_url,
      apk_download_url = excluded.apk_download_url,
      developer_name = excluded.developer_name,
      developer_title = excluded.developer_title,
      developer_bio = excluded.developer_bio,
      developer_email = excluded.developer_email,
      developer_photo_url = excluded.developer_photo_url,
      developer_youtube_url = excluded.developer_youtube_url,
      developer_facebook_url = excluded.developer_facebook_url,
      developer_whatsapp_url = excluded.developer_whatsapp_url,
      developer_telegram_url = excluded.developer_telegram_url,
      developer_tiktok_url = excluded.developer_tiktok_url,
      developer_website_url = excluded.developer_website_url,
      project_name = excluded.project_name,
      project_version = excluded.project_version,
      project_location = excluded.project_location,
      project_mission = excluded.project_mission,
      support_notice_text = excluded.support_notice_text,
      support_whatsapp_number = excluded.support_whatsapp_number,
      support_telegram_username = excluded.support_telegram_username,
      support_email = excluded.support_email,
      support_phone = excluded.support_phone,
      footer_text = excluded.footer_text,
      footer_subtext = excluded.footer_subtext,
      app_logo_url = excluded.app_logo_url,
      app_icon_url = excluded.app_icon_url,
      app_tagline = excluded.app_tagline,
      referral_poster_url = excluded.referral_poster_url,
      pwa_latest_version = excluded.pwa_latest_version,
      pwa_update_title = excluded.pwa_update_title,
      pwa_update_description = excluded.pwa_update_description,
      pwa_new_features = excluded.pwa_new_features,
      pwa_bug_fixes = excluded.pwa_bug_fixes,
      pwa_update_url = excluded.pwa_update_url,
      pwa_update_mandatory = excluded.pwa_update_mandatory,
      pwa_update_published = excluded.pwa_update_published,
      pwa_updated_at = excluded.pwa_updated_at,
      apk_latest_version = excluded.apk_latest_version,
      apk_version_code = excluded.apk_version_code,
      apk_update_title = excluded.apk_update_title,
      apk_update_description = excluded.apk_update_description,
      apk_update_mandatory = excluded.apk_update_mandatory,
      apk_update_published = excluded.apk_update_published,
      apk_updated_at = excluded.apk_updated_at,
      admin_latest_version = excluded.admin_latest_version,
      admin_apk_version_code = excluded.admin_apk_version_code,
      admin_update_title = excluded.admin_update_title,
      admin_update_description = excluded.admin_update_description,
      admin_update_url = excluded.admin_update_url,
      admin_apk_download_url = excluded.admin_apk_download_url,
      admin_update_mandatory = excluded.admin_update_mandatory,
      admin_update_published = excluded.admin_update_published,
      admin_updated_at = excluded.admin_updated_at,
      more_apps = excluded.more_apps,
      updated_at = now(),
      updated_by = auth.uid();

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'save_all_settings', 'settings', null, p_payload);

  return jsonb_build_object('success', true);
end;
$$;

revoke all on function public.admin_save_all_settings(jsonb) from public, anon;
grant execute on function public.admin_save_all_settings(jsonb) to authenticated;

notify pgrst, 'reload schema';
