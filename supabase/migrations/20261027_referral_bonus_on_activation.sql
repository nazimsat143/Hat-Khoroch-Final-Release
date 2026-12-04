-- Referral business-rule correction: credit the one-level referral bonus when
-- an activation request is approved, not on the referred user's first withdrawal.
-- Apply after 20261025_dynamic_business_controls.sql.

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
  rel public.referral_relationships%rowtype;
  bonus bigint := 0;
  commission_id uuid;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_request_id is null or p_approve is null then raise exception 'invalid_input'; end if;

  select * into req from public.activation_requests where id = p_request_id for update;
  if not found then raise exception 'activation_request_not_found'; end if;
  if req.status <> 'pending' then raise exception 'activation_request_already_reviewed'; end if;
  if p_approve and exists (select 1 from public.profiles where id = req.user_id and is_banned = true) then
    raise exception 'banned_user_cannot_be_activated';
  end if;

  update public.activation_requests
    set status = case when p_approve then 'approved' else 'rejected' end,
        admin_note = left(coalesce(p_note, ''), 500),
        reviewed_at = now(), reviewer_id = auth.uid()
    where id = p_request_id;

  if p_approve then
    update public.profiles set is_activated = true where id = req.user_id;

    -- A referred account earns at most one commission, at activation approval.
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

        if commission_id is not null then
          update public.wallets
            set available_balance = available_balance + bonus,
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

          update public.referral_relationships set status = 'qualified' where id = rel.id;

          insert into public.notifications(user_id, title, body)
          values (rel.referrer_id, 'নতুন রেফারেল অ্যাক্টিভ হয়েছে',
                  'আপনার রেফার করা ব্যবহারকারীর অ্যাকাউন্ট অনুমোদিত হয়েছে। রেফার বোনাস ৳' || (bonus::numeric / 100)::text || ' আপনার Reward Wallet-এ যোগ হয়েছে।');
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
