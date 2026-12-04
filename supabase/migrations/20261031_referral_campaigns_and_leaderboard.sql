-- 20261031_referral_campaigns_and_leaderboard.sql
-- Implements Master Handover Section 6 & 7:
-- 1. Permanent Referral Leaderboard (Verified Activation count based)
-- 2. Referral Campaign Management (Monthly, Yearly, Custom, Special)
-- 3. Campaign Leaderboards with real-time countdown, rankings, and prize distribution.

-- Table: referral_campaigns
create table if not exists public.referral_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  description text default '',
  campaign_type text not null default 'monthly' check (campaign_type in ('monthly','yearly','custom','special')),
  start_time timestamptz not null,
  end_time timestamptz not null,
  status text not null default 'active' check (status in ('draft','active','paused','completed','cancelled')),
  prizes jsonb not null default '[]'::jsonb, -- e.g. [{"rank":1,"prize":"৳৫,০০০","amount_paisa":500000},{"rank":2,"prize":"৳৩,০০০","amount_paisa":300000}]
  total_winners integer not null default 3 check (total_winners > 0),
  is_featured boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid references public.profiles(id)
);

create index if not exists referral_campaigns_status_idx on public.referral_campaigns(status, start_time, end_time);

-- Table: campaign_winners
create table if not exists public.campaign_winners (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.referral_campaigns(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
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

-- Enable RLS
alter table public.referral_campaigns enable row level security;
alter table public.campaign_winners enable row level security;

-- Policies: campaigns
drop policy if exists campaigns_read on public.referral_campaigns;
create policy campaigns_read on public.referral_campaigns for select to anon, authenticated using (true);

drop policy if exists campaigns_admin_all on public.referral_campaigns;
create policy campaigns_admin_all on public.referral_campaigns for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- Policies: campaign_winners
drop policy if exists winners_read on public.campaign_winners;
create policy winners_read on public.campaign_winners for select to anon, authenticated using (true);

drop policy if exists winners_admin_all on public.campaign_winners;
create policy winners_admin_all on public.campaign_winners for all to authenticated using (public.is_admin()) with check (public.is_admin());

grant select on public.referral_campaigns, public.campaign_winners to anon, authenticated;
grant insert, update, delete on public.referral_campaigns, public.campaign_winners to authenticated;

-- Function: Permanent Referral Leaderboard (All-time Verified Activations)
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
    left join public.referral_commissions c on c.referral_relationship_id = r.id and c.status = 'credited'
    where r.status = 'qualified'
    group by r.referrer_id
  ),
  ranked as (
    select
      row_number() over (order by rs.v_count desc, rs.total_bonus desc, rs.referrer_id) as r_num,
      p.id as u_id,
      coalesce(nullif(trim(p.full_name),''), 'ইউজার') as u_name,
      case 
        when p.phone is not null and length(p.phone) >= 8 then
          overlay(p.phone placing '*****' from 4 for 5)
        else '01*********'
      end as u_phone,
      rs.v_count,
      rs.total_bonus,
      (p.id = current_uid) as is_me
    from referral_stats rs
    join public.profiles p on p.id = rs.referrer_id
    where p.is_banned = false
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

-- Function: Campaign Specific Live Leaderboard
create or replace function public.get_campaign_leaderboard(p_campaign_id uuid, p_limit integer default 50)
returns table (
  rank bigint,
  user_id uuid,
  full_name text,
  phone_masked text,
  verified_count bigint,
  is_current_user boolean,
  assigned_prize text
)
language plpgsql security definer set search_path = public as $$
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
      count(r.id)::bigint as v_count
    from public.referral_relationships r
    join public.referral_commissions c on c.referral_relationship_id = r.id
    where r.status = 'qualified'
      and c.status = 'credited'
      and c.created_at >= c_row.start_time
      and c.created_at <= c_row.end_time
    group by r.referrer_id
  ),
  ranked as (
    select
      row_number() over (order by cr.v_count desc, cr.referrer_id) as r_num,
      p.id as u_id,
      coalesce(nullif(trim(p.full_name),''), 'ইউজার') as u_name,
      case 
        when p.phone is not null and length(p.phone) >= 8 then
          overlay(p.phone placing '*****' from 4 for 5)
        else '01*********'
      end as u_phone,
      cr.v_count,
      (p.id = current_uid) as is_me
    from campaign_referrals cr
    join public.profiles p on p.id = cr.referrer_id
    where p.is_banned = false
  )
  select
    r.r_num as rank,
    r.u_id as user_id,
    r.u_name as full_name,
    r.u_phone as phone_masked,
    r.v_count as verified_count,
    r.is_me as is_current_user,
    coalesce(
      (
        select p->>'prize'
        from jsonb_array_elements(c_row.prizes) as p
        where (p->>'rank')::int = r.r_num::int
        limit 1
      ),
      case 
        when r.r_num <= c_row.total_winners then 'বিশেষ পুরস্কার'
        else ''
      end
    ) as assigned_prize
  from ranked r
  order by r.r_num asc
  limit coalesce(p_limit, 50);
end;
$$;
revoke all on function public.get_campaign_leaderboard(uuid, integer) from public, anon;
grant execute on function public.get_campaign_leaderboard(uuid, integer) to authenticated;

-- Function: Admin Declare Campaign Winners
create or replace function public.admin_declare_campaign_winners(p_campaign_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  c_row public.referral_campaigns%rowtype;
  item record;
  p_prize_text text;
  p_amount bigint;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  select * into c_row from public.referral_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;

  -- Remove existing pending winners for recalculation if needed
  delete from public.campaign_winners where campaign_id = p_campaign_id and payout_status = 'pending';

  for item in (
    select * from public.get_campaign_leaderboard(p_campaign_id, c_row.total_winners)
  ) loop
    select 
      coalesce(elem->>'prize', 'পুরস্কার'),
      coalesce((elem->>'amount_paisa')::bigint, 0)
    into p_prize_text, p_amount
    from jsonb_array_elements(c_row.prizes) as elem
    where (elem->>'rank')::int = item.rank::int
    limit 1;

    insert into public.campaign_winners (
      campaign_id, user_id, rank, referral_count, prize_amount_paisa, prize_description, payout_status
    )
    values (
      p_campaign_id, item.user_id, item.rank::int, item.verified_count::int, coalesce(p_amount, 0), coalesce(p_prize_text, item.assigned_prize), 'pending'
    )
    on conflict (campaign_id, rank) do nothing;
  end loop;

  update public.referral_campaigns set status = 'completed' where id = p_campaign_id;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'declare_campaign_winners', 'referral_campaign', p_campaign_id, jsonb_build_object('winners_count', c_row.total_winners));
end;
$$;
grant execute on function public.admin_declare_campaign_winners(uuid) to authenticated;

-- Function: Admin Pay Campaign Winner
create or replace function public.admin_payout_campaign_winner(p_winner_id uuid, p_status text, p_note text default null)
returns void
language plpgsql security definer set search_path = public as $$
declare
  w_row public.campaign_winners%rowtype;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  select * into w_row from public.campaign_winners where id = p_winner_id for update;
  if not found then raise exception 'winner_not_found'; end if;

  if p_status not in ('paid', 'delivered') then raise exception 'invalid_status'; end if;

  update public.campaign_winners 
  set payout_status = p_status,
      payout_note = left(coalesce(p_note, ''), 500),
      paid_at = now()
  where id = p_winner_id;

  -- If monetary prize in paisa, credit to winner wallet available balance
  if w_row.prize_amount_paisa > 0 and w_row.payout_status = 'pending' then
    update public.wallets
    set available_balance = available_balance + w_row.prize_amount_paisa,
        lifetime_earnings = lifetime_earnings + w_row.prize_amount_paisa,
        updated_at = now()
    where user_id = w_row.user_id;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    )
    values (
      w_row.user_id, w_row.prize_amount_paisa, 'available', 'admin_adjustment',
      'রেফারেল ক্যাম্পেইন পুরস্কার (' || w_row.rank || 'ম স্থান)', w_row.id,
      'campaign-prize:' || w_row.id::text
    )
    on conflict (idempotency_key) do nothing;

    insert into public.notifications(user_id, title, body)
    values (
      w_row.user_id, 'অভিনন্দন! ক্যাম্পেইন পুরস্কার পেলেন',
      'রেফারেল ক্যাম্পেইনে আপনি ' || w_row.rank || 'ম স্থান অর্জন করেছেন! ' || w_row.prize_description || ' আপনার ওয়ালেটে যুক্ত হয়েছে।'
    );
  end if;

  insert into public.audit_logs(actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'payout_campaign_winner', 'campaign_winner', p_winner_id, jsonb_build_object('status', p_status, 'note', p_note));
end;
$$;
grant execute on function public.admin_payout_campaign_winner(uuid, text, text) to authenticated;

-- Seed initial sample monthly campaign so users see live competition immediately!
insert into public.referral_campaigns (
  title, description, campaign_type, start_time, end_time, status, is_featured, total_winners, prizes
)
values (
  'মেগা রেফারেল চ্যাম্পিয়নশিপ ২০২৬',
  'এই মাসের সেরা রেফারকারী বন্ধুদের জন্য বিশেষ নগদ পুরস্কার! প্রতিটি সফল ভেরিফাইড অ্যাক্টিভেশনে পয়েন্ট অর্জন করুন।',
  'monthly',
  date_trunc('month', now()),
  date_trunc('month', now()) + interval '1 month' - interval '1 second',
  'active',
  true,
  5,
  '[
    {"rank": 1, "prize": "৳৫,০০০ নগদ", "amount_paisa": 500000},
    {"rank": 2, "prize": "৳৩,০০০ নগদ", "amount_paisa": 300000},
    {"rank": 3, "prize": "৳২,০০০ নগদ", "amount_paisa": 200000},
    {"rank": 4, "prize": "৳১,০০০ নগদ", "amount_paisa": 100000},
    {"rank": 5, "prize": "৳৫০০ নগদ", "amount_paisa": 50000}
  ]'::jsonb
)
on conflict do nothing;
