# হাত খরচ (Hat Khoroch) — Task Marketplace সেটআপ, মাইগ্রেশন ও ডিপ্লয়মেন্ট গাইড

এই গাইডটি **User App**, **Admin App**, **Supabase PostgreSQL + Private Storage + Realtime**, এবং **Netlify Production Hosting** চালু করার সম্পূর্ণ ধাপগুলো ব্যাখ্যা করে।

---

## ১. Supabase ব্যাকআপ (অবশ্যই SQL রান করার আগে করবেন)

বিদ্যমান ডাটা (Users, Wallets, Withdrawals, Referrals) সম্পূর্ণ সুরক্ষিত রাখতে প্রথমে ব্যাকআপ নিন:

1. **Supabase Dashboard → Database → Backups** থেকে বর্তমান প্রোজেক্টের ব্যাকআপ অবস্থা দেখুন (অথবা নিচের Read-Only SQL চালিয়ে বর্তমান টেবিলের সংখ্যা ও ব্যালেন্স নোট করুন):
   ```sql
   select count(*) as total_users from public.profiles;
   select count(*) as total_wallets, coalesce(sum(available_balance), 0) as total_avail_paisa from public.wallets;
   select count(*) as total_tasks from public.tasks;
   ```
2. প্রয়োজনে **Table Editor** থেকে `profiles`, `wallets`, `transaction_ledger`, `withdrawal_requests` CSV হিসেবে Export করে সংরক্ষণ করুন।

---

## ২. Supabase SQL Migration রান করার ধাপ

আপনার ডাটাবেজ যদি আগে থেকেই **Hat Khoroch** চালু থাকে (অর্থাৎ `profiles`, `wallets`, `tasks`, `task_submissions` টেবিল আগে থেকেই থাকে):

1. **Supabase Dashboard → SQL Editor → New Query** খুলুন।
2. প্রোজেক্টের **`supabase/migrations/20261120_task_marketplace_system.sql`** ফাইলের সম্পূর্ণ কনটেন্ট পেস্ট করে **Run** করুন।
   *(নোট: এটি সম্পূর্ণ Idempotent — কোনো পুরোনো ইউজার, ব্যালেন্স, রেফারেল বা ট্রানজেকশন মুছবে না।)*
3. যদি একদম **নতুন (Blank) Supabase প্রোজেক্ট** হয়, তবে প্রথমে `supabase/schema.sql` (যার শেষে 2026-11-20 মার্কেটপ্লেস সেকশন যুক্ত আছে) অথবা `Hat-Khoroch-Final-Supabase-Migration.sql` রান করুন।

### SQL যাচাইকরণ কোয়েরি (Verification Queries)

SQL রান হওয়ার পর **SQL Editor**-এ নিচের কোয়েরিগুলো চালিয়ে নিশ্চিত হোন:

```sql
-- ১. প্রাইভেট স্টোরেজ বাকেট চেক
select id, name, public, file_size_limit from storage.buckets where id = 'task-proofs';

-- ২. নতুন ক্যাটাগরি ও ডিফল্ট নীতিমালা-সম্মত Task Types চেক
select name, is_active from public.task_categories order by sort_order;
select platform, title, proof_type, min_reward_paisa, max_reward_paisa, is_active from public.task_types order by platform, title;

-- ৩. নতুন RPC ফাংশনগুলো তৈরি হয়েছে কি না
select routine_name from information_schema.routines
where routine_schema = 'public'
  and routine_name in (
    'create_owner_task_request',
    'start_marketplace_task',
    'submit_marketplace_proof',
    'admin_review_marketplace_submission',
    'admin_review_owner_task',
    'cancel_owner_task',
    'get_owner_task_dashboard',
    'admin_get_usage_metrics'
  )
order by routine_name;
```

---

## ৩. রোলব্যাক / রিকভারি নির্দেশিকা (জরুরি হলে)

যদি কোনো কারণে মার্কেটপ্লেস আপডেট ফিরিয়ে নিতে চান (পুরোনো ইউজার ওয়ালেট অক্ষত রেখে):
```sql
-- সাময়িকভাবে মার্কেটপ্লেসের সব নতুন কাজ ও টাইপ বন্ধ করতে:
update public.task_types set is_active = false;
update public.task_categories set is_active = false;
update public.tasks set is_active = false, status = 'paused' where task_source = 'marketplace' and status = 'active';
```
*(সতর্কতা: যেসব Task Owner-এর রিজার্ভ বাজেট সক্রিয় আছে, সেগুলো `admin_review_owner_task(..., 'cancel', ...)` দিয়ে রিফান্ড করে তবেই বন্ধ করবেন।)*

---

## ৪. Netlify প্রোডাকশন ডিপ্লয়মেন্ট

1. GitHub রিপোজিটরি অথবা সরাসরি `dist/` ফোল্ডার দিয়ে Netlify-তে ডিপ্লয় করুন।
2. **Build Settings (`netlify.toml` আগে থেকেই কনফিগার করা আছে)**:
   - Build command: `npm run build`
   - Publish directory: `dist`
3. **Environment Variables (Netlify Site Settings → Environment variables)**:
   - `VITE_SUPABASE_URL` = আপনার Supabase Project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = আপনার Supabase `sb_publishable_...` (Anon/Publishable Key; **কখনোই `service_role` key দেবেন না**)
4. ডিপ্লয়ের পর নিশ্চিত করুন:
   - User App (`/`) এবং Admin App (`/admin`) উভয়ই লোড হচ্ছে।
   - Home পেজে ২টি কার্ড (`কাজ করে আয় করুন` এবং `কাজ দিয়ে করান`) দেখা যাচ্ছে।
   - Admin Home-এ ২টি কার্ড (`Worker Management` এবং `Task Owner Management`) এবং Free Plan Usage Monitor দেখা যাচ্ছে।

---

## ৫. স্টোরেজ ও ফ্রি-প্ল্যান সুরক্ষা টিপস

- সকল প্রমাণ স্ক্রিনশট ক্লায়েন্ট সাইডে `< 300 KB` (সর্বোচ্চ `1280px`) সাইজে কমপ্রেস হয়ে **প্রাইভেট বাকেট `task-proofs`**-এ আপলোড হয়।
- শুধুমাত্র **কাজের মূল Worker** এবং **Admin** Signed URL দিয়ে স্ক্রিনশট দেখতে পারবেন; Task Owner কখনোই অন্য কারো স্ক্রিনশট বা ব্যক্তিগত তথ্য দেখতে পারবেন না।
- Admin Dashboard-এ **Supabase Free Plan Usage Monitor** ৫০%, ৭৫% এবং ৯০% সীমা অতিক্রম করলে স্বয়ংক্রিয় সতর্কবার্তা দেখায়।
