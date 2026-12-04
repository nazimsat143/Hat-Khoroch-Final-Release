-- =============================================================================
-- HAT KHOROCH — COMPLETE TASK MARKETPLACE MIGRATION (2026-11-20)
-- =============================================================================
-- Safe, idempotent upgrade extending existing tables (tasks, task_submissions,
-- wallets, transaction_ledger, notifications, audit_logs).
-- Zero existing balances, profiles, referrals, or admin accounts are dropped.
-- Run AFTER taking a database backup in Supabase Dashboard -> SQL Editor.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- 1. PRIVATE STORAGE BUCKET FOR WORKER PROOF SCREENSHOTS
-- -----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'task-proofs',
  'task-proofs',
  false,
  2097152, -- 2 MB max compressed proof screenshot
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
  set public = false,
      file_size_limit = 2097152,
      allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists "Workers upload own task proofs" on storage.objects;
create policy "Workers upload own task proofs" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'task-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "Workers and admins view task proofs" on storage.objects;
create policy "Workers and admins view task proofs" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'task-proofs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin()
    )
  );

drop policy if exists "Workers and admins delete task proofs" on storage.objects;
create policy "Workers and admins delete task proofs" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'task-proofs'
    and (
      (storage.foldername(name))[1] = auth.uid()::text
      or public.is_admin()
    )
  );

-- -----------------------------------------------------------------------------
-- 2. ADMIN-CONFIGURABLE TASK CATEGORIES & TASK TYPES (POLICY COMPLIANT)
-- -----------------------------------------------------------------------------
create table if not exists public.task_categories (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  description text not null default '',
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.task_categories (slug, name, description, sort_order, is_active)
values
  ('youtube', 'YouTube', 'YouTube চ্যানেল ও ভিডিও সংক্রান্ত বৈধ ক্রিয়েটিভ, এডিটিং ও ফিডব্যাক সেবা', 1, true),
  ('facebook', 'Facebook', 'Facebook পেজ ও কন্টেন্ট সংক্রান্ত বৈধ ডিজাইন, ক্যাপশন ও সার্ভে সেবা', 2, true),
  ('tiktok', 'TikTok', 'TikTok শর্ট ভিডিও ও ক্রিয়েটিভ কন্টেন্ট সংক্রান্ত বৈধ সেবা', 3, true)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description;

create table if not exists public.task_types (
  id uuid primary key default gen_random_uuid(),
  category_id uuid references public.task_categories(id) on delete set null,
  platform text not null check (platform in ('YouTube', 'Facebook', 'TikTok')),
  slug text not null unique,
  title text not null,
  description text not null default '',
  title_rules text not null default 'স্পষ্ট ও নীতিমালা-সম্মত কাজের শিরোনাম দিন',
  proof_type text not null default 'screenshot_and_text'
    check (proof_type in ('screenshot', 'text', 'url', 'screenshot_and_text')),
  proof_requirement_text text not null default 'কাজ সম্পন্ন করার স্ক্রিনশট এবং প্রাসঙ্গিক লিংক বা নোট জমা দিন',
  default_reward_paisa bigint not null default 1000 check (default_reward_paisa >= 100),
  min_reward_paisa bigint not null default 500 check (min_reward_paisa >= 100),
  max_reward_paisa bigint not null default 50000 check (max_reward_paisa >= min_reward_paisa),
  min_quantity integer not null default 5 check (min_quantity >= 1),
  max_quantity integer not null default 1000 check (max_quantity >= min_quantity),
  max_deadline_hours integer not null default 168 check (max_deadline_hours >= 1),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into public.task_types (
  category_id, platform, slug, title, description, title_rules,
  proof_type, proof_requirement_text, default_reward_paisa,
  min_reward_paisa, max_reward_paisa, min_quantity, max_quantity, max_deadline_hours, is_active
)
select
  c.id,
  v.platform,
  v.slug,
  v.title,
  v.description,
  v.title_rules,
  v.proof_type,
  v.proof_requirement_text,
  v.default_reward_paisa,
  v.min_reward_paisa,
  v.max_reward_paisa,
  v.min_quantity,
  v.max_quantity,
  v.max_deadline_hours,
  true
from (
  values
    ('youtube', 'YouTube', 'yt_thumbnail_design', 'Thumbnail Design', 'আকর্ষণীয় YouTube থাম্বনেইল ডিজাইন (বৈধ ক্রিয়েটিভ কাজ)', 'চ্যানেলের ধরন ও থাম্বনেইলের বিষয় উল্লেখ করুন', 'screenshot_and_text', 'তৈরি করা থাম্বনেইলের স্ক্রিনশট ও ডিজাইন নোট জমা দিন', 2500, 1000, 50000, 1, 200, 168),
    ('youtube', 'YouTube', 'yt_script_writing', 'Script Writing', 'YouTube ভিডিওর জন্য মৌলিক স্ক্রিপ্ট রাইটিং', 'ভিডিওর টপিক ও শব্দের দৈর্ঘ্য লিখুন', 'text', 'সম্পূর্ণ স্ক্রিপ্ট অথবা গুগল ডক/টেক্সট জমা দিন', 2000, 1000, 50000, 1, 200, 168),
    ('youtube', 'YouTube', 'yt_video_editing', 'Video Editing', 'YouTube ভিডিও এডিটিং ও কালার/সাবটাইটেল সহায়তা', 'ভিডিওর দৈর্ঘ্য ও এডিটিং প্রয়োজনীয়তা লিখুন', 'url', 'এডিট করা প্রিভিউ লিংক বা ফাইল লিংক জমা দিন', 5000, 2000, 100000, 1, 100, 336),
    ('youtube', 'YouTube', 'yt_genuine_feedback', 'Genuine Content Feedback', 'ভিডিওর কন্টেন্ট মান উন্নয়নে বাস্তবসম্মত ও গঠনমূলক মতামত (নীতিমালা-সম্মত)', 'কী বিষয়ে মতামত প্রয়োজন তা স্পষ্ট লিখুন', 'text', 'আপনার বিস্তারিত গঠনমূলক রিভিউ টেক্সট আকারে লিখুন', 500, 300, 10000, 5, 500, 168),
    ('facebook', 'Facebook', 'fb_graphic_design', 'Graphic Design', 'Facebook পেজ পোস্ট, কভার বা ব্যানার ডিজাইন', 'সাইজ ও ডিজাইনের বিষয় স্পষ্ট লিখুন', 'screenshot_and_text', 'ডিজাইনের স্ক্রিনশট ও বিবরণ জমা দিন', 2000, 1000, 50000, 1, 200, 168),
    ('facebook', 'Facebook', 'fb_caption_writing', 'Caption Writing', 'Facebook পোস্ট ও ক্যাম্পেইনের জন্য সৃজনশীল বাংলা ক্যাপশন লেখা', 'পোস্টের বিষয় ও টার্গেট অডিয়েন্স লিখুন', 'text', 'তৈরি করা ক্যাপশনগুলো টেক্সট আকারে জমা দিন', 1000, 500, 20000, 2, 300, 168),
    ('facebook', 'Facebook', 'fb_content_creation', 'Content Creation', 'Facebook পেজের জন্য বৈধ পোস্ট আইডিয়া ও ইনফোগ্রাফিক কন্টেন্ট তৈরি', 'ক্যাটাগরি ও কন্টেন্ট নির্দেশনা স্পষ্ট করুন', 'screenshot_and_text', 'তৈরি করা কন্টেন্টের স্ক্রিনশট ও বিবরণ দিন', 2500, 1000, 50000, 1, 200, 168),
    ('facebook', 'Facebook', 'fb_legitimate_survey', 'Legitimate Survey', 'বৈধ বাজার গবেষণা ও পণ্যের মান যাচাইয়ের সার্ভে সম্পন্ন করা', 'সার্ভের বিষয় ও প্রশ্নের নির্দেশনা লিখুন', 'text', 'সার্ভে সম্পন্ন করার প্রমাণ বা উত্তর লিখুন', 800, 300, 15000, 5, 500, 168),
    ('tiktok', 'TikTok', 'tt_short_video_editing', 'Video Editing (Short / Reel)', 'TikTok বা শর্ট ভিডিওর জন্য ট্রানজিশন ও ক্যাপশন এডিটিং', 'ভিডিওর দৈর্ঘ্য ও ফরম্যাট উল্লেখ করুন', 'url', 'এডিট করা ভিডিওর ডেলিভারি লিংক জমা দিন', 3000, 1000, 50000, 1, 150, 168),
    ('tiktok', 'TikTok', 'tt_caption_writing', 'Caption & Script Writing', 'TikTok শর্ট ভিডিওর জন্য স্ক্রিপ্ট ও হ্যাশট্যাগ ক্যাপশন তৈরি', 'নিশ ও ভাষা স্পষ্টভাবে লিখুন', 'text', 'স্ক্রিপ্ট ও ক্যাপশন টেক্সট আকারে জমা দিন', 1000, 500, 20000, 2, 300, 168),
    ('tiktok', 'TikTok', 'tt_permitted_testing', 'Permitted App / Product Testing', 'অনুমোদিত অ্যাপ, ওয়েবসাইট বা ডিজিটাল প্রোডাক্ট টেস্টিং ও বাগ রিপোর্ট', 'কোন ফিচার টেস্ট করতে হবে তা বিস্তারিত লিখুন', 'screenshot_and_text', 'টেস্টিংয়ের স্ক্রিনশট ও বিস্তারিত রিপোর্ট জমা দিন', 1500, 500, 30000, 5, 300, 168),
    ('tiktok', 'TikTok', 'tt_genuine_feedback', 'Genuine Content Feedback', 'ক্রিয়েটর ভিডিও বা প্রেজেন্টেশন উন্নয়নে বৈধ ও প্রকৃত ফিডব্যাক প্রদান', 'কী বিষয়ে ফিডব্যাক চাইছেন স্পষ্ট করুন', 'text', 'আপনার প্রকৃত মতামত ও উন্নয়ন পরামর্শ লিখুন', 500, 300, 10000, 5, 500, 168)
) as v(cat_slug, platform, slug, title, description, title_rules, proof_type, proof_requirement_text, default_reward_paisa, min_reward_paisa, max_reward_paisa, min_quantity, max_quantity, max_deadline_hours)
join public.task_categories c on c.slug = v.cat_slug
on conflict (slug) do nothing;

-- -----------------------------------------------------------------------------
-- 3. EXTEND EXISTING public.tasks TABLE (ZERO DUPLICATE TABLE)
-- -----------------------------------------------------------------------------
alter table public.tasks add column if not exists task_source text not null default 'admin';
alter table public.tasks add column if not exists owner_id uuid references public.profiles(id) on delete set null;
alter table public.tasks add column if not exists category_id uuid references public.task_categories(id) on delete set null;
alter table public.tasks add column if not exists task_type_id uuid references public.task_types(id) on delete set null;
alter table public.tasks add column if not exists platform text not null default 'General';
alter table public.tasks add column if not exists task_type_name text not null default 'General Task';
alter table public.tasks add column if not exists work_instructions text not null default '';
alter table public.tasks add column if not exists instruction_version integer not null default 1;
alter table public.tasks add column if not exists external_url text;
alter table public.tasks add column if not exists proof_type text not null default 'screenshot_and_text';
alter table public.tasks add column if not exists proof_requirement text not null default '';
alter table public.tasks add column if not exists additional_notes text not null default '';
alter table public.tasks add column if not exists total_quantity integer not null default 1000;
alter table public.tasks add column if not exists started_count integer not null default 0;
alter table public.tasks add column if not exists submitted_count integer not null default 0;
alter table public.tasks add column if not exists approved_count integer not null default 0;
alter table public.tasks add column if not exists rejected_count integer not null default 0;
alter table public.tasks add column if not exists total_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists reserved_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists reserved_from_active_paisa bigint not null default 0;
alter table public.tasks add column if not exists spent_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists refunded_budget_paisa bigint not null default 0;
alter table public.tasks add column if not exists deadline_at timestamptz;
alter table public.tasks add column if not exists status text not null default 'active';
alter table public.tasks add column if not exists admin_note text;
alter table public.tasks add column if not exists reviewed_by uuid references public.profiles(id);
alter table public.tasks add column if not exists reviewed_at timestamptz;
alter table public.tasks add column if not exists updated_at timestamptz not null default now();

alter table public.tasks drop constraint if exists tasks_status_check;
alter table public.tasks add constraint tasks_status_check
  check (status in ('pending_approval', 'active', 'paused', 'completed', 'rejected', 'cancelled'));

alter table public.tasks drop constraint if exists tasks_proof_type_check;
alter table public.tasks add constraint tasks_proof_type_check
  check (proof_type in ('screenshot', 'text', 'url', 'screenshot_and_text'));

update public.tasks
set status = case when is_active then 'active' else 'paused' end,
    work_instructions = case when coalesce(work_instructions, '') = '' then coalesce(description, '') else work_instructions end
where task_source = 'admin' and status not in ('pending_approval', 'active', 'paused', 'completed', 'rejected', 'cancelled');

create index if not exists tasks_marketplace_idx on public.tasks (status, platform, is_active, created_at desc);
create index if not exists tasks_owner_idx on public.tasks (owner_id, created_at desc);

-- -----------------------------------------------------------------------------
-- 4. TASK PARTICIPATIONS (ATOMIC START, CONCURRENCY & INSTRUCTION VERSIONING)
-- -----------------------------------------------------------------------------
create table if not exists public.task_participations (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  instruction_version integer not null default 1,
  instructions_snapshot text not null default '',
  proof_requirement_snapshot text not null default '',
  status text not null default 'started'
    check (status in ('started', 'submitted', 'under_review', 'approved', 'rejected', 'resubmission_required')),
  started_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (task_id, user_id)
);

create index if not exists task_participations_task_status_idx on public.task_participations (task_id, status);
create index if not exists task_participations_user_idx on public.task_participations (user_id, started_at desc);

-- -----------------------------------------------------------------------------
-- 5. EXTEND EXISTING public.task_submissions TABLE
-- -----------------------------------------------------------------------------
alter table public.task_submissions add column if not exists participation_id uuid references public.task_participations(id) on delete set null;
alter table public.task_submissions add column if not exists proof_type text not null default 'text';
alter table public.task_submissions add column if not exists proof_text text;
alter table public.task_submissions add column if not exists proof_url text;
alter table public.task_submissions add column if not exists proof_screenshot_path text;
alter table public.task_submissions add column if not exists reward_amount_paisa bigint not null default 0;
alter table public.task_submissions add column if not exists pending_credited boolean not null default false;
alter table public.task_submissions add column if not exists resubmission_count integer not null default 0;
alter table public.task_submissions add column if not exists resubmitted_at timestamptz;

alter table public.task_submissions drop constraint if exists task_submissions_status_check;
alter table public.task_submissions add constraint task_submissions_status_check
  check (status in ('submitted', 'under_review', 'approved', 'rejected', 'resubmission_required', 'completed'));

create index if not exists task_submissions_status_idx on public.task_submissions (status, submitted_at desc);
create index if not exists task_submissions_task_idx on public.task_submissions (task_id, status);

-- -----------------------------------------------------------------------------
-- 6. EXTEND TRANSACTION LEDGER TYPES FOR ESCROW RESERVE, PENDING & REFUND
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
    'activation'
  ));

-- -----------------------------------------------------------------------------
-- 7. ROW LEVEL SECURITY (STRICT PRIVACY & ADMIN AUTHORIZATION)
-- -----------------------------------------------------------------------------
alter table public.task_categories enable row level security;
alter table public.task_types enable row level security;
alter table public.task_participations enable row level security;
alter table public.tasks enable row level security;
alter table public.task_submissions enable row level security;

drop policy if exists task_categories_select_all on public.task_categories;
create policy task_categories_select_all on public.task_categories
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists task_categories_admin_all on public.task_categories;
create policy task_categories_admin_all on public.task_categories
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists task_types_select_all on public.task_types;
create policy task_types_select_all on public.task_types
  for select to authenticated using (is_active = true or public.is_admin());

drop policy if exists task_types_admin_all on public.task_types;
create policy task_types_admin_all on public.task_types
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists tasks_select_active on public.tasks;
drop policy if exists tasks_select_marketplace on public.tasks;
create policy tasks_select_marketplace on public.tasks
  for select to authenticated
  using (
    (status = 'active' and is_active = true)
    or owner_id = auth.uid()
    or public.is_admin()
  );

drop policy if exists tasks_admin_all on public.tasks;
create policy tasks_admin_all on public.tasks
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists participations_select_own on public.task_participations;
create policy participations_select_own on public.task_participations
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

drop policy if exists submissions_select_own on public.task_submissions;
drop policy if exists submissions_select_own_or_admin on public.task_submissions;
create policy submissions_select_own_or_admin on public.task_submissions
  for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- Direct mutations remain locked; server RPCs control worker & owner actions
revoke insert, update, delete on table public.task_participations from anon, authenticated;
revoke insert, update, delete on table public.task_submissions from anon, authenticated;
grant select on table public.task_categories, public.task_types, public.tasks, public.task_participations, public.task_submissions to authenticated;
grant insert, update, delete on table public.task_categories, public.task_types, public.tasks to authenticated;

-- Enable realtime on marketplace tables safely
do $$ begin alter publication supabase_realtime add table public.task_categories; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_types; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.tasks; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_participations; exception when others then null; end $$;
do $$ begin alter publication supabase_realtime add table public.task_submissions; exception when others then null; end $$;

-- -----------------------------------------------------------------------------
-- 8. HELPER: ADMIN NOTIFICATION FAN-OUT
-- -----------------------------------------------------------------------------
create or replace function public.notify_all_admins(p_title text, p_body text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.notifications (user_id, title, body)
  select p.id, left(p_title, 200), left(p_body, 600)
  from public.profiles p
  where p.role = 'admin';
end;
$$;

revoke all on function public.notify_all_admins(text, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 9. TASK OWNER RPC: CREATE TASK REQUEST (PENDING ADMIN APPROVAL, ZERO DEBIT)
-- -----------------------------------------------------------------------------
create or replace function public.create_owner_task_request(
  p_task_type_id uuid,
  p_title text,
  p_description text,
  p_work_instructions text,
  p_external_url text default null,
  p_total_quantity integer default 10,
  p_reward_per_task_paisa bigint default 1000,
  p_proof_requirement text default null,
  p_deadline_at timestamptz default null,
  p_additional_notes text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_tt public.task_types%rowtype;
  v_cat public.task_categories%rowtype;
  v_budget bigint;
  v_task_id uuid;
  v_clean_url text;
  v_clean_inst text;
  v_clean_title text;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'profile_not_found'; end if;
  if v_prof.is_banned then raise exception 'account_banned'; end if;

  select * into v_tt from public.task_types where id = p_task_type_id;
  if not found or not v_tt.is_active then
    raise exception 'task_type_disabled_or_not_found';
  end if;

  if v_tt.category_id is not null then
    select * into v_cat from public.task_categories where id = v_tt.category_id;
    if found and not v_cat.is_active then
      raise exception 'task_category_disabled';
    end if;
  end if;

  v_clean_title := trim(coalesce(p_title, ''));
  v_clean_inst := trim(coalesce(p_work_instructions, ''));
  if length(v_clean_title) < 5 then
    raise exception 'invalid_task_title';
  end if;
  if length(v_clean_inst) < 12 then
    raise exception 'unclear_work_instructions';
  end if;

  -- Enforce Policy Compliance (§12): reject banned manipulation terms even if submitted directly
  if (v_clean_title || ' ' || coalesce(p_description, '') || ' ' || v_clean_inst) ~* '(fake\s*follower|buy\s*follower|fake\s*like|fake\s*subscriber|bot\s*activity|fake\s*review|artificial\s*view|ফেক\s*ফলোয়ার|ভুয়া\s*সাবস্ক্রাইবার|ভুয়া\s*লাইক)' then
    raise exception 'policy_violation_prohibited_task';
  end if;

  if p_total_quantity is null or p_total_quantity < v_tt.min_quantity or p_total_quantity > v_tt.max_quantity then
    raise exception 'quantity_out_of_allowed_range';
  end if;

  if p_reward_per_task_paisa is null or p_reward_per_task_paisa < v_tt.min_reward_paisa or p_reward_per_task_paisa > v_tt.max_reward_paisa then
    raise exception 'reward_out_of_allowed_range';
  end if;

  v_clean_url := nullif(trim(coalesce(p_external_url, '')), '');
  if v_clean_url is not null and v_clean_url !~* '^https?://' then
    raise exception 'invalid_external_url';
  end if;

  if p_deadline_at is not null and p_deadline_at <= now() then
    raise exception 'deadline_must_be_in_future';
  end if;

  -- Pure Method A/B budget calculation with zero service fee (§5.2)
  v_budget := p_total_quantity::bigint * p_reward_per_task_paisa;

  insert into public.tasks (
    task_source, owner_id, category_id, task_type_id, platform, category, task_type_name,
    title, description, work_instructions, instruction_version, external_url,
    proof_type, proof_requirement, additional_notes,
    reward_amount, cooldown_hours, total_quantity, total_budget_paisa,
    deadline_at, is_active, status
  ) values (
    'marketplace', v_uid, v_tt.category_id, v_tt.id, v_tt.platform, v_tt.platform, v_tt.title,
    left(v_clean_title, 140),
    left(trim(coalesce(p_description, '')), 1000),
    left(v_clean_inst, 2000),
    1,
    left(v_clean_url, 500),
    v_tt.proof_type,
    left(coalesce(nullif(trim(coalesce(p_proof_requirement, '')), ''), v_tt.proof_requirement_text), 500),
    left(trim(coalesce(p_additional_notes, '')), 500),
    p_reward_per_task_paisa,
    24,
    p_total_quantity,
    v_budget,
    coalesce(p_deadline_at, now() + make_interval(hours => least(v_tt.max_deadline_hours, 72))),
    false,
    'pending_approval'
  ) returning id into v_task_id;

  -- Owner notification (No wallet deduction happens before Admin approval)
  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'কাজের অনুরোধ জমা হয়েছে (Pending Admin Approval)',
    format('“%s” (মোট বাজেট ৳%s) অ্যাডমিন অনুমোদনের জন্য পাঠানো হয়েছে। অনুমোদন না হওয়া পর্যন্ত ওয়ালেট থেকে কোনো টাকা কাটা হবে না।',
      left(v_clean_title, 80), to_char(v_budget / 100.0, 'FM999999990'))
  );

  perform public.notify_all_admins(
    'নতুন Task Request অপেক্ষমাণ',
    format('%s একটি নতুন %s (%s) কাজ পোস্টের অনুরোধ করেছেন (বাজেট: ৳%s)।',
      coalesce(nullif(v_prof.full_name, ''), 'ইউজার'), v_tt.platform, v_tt.title, to_char(v_budget / 100.0, 'FM999999990'))
  );

  return jsonb_build_object(
    'task_id', v_task_id,
    'status', 'pending_approval',
    'total_budget_paisa', v_budget
  );
end;
$$;

revoke all on function public.create_owner_task_request(uuid, text, text, text, text, integer, bigint, text, timestamptz, text) from public, anon;
grant execute on function public.create_owner_task_request(uuid, text, text, text, text, integer, bigint, text, timestamptz, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 10. WORKER RPC: ATOMIC TASK START (PREVENTS CONCURRENCY OVERFLOW & DUPLICATES)
-- -----------------------------------------------------------------------------
create or replace function public.start_marketplace_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_task public.tasks%rowtype;
  v_part public.task_participations%rowtype;
  v_occupied integer;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'profile_not_found'; end if;
  if v_prof.is_banned then raise exception 'account_banned'; end if;

  -- Lock task row FOR UPDATE so concurrent start calls serialize safely
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if v_task.task_source = 'marketplace' and v_task.owner_id = v_uid then
    raise exception 'cannot_work_own_task';
  end if;

  if v_task.status <> 'active' or not v_task.is_active then
    raise exception 'task_not_active';
  end if;

  if v_task.deadline_at is not null and v_task.deadline_at <= now() then
    raise exception 'task_deadline_expired';
  end if;

  if length(trim(coalesce(v_task.work_instructions, v_task.description, ''))) < 5 then
    raise exception 'unclear_work_instructions';
  end if;

  -- Existing participation for this worker? Return it idempotently
  select * into v_part from public.task_participations where task_id = p_task_id and user_id = v_uid;
  if found then
    return jsonb_build_object(
      'participation_id', v_part.id,
      'status', v_part.status,
      'instruction_version', v_part.instruction_version,
      'instructions_snapshot', v_part.instructions_snapshot,
      'already_started', true
    );
  end if;

  -- Count all active / occupied slots (started + submitted + under_review + resubmission_required + approved)
  select count(*)::integer into v_occupied
  from public.task_participations
  where task_id = p_task_id
    and status in ('started', 'submitted', 'under_review', 'resubmission_required', 'approved');

  if v_occupied >= v_task.total_quantity then
    raise exception 'task_quantity_full';
  end if;

  insert into public.task_participations (
    task_id, user_id, instruction_version, instructions_snapshot, proof_requirement_snapshot, status
  ) values (
    p_task_id,
    v_uid,
    v_task.instruction_version,
    coalesce(nullif(v_task.work_instructions, ''), v_task.description),
    coalesce(v_task.proof_requirement, ''),
    'started'
  ) returning * into v_part;

  update public.tasks
  set started_count = v_occupied + 1,
      updated_at = now()
  where id = p_task_id;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    'কাজ শুরু হয়েছে',
    format('আপনি “%s” কাজটি শুরু করেছেন। নির্দেশনা অনুযায়ী কাজ সম্পন্ন করে প্রমাণ জমা দিন।', left(v_task.title, 80))
  );

  return jsonb_build_object(
    'participation_id', v_part.id,
    'status', v_part.status,
    'instruction_version', v_part.instruction_version,
    'instructions_snapshot', v_part.instructions_snapshot,
    'already_started', false
  );
end;
$$;

revoke all on function public.start_marketplace_task(uuid) from public, anon;
grant execute on function public.start_marketplace_task(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 11. WORKER RPC: SUBMIT PROOF (VALIDATES PROOF, CREDITS PENDING BALANCE ONCE)
-- -----------------------------------------------------------------------------
create or replace function public.submit_marketplace_proof(
  p_task_id uuid,
  p_proof_text text default null,
  p_proof_url text default null,
  p_screenshot_path text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_prof public.profiles%rowtype;
  v_task public.tasks%rowtype;
  v_part public.task_participations%rowtype;
  v_sub public.task_submissions%rowtype;
  v_wallet public.wallets%rowtype;
  v_text text := nullif(trim(coalesce(p_proof_text, '')), '');
  v_url text := nullif(trim(coalesce(p_proof_url, '')), '');
  v_shot text := nullif(trim(coalesce(p_screenshot_path, '')), '');
  v_idem text;
  v_reward bigint;
  v_is_resubmit boolean := false;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select * into v_prof from public.profiles where id = v_uid;
  if not found then raise exception 'profile_not_found'; end if;
  if v_prof.is_banned then raise exception 'account_banned'; end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;
  if v_task.task_source = 'marketplace' and v_task.owner_id = v_uid then
    raise exception 'cannot_work_own_task';
  end if;

  -- Check existing participation (or start automatically if slots available and task active)
  select * into v_part from public.task_participations where task_id = p_task_id and user_id = v_uid for update;
  if not found then
    if v_task.status <> 'active' or not v_task.is_active then
      raise exception 'task_not_active';
    end if;
    if v_task.deadline_at is not null and v_task.deadline_at <= now() then
      raise exception 'task_deadline_expired';
    end if;
    if (select count(*) from public.task_participations where task_id = p_task_id and status in ('started','submitted','under_review','resubmission_required','approved')) >= v_task.total_quantity then
      raise exception 'task_quantity_full';
    end if;
    insert into public.task_participations (
      task_id, user_id, instruction_version, instructions_snapshot, proof_requirement_snapshot, status
    ) values (
      p_task_id, v_uid, v_task.instruction_version,
      coalesce(nullif(v_task.work_instructions, ''), v_task.description),
      coalesce(v_task.proof_requirement, ''), 'started'
    ) returning * into v_part;
  end if;

  -- Check proof requirement validation
  if v_task.proof_type = 'screenshot' and v_shot is null then
    raise exception 'screenshot_proof_required';
  elsif v_task.proof_type = 'text' and v_text is null then
    raise exception 'text_proof_required';
  elsif v_task.proof_type = 'url' and (v_url is null or v_url !~* '^https?://') then
    raise exception 'valid_url_proof_required';
  elsif v_task.proof_type = 'screenshot_and_text' and (v_shot is null or v_text is null) then
    raise exception 'screenshot_and_text_proof_required';
  end if;

  if v_shot is not null and split_part(v_shot, '/', 1) <> v_uid::text then
    raise exception 'invalid_screenshot_path';
  end if;

  v_reward := coalesce(v_task.reward_amount, 0);

  -- Check existing submission for this marketplace task
  select * into v_sub from public.task_submissions
  where task_id = p_task_id and user_id = v_uid
  order by submitted_at desc
  limit 1
  for update;

  if found then
    if v_sub.status in ('submitted', 'under_review', 'approved', 'completed') then
      raise exception 'duplicate_task_submission_not_allowed';
    elsif v_sub.status = 'rejected' then
      raise exception 'rejected_submission_cannot_resubmit_unless_allowed';
    elsif v_sub.status = 'resubmission_required' then
      v_is_resubmit := true;
      update public.task_submissions
      set proof_type = v_task.proof_type,
          proof_text = coalesce(v_text, proof_text),
          proof_url = coalesce(v_url, proof_url),
          proof_screenshot_path = coalesce(v_shot, proof_screenshot_path),
          status = 'submitted',
          resubmission_count = resubmission_count + 1,
          resubmitted_at = now(),
          submitted_at = now()
      where id = v_sub.id
      returning * into v_sub;
    end if;
  else
    -- New submission can only happen if task is still active or participation already existed while active/paused
    if v_task.status not in ('active') then
      raise exception 'task_not_active';
    end if;
    insert into public.task_submissions (
      user_id, task_id, participation_id, status, proof_type,
      proof_text, proof_url, proof_screenshot_path, reward_amount_paisa, pending_credited
    ) values (
      v_uid, p_task_id, v_part.id, 'submitted', v_task.proof_type,
      v_text, v_url, v_shot, v_reward, false
    ) returning * into v_sub;

    update public.tasks
    set submitted_count = submitted_count + 1,
        updated_at = now()
    where id = p_task_id;
  end if;

  update public.task_participations
  set status = 'submitted', updated_at = now()
  where id = v_part.id;

  -- Lock wallet & credit pending_balance ONCE (only when pending_credited = false)
  if not v_sub.pending_credited and v_reward > 0 then
    v_idem := 'task-pending:' || v_sub.id::text;
    select * into v_wallet from public.wallets where user_id = v_uid for update;
    if not found then
      insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings, active_balance, refer_balance)
      values (v_uid, 0, 0, 0, 0, 0)
      returning * into v_wallet;
    end if;

    if not exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      update public.wallets
      set pending_balance = pending_balance + v_reward,
          updated_at = now()
      where user_id = v_uid;

      insert into public.transaction_ledger (
        user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
      ) values (
        v_uid, v_reward, 'pending', 'task_pending',
        format('পেন্ডিং টাস্ক রিওয়ার্ড: %s', left(v_task.title, 70)),
        v_sub.id, v_idem
      );
    end if;

    update public.task_submissions set pending_credited = true where id = v_sub.id;
  end if;

  insert into public.notifications (user_id, title, body)
  values (
    v_uid,
    case when v_is_resubmit then 'সংশোধিত প্রমাণ জমা হয়েছে' else 'কাজের প্রমাণ জমা হয়েছে' end,
    format('“%s” কাজের প্রমাণ জমা হয়েছে (৳%s Pending)। অ্যাডমিন যাচাই করে অনুমোদন দিলে আপনার Available ব্যালেন্সে যোগ হবে।',
      left(v_task.title, 80), to_char(v_reward / 100.0, 'FM999999990.##'))
  );

  perform public.notify_all_admins(
    'নতুন টাস্ক প্রমাণ জমা হয়েছে',
    format('%s “%s” কাজের প্রমাণ জমা দিয়েছেন। রিভিউ করে অনুমোদন দিন।',
      coalesce(nullif(v_prof.full_name, ''), 'ইউজার'), left(v_task.title, 80))
  );

  return jsonb_build_object(
    'submission_id', v_sub.id,
    'status', v_sub.status,
    'reward_paisa', v_reward,
    'resubmitted', v_is_resubmit
  );
end;
$$;

revoke all on function public.submit_marketplace_proof(uuid, text, text, text) from public, anon;
grant execute on function public.submit_marketplace_proof(uuid, text, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 12. ADMIN RPC: WORKER SUBMISSION REVIEW (APPROVE / REJECT / RESUBMISSION)
-- -----------------------------------------------------------------------------
create or replace function public.admin_review_marketplace_submission(
  p_submission_id uuid,
  p_action text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_sub public.task_submissions%rowtype;
  v_task public.tasks%rowtype;
  v_wallet public.wallets%rowtype;
  v_uid uuid;
  v_reward bigint;
  v_idem text;
  v_rev_idem text;
  v_note text := left(trim(coalesce(p_note, '')), 500);
  v_new_approved integer;
  v_pending_remaining integer;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('approve', 'reject', 'resubmission_required') then
    raise exception 'invalid_action';
  end if;

  if p_action in ('reject', 'resubmission_required') and length(v_note) < 3 then
    raise exception 'reason_note_required';
  end if;

  select * into v_sub from public.task_submissions where id = p_submission_id for update;
  if not found then raise exception 'task_submission_not_found'; end if;
  if v_sub.status not in ('submitted', 'under_review', 'resubmission_required') then
    raise exception 'task_submission_already_reviewed';
  end if;

  select * into v_task from public.tasks where id = v_sub.task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  v_uid := v_sub.user_id;
  v_reward := coalesce(nullif(v_sub.reward_amount_paisa, 0), v_task.reward_amount, 0);

  if p_action = 'approve' then
    if exists (select 1 from public.profiles where id = v_uid and is_banned = true) then
      raise exception 'account_banned';
    end if;

    v_idem := 'task-reward:' || v_sub.id::text;
    if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'task_reward_already_credited';
    end if;

    select * into v_wallet from public.wallets where user_id = v_uid for update;
    if not found then raise exception 'wallet_not_found'; end if;

    update public.task_submissions
    set status = 'approved',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        review_note = coalesce(nullif(v_note, ''), 'Approved by Admin')
    where id = v_sub.id;

    if v_sub.participation_id is not null then
      update public.task_participations set status = 'approved', updated_at = now() where id = v_sub.participation_id;
    else
      update public.task_participations set status = 'approved', updated_at = now() where task_id = v_task.id and user_id = v_uid;
    end if;

    update public.wallets
    set pending_balance = case when v_sub.pending_credited then greatest(0, pending_balance - v_reward) else pending_balance end,
        available_balance = available_balance + v_reward,
        refer_balance = coalesce(refer_balance, 0) + v_reward,
        lifetime_earnings = lifetime_earnings + v_reward,
        updated_at = now()
    where user_id = v_uid;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_uid, v_reward, 'available', 'task_reward',
      format('টাস্ক রিওয়ার্ড অনুমোদিত: %s', left(v_task.title, 70)),
      v_sub.id, v_idem
    );

    -- Update task approved progress and auto-complete if all slots fulfilled
    v_new_approved := coalesce(v_task.approved_count, 0) + 1;
    select count(*)::integer into v_pending_remaining
    from public.task_submissions
    where task_id = v_task.id and status in ('submitted', 'under_review', 'resubmission_required') and id <> v_sub.id;

    update public.tasks
    set approved_count = v_new_approved,
        spent_budget_paisa = spent_budget_paisa + v_reward,
        status = case
          when v_task.task_source = 'marketplace' and v_new_approved >= v_task.total_quantity and v_pending_remaining = 0 then 'completed'
          else status
        end,
        is_active = case
          when v_task.task_source = 'marketplace' and v_new_approved >= v_task.total_quantity and v_pending_remaining = 0 then false
          else is_active
        end,
        updated_at = now()
    where id = v_task.id;

    insert into public.notifications (user_id, title, body)
    values (
      v_uid,
      'টাস্ক অনুমোদিত ও টাকা যুক্ত হয়েছে!',
      format('“%s” কাজের ৳%s আপনার ওয়ালেটে যুক্ত হয়েছে।',
        left(v_task.title, 80), to_char(v_reward / 100.0, 'FM999999990.##'))
    );

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (
        v_task.owner_id,
        case when v_new_approved >= v_task.total_quantity and v_pending_remaining = 0 then 'আপনার কাজ সম্পূর্ণ হয়েছে!' else 'কাজের অগ্রগতি আপডেট' end,
        format('“%s” কাজে %s/%s টি সম্পন্ন হয়েছে।', left(v_task.title, 70), v_new_approved, v_task.total_quantity)
      );
    end if;

  elsif p_action = 'reject' then
    update public.task_submissions
    set status = 'rejected',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        review_note = v_note
    where id = v_sub.id;

    if v_sub.participation_id is not null then
      update public.task_participations set status = 'rejected', updated_at = now() where id = v_sub.participation_id;
    else
      update public.task_participations set status = 'rejected', updated_at = now() where task_id = v_task.id and user_id = v_uid;
    end if;

    if v_sub.pending_credited and v_reward > 0 then
      v_rev_idem := 'task-pending-rev:' || v_sub.id::text;
      if not exists (select 1 from public.transaction_ledger where idempotency_key = v_rev_idem) then
        update public.wallets
        set pending_balance = greatest(0, pending_balance - v_reward),
            updated_at = now()
        where user_id = v_uid;

        insert into public.transaction_ledger (
          user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
        ) values (
          v_uid, -v_reward, 'pending', 'task_pending_reversal',
          format('টাস্ক বাতিল (পেন্ডিং রিভার্সাল): %s', left(v_task.title, 65)),
          v_sub.id, v_rev_idem
        );
      end if;
    end if;

    update public.tasks
    set rejected_count = rejected_count + 1,
        updated_at = now()
    where id = v_task.id;

    insert into public.notifications (user_id, title, body)
    values (
      v_uid,
      'টাস্ক সাবমিশন বাতিল হয়েছে',
      format('“%s” বাতিল হয়েছে। কারণ: %s', left(v_task.title, 70), v_note)
    );

  elsif p_action = 'resubmission_required' then
    update public.task_submissions
    set status = 'resubmission_required',
        reviewed_at = now(),
        reviewer_id = auth.uid(),
        review_note = v_note
    where id = v_sub.id;

    if v_sub.participation_id is not null then
      update public.task_participations set status = 'resubmission_required', updated_at = now() where id = v_sub.participation_id;
    else
      update public.task_participations set status = 'resubmission_required', updated_at = now() where task_id = v_task.id and user_id = v_uid;
    end if;

    insert into public.notifications (user_id, title, body)
    values (
      v_uid,
      'পুনরায় প্রমাণ জমা দেওয়া প্রয়োজন',
      format('“%s” কাজের প্রমাণ পুনরায় জমা দিন। অ্যাডমিন নোট: %s', left(v_task.title, 70), v_note)
    );
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    'marketplace_submission_' || p_action,
    'task_submission',
    v_sub.id,
    jsonb_build_object(
      'user_id', v_uid,
      'task_id', v_sub.task_id,
      'reward_amount', case when p_action = 'approve' then v_reward else 0 end,
      'note', v_note
    )
  );

  return jsonb_build_object('submission_id', v_sub.id, 'action', p_action);
end;
$$;

revoke all on function public.admin_review_marketplace_submission(uuid, text, text) from public, anon;
grant execute on function public.admin_review_marketplace_submission(uuid, text, text) to authenticated;

-- Keep legacy 3-param signature synced cleanly with marketplace review logic
create or replace function public.admin_review_task_submission(
  p_submission_id uuid,
  p_approve boolean,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  perform public.admin_review_marketplace_submission(
    p_submission_id,
    case when p_approve then 'approve' else 'reject' end,
    coalesce(nullif(trim(coalesce(p_note, '')), ''), case when p_approve then 'Approved by Admin' else 'Rejected by Admin' end)
  );
end;
$$;

revoke all on function public.admin_review_task_submission(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_task_submission(uuid, boolean, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 13. SHARED INTERNAL BUDGET RECONCILIATION & CANCEL HELPER
-- -----------------------------------------------------------------------------
create or replace function public.internal_cancel_task_and_refund(
  p_task_id uuid,
  p_actor_id uuid,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_wallet public.wallets%rowtype;
  v_pending_subs integer;
  v_approved_cost bigint;
  v_refund bigint;
  v_refund_active bigint;
  v_refund_refer bigint;
  v_idem text;
begin
  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if v_task.status in ('cancelled', 'completed', 'rejected') then
    raise exception 'task_already_finalized';
  end if;

  -- If pending_approval, nothing was reserved yet -> mark cancelled with 0 refund
  if v_task.status = 'pending_approval' then
    update public.tasks
    set status = 'cancelled',
        is_active = false,
        admin_note = coalesce(nullif(trim(coalesce(p_note, '')), ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'কাজের অনুরোধ বাতিল হয়েছে', format('“%s” অনুরোধটি অনুমোদনের আগেই বাতিল করা হয়েছে।', left(v_task.title, 80)));
    end if;

    return jsonb_build_object('task_id', v_task.id, 'status', 'cancelled', 'refunded_paisa', 0);
  end if;

  -- Must settle any pending submissions BEFORE refunding unused budget (§7)
  select count(*)::integer into v_pending_subs
  from public.task_submissions
  where task_id = v_task.id and status in ('submitted', 'under_review', 'resubmission_required');

  if v_pending_subs > 0 then
    raise exception 'pending_submissions_must_be_resolved_first:%', v_pending_subs;
  end if;

  v_approved_cost := coalesce(v_task.approved_count, 0)::bigint * coalesce(v_task.reward_amount, 0)::bigint;
  v_refund := greatest(0, coalesce(v_task.reserved_budget_paisa, 0) - v_approved_cost - coalesce(v_task.refunded_budget_paisa, 0));
  v_idem := 'task-refund:' || v_task.id::text;

  if v_refund > 0 and v_task.owner_id is not null then
    if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'task_already_refunded';
    end if;

    select * into v_wallet from public.wallets where user_id = v_task.owner_id for update;
    if not found then raise exception 'owner_wallet_not_found'; end if;

    v_refund_active := least(v_refund, greatest(0, coalesce(v_task.reserved_from_active_paisa, 0)));
    v_refund_refer := v_refund - v_refund_active;

    update public.wallets
    set available_balance = available_balance + v_refund,
        active_balance = coalesce(active_balance, 0) + v_refund_active,
        refer_balance = coalesce(refer_balance, 0) + v_refund_refer,
        updated_at = now()
    where user_id = v_task.owner_id;

    insert into public.transaction_ledger (
      user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
    ) values (
      v_task.owner_id, v_refund, 'available', 'task_budget_refund',
      format('কাজ বাতিলের অব্যবহৃত বাজেট রিফান্ড: %s', left(v_task.title, 70)),
      v_task.id, v_idem
    );
  end if;

  update public.tasks
  set status = 'cancelled',
      is_active = false,
      spent_budget_paisa = v_approved_cost,
      refunded_budget_paisa = coalesce(refunded_budget_paisa, 0) + v_refund,
      admin_note = coalesce(nullif(trim(coalesce(p_note, '')), ''), admin_note),
      updated_at = now()
  where id = v_task.id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    p_actor_id, 'task_cancelled_with_refund', 'task', v_task.id,
    jsonb_build_object('approved_cost_paisa', v_approved_cost, 'refunded_paisa', v_refund, 'note', coalesce(p_note, ''))
  );

  if v_task.owner_id is not null then
    insert into public.notifications (user_id, title, body)
    values (
      v_task.owner_id,
      'কাজ বাতিল ও অব্যবহৃত বাজেট ফেরত',
      format('“%s” বাতিল হয়েছে। অনুমোদিত কাজের খরচ ৳%s ও রিফান্ড ৳%s আপনার ওয়ালেটে যুক্ত হয়েছে।',
        left(v_task.title, 70),
        to_char(v_approved_cost / 100.0, 'FM999999990.##'),
        to_char(v_refund / 100.0, 'FM999999990.##'))
    );
  end if;

  return jsonb_build_object(
    'task_id', v_task.id,
    'status', 'cancelled',
    'approved_work_cost_paisa', v_approved_cost,
    'refunded_paisa', v_refund
  );
end;
$$;

revoke all on function public.internal_cancel_task_and_refund(uuid, uuid, text) from public, anon, authenticated;

-- -----------------------------------------------------------------------------
-- 14. TASK OWNER CANCEL RPC
-- -----------------------------------------------------------------------------
create or replace function public.cancel_owner_task(p_task_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_task public.tasks%rowtype;
begin
  if v_uid is null then raise exception 'auth_required'; end if;
  select * into v_task from public.tasks where id = p_task_id;
  if not found then raise exception 'task_not_found'; end if;
  if v_task.owner_id is distinct from v_uid then
    raise exception 'not_task_owner';
  end if;
  return public.internal_cancel_task_and_refund(p_task_id, v_uid, 'Cancelled by Task Owner');
end;
$$;

revoke all on function public.cancel_owner_task(uuid) from public, anon;
grant execute on function public.cancel_owner_task(uuid) to authenticated;

-- -----------------------------------------------------------------------------
-- 15. ADMIN RPC: TASK OWNER REQUEST REVIEW & LIVE CONTROL (APPROVE/REJECT/PAUSE/RESUME/CANCEL)
-- -----------------------------------------------------------------------------
create or replace function public.admin_review_owner_task(
  p_task_id uuid,
  p_action text,
  p_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_wallet public.wallets%rowtype;
  v_budget bigint;
  v_avail bigint;
  v_active_cur bigint;
  v_refer_cur bigint;
  v_deduct_active bigint;
  v_deduct_refer bigint;
  v_idem text;
  v_note text := left(trim(coalesce(p_note, '')), 500);
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_action is null or p_action not in ('approve', 'reject', 'pause', 'resume', 'cancel', 'note') then
    raise exception 'invalid_action';
  end if;

  if p_action = 'reject' and length(v_note) < 3 then
    raise exception 'reject_reason_required';
  end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  if p_action = 'approve' then
    if v_task.status <> 'pending_approval' then
      raise exception 'task_not_pending_approval';
    end if;

    v_budget := coalesce(v_task.total_budget_paisa, v_task.total_quantity::bigint * v_task.reward_amount);
    v_idem := 'task-reserve:' || v_task.id::text;

    if v_task.reserved_budget_paisa > 0 or exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'task_budget_already_reserved';
    end if;

    if v_task.owner_id is not null and v_budget > 0 then
      select * into v_wallet from public.wallets where user_id = v_task.owner_id for update;
      if not found then raise exception 'owner_wallet_not_found'; end if;

      v_avail := coalesce(v_wallet.available_balance, 0);
      if v_avail < v_budget then
        raise exception 'insufficient_owner_wallet_balance';
      end if;

      v_active_cur := coalesce(v_wallet.active_balance, 0);
      v_refer_cur := greatest(coalesce(v_wallet.refer_balance, 0), greatest(0, v_avail - v_active_cur));
      v_deduct_active := least(v_active_cur, v_budget);
      v_deduct_refer := v_budget - v_deduct_active;

      update public.wallets
      set available_balance = available_balance - v_budget,
          active_balance = greatest(0, v_active_cur - v_deduct_active),
          refer_balance = greatest(0, v_refer_cur - v_deduct_refer),
          updated_at = now()
      where user_id = v_task.owner_id;

      insert into public.transaction_ledger (
        user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key
      ) values (
        v_task.owner_id, -v_budget, 'available', 'task_budget_reserve',
        format('টাস্ক ক্যাম্পেইন বাজেট রিজার্ভ: %s', left(v_task.title, 70)),
        v_task.id, v_idem
      );
    else
      v_deduct_active := 0;
    end if;

    update public.tasks
    set status = 'active',
        is_active = true,
        total_budget_paisa = v_budget,
        reserved_budget_paisa = v_budget,
        reserved_from_active_paisa = v_deduct_active,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        admin_note = coalesce(nullif(v_note, ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (
        v_task.owner_id,
        'আপনার কাজ অনুমোদিত ও প্রকাশিত হয়েছে!',
        format('“%s” অনুমোদিত হয়ে মার্কেটপ্লেসে লাইভ হয়েছে (৳%s রিজার্ভ করা হয়েছে)।',
          left(v_task.title, 70), to_char(v_budget / 100.0, 'FM999999990.##'))
      );
    end if;

  elsif p_action = 'reject' then
    if v_task.status <> 'pending_approval' then
      raise exception 'only_pending_task_can_be_rejected';
    end if;
    update public.tasks
    set status = 'rejected',
        is_active = false,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        admin_note = v_note,
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (
        v_task.owner_id,
        'কাজের অনুরোধ প্রত্যাখ্যান হয়েছে',
        format('“%s” প্রকাশিত হয়নি। কারণ: %s (ওয়ালেট থেকে টাকা কাটা হয়নি)।', left(v_task.title, 70), v_note)
      );
    end if;

  elsif p_action = 'pause' then
    if v_task.status <> 'active' then raise exception 'task_not_active'; end if;
    update public.tasks
    set status = 'paused',
        is_active = false,
        admin_note = coalesce(nullif(v_note, ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'কাজ সাময়িকভাবে বিরতি (Paused)', format('“%s” অ্যাডমিন কর্তৃক সাময়িকভাবে বিরতি দেওয়া হয়েছে।', left(v_task.title, 80)));
    end if;

  elsif p_action = 'resume' then
    if v_task.status <> 'paused' then raise exception 'task_not_paused'; end if;
    update public.tasks
    set status = 'active',
        is_active = true,
        admin_note = coalesce(nullif(v_note, ''), admin_note),
        updated_at = now()
    where id = v_task.id;

    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'কাজ পুনরায় চালু হয়েছে (Resumed)', format('“%s” আবার মার্কেটপ্লেসে চালু হয়েছে।', left(v_task.title, 80)));
    end if;

  elsif p_action = 'cancel' then
    return public.internal_cancel_task_and_refund(p_task_id, auth.uid(), coalesce(nullif(v_note, ''), 'Cancelled by Admin'));

  elsif p_action = 'note' then
    if length(v_note) < 1 then raise exception 'note_required'; end if;
    update public.tasks set admin_note = v_note, updated_at = now() where id = v_task.id;
    if v_task.owner_id is not null then
      insert into public.notifications (user_id, title, body)
      values (v_task.owner_id, 'অ্যাডমিন বার্তা', format('কাজ “%s”: %s', left(v_task.title, 60), v_note));
    end if;
  end if;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'owner_task_' || p_action, 'task', v_task.id,
    jsonb_build_object('owner_id', v_task.owner_id, 'note', v_note)
  );

  return jsonb_build_object('task_id', v_task.id, 'action', p_action);
end;
$$;

revoke all on function public.admin_review_owner_task(uuid, text, text) from public, anon;
grant execute on function public.admin_review_owner_task(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 16. ADMIN RPC: UPDATE TASK INSTRUCTIONS WITH VERSIONING (PRESERVES ACTIVE SNAPSHOT)
-- -----------------------------------------------------------------------------
create or replace function public.admin_update_task_instructions(
  p_task_id uuid,
  p_work_instructions text,
  p_proof_requirement text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_task public.tasks%rowtype;
  v_new_ver integer;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if length(trim(coalesce(p_work_instructions, ''))) < 10 then
    raise exception 'unclear_work_instructions';
  end if;

  select * into v_task from public.tasks where id = p_task_id for update;
  if not found then raise exception 'task_not_found'; end if;

  v_new_ver := coalesce(v_task.instruction_version, 1) + 1;
  update public.tasks
  set work_instructions = left(trim(p_work_instructions), 2000),
      proof_requirement = coalesce(nullif(trim(coalesce(p_proof_requirement, '')), ''), proof_requirement),
      instruction_version = v_new_ver,
      updated_at = now()
  where id = p_task_id;

  insert into public.audit_logs (actor_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'task_instructions_versioned', 'task', p_task_id, jsonb_build_object('new_version', v_new_ver));

  return jsonb_build_object('task_id', p_task_id, 'instruction_version', v_new_ver);
end;
$$;

revoke all on function public.admin_update_task_instructions(uuid, text, text) from public, anon;
grant execute on function public.admin_update_task_instructions(uuid, text, text) to authenticated;

-- -----------------------------------------------------------------------------
-- 17. TASK OWNER PRIVATE DASHBOARD AGGREGATE RPC (STRICT PRIVACY ISOLATION)
-- -----------------------------------------------------------------------------
create or replace function public.get_owner_task_dashboard()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_tasks jsonb;
  v_summary jsonb;
begin
  if v_uid is null then raise exception 'auth_required'; end if;

  select coalesce(jsonb_agg(row_to_json(t_row) order by t_row.created_at desc), '[]'::jsonb)
  into v_tasks
  from (
    select
      t.id,
      t.title,
      t.description,
      t.platform,
      t.task_type_name,
      t.work_instructions,
      t.instruction_version,
      t.external_url,
      t.proof_type,
      t.proof_requirement,
      t.additional_notes,
      t.reward_amount,
      t.total_quantity,
      t.approved_count,
      t.rejected_count,
      t.submitted_count,
      t.total_budget_paisa,
      t.reserved_budget_paisa,
      t.spent_budget_paisa,
      t.refunded_budget_paisa,
      t.deadline_at,
      t.status,
      t.admin_note,
      t.created_at,
      t.updated_at,
      coalesce((select count(*)::integer from public.task_submissions s where s.task_id = t.id and s.status in ('submitted', 'under_review', 'resubmission_required')), 0) as pending_review_count,
      greatest(0, t.total_quantity - coalesce(t.approved_count, 0) - coalesce((select count(*)::integer from public.task_submissions s where s.task_id = t.id and s.status in ('submitted', 'under_review', 'resubmission_required')), 0)) as remaining_quantity
    from public.tasks t
    where t.owner_id = v_uid
    order by t.created_at desc
  ) t_row;

  select jsonb_build_object(
    'total_created', count(*)::integer,
    'pending_approval', count(*) filter (where status = 'pending_approval')::integer,
    'approved_tasks', count(*) filter (where status in ('active', 'paused', 'completed'))::integer,
    'active_tasks', count(*) filter (where status = 'active')::integer,
    'paused_tasks', count(*) filter (where status = 'paused')::integer,
    'completed_tasks', count(*) filter (where status = 'completed')::integer,
    'rejected_tasks', count(*) filter (where status = 'rejected')::integer,
    'cancelled_tasks', count(*) filter (where status = 'cancelled')::integer,
    'total_budget_paisa', coalesce(sum(total_budget_paisa), 0)::bigint,
    'reserved_budget_paisa', coalesce(sum(reserved_budget_paisa), 0)::bigint,
    'approved_work_cost_paisa', coalesce(sum(approved_count::bigint * reward_amount), 0)::bigint,
    'refunded_amount_paisa', coalesce(sum(refunded_budget_paisa), 0)::bigint
  ) into v_summary
  from public.tasks
  where owner_id = v_uid;

  return jsonb_build_object('summary', v_summary, 'tasks', v_tasks);
end;
$$;

revoke all on function public.get_owner_task_dashboard() from public, anon;
grant execute on function public.get_owner_task_dashboard() to authenticated;

-- -----------------------------------------------------------------------------
-- 18. ADMIN REAL USAGE MONITORING RPC (FREE PLAN LIMITS: 500MB DB / 1GB STORAGE)
-- -----------------------------------------------------------------------------
create or replace function public.admin_get_usage_metrics()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_db_bytes bigint := 0;
  v_storage_bytes bigint := 0;
  v_storage_files bigint := 0;
  v_profiles_cnt bigint := 0;
  v_tasks_cnt bigint := 0;
  v_subs_cnt bigint := 0;
  v_ledger_cnt bigint := 0;
  v_notif_cnt bigint := 0;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;

  select pg_database_size(current_database()) into v_db_bytes;
  select coalesce(sum(coalesce((metadata->>'size')::bigint, 0)), 0), count(*)
  into v_storage_bytes, v_storage_files
  from storage.objects;

  select count(*) into v_profiles_cnt from public.profiles;
  select count(*) into v_tasks_cnt from public.tasks;
  select count(*) into v_subs_cnt from public.task_submissions;
  select count(*) into v_ledger_cnt from public.transaction_ledger;
  select count(*) into v_notif_cnt from public.notifications;

  return jsonb_build_object(
    'db_bytes', v_db_bytes,
    'db_limit_bytes', 524288000, -- 500 MB Supabase Free Plan limit
    'storage_bytes', v_storage_bytes,
    'storage_limit_bytes', 1073741824, -- 1 GB Supabase Free Plan limit
    'storage_files', v_storage_files,
    'profiles_count', v_profiles_cnt,
    'tasks_count', v_tasks_cnt,
    'submissions_count', v_subs_cnt,
    'ledger_count', v_ledger_cnt,
    'notifications_count', v_notif_cnt,
    'measured_at', now()
  );
end;
$$;

revoke all on function public.admin_get_usage_metrics() from public, anon;
grant execute on function public.admin_get_usage_metrics() to authenticated;
