# Task Reward + Admin Approval — যাচাই নির্দেশিকা (বাংলা)

## এই আপডেটে করা কোড পরিবর্তন
- Task submission-এর আগে লগইন, banned status, account activation এবং active task যাচাই হয়।
- Admin review function-এ admin role যাচাই থাকে।
- Approval, wallet balance/lifetime earnings update, ledger entry এবং audit log একই PostgreSQL transaction-এ হয়।
- একই submission দ্বিতীয়বার review করলে reject হবে; ledger idempotency key-ও duplicate credit আটকাতে সাহায্য করে।
- Task screen-এ Supabase config না থাকলে নীরবে ব্যর্থ না হয়ে বাংলা বার্তা দেখায়।

## কেন ডেটাবেসে টাকা দেখা নাও যেতে পারে
1. `.env.local` বা hosting environment-এ `VITE_SUPABASE_URL` ও `VITE_SUPABASE_PUBLISHABLE_KEY` সঠিকভাবে সেট করা নেই।
2. `schema.sql` অথবা সঠিক migration target project-এ চালানো হয়নি।
3. যে admin account দিয়ে লগইন, তার `profiles.role` `admin` নয়।
4. User-এর `profiles.is_activated` true নয়—এখন activation অনুমোদন ছাড়া task submit করা যাবে না।
5. `wallets` row নেই, RLS/function error হয়েছে, অথবা অ্যাপ পুরোনো build চালাচ্ছে।

## Supabase-এ যাচাই করার read-only SQL
Supabase SQL Editor-এ চালান; এটি কোনো ডেটা পরিবর্তন করে না।

```sql
-- 1) Pending task submissions
select s.id, s.user_id, s.task_id, s.status, s.submitted_at, t.title, t.reward_amount
from public.task_submissions s
join public.tasks t on t.id = s.task_id
where s.status in ('submitted','under_review')
order by s.submitted_at desc;

-- 2) Wallet + ledger for a specific user (replace UUID)
select user_id, available_balance, pending_balance, lifetime_earnings
from public.wallets where user_id = '00000000-0000-0000-0000-000000000000';

select created_at, transaction_type, amount, description, reference_id, idempotency_key
from public.transaction_ledger
where user_id = '00000000-0000-0000-0000-000000000000'
order by created_at desc limit 50;

-- 3) Duplicate reward idempotency keys (should return no rows)
select idempotency_key, count(*)
from public.transaction_ledger
where idempotency_key like 'task-reward:%'
group by idempotency_key having count(*) > 1;
```

## Staging test checklist
1. Unactivated test user task submit করলে `account_not_activated` হবে এবং submission তৈরি হবে না।
2. Activated user active task submit করলে একটি `submitted` row তৈরি হবে।
3. Cooldown-এর মধ্যে আবার submit করলে request reject হবে।
4. Non-admin `admin_review_task_submission` চালালে `admin_required` হবে।
5. Admin approve করলে wallet balance ও lifetime earnings task reward অনুযায়ী বাড়বে এবং একটি `task_reward` ledger row হবে।
6. একই submission আবার approve করলে duplicate credit হবে না।
7. Admin reject করলে wallet/ledger-এর reward amount বদলাবে না।

## গুরুত্বপূর্ণ সীমাবদ্ধতা
এই সোর্সে `.env.example`-এ placeholder মান আছে; কোনো প্রকৃত Supabase URL/key সংরক্ষিত নেই। তাই এই পরিবেশ থেকে live database-এ migration চালানো বা বাস্তব user wallet পরিবর্তন যাচাই করা হয়নি। Full `npm install`, `npm run typecheck`, `npm run build` এবং staging tests সফল না হওয়া পর্যন্ত release-ready বলা যাবে না।
