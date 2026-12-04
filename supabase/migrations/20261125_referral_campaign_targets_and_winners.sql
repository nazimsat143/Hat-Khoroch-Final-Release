-- 20261125_referral_campaign_targets_and_winners.sql
-- Flexible Winner Count (N winners), Global Community Active Referral Target,
-- Dynamic Active-Referral Overtake Leaderboard, Admin Campaign/Winner Full Editor,
-- & Privacy-Safe Past Winner Showcase (Profile Photo + Name + Date + Campaign #, ZERO Phone Exposure).

begin;

-- Ensure base tables & RLS exist on fresh setups
create table if not exists public.referral_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text default '',
  campaign_type text not null default 'monthly',
  start_time timestamptz not null,
  end_time timestamptz not null,
  status text not null default 'active',
  prizes jsonb not null default '[]'::jsonb,
  total_winners integer not null default 3 check (total_winners > 0),
  is_featured boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

create index if not exists referral_campaigns_status_idx on public.referral_campaigns(status, start_time, end_time);

create table if not exists public.campaign_winners (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.referral_campaigns(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  rank integer not null check (rank > 0),
  referral_count integer not null default 0,
  prize_amount_paisa bigint not null default 0,
  prize_description text not null default '',
  payout_status text not null default 'pending' check (payout_status in ('pending','paid','delivered')),
  payout_note text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  unique (campaign_id, rank)
);

create index if not exists campaign_winners_user_idx on public.campaign_winners(user_id);

alter table public.referral_campaigns enable row level security;
alter table public.campaign_winners enable row level security;

drop policy if exists campaigns_read on public.referral_campaigns;
create policy campaigns_read on public.referral_campaigns for select to anon, authenticated using (true);
drop policy if exists campaigns_admin_all on public.referral_campaigns;
create policy campaigns_admin_all on public.referral_campaigns for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists winners_read on public.campaign_winners;
create policy winners_read on public.campaign_winners for select to anon, authenticated using (true);
drop policy if exists winners_admin_all on public.campaign_winners;
create policy winners_admin_all on public.campaign_winners for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.referral_campaigns, public.campaign_winners to anon, authenticated;
grant insert, update, delete on public.referral_campaigns, public.campaign_winners to authenticated;

-- ============================================================================
-- 1. TRACK EXACT QUALIFICATION TIMESTAMP ON REFERRAL RELATIONSHIPS
-- ============================================================================
alter table public.referral_relationships
  add column if not exists activated_at timestamptz;

update public.referral_relationships r
set activated_at = coalesce(
  r.activated_at,
  (select min(c.credited_at) from public.referral_commissions c where c.referral_relationship_id = r.id),
  r.created_at
)
where r.activated_at is null
  and (
    r.status in ('qualified', 'rewarded')
    or exists (select 1 from public.profiles p where p.id = r.referred_id and coalesce(p.is_activated, false) = true)
  );

-- Preserve full activation referral bonus behavior while also recording exact activated_at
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
    end if;
  end if;

  return new;
end;
$$;

-- ============================================================================
-- 2. EXTEND referral_campaigns (campaign_number, target_referrals, achieved_referrals)
-- ============================================================================
alter table public.referral_campaigns
  add column if not exists campaign_number integer,
  add column if not exists target_referrals integer not null default 1000,
  add column if not exists achieved_referrals integer not null default 0;

do $$
begin
  alter table public.referral_campaigns drop constraint if exists referral_campaigns_status_check;
  alter table public.referral_campaigns
    add constraint referral_campaigns_status_check
    check (status in ('draft', 'active', 'paused', 'completed', 'ended', 'cancelled'));
exception when others then null;
end $$;

do $$
declare
  rec record;
  seq_num integer := 0;
begin
  select coalesce(max(campaign_number), 0) into seq_num from public.referral_campaigns where campaign_number is not null;
  for rec in (
    select id from public.referral_campaigns
    where campaign_number is null
    order by created_at asc, id asc
  ) loop
    seq_num := seq_num + 1;
    update public.referral_campaigns set campaign_number = seq_num where id = rec.id;
  end loop;
end $$;

create or replace function public.trg_assign_campaign_number()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.campaign_number is null or new.campaign_number <= 0 then
    select coalesce(max(campaign_number), 0) + 1
      into new.campaign_number
    from public.referral_campaigns;
  end if;
  if new.target_referrals is null or new.target_referrals < 0 then
    new.target_referrals := 1000;
  end if;
  if new.total_winners is null or new.total_winners < 1 then
    new.total_winners := 3;
  end if;
  return new;
end;
$$;

drop trigger if exists before_insert_referral_campaign_number on public.referral_campaigns;
create trigger before_insert_referral_campaign_number
  before insert on public.referral_campaigns
  for each row
  execute function public.trg_assign_campaign_number();

-- ============================================================================
-- 3. EXTEND campaign_winners (Manual Admin Override, Photo, Name, Date, Target)
-- ============================================================================
alter table public.campaign_winners
  alter column user_id drop not null;

alter table public.campaign_winners
  add column if not exists winner_name text,
  add column if not exists winner_avatar_url text,
  add column if not exists campaign_number integer,
  add column if not exists target_referrals integer,
  add column if not exists achieved_referrals integer,
  add column if not exists won_at timestamptz not null default now();

update public.campaign_winners w
set
  winner_name = coalesce(nullif(trim(w.winner_name), ''), (select nullif(trim(p.full_name), '') from public.profiles p where p.id = w.user_id), 'বিজয়ী সদস্য'),
  winner_avatar_url = coalesce(nullif(trim(w.winner_avatar_url), ''), (select p.avatar_url from public.profiles p where p.id = w.user_id)),
  campaign_number = coalesce(w.campaign_number, c.campaign_number),
  target_referrals = coalesce(w.target_referrals, c.target_referrals),
  achieved_referrals = coalesce(w.achieved_referrals, c.achieved_referrals),
  won_at = coalesce(w.won_at, w.created_at, now())
from public.referral_campaigns c
where c.id = w.campaign_id
  and (w.winner_name is null or w.campaign_number is null or w.target_referrals is null or w.won_at is null);

-- ============================================================================
-- 4. LIVE ACTIVE-REFERRAL CAMPAIGN LEADERBOARD (ZERO PHONE, OVERTAKE ON +1)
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
  assigned_prize_paisa bigint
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
      and coalesce(r.activated_at, c.credited_at, r.created_at) <= c_row.end_time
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
        select elem->>'prize'
        from jsonb_array_elements(c_row.prizes) as elem
        where (elem->>'rank')::int = r.r_num::int
        limit 1
      ),
      case
        when r.r_num <= c_row.total_winners then 'বিশেষ পুরস্কার'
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
    ) as assigned_prize_paisa
  from ranked r
  order by r.r_num asc
  limit coalesce(p_limit, 100);
end;
$$;

revoke all on function public.get_campaign_leaderboard(uuid, integer) from public, anon;
grant execute on function public.get_campaign_leaderboard(uuid, integer) to authenticated;

-- ============================================================================
-- 5. LIVE CAMPAIGN STATE RPC (Community Target Progress + My Rank + Leaderboard)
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
  v_community_total bigint := 0;
  v_my_rank bigint := 0;
  v_my_refs bigint := 0;
  v_lb jsonb := '[]'::jsonb;
begin
  if v_uid is not null then
    select coalesce(is_activated, false) into v_is_activated
    from public.profiles
    where id = v_uid;
  end if;

  if p_campaign_id is not null then
    select * into c_row from public.referral_campaigns where id = p_campaign_id;
  else
    select * into c_row
    from public.referral_campaigns
    where status in ('active', 'paused')
    order by (status = 'active') desc, end_time asc, created_at desc
    limit 1;
  end if;

  if not found then
    return jsonb_build_object(
      'campaign', null,
      'community_active_referrals', 0,
      'user_is_activated', coalesce(v_is_activated, false),
      'my_rank', 0,
      'my_active_referrals', 0,
      'leaderboard', '[]'::jsonb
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
    and coalesce(r.activated_at, c.credited_at, r.created_at) <= c_row.end_time;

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
        'assigned_prize_paisa', lb.assigned_prize_paisa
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
    'leaderboard', coalesce(v_lb, '[]'::jsonb)
  );
end;
$$;

revoke all on function public.get_campaign_live_state(uuid) from public, anon;
grant execute on function public.get_campaign_live_state(uuid) to authenticated;

-- ============================================================================
-- 6. PRIVACY-SAFE PAST WINNERS LIST (PHOTO + NAME + DATE + CAMPAIGN # + TARGET)
-- ============================================================================
create or replace function public.get_past_campaign_winners(p_limit integer default 60)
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
        'user_id', w.user_id,
        'rank', w.rank,
        'winner_name', coalesce(nullif(trim(w.winner_name), ''), nullif(trim(p.full_name), ''), 'বিজয়ী সদস্য'),
        'winner_avatar_url', coalesce(nullif(trim(w.winner_avatar_url), ''), p.avatar_url),
        'referral_count', coalesce(w.referral_count, 0),
        'prize_amount_paisa', coalesce(w.prize_amount_paisa, 0),
        'prize_description', coalesce(nullif(trim(w.prize_description), ''), '৳' || round(coalesce(w.prize_amount_paisa, 0)::numeric / 100)::text || ' নগদ'),
        'payout_status', w.payout_status,
        'won_at', coalesce(w.won_at, w.created_at)
      ) as item
    from public.campaign_winners w
    left join public.referral_campaigns c on c.id = w.campaign_id
    left join public.profiles p on p.id = w.user_id
    order by coalesce(w.won_at, w.created_at) desc, w.rank asc
    limit coalesce(p_limit, 60)
  ) sub;

  return v_items;
end;
$$;

revoke all on function public.get_past_campaign_winners(integer) from public, anon;
grant execute on function public.get_past_campaign_winners(integer) to authenticated;

-- ============================================================================
-- 7. ADMIN CAMPAIGN & WINNER FULL CONTROL RPCs
-- ============================================================================
create or replace function public.admin_upsert_referral_campaign(
  p_id uuid default null,
  p_campaign_number integer default null,
  p_title text default '',
  p_description text default '',
  p_campaign_type text default 'monthly',
  p_start_time timestamptz default now(),
  p_end_time timestamptz default (now() + interval '30 days'),
  p_total_winners integer default 3,
  p_target_referrals integer default 1000,
  p_prizes jsonb default '[]'::jsonb,
  p_status text default 'active'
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

  if p_id is not null then
    update public.referral_campaigns
    set
      campaign_number = coalesce(nullif(v_num, 0), campaign_number),
      title = trim(p_title),
      description = trim(coalesce(p_description, '')),
      campaign_type = v_type,
      start_time = coalesce(p_start_time, start_time),
      end_time = coalesce(p_end_time, end_time),
      total_winners = v_winners,
      target_referrals = v_target,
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
      campaign_number, title, description, campaign_type, start_time, end_time,
      total_winners, target_referrals, achieved_referrals, prizes, status, is_featured, created_by
    ) values (
      v_num, trim(p_title), trim(coalesce(p_description, '')), v_type,
      coalesce(p_start_time, now()), coalesce(p_end_time, now() + interval '30 days'),
      v_winners, v_target, 0, coalesce(p_prizes, '[]'::jsonb), v_status, true, auth.uid()
    )
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.admin_upsert_referral_campaign(uuid, integer, text, text, text, timestamptz, timestamptz, integer, integer, jsonb, text) from public, anon;
grant execute on function public.admin_upsert_referral_campaign(uuid, integer, text, text, text, timestamptz, timestamptz, integer, integer, jsonb, text) to authenticated;

create or replace function public.admin_declare_campaign_winners(p_campaign_id uuid)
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
  v_achieved bigint := 0;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  select * into c_row from public.referral_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;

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
    and coalesce(r.activated_at, c.credited_at, r.created_at) <= c_row.end_time;

  delete from public.campaign_winners where campaign_id = p_campaign_id and payout_status = 'pending';

  for item in (
    select * from public.get_campaign_leaderboard(p_campaign_id, c_row.total_winners)
  ) loop
    p_prize_text := null;
    p_amount := 0;

    select
      coalesce(elem->>'prize', 'পুরস্কার'),
      coalesce((elem->>'amount_paisa')::bigint, 0)
    into p_prize_text, p_amount
    from jsonb_array_elements(c_row.prizes) as elem
    where (elem->>'rank')::int = item.rank::int
    limit 1;

    insert into public.campaign_winners (
      campaign_id, user_id, rank, referral_count, prize_amount_paisa, prize_description,
      payout_status, winner_name, winner_avatar_url, campaign_number, target_referrals, achieved_referrals, won_at
    )
    values (
      p_campaign_id,
      item.user_id,
      item.rank::int,
      item.verified_count::int,
      coalesce(p_amount, item.assigned_prize_paisa, 0),
      coalesce(p_prize_text, item.assigned_prize, 'বিশেষ পুরস্কার'),
      'pending',
      item.full_name,
      item.avatar_url,
      coalesce(c_row.campaign_number, 1),
      coalesce(c_row.target_referrals, 1000),
      coalesce(v_achieved, 0)::int,
      now()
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
      won_at = excluded.won_at
    where public.campaign_winners.payout_status = 'pending';
  end loop;

  update public.referral_campaigns
  set status = 'completed',
      achieved_referrals = coalesce(v_achieved, 0)::int
  where id = p_campaign_id;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'declare_campaign_winners',
    'referral_campaign',
    p_campaign_id,
    jsonb_build_object('winners_count', c_row.total_winners, 'achieved_referrals', v_achieved)
  );
end;
$$;

revoke all on function public.admin_declare_campaign_winners(uuid) from public, anon;
grant execute on function public.admin_declare_campaign_winners(uuid) to authenticated;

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
  p_campaign_number integer default null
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
  v_res public.campaign_winners%rowtype;
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;

  if v_status not in ('pending', 'paid', 'delivered') then
    v_status := 'delivered';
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

  if v_desc = '' then
    v_desc := '৳' || round(v_amount::numeric / 100)::text || ' নগদ';
  end if;

  if p_winner_id is not null then
    -- Clear conflicting rank slot if admin moved this winner to another rank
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
      prize_amount_paisa = v_amount,
      prize_description = v_desc,
      payout_status = v_status,
      won_at = v_won_at,
      campaign_number = coalesce(p_campaign_number, v_camp.campaign_number, 1),
      target_referrals = coalesce(p_target_referrals, v_camp.target_referrals, 1000),
      achieved_referrals = coalesce(p_achieved_referrals, v_camp.achieved_referrals, 0)
    where id = p_winner_id
    returning * into v_res;
  else
    insert into public.campaign_winners (
      campaign_id, user_id, rank, referral_count, prize_amount_paisa, prize_description,
      payout_status, winner_name, winner_avatar_url, campaign_number, target_referrals, achieved_referrals, won_at
    ) values (
      v_camp_id,
      p_user_id,
      v_rank,
      v_refs,
      v_amount,
      v_desc,
      v_status,
      v_name,
      v_avatar,
      coalesce(p_campaign_number, v_camp.campaign_number, 1),
      coalesce(p_target_referrals, v_camp.target_referrals, 1000),
      coalesce(p_achieved_referrals, v_camp.achieved_referrals, 0),
      v_won_at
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
      achieved_referrals = excluded.achieved_referrals
    returning * into v_res;
  end if;

  return v_res;
end;
$$;

revoke all on function public.admin_upsert_campaign_winner(uuid, uuid, uuid, text, text, integer, integer, bigint, text, timestamptz, text, integer, integer, integer) from public, anon;
grant execute on function public.admin_upsert_campaign_winner(uuid, uuid, uuid, text, text, integer, integer, bigint, text, timestamptz, text, integer, integer, integer) to authenticated;

create or replace function public.admin_delete_campaign_winner(p_winner_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then
    raise exception 'admin_required';
  end if;
  delete from public.campaign_winners where id = p_winner_id;
end;
$$;

revoke all on function public.admin_delete_campaign_winner(uuid) from public, anon;
grant execute on function public.admin_delete_campaign_winner(uuid) to authenticated;

-- Sync Realtime publication for campaigns & winners
do $$
declare
  t text;
  rt_tables text[] := array['referral_campaigns', 'campaign_winners'];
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
