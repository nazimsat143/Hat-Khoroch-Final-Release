-- 20261123_referral_dashboard_sync_and_privacy.sql
-- Safe & Idempotent Referral Dashboard Sync, 4-Card Metrics, Strict Privacy (Zero Phone Exposure),
-- & Automatic Account Activation -> Referral Qualification + Dynamic Bonus Sync.
-- Preserves all existing tables, balances, points, wallet, auth, and unrelated features.

begin;

-- 1. Helper Trigger: Automatically transition referral from 'registered' -> 'qualified'
--    and credit dynamic app_business_settings.referral_commission_paisa when user activates.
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

      -- Always transition status to qualified so user moves from Registered -> Active automatically
      update public.referral_relationships
      set status = 'qualified'
      where id = v_rel.id
        and status not in ('qualified', 'rewarded');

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

-- Backfill any previously activated referred users whose relationship status remained 'registered'
update public.referral_relationships r
set status = 'qualified'
from public.profiles p
where p.id = r.referred_id
  and coalesce(p.is_activated, false) = true
  and r.status in ('registered', 'pending');

-- 2. Privacy-safe Referral Dashboard RPC:
--    Returns 4 exact counts (Registered, Active, Total, Ranking), dynamic bonus_paisa,
--    and two separate lists (registered_users & active_users) with ONLY full_name (ZERO phone numbers).
create or replace function public.get_my_referral_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bonus_paisa bigint := 7500;
  v_reg_count bigint := 0;
  v_act_count bigint := 0;
  v_tot_count bigint := 0;
  v_ranking bigint := 0;
  v_total_earned bigint := 0;
  v_reg_list jsonb := '[]'::jsonb;
  v_act_list jsonb := '[]'::jsonb;
begin
  if v_uid is null then
    raise exception 'auth_required';
  end if;

  select coalesce(referral_commission_paisa, 7500)
    into v_bonus_paisa
  from public.app_business_settings
  where id = 'primary';

  v_bonus_paisa := coalesce(v_bonus_paisa, 7500);

  -- Registered (not yet activated) users under current referrer
  select
    count(*)::bigint,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'referred_id', r.referred_id,
          'full_name', coalesce(nullif(trim(p.full_name), ''), 'নতুন সদস্য'),
          'created_at', r.created_at,
          'status', r.status
        )
        order by r.created_at desc
      ),
      '[]'::jsonb
    )
  into v_reg_count, v_reg_list
  from public.referral_relationships r
  left join public.profiles p on p.id = r.referred_id
  where r.referrer_id = v_uid
    and r.status not in ('qualified', 'rewarded', 'rejected')
    and coalesce(p.is_activated, false) = false;

  -- Active (qualified / rewarded / activated) users under current referrer
  select
    count(*)::bigint,
    coalesce(sum(coalesce(c.amount, v_bonus_paisa)), 0)::bigint,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'id', r.id,
          'referred_id', r.referred_id,
          'full_name', coalesce(nullif(trim(p.full_name), ''), 'সক্রিয় সদস্য'),
          'created_at', r.created_at,
          'activated_at', coalesce(c.credited_at, p.updated_at, r.created_at),
          'bonus_paisa', coalesce(c.amount, v_bonus_paisa),
          'status', case when r.status in ('qualified', 'rewarded') then r.status else 'qualified' end
        )
        order by coalesce(c.credited_at, r.created_at) desc
      ),
      '[]'::jsonb
    )
  into v_act_count, v_total_earned, v_act_list
  from public.referral_relationships r
  left join public.profiles p on p.id = r.referred_id
  left join public.referral_commissions c
    on c.referral_relationship_id = r.id
   and c.status in ('credited', 'paid', 'approved', 'completed')
  where r.referrer_id = v_uid
    and r.status <> 'rejected'
    and (r.status in ('qualified', 'rewarded') or coalesce(p.is_activated, false) = true);

  v_tot_count := coalesce(v_reg_count, 0) + coalesce(v_act_count, 0);

  -- Exact live ranking among all non-banned referrers
  with ref_agg as (
    select
      r.referrer_id,
      count(*) filter (where r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)::bigint as act_cnt,
      count(*) filter (where r.status <> 'rejected')::bigint as tot_cnt,
      coalesce(sum(c.amount) filter (where c.status in ('credited', 'paid', 'approved', 'completed')), 0)::bigint as bonus_sum
    from public.referral_relationships r
    join public.profiles up on up.id = r.referrer_id and coalesce(up.is_banned, false) = false
    left join public.profiles rp on rp.id = r.referred_id
    left join public.referral_commissions c on c.referral_relationship_id = r.id
    group by r.referrer_id
  ),
  ranked as (
    select
      referrer_id,
      row_number() over (order by act_cnt desc, tot_cnt desc, bonus_sum desc, referrer_id)::bigint as rnk
    from ref_agg
    where tot_cnt > 0
  )
  select rnk into v_ranking
  from ranked
  where referrer_id = v_uid;

  return jsonb_build_object(
    'registered_count', coalesce(v_reg_count, 0),
    'active_count', coalesce(v_act_count, 0),
    'total_count', coalesce(v_tot_count, 0),
    'ranking', coalesce(v_ranking, 0),
    'bonus_paisa', v_bonus_paisa,
    'total_earned_paisa', coalesce(v_total_earned, 0),
    'registered_users', coalesce(v_reg_list, '[]'::jsonb),
    'active_users', coalesce(v_act_list, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_my_referral_dashboard() from public, anon;
grant execute on function public.get_my_referral_dashboard() to authenticated;

-- 3. Privacy-hardened Leaderboard RPC (never expose phone numbers, not even masked)
create or replace function public.get_referral_leaderboard(p_limit integer default 50)
returns table (
  rank bigint,
  user_id uuid,
  full_name text,
  phone_masked text,
  verified_count bigint,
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
      row_number() over (order by rs.v_count desc, rs.total_bonus desc, rs.referrer_id) as r_num,
      p.id as u_id,
      coalesce(nullif(trim(p.full_name), ''), 'সদস্য') as u_name,
      ''::text as u_phone,
      rs.v_count,
      rs.total_bonus,
      (p.id = current_uid) as is_me
    from referral_stats rs
    join public.profiles p on p.id = rs.referrer_id
    where coalesce(p.is_banned, false) = false
  )
  select
    r_num as rank,
    u_id as user_id,
    u_name as full_name,
    u_phone as phone_masked,
    v_count as verified_count,
    total_bonus as total_bonus_paisa,
    is_me as is_current_user
  from ranked
  order by rank asc
  limit coalesce(p_limit, 50);
end;
$$;

revoke all on function public.get_referral_leaderboard(integer) from public, anon;
grant execute on function public.get_referral_leaderboard(integer) to authenticated;

-- 4. Enable Realtime on referral tables so Dashboard, Referral Page & Admin App stay live-synced
do $$
declare
  t text;
  rt_tables text[] := array['referral_relationships', 'referral_commissions'];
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

notify pgrst, 'reload schema';

commit;
