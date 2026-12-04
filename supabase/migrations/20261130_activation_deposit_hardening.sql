-- ============================================================================
-- ACCOUNT ACTIVATION & ADD MONEY AUTO-ACTIVATION HARDENING (2026-11-30)
-- ============================================================================
-- Guarantees:
--   1. Strictly one-time account activation per user (never charged twice).
--   2. Bonus Balance (refer_balance) is NEVER used for account activation.
--   3. Watching videos / launching video campaigns & withdrawals strictly
--      require is_activated = true on server RPCs.
--   4. Add Money (deposit_requests) requires Admin approval; when Admin
--      approves >= activation_fee (100 BDT) for an inactive user, active_balance
--      pays the one-time fee automatically and sets is_activated = true
--      immediately without needing a separate Admin activation approval.
--   5. Subsequent Add Money deposits for already-activated users credit 100%
--      to active_balance and never deduct activation fee again.
-- ============================================================================

create or replace function public.submit_activation_request(
  p_provider text,
  p_sender_number text,
  p_trx_id text
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  fee bigint;
  rid uuid;
  v_clean_trx text := upper(trim(coalesce(p_trx_id, '')));
begin
  if uid is null then
    raise exception 'authentication_required';
  end if;

  select * into v_prof from public.profiles where id = uid for update;
  if not found then
    raise exception 'profile_not_found';
  end if;
  if coalesce(v_prof.is_banned, false) then
    raise exception 'banned_user_cannot_be_activated';
  end if;
  if coalesce(v_prof.is_activated, false) then
    raise exception 'already_activated';
  end if;

  select coalesce(activation_fee_paisa, 10000) into fee
  from public.app_business_settings
  where id = 'primary';
  fee := coalesce(fee, 10000);

  if p_provider not in ('bKash', 'Nagad', 'Rocket') then
    raise exception 'invalid_provider';
  end if;
  if p_sender_number !~ '^01[3-9][0-9]{8}$' then
    raise exception 'invalid_sender_number';
  end if;
  if v_clean_trx !~ '^[A-Za-z0-9-]{6,30}$' then
    raise exception 'invalid_transaction_id';
  end if;

  insert into public.activation_requests(user_id, fee_amount, provider, sender_number, trx_id, status)
  values (uid, fee, p_provider, p_sender_number, v_clean_trx, 'pending')
  returning id into rid;

  return rid;
end;
$$;

revoke all on function public.submit_activation_request(text, text, text) from public, anon;
grant execute on function public.submit_activation_request(text, text, text) to authenticated;

create or replace function public.activate_account_with_main_balance()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_w public.wallets%rowtype;
  v_fee bigint := 10000;
  v_comm bigint := 7500;
  v_rel public.referral_relationships%rowtype;
  v_commission_id uuid;
  v_idem text;
  v_ref_idem text;
  v_new_active bigint;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;

  select * into v_prof from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'profile_not_found';
  end if;
  if coalesce(v_prof.is_banned, false) then
    raise exception 'banned_user_cannot_be_activated';
  end if;
  if coalesce(v_prof.is_activated, false) then
    raise exception 'already_activated';
  end if;

  select coalesce(activation_fee_paisa, 10000), coalesce(referral_commission_paisa, 7500)
    into v_fee, v_comm
  from public.app_business_settings
  where id = 'primary';

  v_fee := coalesce(v_fee, 10000);
  v_comm := coalesce(v_comm, 7500);

  select * into v_w from public.wallets where user_id = v_uid for update;
  if not found then
    raise exception 'wallet_not_found';
  end if;

  -- Strictly use Main/Active Balance only; never touch Bonus Balance (refer_balance)
  if coalesce(v_w.active_balance, 0) < v_fee then
    raise exception 'insufficient_main_balance';
  end if;

  v_idem := 'activation:' || v_uid::text;
  if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
    update public.profiles set is_activated = true, updated_at = now() where id = v_uid;
    update public.activation_requests
    set status = 'approved',
        reviewed_at = coalesce(reviewed_at, now()),
        admin_note = coalesce(nullif(admin_note, ''), 'Auto-resolved: already activated')
    where user_id = v_uid and status = 'pending';
    return jsonb_build_object('success', true, 'already_processed', true, 'fee_paisa', v_fee);
  end if;

  v_new_active := coalesce(v_w.active_balance, 0) - v_fee;

  update public.wallets
  set active_balance = v_new_active,
      available_balance = v_new_active + coalesce(v_w.refer_balance, 0),
      updated_at = now()
  where user_id = v_uid;

  update public.profiles
  set is_activated = true,
      updated_at = now()
  where id = v_uid;

  update public.activation_requests
  set status = 'approved',
      reviewed_at = now(),
      admin_note = 'মূল ব্যালেন্স থেকে স্বয়ংক্রিয়ভাবে সক্রিয় হয়েছে'
  where user_id = v_uid and status = 'pending';

  insert into public.transaction_ledger (
    user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
  ) values (
    v_uid,
    -v_fee,
    'available',
    'activation',
    'মূল ব্যালেন্স থেকে তাৎক্ষণিক অ্যাকাউন্ট অ্যাক্টিভেশন ফি',
    v_uid,
    v_idem
  );

  select * into v_rel
  from public.referral_relationships
  where referred_id = v_uid and status <> 'rejected'
  for update;

  if found and v_rel.referrer_id <> v_uid and v_comm > 0
     and exists (select 1 from public.profiles where id = v_rel.referrer_id and is_banned = false) then
    v_ref_idem := 'referral-activation:' || v_rel.id::text;

    insert into public.referral_commissions (
      referral_relationship_id, referrer_id, referred_id, amount, status, credited_at
    ) values (
      v_rel.id, v_rel.referrer_id, v_uid, v_comm, 'credited', now()
    )
    on conflict (referral_relationship_id) do nothing
    returning id into v_commission_id;

    if v_commission_id is not null and not exists (select 1 from public.transaction_ledger where idempotency_key = v_ref_idem) then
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

      update public.referral_relationships
      set status = 'qualified',
          activated_at = coalesce(activated_at, now())
      where id = v_rel.id;

      insert into public.notifications (user_id, title, body)
      values (
        v_rel.referrer_id,
        'নতুন রেফারেল অ্যাক্টিভ হয়েছে',
        'আপনার রেফার করা ব্যবহারকারীর অ্যাকাউন্ট সক্রিয় হয়েছে। রেফার বোনাস ৳' || (v_comm::numeric / 100)::text || ' আপনার Bonus Wallet-এ যোগ হয়েছে।'
      );
    end if;
  end if;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'অ্যাকাউন্ট সক্রিয় হয়েছে!',
    'মূল ব্যালেন্স থেকে ৳' || (v_fee::numeric / 100)::text || ' ফি পরিশোধ করে আপনার অ্যাকাউন্ট তাৎক্ষণিকভাবে সক্রিয় হয়েছে।'
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    v_uid,
    'instant_main_balance_activation',
    'profile',
    v_uid,
    jsonb_build_object('fee_paisa', v_fee, 'new_active_balance', v_new_active)
  );

  return jsonb_build_object(
    'success', true,
    'fee_paisa', v_fee,
    'new_active_balance', v_new_active
  );
end;
$$;

revoke all on function public.activate_account_with_main_balance() from public, anon;
grant execute on function public.activate_account_with_main_balance() to authenticated;

create or replace function public.admin_review_activation_request(
  p_request_id uuid,
  p_approve boolean,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  req public.activation_requests%rowtype;
  v_prof public.profiles%rowtype;
  rel public.referral_relationships%rowtype;
  bonus bigint := 0;
  commission_id uuid;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_request_id is null or p_approve is null then raise exception 'invalid_input'; end if;

  select * into req from public.activation_requests where id = p_request_id for update;
  if not found then raise exception 'activation_request_not_found'; end if;
  if req.status <> 'pending' then raise exception 'activation_request_already_reviewed'; end if;

  select * into v_prof from public.profiles where id = req.user_id for update;
  if p_approve and coalesce(v_prof.is_banned, false) then
    raise exception 'banned_user_cannot_be_activated';
  end if;

  update public.activation_requests
    set status = case when p_approve then 'approved' else 'rejected' end,
        admin_note = left(coalesce(p_note, ''), 500),
        reviewed_at = now(), reviewer_id = auth.uid()
    where id = p_request_id;

  if p_approve then
    if coalesce(v_prof.is_activated, false) = false then
      update public.profiles set is_activated = true, updated_at = now() where id = req.user_id;
    end if;

    -- Resolve any duplicate pending requests for the same user (strictly 1-time activation)
    update public.activation_requests
      set status = 'approved',
          admin_note = coalesce(nullif(admin_note, ''), 'Auto-resolved with user activation'),
          reviewed_at = coalesce(reviewed_at, now()),
          reviewer_id = coalesce(reviewer_id, auth.uid())
      where user_id = req.user_id and id <> p_request_id and status = 'pending';

    select * into rel
      from public.referral_relationships
      where referred_id = req.user_id and status <> 'rejected'
      for update;

    if found and rel.referrer_id <> req.user_id
       and exists (select 1 from public.profiles where id = rel.referrer_id and is_banned = false) then
      select referral_commission_paisa into bonus
        from public.app_business_settings where id = 'primary';
      bonus := coalesce(bonus, 7500);

      if bonus > 0 then
        insert into public.referral_commissions
          (referral_relationship_id, referrer_id, referred_id, amount, status, credited_at)
        values (rel.id, rel.referrer_id, req.user_id, bonus, 'credited', now())
        on conflict (referral_relationship_id) do nothing
        returning id into commission_id;

        if commission_id is not null and not exists (select 1 from public.transaction_ledger where idempotency_key = 'referral-activation:' || rel.id::text) then
          update public.wallets
            set available_balance = available_balance + bonus,
                refer_balance = coalesce(refer_balance, 0) + bonus,
                lifetime_earnings = lifetime_earnings + bonus,
                updated_at = now()
            where user_id = rel.referrer_id;

          insert into public.transaction_ledger
            (user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key)
          values
            (rel.referrer_id, bonus, 'available', 'referral_commission',
             'অ্যাকাউন্ট অ্যাক্টিভেশনে রেফারেল বোনাস', commission_id,
             'referral-activation:' || rel.id::text)
          on conflict (idempotency_key) do nothing;

          update public.referral_relationships
          set status = 'qualified',
              activated_at = coalesce(activated_at, now())
          where id = rel.id;

          insert into public.notifications(user_id, title, body)
          values (rel.referrer_id, 'নতুন রেফারেল অ্যাক্টিভ হয়েছে',
                  'আপনার রেফার করা ব্যবহারকারীর অ্যাকাউন্ট অনুমোদিত হয়েছে। রেফার বোনাস ৳' || (bonus::numeric / 100)::text || ' আপনার Bonus Wallet-এ যোগ হয়েছে।');
        end if;
      end if;
    end if;
  end if;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), case when p_approve then 'activation_approved' else 'activation_rejected' end,
          'activation_request', p_request_id,
          jsonb_build_object('user_id', req.user_id, 'provider', req.provider, 'trx_id', req.trx_id));
end;
$$;

revoke all on function public.admin_review_activation_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_activation_request(uuid, boolean, text) to authenticated;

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
        admin_note = left(coalesce(p_admin_note, 'Approved by Admin'), 500)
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

    select * into v_prof from public.profiles where id = v_req.user_id for update;
    select * into v_wallet from public.wallets where user_id = v_req.user_id for update;
    select coalesce(activation_fee_paisa, 10000)
      into v_fee
    from public.app_business_settings
    where id = 'primary';
    v_fee := coalesce(v_fee, 10000);
    v_act_idem := 'activation:' || v_req.user_id::text;

    -- Strictly one-time automatic activation on approved >= 100 BDT Add Money
    -- Uses ONLY Main/Active Balance (never Bonus/Refer Balance)
    if v_prof.id is not null
       and coalesce(v_prof.is_activated, false) = false
       and coalesce(v_prof.is_banned, false) = false
       and v_req.amount_paisa >= v_fee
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
      insert into public.notifications (user_id, title, body)
      values (
        v_req.user_id,
        'ডিপোজিট সফল ও অ্যাকাউন্ট অ্যাক্টিভ হয়েছে!',
        'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' অ্যাড মানি সফল হয়েছে এবং এককালীন ৳' || (v_fee::numeric / 100)::text || ' ফি কেটে আপনার অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে সক্রিয় করা হয়েছে।'
      );
    else
      insert into public.notifications (user_id, title, body)
      values (
        v_req.user_id,
        'ডিপোজিট সফল হয়েছে',
        'আপনার ৳' || (v_req.amount_paisa::numeric / 100)::text || ' ডিপোজিট সফলভাবে মূল ব্যালেন্সে যুক্ত করা হয়েছে।'
      );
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

notify pgrst, 'reload schema';
