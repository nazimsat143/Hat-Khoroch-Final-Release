-- 20261126_campaign_modes_gifts_and_claims.sql
-- Dual Campaign Modes: (1) Cash Prize Pool with Auto-Split + Target/Optional End Date
--                      (2) Gift/Product Prizes with Photo, Details & Winner-Only Delivery Claim Form
-- Plus Scheduled Upcoming Launch Visibility & Manual Past Campaign Archiving in Admin App.

begin;

-- ============================================================================
-- 1. EXTEND referral_campaigns FOR PRIZE MODES, PRIZE POOL & OPTIONAL END DATE
-- ============================================================================
alter table public.referral_campaigns
  add column if not exists prize_mode text not null default 'cash',
  add column if not exists total_prize_pool_paisa bigint not null default 0,
  add column if not exists end_mode text not null default 'target_only';

alter table public.referral_campaigns
  alter column end_time drop not null;

do $$
begin
  alter table public.referral_campaigns drop constraint if exists referral_campaigns_prize_mode_check;
  alter table public.referral_campaigns
    add constraint referral_campaigns_prize_mode_check
    check (prize_mode in ('cash', 'gift'));
exception when others then null;
end $$;

do $$
begin
  alter table public.referral_campaigns drop constraint if exists referral_campaigns_end_mode_check;
  alter table public.referral_campaigns
    add constraint referral_campaigns_end_mode_check
    check (end_mode in ('target_only', 'time_and_target', 'time_only'));
exception when others then null;
end $$;

-- Backfill total_prize_pool_paisa from existing prizes JSON when 0
update public.referral_campaigns c
set total_prize_pool_paisa = coalesce((
  select sum(coalesce((elem->>'amount_paisa')::bigint, 0))
  from jsonb_array_elements(c.prizes) as elem
), 0)
where coalesce(c.total_prize_pool_paisa, 0) = 0
  and jsonb_typeof(c.prizes) = 'array';

-- ============================================================================
-- 2. EXTEND campaign_winners FOR GIFT METADATA & CLAIM STATUS
-- ============================================================================
alter table public.campaign_winners
  add column if not exists prize_mode text not null default 'cash',
  add column if not exists gift_name text,
  add column if not exists gift_image_url text,
  add column if not exists gift_description text,
  add column if not exists claim_status text not null default 'unclaimed',
  add column if not exists claimed_at timestamptz,
  add column if not exists shipping_note text;

do $$
begin
  alter table public.campaign_winners drop constraint if exists campaign_winners_prize_mode_check;
  alter table public.campaign_winners
    add constraint campaign_winners_prize_mode_check
    check (prize_mode in ('cash', 'gift'));
exception when others then null;
end $$;

do $$
begin
  alter table public.campaign_winners drop constraint if exists campaign_winners_claim_status_check;
  alter table public.campaign_winners
    add constraint campaign_winners_claim_status_check
    check (claim_status in ('unclaimed', 'claimed', 'processing', 'shipped', 'delivered'));
exception when others then null;
end $$;

-- ============================================================================
-- 3. PRIVATE WINNER GIFT DELIVERY CLAIMS TABLE (STRICT OWNER/ADMIN RLS ONLY)
-- ============================================================================
create table if not exists public.campaign_gift_claims (
  id uuid primary key default gen_random_uuid(),
  winner_id uuid not null unique references public.campaign_winners(id) on delete cascade,
  campaign_id uuid not null references public.referral_campaigns(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  delivery_full_name text not null,
  delivery_phone text not null,
  delivery_address text not null,
  delivery_note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists campaign_gift_claims_user_idx on public.campaign_gift_claims(user_id);
create index if not exists campaign_gift_claims_camp_idx on public.campaign_gift_claims(campaign_id);

alter table public.campaign_gift_claims enable row level security;

drop policy if exists gift_claims_select_own_or_admin on public.campaign_gift_claims;
create policy gift_claims_select_own_or_admin
  on public.campaign_gift_claims for select to authenticated
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists gift_claims_insert_own_or_admin on public.campaign_gift_claims;
create policy gift_claims_insert_own_or_admin
  on public.campaign_gift_claims for insert to authenticated
  with check (auth.uid() = user_id or public.is_admin());

drop policy if exists gift_claims_update_own_or_admin on public.campaign_gift_claims;
create policy gift_claims_update_own_or_admin
  on public.campaign_gift_claims for update to authenticated
  using (auth.uid() = user_id or public.is_admin())
  with check (auth.uid() = user_id or public.is_admin());

grant select, insert, update on public.campaign_gift_claims to authenticated;

-- ============================================================================
-- 4. LIVE LEADERBOARD RPC (Supports Cash + Gift Info & Nullable end_time)
-- ============================================================================
drop function if exists public.get_campaign_leaderboard(uuid, integer);

create or replace function public.get_campaign_leaderboard(p_campaign_id uuid, p_limit integer default 100)
returns table (
  rank bigint,
  user_id uuid,
  full_name text,
  avatar_url text,
  verified_count bigint,
  is_current_user boolean,
  assigned_prize text,
  assigned_prize_paisa bigint,
  assigned_gift_image_url text,
  assigned_gift_description text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  c_row public.referral_campaigns%rowtype;
  current_uid uuid := auth.uid();
begin
  select * into c_row from public.referral_campaigns where id = p_campaign_id;
  if not found then return; end if;

  return query
  with campaign_referrals as (
    select
      r.referrer_id,
      count(r.id)::bigint as v_count,
      max(coalesce(r.activated_at, c.credited_at, r.created_at)) as reached_at
    from public.referral_relationships r
    join public.profiles p on p.id = r.referrer_id
    left join public.profiles rp on rp.id = r.referred_id
    left join public.referral_commissions c
      on c.referral_relationship_id = r.id
     and c.status in ('credited', 'paid', 'approved', 'completed')
    where coalesce(p.is_activated, false) = true
      and coalesce(p.is_banned, false) = false
      and r.status <> 'rejected'
      and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
      and coalesce(rp.is_banned, false) = false
      and coalesce(r.activated_at, c.credited_at, r.created_at) >= c_row.start_time
      and (c_row.end_time is null or coalesce(r.activated_at, c.credited_at, r.created_at) <= c_row.end_time)
    group by r.referrer_id
  ),
  ranked as (
    select
      row_number() over (order by cr.v_count desc, cr.reached_at asc, cr.referrer_id asc) as r_num,
      p.id as u_id,
      coalesce(nullif(trim(p.full_name), ''), 'সদস্য') as u_name,
      p.avatar_url as u_avatar,
      cr.v_count,
      (p.id = current_uid) as is_me
    from campaign_referrals cr
    join public.profiles p on p.id = cr.referrer_id
  )
  select
    r.r_num as rank,
    r.u_id as user_id,
    r.u_name as full_name,
    r.u_avatar as avatar_url,
    r.v_count as verified_count,
    r.is_me as is_current_user,
    coalesce(
      (
        select coalesce(nullif(elem->>'gift_name', ''), elem->>'prize')
        from jsonb_array_elements(c_row.prizes) as elem
        where (elem->>'rank')::int = r.r_num::int
        limit 1
      ),
      case
        when r.r_num <= c_row.total_winners then
          case when c_row.prize_mode = 'gift' then 'বিশেষ গিফট পুরস্কার' else 'বিশেষ পুরস্কার' end
        else ''
      end
    ) as assigned_prize,
    coalesce(
      (
        select (elem->>'amount_paisa')::bigint
        from jsonb_array_elements(c_row.prizes) as elem
        where (elem->>'rank')::int = r.r_num::int
        limit 1
      ),
      0
    ) as assigned_prize_paisa,
    (
      select nullif(trim(elem->>'gift_image_url'), '')
      from jsonb_array_elements(c_row.prizes) as elem
      where (elem->>'rank')::int = r.r_num::int
      limit 1
    ) as assigned_gift_image_url,
    (
      select nullif(trim(elem->>'gift_description'), '')
      from jsonb_array_elements(c_row.prizes) as elem
      where (elem->>'rank')::int = r.r_num::int
      limit 1
    ) as assigned_gift_description
  from ranked r
  order by r.r_num asc
  limit coalesce(p_limit, 100);
end;
$$;

revoke all on function public.get_campaign_leaderboard(uuid, integer) from public, anon;
grant execute on function public.get_campaign_leaderboard(uuid, integer) to authenticated;

-- ============================================================================
-- 5. INTERNAL HELPER TO AUTO-DECLARE WINNERS WHEN TARGET IS REACHED
-- ============================================================================
create or replace function public.finalize_campaign_winners_internal(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  c_row public.referral_campaigns%rowtype;
  item record;
  p_prize_text text;
  p_amount bigint;
  p_gift_name text;
  p_gift_img text;
  p_gift_desc text;
  v_achieved bigint := 0;
begin
  select * into c_row from public.referral_campaigns where id = p_campaign_id for update;
  if not found then return; end if;

  select count(r.id)::bigint
    into v_achieved
  from public.referral_relationships r
  join public.profiles p on p.id = r.referrer_id
  left join public.profiles rp on rp.id = r.referred_id
  left join public.referral_commissions c
    on c.referral_relationship_id = r.id
   and c.status in ('credited', 'paid', 'approved', 'completed')
  where coalesce(p.is_activated, false) = true
    and coalesce(p.is_banned, false) = false
    and r.status <> 'rejected'
    and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
    and coalesce(rp.is_banned, false) = false
    and coalesce(r.activated_at, c.credited_at, r.created_at) >= c_row.start_time
    and (c_row.end_time is null or coalesce(r.activated_at, c.credited_at, r.created_at) <= c_row.end_time);

  delete from public.campaign_winners
  where campaign_id = p_campaign_id
    and payout_status = 'pending'
    and coalesce(claim_status, 'unclaimed') = 'unclaimed';

  for item in (
    select * from public.get_campaign_leaderboard(p_campaign_id, c_row.total_winners)
  ) loop
    p_prize_text := null;
    p_amount := 0;
    p_gift_name := null;
    p_gift_img := null;
    p_gift_desc := null;

    select
      coalesce(nullif(trim(elem->>'gift_name'), ''), elem->>'prize', 'পুরস্কার'),
      coalesce((elem->>'amount_paisa')::bigint, 0),
      nullif(trim(elem->>'gift_name'), ''),
      nullif(trim(elem->>'gift_image_url'), ''),
      nullif(trim(elem->>'gift_description'), '')
    into p_prize_text, p_amount, p_gift_name, p_gift_img, p_gift_desc
    from jsonb_array_elements(c_row.prizes) as elem
    where (elem->>'rank')::int = item.rank::int
    limit 1;

    insert into public.campaign_winners (
      campaign_id, user_id, rank, referral_count, prize_amount_paisa, prize_description,
      payout_status, winner_name, winner_avatar_url, campaign_number, target_referrals, achieved_referrals, won_at,
      prize_mode, gift_name, gift_image_url, gift_description, claim_status
    )
    values (
      p_campaign_id,
      item.user_id,
      item.rank::int,
      item.verified_count::int,
      case when c_row.prize_mode = 'gift' then 0 else coalesce(p_amount, item.assigned_prize_paisa, 0) end,
      coalesce(p_prize_text, item.assigned_prize, 'বিশেষ পুরস্কার'),
      'pending',
      item.full_name,
      item.avatar_url,
      coalesce(c_row.campaign_number, 1),
      coalesce(c_row.target_referrals, 1000),
      greatest(coalesce(c_row.achieved_referrals, 0), coalesce(v_achieved, 0))::int,
      now(),
      coalesce(c_row.prize_mode, 'cash'),
      coalesce(p_gift_name, case when c_row.prize_mode = 'gift' then coalesce(p_prize_text, 'গিফট পুরস্কার') else null end),
      coalesce(p_gift_img, item.assigned_gift_image_url),
      coalesce(p_gift_desc, item.assigned_gift_description),
      'unclaimed'
    )
    on conflict (campaign_id, rank) do update
    set
      user_id = excluded.user_id,
      referral_count = excluded.referral_count,
      prize_amount_paisa = excluded.prize_amount_paisa,
      prize_description = excluded.prize_description,
      winner_name = excluded.winner_name,
      winner_avatar_url = excluded.winner_avatar_url,
      campaign_number = excluded.campaign_number,
      target_referrals = excluded.target_referrals,
      achieved_referrals = excluded.achieved_referrals,
      won_at = excluded.won_at,
      prize_mode = excluded.prize_mode,
      gift_name = excluded.gift_name,
      gift_image_url = excluded.gift_image_url,
      gift_description = excluded.gift_description
    where public.campaign_winners.payout_status = 'pending'
      and coalesce(public.campaign_winners.claim_status, 'unclaimed') = 'unclaimed';

    if item.user_id is not null then
      insert into public.notifications (user_id, title, body)
      values (
        item.user_id,
        'অভিনন্দন! ক্যাম্পেইন #' || coalesce(c_row.campaign_number, 1)::text || ' বিজয়ী হয়েছেন!',
        case
          when c_row.prize_mode = 'gift' then
            'আপনি "' || coalesce(c_row.title, 'রেফারেল ক্যাম্পেইন') || '"-এ #' || item.rank::text || ' স্থান অর্জন করে "' || coalesce(p_gift_name, p_prize_text, 'গিফট পুরস্কার') || '" জিতেছেন! রেফার পেজ থেকে আপনার ডেলিভারি ঠিকানা জমা দিন।'
          else
            'আপনি "' || coalesce(c_row.title, 'রেফারেল ক্যাম্পেইন') || '"-এ #' || item.rank::text || ' স্থান অর্জন করেছেন (' || coalesce(p_prize_text, 'নগদ পুরস্কার') || ')।'
        end
      );
    end if;
  end loop;

  update public.referral_campaigns
  set status = 'completed',
      achieved_referrals = greatest(coalesce(achieved_referrals, 0), coalesce(v_achieved, 0))::int
  where id = p_campaign_id;
end;
$$;

-- Trigger referral activation qualification + automatic target completion check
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
  v_camp record;
  v_camp_achieved bigint := 0;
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

      update public.referral_relationships
      set status = 'qualified',
          activated_at = coalesce(activated_at, now())
      where id = v_rel.id
        and (status not in ('qualified', 'rewarded') or activated_at is null);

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

      -- Check if any running target-based campaign just hit its community target
      for v_camp in (
        select * from public.referral_campaigns
        where status = 'active'
          and start_time <= now()
          and (end_time is null or end_time >= now())
          and coalesce(end_mode, 'target_only') in ('target_only', 'time_and_target')
          and coalesce(target_referrals, 0) > 0
      ) loop
        select count(r.id)::bigint
          into v_camp_achieved
        from public.referral_relationships r
        join public.profiles p on p.id = r.referrer_id
        left join public.profiles rp on rp.id = r.referred_id
        left join public.referral_commissions c
          on c.referral_relationship_id = r.id
         and c.status in ('credited', 'paid', 'approved', 'completed')
        where coalesce(p.is_activated, false) = true
          and coalesce(p.is_banned, false) = false
          and r.status <> 'rejected'
          and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
          and coalesce(rp.is_banned, false) = false
          and coalesce(r.activated_at, c.credited_at, r.created_at) >= v_camp.start_time
          and (v_camp.end_time is null or coalesce(r.activated_at, c.credited_at, r.created_at) <= v_camp.end_time);

        if v_camp_achieved >= v_camp.target_referrals then
          perform public.finalize_campaign_winners_internal(v_camp.id);
        end if;
      end loop;
    end if;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 6. LIVE CAMPAIGN STATE RPC (Running + Upcoming + Winner Gift Claims)
-- ============================================================================
create or replace function public.get_campaign_live_state(p_campaign_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_is_activated boolean := false;
  c_row public.referral_campaigns%rowtype;
  v_has_running boolean := false;
  v_community_total bigint := 0;
  v_my_rank bigint := 0;
  v_my_refs bigint := 0;
  v_lb jsonb := '[]'::jsonb;
  v_upcoming jsonb := '[]'::jsonb;
  v_my_gifts jsonb := '[]'::jsonb;
begin
  if v_uid is not null then
    select coalesce(is_activated, false) into v_is_activated
    from public.profiles
    where id = v_uid;
  end if;

  -- Gather upcoming campaigns visible to all users (start_time in the future)
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', uc.id,
        'campaign_number', coalesce(uc.campaign_number, 1),
        'title', uc.title,
        'description', uc.description,
        'campaign_type', uc.campaign_type,
        'prize_mode', coalesce(uc.prize_mode, 'cash'),
        'total_prize_pool_paisa', coalesce(uc.total_prize_pool_paisa, 0),
        'end_mode', coalesce(uc.end_mode, 'target_only'),
        'start_time', uc.start_time,
        'end_time', uc.end_time,
        'status', uc.status,
        'prizes', uc.prizes,
        'total_winners', uc.total_winners,
        'target_referrals', coalesce(uc.target_referrals, 1000),
        'achieved_referrals', coalesce(uc.achieved_referrals, 0),
        'is_featured', uc.is_featured,
        'created_at', uc.created_at
      )
      order by uc.start_time asc
    ),
    '[]'::jsonb
  )
  into v_upcoming
  from public.referral_campaigns uc
  where uc.status in ('active', 'draft', 'paused')
    and uc.start_time > now();

  -- Current user's own gift wins (only returned to winning user themselves)
  if v_uid is not null then
    select coalesce(
      jsonb_agg(
        jsonb_build_object(
          'winner_id', w.id,
          'campaign_id', w.campaign_id,
          'campaign_number', coalesce(w.campaign_number, c.campaign_number, 1),
          'campaign_title', coalesce(c.title, 'রেফারেল ক্যাম্পেইন'),
          'rank', w.rank,
          'referral_count', w.referral_count,
          'gift_name', coalesce(nullif(trim(w.gift_name), ''), nullif(trim(w.prize_description), ''), 'গিফট পুরস্কার'),
          'gift_image_url', w.gift_image_url,
          'gift_description', coalesce(w.gift_description, ''),
          'claim_status', coalesce(w.claim_status, 'unclaimed'),
          'shipping_note', coalesce(w.shipping_note, ''),
          'won_at', coalesce(w.won_at, w.created_at),
          'delivery_full_name', gc.delivery_full_name,
          'delivery_phone', gc.delivery_phone,
          'delivery_address', gc.delivery_address,
          'delivery_note', gc.delivery_note
        )
        order by coalesce(w.won_at, w.created_at) desc
      ),
      '[]'::jsonb
    )
    into v_my_gifts
    from public.campaign_winners w
    left join public.referral_campaigns c on c.id = w.campaign_id
    left join public.campaign_gift_claims gc on gc.winner_id = w.id
    where w.user_id = v_uid
      and coalesce(w.prize_mode, 'cash') = 'gift';
  end if;

  if p_campaign_id is not null then
    select * into c_row from public.referral_campaigns where id = p_campaign_id;
    v_has_running := found;
  else
    select * into c_row
    from public.referral_campaigns
    where status in ('active', 'paused')
      and start_time <= now()
    order by (status = 'active') desc, created_at desc
    limit 1;
    v_has_running := found;
  end if;

  if not v_has_running then
    return jsonb_build_object(
      'campaign', null,
      'community_active_referrals', 0,
      'user_is_activated', coalesce(v_is_activated, false),
      'my_rank', 0,
      'my_active_referrals', 0,
      'leaderboard', '[]'::jsonb,
      'upcoming_campaigns', coalesce(v_upcoming, '[]'::jsonb),
      'my_gift_wins', coalesce(v_my_gifts, '[]'::jsonb)
    );
  end if;

  select count(r.id)::bigint
    into v_community_total
  from public.referral_relationships r
  join public.profiles p on p.id = r.referrer_id
  left join public.profiles rp on rp.id = r.referred_id
  left join public.referral_commissions c
    on c.referral_relationship_id = r.id
   and c.status in ('credited', 'paid', 'approved', 'completed')
  where coalesce(p.is_activated, false) = true
    and coalesce(p.is_banned, false) = false
    and r.status <> 'rejected'
    and (r.status in ('qualified', 'rewarded') or coalesce(rp.is_activated, false) = true)
    and coalesce(rp.is_banned, false) = false
    and coalesce(r.activated_at, c.credited_at, r.created_at) >= c_row.start_time
    and (c_row.end_time is null or coalesce(r.activated_at, c.credited_at, r.created_at) <= c_row.end_time);

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'rank', lb.rank,
        'user_id', lb.user_id,
        'full_name', lb.full_name,
        'avatar_url', lb.avatar_url,
        'verified_count', lb.verified_count,
        'is_current_user', lb.is_current_user,
        'assigned_prize', lb.assigned_prize,
        'assigned_prize_paisa', lb.assigned_prize_paisa,
        'assigned_gift_image_url', lb.assigned_gift_image_url,
        'assigned_gift_description', lb.assigned_gift_description
      )
      order by lb.rank asc
    ),
    '[]'::jsonb
  )
  into v_lb
  from public.get_campaign_leaderboard(c_row.id, 100) lb;

  if v_uid is not null then
    select coalesce(lb.rank, 0), coalesce(lb.verified_count, 0)
      into v_my_rank, v_my_refs
    from public.get_campaign_leaderboard(c_row.id, 500) lb
    where lb.user_id = v_uid
    limit 1;
  end if;

  return jsonb_build_object(
    'campaign', jsonb_build_object(
      'id', c_row.id,
      'campaign_number', coalesce(c_row.campaign_number, 1),
      'title', c_row.title,
      'description', c_row.description,
      'campaign_type', c_row.campaign_type,
      'prize_mode', coalesce(c_row.prize_mode, 'cash'),
      'total_prize_pool_paisa', coalesce(c_row.total_prize_pool_paisa, 0),
      'end_mode', coalesce(c_row.end_mode, 'target_only'),
      'start_time', c_row.start_time,
      'end_time', c_row.end_time,
      'status', c_row.status,
      'prizes', c_row.prizes,
      'total_winners', c_row.total_winners,
      'target_referrals', coalesce(c_row.target_referrals, 1000),
      'achieved_referrals', greatest(coalesce(c_row.achieved_referrals, 0), coalesce(v_community_total, 0)),
      'is_featured', c_row.is_featured,
      'created_at', c_row.created_at
    ),
    'community_active_referrals', coalesce(v_community_total, 0),
    'user_is_activated', coalesce(v_is_activated, false),
    'my_rank', coalesce(v_my_rank, 0),
    'my_active_referrals', coalesce(v_my_refs, 0),
    'leaderboard', coalesce(v_lb, '[]'::jsonb),
    'upcoming_campaigns', coalesce(v_upcoming, '[]'::jsonb),
    'my_gift_wins', coalesce(v_my_gifts, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_campaign_live_state(uuid) from public, anon;
grant execute on function public.get_campaign_live_state(uuid) to authenticated;

-- ============================================================================
-- 7. PRIVACY-SAFE PAST WINNERS (CASH + GIFT MODES, ZERO PHONE NUMBERS)
-- ============================================================================
create or replace function public.get_past_campaign_winners(p_limit integer default 100)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items jsonb := '[]'::jsonb;
begin
  select coalesce(
    jsonb_agg(item order by won_at_ts desc, rank_num asc),
    '[]'::jsonb
  )
  into v_items
  from (
    select
      coalesce(w.won_at, w.created_at) as won_at_ts,
      w.rank as rank_num,
      jsonb_build_object(
        'id', w.id,
        'campaign_id', w.campaign_id,
        'campaign_number', coalesce(w.campaign_number, c.campaign_number, 1),
        'campaign_title', coalesce(c.title, 'রেফারেল ক্যাম্পেইন'),
        'target_referrals', coalesce(w.target_referrals, c.target_referrals, 1000),
        'achieved_referrals', coalesce(w.achieved_referrals, c.achieved_referrals, 0),
        'prize_mode', coalesce(w.prize_mode, c.prize_mode, 'cash'),
        'total_prize_pool_paisa', coalesce(c.total_prize_pool_paisa, 0),
        'end_mode', coalesce(c.end_mode, 'target_only'),
        'user_id', w.user_id,
        'rank', w.rank,
        'winner_name', coalesce(nullif(trim(w.winner_name), ''), nullif(trim(p.full_name), ''), 'বিজয়ী সদস্য'),
        'winner_avatar_url', coalesce(nullif(trim(w.winner_avatar_url), ''), p.avatar_url),
        'referral_count', coalesce(w.referral_count, 0),
        'prize_amount_paisa', coalesce(w.prize_amount_paisa, 0),
        'prize_description', coalesce(nullif(trim(w.prize_description), ''), nullif(trim(w.gift_name), ''), '৳' || round(coalesce(w.prize_amount_paisa, 0)::numeric / 100)::text || ' নগদ'),
        'gift_name', w.gift_name,
        'gift_image_url', w.gift_image_url,
        'gift_description', w.gift_description,
        'claim_status', coalesce(w.claim_status, 'unclaimed'),
        'payout_status', w.payout_status,
        'won_at', coalesce(w.won_at, w.created_at)
      ) as item
    from public.campaign_winners w
    left join public.referral_campaigns c on c.id = w.campaign_id
    left join public.profiles p on p.id = w.user_id
    order by coalesce(w.won_at, w.created_at) desc, w.rank asc
    limit coalesce(p_limit, 100)
  ) sub;

  return v_items;
end;
$$;

revoke all on function public.get_past_campaign_winners(integer) from public, anon;
grant execute on function public.get_past_campaign_winners(integer) to authenticated;

-- ============================================================================
-- 8. WINNER-ONLY GIFT CLAIM & DELIVERY ADDRESS SUBMISSION RPC
-- ============================================================================
create or replace function public.submit_campaign_gift_claim(
  p_winner_id uuid,
  p_full_name text,
  p_phone text,
  p_address text,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_win public.campaign_winners%rowtype;
  v_clean_name text := left(trim(coalesce(p_full_name, '')), 120);
  v_clean_phone text := left(regexp_replace(trim(coalesce(p_phone, '')), '[\s-]+', '', 'g'), 24);
  v_clean_addr text := left(trim(coalesce(p_address, '')), 500);
  v_clean_note text := left(trim(coalesce(p_note, '')), 300);
  v_next_claim_status text;
begin
  if v_uid is null then
    raise exception 'authentication_required';
  end if;

  select * into v_win
  from public.campaign_winners
  where id = p_winner_id
  for update;

  if not found then
    raise exception 'winner_not_found';
  end if;

  if v_win.user_id is distinct from v_uid then
    raise exception 'only_assigned_winner_can_claim';
  end if;

  if coalesce(v_win.prize_mode, 'cash') <> 'gift' then
    raise exception 'not_a_gift_prize';
  end if;

  if length(v_clean_name) < 2 then
    raise exception 'delivery_name_required';
  end if;
  if length(v_clean_phone) < 10 then
    raise exception 'delivery_phone_invalid';
  end if;
  if length(v_clean_addr) < 6 then
    raise exception 'delivery_address_required';
  end if;

  insert into public.campaign_gift_claims (
    winner_id, campaign_id, user_id,
    delivery_full_name, delivery_phone, delivery_address, delivery_note, updated_at
  ) values (
    v_win.id, v_win.campaign_id, v_uid,
    v_clean_name, v_clean_phone, v_clean_addr, v_clean_note, now()
  )
  on conflict (winner_id) do update
  set delivery_full_name = excluded.delivery_full_name,
      delivery_phone = excluded.delivery_phone,
      delivery_address = excluded.delivery_address,
      delivery_note = excluded.delivery_note,
      updated_at = now();

  v_next_claim_status := case
    when coalesce(v_win.claim_status, 'unclaimed') = 'unclaimed' then 'claimed'
    else v_win.claim_status
  end;

  update public.campaign_winners
  set claim_status = v_next_claim_status,
      claimed_at = coalesce(claimed_at, now())
  where id = v_win.id;

  return jsonb_build_object(
    'winner_id', v_win.id,
    'claim_status', v_next_claim_status,
    'claimed_at', coalesce(v_win.claimed_at, now())
  );
end;
$$;

revoke all on function public.submit_campaign_gift_claim(uuid, text, text, text, text) from public, anon;
grant execute on function public.submit_campaign_gift_claim(uuid, text, text, text, text) to authenticated;

-- ============================================================================
-- 9. ADMIN CAMPAIGN & WINNER RPCs (Cash Pool + Gift Mode + Past Campaign Entry)
-- ============================================================================
drop function if exists public.admin_upsert_referral_campaign(uuid, integer, text, text, text, timestamptz, timestamptz, integer, integer, jsonb, text);

create or replace function public.admin_upsert_referral_campaign(
  p_id uuid default null,
  p_campaign_number integer default null,
  p_title text default '',
  p_description text default '',
  p_campaign_type text default 'monthly',
  p_start_time timestamptz default now(),
  p_end_time timestamptz default null,
  p_total_winners integer default 3,
  p_target_referrals integer default 1000,
  p_prizes jsonb default '[]'::jsonb,
  p_status text default 'active',
  p_prize_mode text default 'cash',
  p_total_prize_pool_paisa bigint default 0,
  p_end_mode text default 'target_only',
  p_achieved_referrals integer default null
)
returns public.referral_campaigns
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.referral_campaigns%rowtype;
  v_num integer := p_campaign_number;
  v_winners integer := greatest(1, coalesce(p_total_winners, 3));
  v_target integer := greatest(0, coalesce(p_target_referrals, 1000));
  v_status text := coalesce(nullif(trim(p_status), ''), 'active');
  v_type text := coalesce(nullif(trim(p_campaign_type), ''), 'monthly');
  v_mode text := coalesce(nullif(trim(p_prize_mode), ''), 'cash');
  v_end_mode text := coalesce(nullif(trim(p_end_mode), ''), 'target_only');
  v_pool bigint := greatest(0, coalesce(p_total_prize_pool_paisa, 0));
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  if length(trim(coalesce(p_title, ''))) < 2 then
    raise exception 'campaign_title_required';
  end if;

  if v_status not in ('draft', 'active', 'paused', 'completed', 'ended', 'cancelled') then
    v_status := 'active';
  end if;
  if v_type not in ('monthly', 'yearly', 'custom', 'special') then
    v_type := 'monthly';
  end if;
  if v_mode not in ('cash', 'gift') then
    v_mode := 'cash';
  end if;
  if v_end_mode not in ('target_only', 'time_and_target', 'time_only') then
    v_end_mode := 'target_only';
  end if;

  if v_end_mode = 'target_only' and p_end_time is null then
    -- keep null end_time cleanly
    null;
  elsif v_end_mode <> 'target_only' and p_end_time is null then
    p_end_time := coalesce(p_start_time, now()) + interval '30 days';
  end if;

  if p_id is not null then
    update public.referral_campaigns
    set
      campaign_number = coalesce(nullif(v_num, 0), campaign_number),
      title = trim(p_title),
      description = trim(coalesce(p_description, '')),
      campaign_type = v_type,
      prize_mode = v_mode,
      total_prize_pool_paisa = v_pool,
      end_mode = v_end_mode,
      start_time = coalesce(p_start_time, start_time),
      end_time = case when v_end_mode = 'target_only' then null else coalesce(p_end_time, end_time) end,
      total_winners = v_winners,
      target_referrals = v_target,
      achieved_referrals = coalesce(p_achieved_referrals, achieved_referrals),
      prizes = coalesce(p_prizes, '[]'::jsonb),
      status = v_status
    where id = p_id
    returning * into v_row;

    if not found then
      raise exception 'campaign_not_found';
    end if;
  else
    if v_num is null or v_num <= 0 then
      select coalesce(max(campaign_number), 0) + 1 into v_num from public.referral_campaigns;
    end if;

    insert into public.referral_campaigns (
      campaign_number, title, description, campaign_type, prize_mode, total_prize_pool_paisa, end_mode,
      start_time, end_time, total_winners, target_referrals, achieved_referrals, prizes, status, is_featured, created_by
    ) values (
      v_num, trim(p_title), trim(coalesce(p_description, '')), v_type, v_mode, v_pool, v_end_mode,
      coalesce(p_start_time, now()),
      case when v_end_mode = 'target_only' then null else p_end_time end,
      v_winners, v_target, coalesce(p_achieved_referrals, 0), coalesce(p_prizes, '[]'::jsonb), v_status, true, auth.uid()
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.admin_upsert_referral_campaign(uuid, integer, text, text, text, timestamptz, timestamptz, integer, integer, jsonb, text, text, bigint, text, integer) from public, anon;
grant execute on function public.admin_upsert_referral_campaign(uuid, integer, text, text, text, timestamptz, timestamptz, integer, integer, jsonb, text, text, bigint, text, integer) to authenticated;

create or replace function public.admin_declare_campaign_winners(p_campaign_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if not exists (select 1 from public.referral_campaigns where id = p_campaign_id) then
    raise exception 'campaign_not_found';
  end if;

  perform public.finalize_campaign_winners_internal(p_campaign_id);

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'declare_campaign_winners',
    'referral_campaign',
    p_campaign_id,
    jsonb_build_object('campaign_id', p_campaign_id)
  );
end;
$$;

revoke all on function public.admin_declare_campaign_winners(uuid) from public, anon;
grant execute on function public.admin_declare_campaign_winners(uuid) to authenticated;

drop function if exists public.admin_upsert_campaign_winner(uuid, uuid, uuid, text, text, integer, integer, bigint, text, timestamptz, text, integer, integer, integer);

create or replace function public.admin_upsert_campaign_winner(
  p_winner_id uuid default null,
  p_campaign_id uuid default null,
  p_user_id uuid default null,
  p_winner_name text default '',
  p_winner_avatar_url text default null,
  p_rank integer default 1,
  p_referral_count integer default 0,
  p_prize_amount_paisa bigint default 0,
  p_prize_description text default '',
  p_won_at timestamptz default now(),
  p_payout_status text default 'delivered',
  p_target_referrals integer default null,
  p_achieved_referrals integer default null,
  p_campaign_number integer default null,
  p_prize_mode text default null,
  p_gift_name text default null,
  p_gift_image_url text default null,
  p_gift_description text default null,
  p_claim_status text default null
)
returns public.campaign_winners
language plpgsql
security definer
set search_path = public
as $$
declare
  v_camp public.referral_campaigns%rowtype;
  v_prof public.profiles%rowtype;
  v_name text := trim(coalesce(p_winner_name, ''));
  v_avatar text := nullif(trim(coalesce(p_winner_avatar_url, '')), '');
  v_rank integer := greatest(1, coalesce(p_rank, 1));
  v_refs integer := greatest(0, coalesce(p_referral_count, 0));
  v_amount bigint := greatest(0, coalesce(p_prize_amount_paisa, 0));
  v_desc text := trim(coalesce(p_prize_description, ''));
  v_status text := coalesce(nullif(trim(p_payout_status), ''), 'delivered');
  v_won_at timestamptz := coalesce(p_won_at, now());
  v_camp_id uuid := p_campaign_id;
  v_mode text;
  v_gift_name text := nullif(trim(coalesce(p_gift_name, '')), '');
  v_gift_img text := nullif(trim(coalesce(p_gift_image_url, '')), '');
  v_gift_desc text := nullif(trim(coalesce(p_gift_description, '')), '');
  v_claim_st text := coalesce(nullif(trim(p_claim_status), ''), 'unclaimed');
  v_res public.campaign_winners%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  if v_status not in ('pending', 'paid', 'delivered') then
    v_status := 'delivered';
  end if;
  if v_claim_st not in ('unclaimed', 'claimed', 'processing', 'shipped', 'delivered') then
    v_claim_st := 'unclaimed';
  end if;

  if p_winner_id is not null and v_camp_id is null then
    select campaign_id into v_camp_id from public.campaign_winners where id = p_winner_id;
  end if;

  if v_camp_id is null then
    raise exception 'campaign_id_required';
  end if;

  select * into v_camp from public.referral_campaigns where id = v_camp_id;
  if not found then
    raise exception 'campaign_not_found';
  end if;

  v_mode := coalesce(nullif(trim(p_prize_mode), ''), v_camp.prize_mode, 'cash');
  if v_mode not in ('cash', 'gift') then
    v_mode := 'cash';
  end if;

  if p_user_id is not null then
    select * into v_prof from public.profiles where id = p_user_id;
    if found then
      if v_name = '' then
        v_name := coalesce(nullif(trim(v_prof.full_name), ''), 'বিজয়ী সদস্য');
      end if;
      if v_avatar is null then
        v_avatar := v_prof.avatar_url;
      end if;
    end if;
  end if;

  if v_name = '' then
    raise exception 'winner_name_required';
  end if;

  if v_mode = 'gift' then
    v_gift_name := coalesce(v_gift_name, nullif(v_desc, ''), 'গিফট পুরস্কার');
    if v_desc = '' then
      v_desc := v_gift_name;
    end if;
  elsif v_desc = '' then
    v_desc := '৳' || round(v_amount::numeric / 100)::text || ' নগদ';
  end if;

  if p_winner_id is not null then
    delete from public.campaign_winners
    where campaign_id = v_camp_id
      and rank = v_rank
      and id <> p_winner_id;

    update public.campaign_winners
    set
      user_id = p_user_id,
      winner_name = v_name,
      winner_avatar_url = v_avatar,
      rank = v_rank,
      referral_count = v_refs,
      prize_amount_paisa = case when v_mode = 'gift' then 0 else v_amount end,
      prize_description = v_desc,
      payout_status = v_status,
      won_at = v_won_at,
      campaign_number = coalesce(p_campaign_number, v_camp.campaign_number, 1),
      target_referrals = coalesce(p_target_referrals, v_camp.target_referrals, 1000),
      achieved_referrals = coalesce(p_achieved_referrals, v_camp.achieved_referrals, 0),
      prize_mode = v_mode,
      gift_name = v_gift_name,
      gift_image_url = v_gift_img,
      gift_description = v_gift_desc,
      claim_status = v_claim_st
    where id = p_winner_id
    returning * into v_res;
  else
    insert into public.campaign_winners (
      campaign_id, user_id, rank, referral_count, prize_amount_paisa, prize_description,
      payout_status, winner_name, winner_avatar_url, campaign_number, target_referrals, achieved_referrals, won_at,
      prize_mode, gift_name, gift_image_url, gift_description, claim_status
    ) values (
      v_camp_id,
      p_user_id,
      v_rank,
      v_refs,
      case when v_mode = 'gift' then 0 else v_amount end,
      v_desc,
      v_status,
      v_name,
      v_avatar,
      coalesce(p_campaign_number, v_camp.campaign_number, 1),
      coalesce(p_target_referrals, v_camp.target_referrals, 1000),
      coalesce(p_achieved_referrals, v_camp.achieved_referrals, 0),
      v_won_at,
      v_mode,
      v_gift_name,
      v_gift_img,
      v_gift_desc,
      v_claim_st
    )
    on conflict (campaign_id, rank) do update
    set
      user_id = excluded.user_id,
      winner_name = excluded.winner_name,
      winner_avatar_url = excluded.winner_avatar_url,
      referral_count = excluded.referral_count,
      prize_amount_paisa = excluded.prize_amount_paisa,
      prize_description = excluded.prize_description,
      payout_status = excluded.payout_status,
      won_at = excluded.won_at,
      campaign_number = excluded.campaign_number,
      target_referrals = excluded.target_referrals,
      achieved_referrals = excluded.achieved_referrals,
      prize_mode = excluded.prize_mode,
      gift_name = excluded.gift_name,
      gift_image_url = excluded.gift_image_url,
      gift_description = excluded.gift_description,
      claim_status = excluded.claim_status
    returning * into v_res;
  end if;

  return v_res;
end;
$$;

revoke all on function public.admin_upsert_campaign_winner(uuid, uuid, uuid, text, text, integer, integer, bigint, text, timestamptz, text, integer, integer, integer, text, text, text, text, text) from public, anon;
grant execute on function public.admin_upsert_campaign_winner(uuid, uuid, uuid, text, text, integer, integer, bigint, text, timestamptz, text, integer, integer, integer, text, text, text, text, text) to authenticated;

create or replace function public.admin_update_gift_claim_status(
  p_winner_id uuid,
  p_claim_status text,
  p_shipping_note text default null
)
returns public.campaign_winners
language plpgsql
security definer
set search_path = public
as $$
declare
  v_res public.campaign_winners%rowtype;
  v_status text := coalesce(nullif(trim(p_claim_status), ''), 'processing');
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  if v_status not in ('unclaimed', 'claimed', 'processing', 'shipped', 'delivered') then
    raise exception 'invalid_claim_status';
  end if;

  update public.campaign_winners
  set claim_status = v_status,
      shipping_note = coalesce(nullif(trim(p_shipping_note), ''), shipping_note),
      payout_status = case when v_status = 'delivered' then 'delivered' else payout_status end,
      paid_at = case when v_status = 'delivered' then coalesce(paid_at, now()) else paid_at end
  where id = p_winner_id
  returning * into v_res;

  if not found then
    raise exception 'winner_not_found';
  end if;

  if v_res.user_id is not null then
    insert into public.notifications (user_id, title, body)
    values (
      v_res.user_id,
      'গিফট ডেলিভারি আপডেট',
      'আপনার "' || coalesce(v_res.gift_name, v_res.prize_description, 'গিফট পুরস্কার') || '"-এর ডেলিভারি অবস্থা এখন: ' ||
      case v_status
        when 'processing' then 'প্রসেসিং চলছে'
        when 'shipped' then 'কুরিয়ারে পাঠানো হয়েছে'
        when 'delivered' then 'সফলভাবে ডেলিভারি সম্পন্ন হয়েছে'
        else v_status
      end ||
      case when nullif(trim(p_shipping_note), '') is not null then ' (' || trim(p_shipping_note) || ')' else '' end
    );
  end if;

  return v_res;
end;
$$;

revoke all on function public.admin_update_gift_claim_status(uuid, text, text) from public, anon;
grant execute on function public.admin_update_gift_claim_status(uuid, text, text) to authenticated;

-- Sync Realtime publication for campaign_gift_claims
do $$
begin
  if to_regclass('public.campaign_gift_claims') is not null then
    execute 'alter table public.campaign_gift_claims replica identity full';
    begin
      execute 'alter publication supabase_realtime add table public.campaign_gift_claims';
    exception when others then null;
    end;
  end if;
end $$;

notify pgrst, 'reload schema';

commit;
