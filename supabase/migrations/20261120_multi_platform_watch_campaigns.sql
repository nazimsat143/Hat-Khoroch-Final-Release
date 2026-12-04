-- =============================================================================
-- HAT KHOROCH — MULTI-PLATFORM VIDEO WATCH & CREATOR CAMPAIGN SYSTEM (2026-11-20)
-- =============================================================================
-- Safe, idempotent migration integrating YouTube & Facebook Watch, VIP Point
-- Store (dual-balance Active/Bonus wallet purchase), Creator Campaign Studio,
-- Campaign Dashboard, and Admin Multi-Platform controls into existing Hat Khoroch
-- profiles, wallets, transaction_ledger, and notifications.
-- Zero existing user data or wallet balances are dropped.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. EXTEND TRANSACTION LEDGER TYPES FOR POINT STORE PURCHASES
-- -----------------------------------------------------------------------------
alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger
  add constraint transaction_ledger_transaction_type_check
  check (transaction_type in (
    'task_reward',
    'task_pending',
    'task_pending_reversal',
    'task_budget_reserve',
    'task_budget_refund',
    'referral_commission',
    'withdrawal',
    'withdrawal_reversal',
    'admin_adjustment',
    'deposit',
    'activation',
    'point_purchase'
  ));

-- -----------------------------------------------------------------------------
-- 2. PLATFORM CATEGORIES (SEPARATE YOUTUBE & FACEBOOK)
-- -----------------------------------------------------------------------------
create table if not exists public.platform_categories (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('YouTube', 'Facebook')),
  slug text not null unique,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.platform_categories (platform, slug, name, description, sort_order, is_active)
values
  ('YouTube', 'yt-tech-tutorial', 'Tech & Tutorial', 'প্রযুক্তি বিষয়ক শিক্ষা ও সফটওয়্যার টিউটোরিয়াল ভিডিও', 1, true),
  ('YouTube', 'yt-education', 'Education & Career', 'শিক্ষামূলক কন্টেন্ট, ক্যারিয়ার গাইড ও দক্ষতা উন্নয়ন', 2, true),
  ('YouTube', 'yt-creator-showcase', 'Creator Showcase', 'অনুমোদিত ক্রিয়েটর স্টোরি, ডকুমেন্টারি ও রিভিউ', 3, true),
  ('YouTube', 'yt-product-walkthrough', 'App & Product Demo', 'বৈধ অ্যাপ বা ডিজিটাল প্রোডাক্ট ব্যবহার নির্দেশিকা', 4, true),
  ('Facebook', 'fb-page-showcase', 'Brand & Page Showcase', 'ব্যবসায়িক পেজ পরিচিতি ও বৈধ ব্র্যান্ড কন্টেন্ট', 1, true),
  ('Facebook', 'fb-reel-story', 'Reels & Short Story', 'তথ্যবহুল ও সৃজনশীল ফেসবুক শর্ট ভিডিও', 2, true),
  ('Facebook', 'fb-community-guide', 'Community Guide', 'শিক্ষামূলক ও সচেতনতামূলক কমিউনিটি ভিডিও', 3, true),
  ('Facebook', 'fb-product-review', 'Product Walkthrough', 'বৈধ পণ্য বা সেবার ব্যবহারিক ডেমো ভিডিও', 4, true)
on conflict (slug) do update
  set platform = excluded.platform,
      name = excluded.name,
      description = excluded.description,
      sort_order = excluded.sort_order;

-- -----------------------------------------------------------------------------
-- 3. PLATFORM SETTINGS (PER-PLATFORM ISOLATED CONTROLS)
-- -----------------------------------------------------------------------------
create table if not exists public.platform_settings (
  platform text primary key check (platform in ('YouTube', 'Facebook')),
  is_enabled boolean not null default true,
  auto_play_default boolean not null default true,
  countdown_seconds integer not null default 5 check (countdown_seconds >= 2 and countdown_seconds <= 30),
  min_watch_seconds integer not null default 30 check (min_watch_seconds >= 10 and min_watch_seconds <= 600),
  min_campaign_points integer not null default 100 check (min_campaign_points >= 10),
  max_campaign_points integer not null default 50000 check (max_campaign_points >= min_campaign_points),
  allow_campaign_creation boolean not null default true,
  require_link_verification boolean not null default true,
  placement_options jsonb not null default '["Watch Feed Hero","Category Spotlight","Recommended Next"]'::jsonb,
  policy_notice text not null default 'নীতিমালা: ভিউ, লাইক, সাবস্ক্রাইব, ফলো, কমেন্ট বা শেয়ার কেনাবেচা সম্পূর্ণ নিষিদ্ধ। শুধুমাত্র বৈধ কন্টেন্ট রিভিউ ও শিক্ষামূলক ভিডিও অনুমোদিত।',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id)
);

insert into public.platform_settings (
  platform, is_enabled, auto_play_default, countdown_seconds, min_watch_seconds,
  min_campaign_points, max_campaign_points, allow_campaign_creation, require_link_verification, placement_options, policy_notice
)
values
  (
    'YouTube',
    true,
    true,
    5,
    30,
    100,
    50000,
    true,
    true,
    '["YouTube Watch Feed","Tech & Education Spotlight","Auto-Play Queue"]'::jsonb,
    'YouTube নীতিমালা: ভিউ, লাইক, সাবস্ক্রাইব, কমেন্ট বা ওয়াচ-আওয়ার বিনিময়ে পয়েন্ট দেওয়া হয় না। শুধুমাত্র বৈধ কন্টেন্ট ও শিক্ষামূলক ভিডিও অনুমোদিত।'
  ),
  (
    'Facebook',
    true,
    true,
    5,
    30,
    100,
    50000,
    true,
    true,
    '["Facebook Watch Feed","Reels Spotlight","Creator Feed Featured"]'::jsonb,
    'Facebook নীতিমালা: ফলোয়ার, লাইক, শেয়ার, কমেন্ট বা কৃত্রিম ভিউ ক্যাম্পেইন সম্পূর্ণ নিষিদ্ধ। বৈধ ক্রিয়েটর প্রেজেন্টেশন ও রিভিউ অনুমোদিত।'
  )
on conflict (platform) do nothing;

-- -----------------------------------------------------------------------------
-- 4. POINT REWARD RULES (ADMIN-CONTROLLED & POLICY-COMPLIANT)
-- -----------------------------------------------------------------------------
create table if not exists public.point_reward_rules (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('YouTube', 'Facebook', 'Shared')),
  rule_slug text not null unique,
  title text not null,
  description text not null default '',
  points_per_action integer not null default 15 check (points_per_action >= 0),
  min_watch_seconds integer not null default 30 check (min_watch_seconds >= 5),
  daily_limit integer not null default 20 check (daily_limit >= 1),
  is_compliant boolean not null default true,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.point_reward_rules (platform, rule_slug, title, description, points_per_action, min_watch_seconds, daily_limit, is_compliant, is_active)
values
  ('YouTube', 'yt-verified-watch', 'YouTube শিক্ষামূলক ভিডিও দেখা', 'অ্যাডমিন-অনুমোদিত YouTube ভিডিও ন্যূনতম সময় মনোযোগসহ দেখে সম্পন্ন করলে পয়েন্ট অর্জিত হয় (রিভিউ সাপেক্ষ)।', 20, 30, 25, true, true),
  ('YouTube', 'yt-content-qa', 'YouTube কন্টেন্ট মান যাচাই', 'ক্রিয়েটর ভিডিওর অডিও/ভিজ্যুয়াল মান ও শিক্ষণীয় দিক যাচাইয়ের বৈধ পয়েন্ট পুরস্কার।', 25, 45, 15, true, true),
  ('Facebook', 'fb-verified-watch', 'Facebook ক্রিয়েটর ভিডিও দেখা', 'অ্যাডমিন-অনুমোদিত Facebook ভিডিও নির্ধারিত সময় দেখে সম্পন্ন করলে পয়েন্ট পাওয়া যায়।', 20, 30, 25, true, true),
  ('Facebook', 'fb-showcase-review', 'Facebook প্রোডাক্ট ও পেজ রিভিউ', 'বৈধ ব্র্যান্ড বা পণ্যের পরিচিতি ভিডিও সম্পূর্ণ দেখার জন্য পয়েন্ট পুরস্কার।', 25, 40, 15, true, true)
on conflict (rule_slug) do nothing;

-- -----------------------------------------------------------------------------
-- 5. PLATFORM VIDEOS (ADMIN & CAMPAIGN VERIFIED VIDEOS PER PLATFORM)
-- -----------------------------------------------------------------------------
create table if not exists public.platform_videos (
  id uuid primary key default gen_random_uuid(),
  platform text not null check (platform in ('YouTube', 'Facebook')),
  category_id uuid references public.platform_categories(id) on delete set null,
  submitted_by uuid references public.profiles(id) on delete set null,
  title text not null,
  description text not null default '',
  video_url text not null,
  video_external_id text not null default '',
  thumbnail_url text not null default '',
  channel_or_page_name text not null default 'Hat Khoroch Verified Creator',
  duration_seconds integer not null default 60 check (duration_seconds >= 10),
  min_watch_seconds integer not null default 30 check (min_watch_seconds >= 10),
  points_reward integer not null default 20 check (points_reward >= 1),
  is_verified boolean not null default false,
  verification_method text not null default 'manual',
  verification_note text not null default '',
  status text not null default 'active' check (status in ('active', 'paused', 'pending_verification', 'rejected', 'removed')),
  is_featured boolean not null default false,
  report_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists platform_videos_platform_status_idx on public.platform_videos (platform, status, created_at desc);

-- Seed starter verified educational/platform showcase videos when table is empty
insert into public.platform_videos (
  platform, category_id, title, description, video_url, video_external_id,
  thumbnail_url, channel_or_page_name, duration_seconds, min_watch_seconds,
  points_reward, is_verified, verification_method, verification_note, status, is_featured
)
select
  v.platform,
  c.id,
  v.title,
  v.description,
  v.video_url,
  v.video_external_id,
  v.thumbnail_url,
  v.channel_or_page_name,
  v.duration_seconds,
  v.min_watch_seconds,
  v.points_reward,
  true,
  v.verification_method,
  'Initial platform verified content',
  'active',
  true
from (
  values
    (
      'YouTube',
      'yt-tech-tutorial',
      'ফ্রিল্যান্সিং ও ডিজিটাল স্কিল পরিচিতি — নতুনদের গাইডলাইন',
      'অনলাইন কাজের মৌলিক ধারণা, সময় ব্যবস্থাপনা এবং নিরাপদ ডিজিটাল প্ল্যাটফর্ম ব্যবহারের নির্দেশনা।',
      'https://www.youtube.com/watch?v=M7lc1UVf-VE',
      'M7lc1UVf-VE',
      'https://i.ytimg.com/vi/M7lc1UVf-VE/hqdefault.jpg',
      'YouTube Developers',
      90,
      30,
      20,
      'oembed_seed'
    ),
    (
      'YouTube',
      'yt-education',
      'মোবাইল ওয়েব অ্যাপ ও নিরাপদ ডিজিটাল কর্মদক্ষতা টিউটোরিয়াল',
      'কীভাবে স্মার্টফোন ব্যবহার করে সৃজনশীল ডিজাইন ও ক্রিয়েটর কন্টেন্ট তৈরি করতে হয় তার অনুশীলনমূলক পাঠ।',
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      'aqz-KE-bpKQ',
      'https://i.ytimg.com/vi/aqz-KE-bpKQ/hqdefault.jpg',
      'Blender Foundation Showcase',
      120,
      30,
      25,
      'oembed_seed'
    ),
    (
      'Facebook',
      'fb-page-showcase',
      'ফেসবুক ক্রিয়েটর পেজ প্রেজেন্টেশন ও ডিজিটাল বিজনেস পরিচিতি',
      'বৈধ ফেসবুক ক্রিয়েটর পেজের গঠন, কন্টেন্ট পরিকল্পনা এবং নিরাপদ কমিউনিটি গাইডলাইন সম্পর্কিত ভিডিও।',
      'https://www.facebook.com/facebook/videos/10153231379946729/',
      '10153231379946729',
      '/icons/referral-banner-hero.jpg',
      'Meta Official Showcase',
      75,
      30,
      20,
      'facebook_url_seed'
    )
) as v(platform, cat_slug, title, description, video_url, video_external_id, thumbnail_url, channel_or_page_name, duration_seconds, min_watch_seconds, points_reward, verification_method)
join public.platform_categories c on c.slug = v.cat_slug
where not exists (select 1 from public.platform_videos);

-- -----------------------------------------------------------------------------
-- 6. USER POINT WALLETS & POINT TRANSACTIONS
-- -----------------------------------------------------------------------------
create table if not exists public.user_point_wallets (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  available_points integer not null default 0 check (available_points >= 0),
  pending_points integer not null default 0 check (pending_points >= 0),
  used_points integer not null default 0 check (used_points >= 0),
  purchased_points integer not null default 0 check (purchased_points >= 0),
  lifetime_earned_points integer not null default 0 check (lifetime_earned_points >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.point_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null default 'Shared' check (platform in ('YouTube', 'Facebook', 'Shared')),
  tx_type text not null check (tx_type in (
    'watch_pending',
    'watch_approved',
    'watch_rejected',
    'package_purchase',
    'campaign_spend',
    'campaign_refund',
    'admin_adjustment'
  )),
  points_delta integer not null,
  balance_bucket text not null default 'available' check (balance_bucket in ('available', 'pending', 'used', 'purchased')),
  description text not null default '',
  reference_id uuid,
  idempotency_key text unique,
  created_at timestamptz not null default now()
);

create index if not exists point_transactions_user_idx on public.point_transactions (user_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 7. VIP POINT PACKAGES (ADMIN-MANAGED, BOUGHT FROM ACTIVE OR BONUS WALLET)
-- -----------------------------------------------------------------------------
create table if not exists public.point_packages (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  tagline text not null default '',
  points integer not null check (points > 0),
  bonus_points integer not null default 0 check (bonus_points >= 0),
  price_paisa bigint not null check (price_paisa > 0),
  sort_order integer not null default 0,
  is_popular boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.point_packages (name, tagline, points, bonus_points, price_paisa, sort_order, is_popular, is_active)
select v.name, v.tagline, v.points, v.bonus_points, v.price_paisa, v.sort_order, v.is_popular, true
from (
  values
    ('Starter Pack', 'প্রথম ক্যাম্পেইনের জন্য সাশ্রয়ী প্যাক', 100, 10, 2500, 1, false),
    ('Creator Pack', 'জনপ্রিয় স্ট্যান্ডার্ড ক্রিয়েটর প্যাক', 500, 75, 11000, 2, true),
    ('Growth Studio', 'বড় ক্যাম্পেইনের জন্য বোনাস প্যাক', 1200, 250, 24000, 3, false),
    ('Pro Network', 'সর্বোচ্চ ভ্যালু ক্রিয়েটর প্যাকেজ', 3000, 750, 55000, 4, false)
) as v(name, tagline, points, bonus_points, price_paisa, sort_order, is_popular)
where not exists (select 1 from public.point_packages);

-- -----------------------------------------------------------------------------
-- 8. VIDEO WATCH SESSIONS (ANTI-DUPLICATE & FRAUD VERIFICATION)
-- -----------------------------------------------------------------------------
create table if not exists public.video_watch_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  video_id uuid not null references public.platform_videos(id) on delete cascade,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  watched_seconds integer not null default 0 check (watched_seconds >= 0),
  required_seconds integer not null default 30 check (required_seconds >= 5),
  points_awarded integer not null default 0 check (points_awarded >= 0),
  status text not null default 'started' check (status in ('started', 'pending_review', 'approved', 'rejected', 'fraud_flagged')),
  idempotency_key text unique,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  review_note text,
  created_at timestamptz not null default now(),
  unique (user_id, video_id)
);

create index if not exists video_watch_sessions_user_idx on public.video_watch_sessions (user_id, created_at desc);
create index if not exists video_watch_sessions_status_idx on public.video_watch_sessions (status, created_at desc);

create table if not exists public.video_reports (
  id uuid primary key default gen_random_uuid(),
  video_id uuid not null references public.platform_videos(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  reason text not null,
  status text not null default 'open' check (status in ('open', 'reviewed', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (video_id, user_id)
);

-- -----------------------------------------------------------------------------
-- 9. CREATOR CAMPAIGNS, BUDGETS, EVENTS & REVIEWS
-- -----------------------------------------------------------------------------
create table if not exists public.creator_campaigns (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  category_id uuid references public.platform_categories(id) on delete set null,
  campaign_name text not null,
  description text not null default '',
  video_url text not null,
  video_external_id text not null default '',
  verified_title text not null default '',
  verified_thumbnail_url text not null default '',
  verified_channel_or_page text not null default '',
  duration_days integer not null default 7 check (duration_days >= 1 and duration_days <= 90),
  placement text not null default 'Watch Feed',
  target_audience text not null default 'All Verified Members',
  total_budget_points integer not null check (total_budget_points > 0),
  status text not null default 'pending_approval'
    check (status in ('pending_approval', 'running', 'paused', 'completed', 'rejected', 'cancelled')),
  is_verified_link boolean not null default false,
  started_at timestamptz,
  ends_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists creator_campaigns_user_platform_idx on public.creator_campaigns (user_id, platform, created_at desc);
create index if not exists creator_campaigns_status_idx on public.creator_campaigns (platform, status, created_at desc);

create table if not exists public.campaign_budgets (
  campaign_id uuid primary key references public.creator_campaigns(id) on delete cascade,
  total_points integer not null check (total_points >= 0),
  used_points integer not null default 0 check (used_points >= 0),
  remaining_points integer not null check (remaining_points >= 0),
  refunded_points integer not null default 0 check (refunded_points >= 0),
  updated_at timestamptz not null default now()
);

create table if not exists public.campaign_events (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_campaigns(id) on delete cascade,
  user_id uuid references public.profiles(id) on delete set null,
  platform text not null check (platform in ('YouTube', 'Facebook')),
  event_type text not null,
  points_used integer not null default 0,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists campaign_events_campaign_idx on public.campaign_events (campaign_id, created_at desc);

create table if not exists public.campaign_reviews (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.creator_campaigns(id) on delete cascade,
  reviewer_id uuid not null references public.profiles(id) on delete cascade,
  action text not null check (action in ('approve', 'reject', 'pause', 'resume', 'cancel', 'complete')),
  note text not null default '',
  created_at timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 10. POLICY SAFETY CHECK HELPER (NO ARTIFICIAL ENGAGEMENT)
-- -----------------------------------------------------------------------------
create or replace function public.is_compliant_campaign_text(p_text text)
returns boolean
language sql
immutable
as $$
  select coalesce(p_text, '') !~* '(buy\s+(views|likes|subscribers|followers|comments|shares)|view\s+exchange|sub\s*4\s*sub|follow\s*4\s*follow|like\s*4\s*like|fake\s+(views|followers|subscribers|likes)|watch\s*hour\s*bot|ভিউ\s*কিনুন|সাবস্ক্রাইবার\s*কিনুন|ফলোয়ার\s*কিনুন|লাইক\s*কিনুন)';
$$;

-- -----------------------------------------------------------------------------
-- 11. ROW LEVEL SECURITY & GRANTS
-- -----------------------------------------------------------------------------
alter table public.platform_categories enable row level security;
alter table public.platform_settings enable row level security;
alter table public.point_reward_rules enable row level security;
alter table public.platform_videos enable row level security;
alter table public.user_point_wallets enable row level security;
alter table public.point_transactions enable row level security;
alter table public.point_packages enable row level security;
alter table public.video_watch_sessions enable row level security;
alter table public.video_reports enable row level security;
alter table public.creator_campaigns enable row level security;
alter table public.campaign_budgets enable row level security;
alter table public.campaign_events enable row level security;
alter table public.campaign_reviews enable row level security;

grant select on table
  public.platform_categories,
  public.platform_settings,
  public.point_reward_rules,
  public.platform_videos,
  public.user_point_wallets,
  public.point_transactions,
  public.point_packages,
  public.video_watch_sessions,
  public.video_reports,
  public.creator_campaigns,
  public.campaign_budgets,
  public.campaign_events,
  public.campaign_reviews
to authenticated;

-- Public/Authenticated read policies
drop policy if exists platform_categories_select on public.platform_categories;
create policy platform_categories_select on public.platform_categories
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists platform_categories_admin_all on public.platform_categories;
create policy platform_categories_admin_all on public.platform_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists platform_settings_select on public.platform_settings;
create policy platform_settings_select on public.platform_settings
  for select to authenticated using (true);

drop policy if exists platform_settings_admin_all on public.platform_settings;
create policy platform_settings_admin_all on public.platform_settings
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists point_reward_rules_select on public.point_reward_rules;
create policy point_reward_rules_select on public.point_reward_rules
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists point_reward_rules_admin_all on public.point_reward_rules;
create policy point_reward_rules_admin_all on public.point_reward_rules
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists platform_videos_select on public.platform_videos;
create policy platform_videos_select on public.platform_videos
  for select to authenticated using (status = 'active' or submitted_by = auth.uid() or public.is_admin());

drop policy if exists platform_videos_admin_all on public.platform_videos;
create policy platform_videos_admin_all on public.platform_videos
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists user_point_wallets_select on public.user_point_wallets;
create policy user_point_wallets_select on public.user_point_wallets
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists point_transactions_select on public.point_transactions;
create policy point_transactions_select on public.point_transactions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists point_packages_select on public.point_packages;
create policy point_packages_select on public.point_packages
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists point_packages_admin_all on public.point_packages;
create policy point_packages_admin_all on public.point_packages
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists video_watch_sessions_select on public.video_watch_sessions;
create policy video_watch_sessions_select on public.video_watch_sessions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists video_reports_select on public.video_reports;
create policy video_reports_select on public.video_reports
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists video_reports_admin_all on public.video_reports;
create policy video_reports_admin_all on public.video_reports
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists creator_campaigns_select on public.creator_campaigns;
create policy creator_campaigns_select on public.creator_campaigns
  for select to authenticated using (user_id = auth.uid() or status = 'running' or public.is_admin());

drop policy if exists campaign_budgets_select on public.campaign_budgets;
create policy campaign_budgets_select on public.campaign_budgets
  for select to authenticated using (
    exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id and (c.user_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists campaign_events_select on public.campaign_events;
create policy campaign_events_select on public.campaign_events
  for select to authenticated using (
    exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id and (c.user_id = auth.uid() or public.is_admin())
    )
  );

drop policy if exists campaign_reviews_select on public.campaign_reviews;
create policy campaign_reviews_select on public.campaign_reviews
  for select to authenticated using (
    exists (
      select 1 from public.creator_campaigns c
      where c.id = campaign_id and (c.user_id = auth.uid() or public.is_admin())
    )
  );

-- Direct write privileges locked down; mutations happen through SECURITY DEFINER RPCs or Admin RLS
revoke insert, update, delete on table
  public.user_point_wallets,
  public.point_transactions,
  public.video_watch_sessions,
  public.creator_campaigns,
  public.campaign_budgets,
  public.campaign_events,
  public.campaign_reviews
from public, anon, authenticated;

grant insert, update, delete on table
  public.platform_categories,
  public.platform_settings,
  public.point_reward_rules,
  public.platform_videos,
  public.point_packages,
  public.video_reports
to authenticated;

-- -----------------------------------------------------------------------------
-- 12. RPC: INIT POINT WALLET & MULTI-PLATFORM USER SUMMARY
-- -----------------------------------------------------------------------------
create or replace function public.get_or_init_point_wallet()
returns public.user_point_wallets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.user_point_wallets%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  insert into public.user_point_wallets (user_id)
  values (v_uid)
  on conflict (user_id) do nothing;

  select * into v_row from public.user_point_wallets where user_id = v_uid;
  return v_row;
end;
$$;

revoke all on function public.get_or_init_point_wallet() from public, anon;
grant execute on function public.get_or_init_point_wallet() to authenticated;

create or replace function public.get_multi_platform_user_summary()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_pw public.user_point_wallets%rowtype;
  v_w public.wallets%rowtype;
  v_active_paisa bigint := 0;
  v_refer_paisa bigint := 0;
  v_available_paisa bigint := 0;
  v_completed_tasks integer := 0;
  v_completed_watches integer := 0;
  v_total_campaigns integer := 0;
  v_running_campaigns integer := 0;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  insert into public.user_point_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  select * into v_pw from public.user_point_wallets where user_id = v_uid;

  select * into v_w from public.wallets where user_id = v_uid;
  if found then
    v_available_paisa := greatest(0, coalesce(v_w.available_balance, 0));
    v_active_paisa := greatest(0, coalesce(v_w.active_balance, 0));
    v_refer_paisa := greatest(0, coalesce(v_w.refer_balance, 0));
    -- Legacy reconciliation when refer_balance was not separated yet
    if v_refer_paisa = 0 and v_available_paisa > v_active_paisa then
      v_refer_paisa := v_available_paisa - v_active_paisa;
    end if;
    if v_available_paisa < (v_active_paisa + v_refer_paisa) then
      v_available_paisa := v_active_paisa + v_refer_paisa;
    end if;
  end if;

  select count(*)::integer into v_completed_tasks
  from public.task_submissions
  where user_id = v_uid and status in ('approved', 'completed');

  select count(*)::integer into v_completed_watches
  from public.video_watch_sessions
  where user_id = v_uid and status in ('pending_review', 'approved');

  select
    count(*)::integer,
    count(*) filter (where status = 'running')::integer
  into v_total_campaigns, v_running_campaigns
  from public.creator_campaigns
  where user_id = v_uid;

  return jsonb_build_object(
    'available_points', v_pw.available_points,
    'pending_points', v_pw.pending_points,
    'used_points', v_pw.used_points,
    'purchased_points', v_pw.purchased_points,
    'lifetime_earned_points', v_pw.lifetime_earned_points,
    'active_balance_paisa', v_active_paisa,
    'bonus_balance_paisa', v_refer_paisa,
    'available_balance_paisa', v_available_paisa,
    'completed_tasks', v_completed_tasks + v_completed_watches,
    'completed_watches', v_completed_watches,
    'total_campaigns', v_total_campaigns,
    'running_campaigns', v_running_campaigns
  );
end;
$$;

revoke all on function public.get_multi_platform_user_summary() from public, anon;
grant execute on function public.get_multi_platform_user_summary() to authenticated;

-- -----------------------------------------------------------------------------
-- 13. RPC: DUAL-BALANCE ATOMIC POINT PACKAGE PURCHASE (ACTIVE OR BONUS BALANCE)
-- -----------------------------------------------------------------------------
create or replace function public.purchase_point_package(
  p_package_id uuid,
  p_balance_source text,
  p_client_tx_key text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_pkg public.point_packages%rowtype;
  v_w public.wallets%rowtype;
  v_active bigint := 0;
  v_refer bigint := 0;
  v_avail bigint := 0;
  v_total_points integer := 0;
  v_tx_key text;
  v_ledger_idem text;
  v_point_idem text;
  v_source_label text;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if p_package_id is null then raise exception 'package_required'; end if;
  if p_balance_source is null or p_balance_source not in ('active', 'bonus') then
    raise exception 'invalid_balance_source';
  end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned then
    raise exception 'account_banned_or_missing';
  end if;

  select * into v_pkg from public.point_packages where id = p_package_id and is_active = true;
  if not found then
    raise exception 'package_not_found_or_inactive';
  end if;

  v_total_points := v_pkg.points + v_pkg.bonus_points;
  v_tx_key := coalesce(nullif(trim(p_client_tx_key), ''), v_uid::text || ':' || p_package_id::text || ':' || extract(epoch from now())::bigint::text);
  v_ledger_idem := 'point-purchase-wallet:' || v_tx_key;
  v_point_idem := 'point-purchase-pts:' || v_tx_key;

  if exists (select 1 from public.transaction_ledger where idempotency_key = v_ledger_idem) then
    return public.get_multi_platform_user_summary();
  end if;

  insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
  values (v_uid, 0, 0, 0, 0, 0)
  on conflict (user_id) do nothing;

  select * into v_w from public.wallets where user_id = v_uid for update;

  v_avail := greatest(0, coalesce(v_w.available_balance, 0));
  v_active := greatest(0, coalesce(v_w.active_balance, 0));
  v_refer := greatest(0, coalesce(v_w.refer_balance, 0));
  if v_refer = 0 and v_avail > v_active then
    v_refer := v_avail - v_active;
  end if;
  if v_avail < (v_active + v_refer) then
    v_avail := v_active + v_refer;
  end if;

  if v_active < v_pkg.price_paisa and v_refer < v_pkg.price_paisa then
    raise exception 'insufficient_all_balances';
  end if;

  if p_balance_source = 'active' then
    if v_active < v_pkg.price_paisa then
      raise exception 'insufficient_active_balance';
    end if;
    v_active := v_active - v_pkg.price_paisa;
    v_source_label := 'Active Balance (কারেন্ট ব্যালেন্স)';
  else
    if v_refer < v_pkg.price_paisa then
      raise exception 'insufficient_bonus_balance';
    end if;
    v_refer := v_refer - v_pkg.price_paisa;
    v_source_label := 'Bonus Balance (বোনাস/রেফার ব্যালেন্স)';
  end if;

  v_avail := greatest(0, v_active + v_refer);

  update public.wallets
  set active_balance = v_active,
      refer_balance = v_refer,
      available_balance = v_avail,
      updated_at = now()
  where user_id = v_uid;

  insert into public.transaction_ledger (
    user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    -v_pkg.price_paisa,
    'available',
    'point_purchase',
    'VIP Point Store (' || v_pkg.name || ' - ' || v_total_points || ' pts) · ' || v_source_label,
    v_pkg.id,
    v_ledger_idem
  )
  on conflict (idempotency_key) do nothing;

  insert into public.user_point_wallets (
    user_id, available_points, pending_points, used_points, purchased_points, lifetime_earned_points, updated_at
  )
  values (
    v_uid, v_total_points, 0, 0, v_total_points, v_total_points, now()
  )
  on conflict (user_id) do update
  set available_points = public.user_point_wallets.available_points + v_total_points,
      purchased_points = public.user_point_wallets.purchased_points + v_total_points,
      lifetime_earned_points = public.user_point_wallets.lifetime_earned_points + v_total_points,
      updated_at = now();

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    'Shared',
    'package_purchase',
    v_total_points,
    'purchased',
    v_pkg.name || ' ক্রয় (' || v_source_label || ' থেকে ৳' || (v_pkg.price_paisa::numeric / 100)::text || ')',
    v_pkg.id,
    v_point_idem
  )
  on conflict (idempotency_key) do nothing;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'VIP পয়েন্ট ক্রয় সফল হয়েছে',
    v_pkg.name || ' থেকে ' || v_total_points || ' পয়েন্ট (' || v_source_label || ') আপনার পয়েন্ট ওয়ালেটে যুক্ত হয়েছে।'
  );

  return public.get_multi_platform_user_summary();
end;
$$;

revoke all on function public.purchase_point_package(uuid, text, text) from public, anon;
grant execute on function public.purchase_point_package(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 14. RPC: WATCH & EARN (ANTI-DUPLICATE SESSION START, COMPLETE & REPORT)
-- -----------------------------------------------------------------------------
create or replace function public.start_video_watch_session(p_video_id uuid)
returns public.video_watch_sessions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_video public.platform_videos%rowtype;
  v_existing public.video_watch_sessions%rowtype;
  v_created public.video_watch_sessions%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if p_video_id is null then raise exception 'video_required'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned then raise exception 'account_banned_or_missing'; end if;

  select * into v_video from public.platform_videos where id = p_video_id;
  if not found or v_video.status <> 'active' then raise exception 'video_not_available'; end if;

  select * into v_existing
  from public.video_watch_sessions
  where user_id = v_uid and video_id = p_video_id
  for update;

  if found then
    if v_existing.status in ('pending_review', 'approved', 'fraud_flagged') then
      raise exception 'video_already_watched';
    end if;
    return v_existing;
  end if;

  insert into public.video_watch_sessions (
    user_id, video_id, platform, watched_seconds, required_seconds, points_awarded, status, idempotency_key
  )
  values (
    v_uid,
    v_video.id,
    v_video.platform,
    0,
    v_video.min_watch_seconds,
    v_video.points_reward,
    'started',
    'watch-session:' || v_uid::text || ':' || v_video.id::text
  )
  returning * into v_created;

  return v_created;
end;
$$;

revoke all on function public.start_video_watch_session(uuid) from public, anon;
grant execute on function public.start_video_watch_session(uuid) to authenticated;

create or replace function public.complete_video_watch_session(
  p_session_id uuid,
  p_watched_seconds integer
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_sess public.video_watch_sessions%rowtype;
  v_video public.platform_videos%rowtype;
  v_elapsed_real integer := 0;
  v_safe_watched integer := 0;
  v_idem text;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_sess
  from public.video_watch_sessions
  where id = p_session_id and user_id = v_uid
  for update;

  if not found then raise exception 'session_not_found'; end if;
  if v_sess.status in ('pending_review', 'approved') then
    return jsonb_build_object('status', v_sess.status, 'points_awarded', v_sess.points_awarded, 'already_completed', true);
  end if;
  if v_sess.status in ('rejected', 'fraud_flagged') then
    raise exception 'session_blocked_by_admin';
  end if;

  select * into v_video from public.platform_videos where id = v_sess.video_id;
  if not found then raise exception 'video_not_found'; end if;

  -- Server-side anti-cheat: verify actual wall clock time elapsed since started_at
  v_elapsed_real := greatest(0, floor(extract(epoch from (now() - v_sess.started_at)))::integer);
  v_safe_watched := least(greatest(0, coalesce(p_watched_seconds, 0)), v_elapsed_real + 3);

  if v_safe_watched < v_sess.required_seconds then
    raise exception 'insufficient_watch_time';
  end if;

  v_idem := 'watch-pending:' || v_sess.id::text;

  update public.video_watch_sessions
  set watched_seconds = v_safe_watched,
      status = 'pending_review',
      completed_at = now()
  where id = v_sess.id;

  insert into public.user_point_wallets (user_id, pending_points, updated_at)
  values (v_uid, v_sess.points_awarded, now())
  on conflict (user_id) do update
  set pending_points = public.user_point_wallets.pending_points + v_sess.points_awarded,
      updated_at = now();

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    v_sess.platform,
    'watch_pending',
    v_sess.points_awarded,
    'pending',
    v_sess.platform || ' ভিডিও দেখা সম্পন্ন (যাচাই অপেক্ষমাণ): ' || left(v_video.title, 70),
    v_sess.id,
    v_idem
  )
  on conflict (idempotency_key) do nothing;

  return jsonb_build_object(
    'status', 'pending_review',
    'points_awarded', v_sess.points_awarded,
    'watched_seconds', v_safe_watched
  );
end;
$$;

revoke all on function public.complete_video_watch_session(uuid, integer) from public, anon;
grant execute on function public.complete_video_watch_session(uuid, integer) to authenticated;

create or replace function public.report_platform_video(
  p_video_id uuid,
  p_reason text
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_video public.platform_videos%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if length(trim(coalesce(p_reason, ''))) < 4 then raise exception 'report_reason_required'; end if;

  select * into v_video from public.platform_videos where id = p_video_id;
  if not found then raise exception 'video_not_found'; end if;

  insert into public.video_reports (video_id, user_id, platform, reason)
  values (p_video_id, v_uid, v_video.platform, left(trim(p_reason), 400))
  on conflict (video_id, user_id) do update
    set reason = excluded.reason;

  update public.platform_videos
  set report_count = (select count(*)::integer from public.video_reports where video_id = p_video_id),
      updated_at = now()
  where id = p_video_id;
end;
$$;

revoke all on function public.report_platform_video(uuid, text) from public, anon;
grant execute on function public.report_platform_video(uuid, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 15. RPC: CREATOR CAMPAIGN STUDIO LAUNCH & OWNER CANCEL/REFUND
-- -----------------------------------------------------------------------------
create or replace function public.launch_creator_campaign(
  p_platform text,
  p_category_id uuid,
  p_campaign_name text,
  p_description text,
  p_video_url text,
  p_video_external_id text,
  p_verified_title text,
  p_verified_thumbnail_url text,
  p_verified_channel_or_page text,
  p_duration_days integer,
  p_placement text,
  p_target_audience text,
  p_budget_points integer,
  p_is_verified_link boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_profile public.profiles%rowtype;
  v_ps public.platform_settings%rowtype;
  v_pw public.user_point_wallets%rowtype;
  v_campaign_id uuid;
  v_combined text;
  v_cat public.platform_categories%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  if p_platform not in ('YouTube', 'Facebook') then raise exception 'invalid_platform'; end if;

  select * into v_profile from public.profiles where id = v_uid;
  if not found or v_profile.is_banned then raise exception 'account_banned_or_missing'; end if;

  select * into v_ps from public.platform_settings where platform = p_platform;
  if found and not v_ps.allow_campaign_creation then
    raise exception 'campaign_creation_disabled';
  end if;
  if found and v_ps.require_link_verification and not coalesce(p_is_verified_link, false) then
    raise exception 'link_verification_required';
  end if;

  if length(trim(coalesce(p_campaign_name, ''))) < 4 then raise exception 'campaign_name_too_short'; end if;
  if length(trim(coalesce(p_video_url, ''))) < 8 then raise exception 'video_url_required'; end if;
  if coalesce(p_duration_days, 0) < 1 or coalesce(p_duration_days, 0) > 90 then raise exception 'invalid_duration_days'; end if;

  if found then
    if coalesce(p_budget_points, 0) < v_ps.min_campaign_points or coalesce(p_budget_points, 0) > v_ps.max_campaign_points then
      raise exception 'campaign_budget_out_of_range';
    end if;
  elsif coalesce(p_budget_points, 0) < 10 then
    raise exception 'campaign_budget_out_of_range';
  end if;

  if p_category_id is not null then
    select * into v_cat from public.platform_categories where id = p_category_id and platform = p_platform;
    if not found then
      raise exception 'category_platform_mismatch';
    end if;
  end if;

  v_combined := coalesce(p_campaign_name, '') || ' ' || coalesce(p_description, '') || ' ' || coalesce(p_target_audience, '');
  if not public.is_compliant_campaign_text(v_combined) then
    raise exception 'policy_violation_artificial_engagement';
  end if;

  insert into public.user_point_wallets (user_id) values (v_uid) on conflict (user_id) do nothing;
  select * into v_pw from public.user_point_wallets where user_id = v_uid for update;

  if v_pw.available_points < p_budget_points then
    raise exception 'insufficient_points';
  end if;

  update public.user_point_wallets
  set available_points = available_points - p_budget_points,
      used_points = used_points + p_budget_points,
      updated_at = now()
  where user_id = v_uid;

  insert into public.creator_campaigns (
    user_id, platform, category_id, campaign_name, description,
    video_url, video_external_id, verified_title, verified_thumbnail_url, verified_channel_or_page,
    duration_days, placement, target_audience, total_budget_points,
    status, is_verified_link
  )
  values (
    v_uid,
    p_platform,
    p_category_id,
    left(trim(p_campaign_name), 140),
    left(coalesce(trim(p_description), ''), 1000),
    trim(p_video_url),
    left(coalesce(trim(p_video_external_id), ''), 120),
    left(coalesce(trim(p_verified_title), trim(p_campaign_name)), 200),
    coalesce(trim(p_verified_thumbnail_url), ''),
    left(coalesce(trim(p_verified_channel_or_page), p_platform || ' Creator'), 140),
    p_duration_days,
    left(coalesce(nullif(trim(p_placement), ''), 'Watch Feed'), 80),
    left(coalesce(nullif(trim(p_target_audience), ''), 'All Verified Members'), 160),
    p_budget_points,
    'pending_approval',
    coalesce(p_is_verified_link, false)
  )
  returning id into v_campaign_id;

  insert into public.campaign_budgets (campaign_id, total_points, used_points, remaining_points, refunded_points)
  values (v_campaign_id, p_budget_points, 0, p_budget_points, 0);

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
  )
  values (
    v_uid,
    p_platform,
    'campaign_spend',
    -p_budget_points,
    'used',
    p_platform || ' ক্যাম্পেইন লঞ্চ বাজেট: ' || left(trim(p_campaign_name), 80),
    v_campaign_id,
    'campaign-launch:' || v_campaign_id::text
  );

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (
    v_campaign_id,
    v_uid,
    p_platform,
    'campaign_submitted',
    0,
    jsonb_build_object('budget_points', p_budget_points, 'duration_days', p_duration_days)
  );

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    p_platform || ' ক্যাম্পেইন জমা হয়েছে',
    'আপনার "' || left(trim(p_campaign_name), 50) || '" ক্যাম্পেইন (' || p_budget_points || ' পয়েন্ট) অ্যাডমিন অনুমোদনের জন্য পাঠানো হয়েছে।'
  );

  return v_campaign_id;
end;
$$;

revoke all on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean) from public, anon;
grant execute on function public.launch_creator_campaign(text, uuid, text, text, text, text, text, text, text, integer, text, text, integer, boolean) to authenticated;

create or replace function public.cancel_creator_campaign(p_campaign_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_refund integer := 0;
  v_idem text;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_camp from public.creator_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;
  if v_camp.user_id <> v_uid and not public.is_admin() then raise exception 'forbidden'; end if;
  if v_camp.status in ('cancelled', 'rejected', 'completed') then
    raise exception 'campaign_already_closed';
  end if;

  select * into v_budget from public.campaign_budgets where campaign_id = p_campaign_id for update;
  v_refund := greatest(0, coalesce(v_budget.remaining_points, 0));
  v_idem := 'campaign-refund:' || p_campaign_id::text;

  update public.creator_campaigns
  set status = 'cancelled',
      updated_at = now()
  where id = p_campaign_id;

  if v_refund > 0 and not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
    update public.campaign_budgets
    set remaining_points = 0,
        refunded_points = refunded_points + v_refund,
        updated_at = now()
    where campaign_id = p_campaign_id;

    update public.user_point_wallets
    set available_points = available_points + v_refund,
        used_points = greatest(0, used_points - v_refund),
        updated_at = now()
    where user_id = v_camp.user_id;

    insert into public.point_transactions (
      user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
    )
    values (
      v_camp.user_id,
      v_camp.platform,
      'campaign_refund',
      v_refund,
      'available',
      v_camp.platform || ' ক্যাম্পেইন বাতিল ও অব্যবহৃত পয়েন্ট ফেরত: ' || left(v_camp.campaign_name, 70),
      p_campaign_id,
      v_idem
    )
    on conflict (idempotency_key) do nothing;
  end if;

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (p_campaign_id, v_uid, v_camp.platform, 'campaign_cancelled', 0, jsonb_build_object('refunded_points', v_refund));

  return v_refund;
end;
$$;

revoke all on function public.cancel_creator_campaign(uuid) from public, anon;
grant execute on function public.cancel_creator_campaign(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 16. ADMIN RPCS: CAMPAIGN REVIEW, WATCH SESSION REVIEW, POINT ADJUSTMENT
-- -----------------------------------------------------------------------------
create or replace function public.admin_review_creator_campaign(
  p_campaign_id uuid,
  p_action text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_camp public.creator_campaigns%rowtype;
  v_budget public.campaign_budgets%rowtype;
  v_refund integer := 0;
  v_idem text;
  v_clean_note text := left(coalesce(nullif(trim(p_note), ''), 'Admin action: ' || p_action), 400);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action not in ('approve', 'reject', 'pause', 'resume', 'cancel', 'complete') then
    raise exception 'invalid_action';
  end if;

  select * into v_camp from public.creator_campaigns where id = p_campaign_id for update;
  if not found then raise exception 'campaign_not_found'; end if;

  select * into v_budget from public.campaign_budgets where campaign_id = p_campaign_id for update;

  if p_action = 'approve' then
    if v_camp.status not in ('pending_approval', 'paused') then
      raise exception 'invalid_campaign_state';
    end if;
    update public.creator_campaigns
    set status = 'running',
        started_at = coalesce(started_at, now()),
        ends_at = coalesce(ends_at, now() + make_interval(days => duration_days)),
        updated_at = now()
    where id = p_campaign_id;

    -- Publish or reactivate linked video in the platform watch feed
    if not exists (
      select 1 from public.platform_videos
      where submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url
    ) then
      insert into public.platform_videos (
        platform, category_id, submitted_by, title, description, video_url,
        video_external_id, thumbnail_url, channel_or_page_name,
        duration_seconds, min_watch_seconds, points_reward,
        is_verified, verification_method, verification_note, status, is_featured
      )
      values (
        v_camp.platform,
        v_camp.category_id,
        v_camp.user_id,
        coalesce(nullif(v_camp.verified_title, ''), v_camp.campaign_name),
        v_camp.description,
        v_camp.video_url,
        v_camp.video_external_id,
        v_camp.verified_thumbnail_url,
        coalesce(nullif(v_camp.verified_channel_or_page, ''), v_camp.platform || ' Creator'),
        60,
        30,
        15,
        v_camp.is_verified_link,
        'creator_campaign',
        'Approved campaign #' || left(v_camp.id::text, 8),
        'active',
        false
      );
    else
      update public.platform_videos
      set status = 'active', updated_at = now()
      where submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url;
    end if;

  elsif p_action = 'pause' then
    update public.creator_campaigns set status = 'paused', updated_at = now() where id = p_campaign_id;
    update public.platform_videos
    set status = 'paused', updated_at = now()
    where submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url;

  elsif p_action = 'resume' then
    update public.creator_campaigns set status = 'running', updated_at = now() where id = p_campaign_id;
    update public.platform_videos
    set status = 'active', updated_at = now()
    where submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url;

  elsif p_action = 'complete' then
    update public.creator_campaigns set status = 'completed', updated_at = now() where id = p_campaign_id;
    update public.platform_videos
    set status = 'paused', updated_at = now()
    where submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url;

  elsif p_action in ('reject', 'cancel') then
    if v_camp.status in ('rejected', 'cancelled', 'completed') then
      raise exception 'campaign_already_closed';
    end if;
    update public.creator_campaigns
    set status = case when p_action = 'reject' then 'rejected' else 'cancelled' end,
        updated_at = now()
    where id = p_campaign_id;

    update public.platform_videos
    set status = 'paused', updated_at = now()
    where submitted_by = v_camp.user_id and platform = v_camp.platform and video_url = v_camp.video_url;

    v_refund := greatest(0, coalesce(v_budget.remaining_points, 0));
    v_idem := 'campaign-refund:' || p_campaign_id::text;

    if v_refund > 0 and not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
      update public.campaign_budgets
      set remaining_points = 0,
          refunded_points = refunded_points + v_refund,
          updated_at = now()
      where campaign_id = p_campaign_id;

      update public.user_point_wallets
      set available_points = available_points + v_refund,
          used_points = greatest(0, used_points - v_refund),
          updated_at = now()
      where user_id = v_camp.user_id;

      insert into public.point_transactions (
        user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
      )
      values (
        v_camp.user_id,
        v_camp.platform,
        'campaign_refund',
        v_refund,
        'available',
        v_camp.platform || ' ক্যাম্পেইন ' || p_action || ' রিফান্ড: ' || left(v_camp.campaign_name, 70),
        p_campaign_id,
        v_idem
      )
      on conflict (idempotency_key) do nothing;
    end if;
  end if;

  insert into public.campaign_reviews (campaign_id, reviewer_id, action, note)
  values (p_campaign_id, v_admin, p_action, v_clean_note);

  insert into public.campaign_events (campaign_id, user_id, platform, event_type, points_used, metadata)
  values (p_campaign_id, v_admin, v_camp.platform, 'admin_' || p_action, 0, jsonb_build_object('note', v_clean_note, 'refunded_points', v_refund));

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (v_admin, 'creator_campaign_' || p_action, 'creator_campaigns', p_campaign_id, jsonb_build_object('platform', v_camp.platform, 'note', v_clean_note, 'refunded_points', v_refund));

  insert into public.notifications (user_id, title, body)
  values (
    v_camp.user_id,
    v_camp.platform || ' ক্যাম্পেইন আপডেট',
    'আপনার "' || left(v_camp.campaign_name, 50) || '" ক্যাম্পেইন স্ট্যাটাস: ' || p_action || (case when v_refund > 0 then ' (' || v_refund || ' পয়েন্ট ফেরত দেওয়া হয়েছে)' else '' end)
  );
end;
$$;

revoke all on function public.admin_review_creator_campaign(uuid, text, text) from public, anon;
grant execute on function public.admin_review_creator_campaign(uuid, text, text) to authenticated;

create or replace function public.admin_review_watch_session(
  p_session_id uuid,
  p_action text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_sess public.video_watch_sessions%rowtype;
  v_idem text;
  v_clean_note text := left(coalesce(nullif(trim(p_note), ''), 'Admin watch review: ' || p_action), 400);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action not in ('approve', 'reject', 'flag_fraud') then raise exception 'invalid_action'; end if;

  select * into v_sess from public.video_watch_sessions where id = p_session_id for update;
  if not found then raise exception 'session_not_found'; end if;
  if v_sess.status <> 'pending_review' then raise exception 'session_already_reviewed'; end if;

  if p_action = 'approve' then
    v_idem := 'watch-approved:' || v_sess.id::text;
    update public.video_watch_sessions
    set status = 'approved', reviewed_by = v_admin, reviewed_at = now(), review_note = v_clean_note
    where id = p_session_id;

    if not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
      update public.user_point_wallets
      set pending_points = greatest(0, pending_points - v_sess.points_awarded),
          available_points = available_points + v_sess.points_awarded,
          lifetime_earned_points = lifetime_earned_points + v_sess.points_awarded,
          updated_at = now()
      where user_id = v_sess.user_id;

      insert into public.point_transactions (
        user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
      )
      values (
        v_sess.user_id, v_sess.platform, 'watch_approved', v_sess.points_awarded, 'available',
        v_sess.platform || ' ভিডিও দেখা অনুমোদিত ও পয়েন্ট যোগ হয়েছে', v_sess.id, v_idem
      )
      on conflict (idempotency_key) do nothing;
    end if;
  else
    v_idem := 'watch-rejected:' || v_sess.id::text;
    update public.video_watch_sessions
    set status = case when p_action = 'flag_fraud' then 'fraud_flagged' else 'rejected' end,
        reviewed_by = v_admin, reviewed_at = now(), review_note = v_clean_note
    where id = p_session_id;

    if not exists (select 1 from public.point_transactions where idempotency_key = v_idem) then
      update public.user_point_wallets
      set pending_points = greatest(0, pending_points - v_sess.points_awarded),
          updated_at = now()
      where user_id = v_sess.user_id;

      insert into public.point_transactions (
        user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id, idempotency_key
      )
      values (
        v_sess.user_id, v_sess.platform, 'watch_rejected', -v_sess.points_awarded, 'pending',
        v_sess.platform || ' ওয়াচ সেশন বাতিল: ' || v_clean_note, v_sess.id, v_idem
      )
      on conflict (idempotency_key) do nothing;
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (v_admin, 'watch_session_' || p_action, 'video_watch_sessions', p_session_id, jsonb_build_object('note', v_clean_note, 'points', v_sess.points_awarded));
end;
$$;

revoke all on function public.admin_review_watch_session(uuid, text, text) from public, anon;
grant execute on function public.admin_review_watch_session(uuid, text, text) to authenticated;

create or replace function public.admin_manage_user_points(
  p_user_id uuid,
  p_delta integer,
  p_note text default 'Admin manual point adjustment'
)
returns public.user_point_wallets
language plpgsql
security definer
set search_path = public
as $$
declare
  v_admin uuid := auth.uid();
  v_pw public.user_point_wallets%rowtype;
  v_new_avail integer;
  v_clean_note text := left(coalesce(nullif(trim(p_note), ''), 'Admin manual adjustment'), 300);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_user_id is null or coalesce(p_delta, 0) = 0 then raise exception 'invalid_point_delta'; end if;

  insert into public.user_point_wallets (user_id) values (p_user_id) on conflict (user_id) do nothing;
  select * into v_pw from public.user_point_wallets where user_id = p_user_id for update;

  v_new_avail := v_pw.available_points + p_delta;
  if v_new_avail < 0 then raise exception 'resulting_points_negative'; end if;

  update public.user_point_wallets
  set available_points = v_new_avail,
      lifetime_earned_points = case when p_delta > 0 then lifetime_earned_points + p_delta else lifetime_earned_points end,
      updated_at = now()
  where user_id = p_user_id
  returning * into v_pw;

  insert into public.point_transactions (
    user_id, platform, tx_type, points_delta, balance_bucket, description, reference_id
  )
  values (
    p_user_id, 'Shared', 'admin_adjustment', p_delta, 'available', v_clean_note, v_admin
  );

  insert into public.audit_logs (actor_id, action, target_type, target_id, details)
  values (v_admin, 'admin_point_adjustment', 'user_point_wallets', p_user_id, jsonb_build_object('delta', p_delta, 'note', v_clean_note));

  return v_pw;
end;
$$;

revoke all on function public.admin_manage_user_points(uuid, integer, text) from public, anon;
grant execute on function public.admin_manage_user_points(uuid, integer, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 17. SUPABASE REALTIME PUBLICATION FOR MULTI-PLATFORM TABLES
-- -----------------------------------------------------------------------------
do $$
begin
  alter publication supabase_realtime add table public.platform_categories;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.platform_settings;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.point_reward_rules;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.platform_videos;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.user_point_wallets;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.point_transactions;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.point_packages;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.video_watch_sessions;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.creator_campaigns;
exception when others then null;
end $$;
do $$
begin
  alter publication supabase_realtime add table public.campaign_budgets;
exception when others then null;
end $$;

notify pgrst, 'reload schema';
