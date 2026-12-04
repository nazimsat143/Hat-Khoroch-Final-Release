-- ====================================================================
-- হাত খরচ (Earn App) — ADMIN ROLE SETUP
-- Email: nazimsat786@gmail.com
-- ====================================================================
-- এই স্ক্রিপ্টটি Supabase SQL Editor-এ রান করলে আপনার অ্যাকাউন্টটি
-- অ্যাডমিন হিসেবে সেট হবে এবং পূর্ণ এক্সেস নিশ্চিত করবে।
-- দ্রষ্টব্য: অ্যাডমিন অ্যাপের সাইন আপ, লগইন, এবং ৪-ডিজিট ব্যাকআপ পিন
-- পাসওয়ার্ড রিসেট চালুর জন্য CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql ও রান করুন।

do $$
declare
  v_admin_email text := lower(trim('nazimsat786@gmail.com'));
  v_user_id uuid;
begin
  -- ১. Auth Users থেকে ইউজার আইডি বের করা
  select id into v_user_id
  from auth.users
  where lower(email) = v_admin_email
  limit 1;

  if v_user_id is null then
    raise notice 'সতর্কতা: % ইমেইলটি auth.users-এ পাওয়া যায়নি। অনুগ্রহ করে আগে অ্যাপে বা Supabase Auth-এ সাইনআপ করুন।', v_admin_email;
  else
    -- ২. ইমেইল কনফার্ম না থাকলে কনফার্ম করা (Email + Password লগইন নিশ্চিত করতে)
    update auth.users
    set email_confirmed_at = coalesce(email_confirmed_at, now())
    where id = v_user_id
      and email_confirmed_at is null;

    -- ৩. Profile যদি না থাকে তৈরি করা, থাকলে admin হিসেবে আপডেট করা
    insert into public.profiles (id, full_name, role, is_activated, is_banned)
    values (v_user_id, 'Super Admin', 'admin', true, false)
    on conflict (id) do update
    set role = 'admin',
        is_activated = true,
        is_banned = false,
        updated_at = now();

    -- ৪. ওয়ালেট ও পয়েন্ট ওয়ালেট তৈরি বা নিশ্চিত করা
    insert into public.wallets (user_id, available_balance, pending_balance, lifetime_earnings)
    values (v_user_id, 0, 0, 0)
    on conflict (user_id) do nothing;

    if to_regclass('public.user_point_wallets') is not null then
      insert into public.user_point_wallets (user_id)
      values (v_user_id)
      on conflict (user_id) do nothing;
    end if;

    raise notice 'সফল: % অ্যাকাউন্টটি সফলভাবে Admin এবং Activated করা হয়েছে!', v_admin_email;
  end if;
end $$;

-- ৫. ফলাফল যাচাই কুয়েরি (Verification Query)
select 
  p.id as user_id,
  u.email,
  u.email_confirmed_at,
  p.full_name,
  p.role,
  p.is_activated,
  p.is_banned,
  p.created_at
from public.profiles p
join auth.users u on u.id = p.id
where lower(u.email) = lower('nazimsat786@gmail.com');
