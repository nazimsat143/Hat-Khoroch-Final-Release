-- ============================================================================
-- 20261129_admin_support_full_resolution.sql
-- Full Admin Support & Account Troubleshooting RPCs covering all 7 User Support
-- categories:
--   1. Login Issue (confirm auth record, unlock recovery lockout, sync phone)
--   2. Password Reset / Account Recovery (direct password & 4-digit PIN reset)
--   3. Add Money / Deposit Issue (paired with Admin Support attachment & jump)
--   4. Withdrawal / Payout Account Issue (multi-provider payout edit + unlock)
--   5. Referral Bonus Issue (link missing referrer & credit activation bonus)
--   6. Account Verification & Activation (with referral sync)
--   7. Other Technical Issues (ticket reply/resolve + instant user notification)
-- ============================================================================

begin;

-- 1. ADMIN USER ACCOUNT RECOVERY (LOGIN FIX, PASSWORD RESET, 4-DIGIT PIN RESET, LOCKOUT UNLOCK)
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

-- 2. ENHANCED ADMIN USER PROFILE + MULTI-PROVIDER PAYOUT UPDATE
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

-- 3. ADMIN RESOLVE / RECONCILE USER REFERRAL & BONUS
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
    values (v_referrer.id, p_referred_user_id, 'pending')
    on conflict do nothing;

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
      perform public.sync_user_referral_level_and_live_progress(v_rel.referrer_id);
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

-- 4. ADMIN REPLY / RESOLVE SUPPORT TICKET WITH AUTOMATIC NOTIFICATION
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

-- Enable realtime on support_tickets so Admin receives new tickets live
do $$
begin
  alter table public.support_tickets replica identity full;
  alter publication supabase_realtime add table public.support_tickets;
exception when others then null;
end $$;

notify pgrst, 'reload schema';

commit;
