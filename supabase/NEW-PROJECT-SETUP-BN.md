# হাত খরচ — নতুন Supabase প্রজেক্ট সেটআপ

## নতুন ক্লায়েন্ট কনফিগারেশন
- Project URL: `https://zeeinbrbljsuaysdotow.supabase.co`
- Publishable key: `sb_publishable_3w6c-_NKj-mNn4bzQCqwEg_M53A3aGS`
- Netlify environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY`

এই key public/publishable; এটি browser app-এ ব্যবহারের জন্য। `sb_secret_...`, `service_role`, database password বা অন্য কোনো secret কখনো ZIP/Netlify frontend variables-এ দেবেন না। RLS এবং database policies-ই data access নিয়ন্ত্রণ করে।

## নতুন ও সম্পূর্ণ খালি database হলে SQL চালানোর ক্রম
Supabase Dashboard → SQL Editor-এ একবারে একটি ফাইল চালান; প্রতিটি সফল না হলে পরেরটিতে যাবেন না:
1. `supabase/schema.sql`
2. `supabase/migrations/20261023_activation_support_withdrawal.sql`
3. `supabase/migrations/20261023_task_workflow_security.sql`
4. `supabase/migrations/20261023_admin_user_controls.sql`
5. `supabase/migrations/20261023_security_hardening.sql`
6. `supabase/migrations/20261025_dynamic_business_controls.sql`
7. `supabase/migrations/20261027_referral_bonus_on_activation.sql`
8. `supabase/migrations/20261028_google_profile_phone_nullable.sql`

**শুধু নতুন/খালি project-এ এই সম্পূর্ণ ক্রম ব্যবহার করুন।** আপনার project-এ `schema.sql` ইতিমধ্যে সফলভাবে চালানো হয়ে থাকলে সেটি আবার চালাবেন না; কেবল এখনো চালানো হয়নি এমন migration-গুলো ক্রমানুসারে চালান। Database-এ আগে থেকেই tables বা user data থাকলে এই scripts অন্ধভাবে চালাবেন না; আগে `supabase/diagnostics/inspect_current_database.sql` চালিয়ে schema পরীক্ষা ও backup নিন। এই ফাইলগুলো প্রস্তুত করা হয়েছে, কিন্তু এই কথোপকথন থেকে আপনার Supabase database-এ SQL চালানো হয়নি।

## প্রথম admin
1. নতুন project-এর Auth-এ আপনার নিজের ইমেইল দিয়ে account তৈরি করুন এবং sign in করুন।
2. `ADMIN-ROLE-SETUP.sql` খুলে SQL Editor-এ চালান। এতে বর্তমানে নির্ধারিত Admin email `nazimsat786@gmail.com` ব্যবহার করা আছে; অন্য email হলে আগে সেটি নিজের Auth email দিয়ে বদলান।
3. ফলাফলে এক row update হয়েছে কি না যাচাই করুন। শূন্য row হলে থামুন—প্রোফাইল তৈরির অবস্থা পরীক্ষা করতে হবে।
4. Admin App থেকে sign out করে আবার sign in করুন।

অ্যাডমিন role শুধু নির্দিষ্ট account-কে দিন। Gmail password ChatGPT-তে পাঠাবেন না।

## Netlify
- Build command: `npm run build`
- Publish directory: `dist`
- Environment variables:
  - `VITE_SUPABASE_URL=https://zeeinbrbljsuaysdotow.supabase.co`
  - `VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_3w6c-_NKj-mNn4bzQCqwEg_M53A3aGS`

এরপর নতুন deployment দিন। Supabase → Authentication → URL Configuration-এ Netlify site URL এবং ব্যবহৃত redirect URLs যোগ করুন। Phone provider/confirmation সেটিংস signup flow-এর সঙ্গে মিলতে হবে।

## কী যাচাই হয়েছে / হয়নি
- Source code-এর পুরোনো project URL/public key এই নতুন project values দিয়ে প্রতিস্থাপন করা হয়েছে।
- User app, standalone Admin PWA config এবং Android Admin web config একই নতুন URL/public key ব্যবহার করে।
- SQL schema ও migration files ZIP-এ আছে।
- Live Auth, database migration execution, RLS runtime, Netlify deployment ও production build এখানে নিশ্চিত করা হয়নি।
