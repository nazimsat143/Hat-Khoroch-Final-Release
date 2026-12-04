# Earn App — নতুন Supabase Project সংযোগ গাইড (বাংলা)

এই গাইডটি **একটি একেবারে নতুন/খালি Supabase project**-এর জন্য। পুরোনো project-এর SQL এখানে চালাবেন না। পুরোনো project-এর প্রয়োজনীয় user/task/transaction data থাকলে আগে export/backup এবং migration পরিকল্পনা করুন।

## 1) নতুন project তৈরি

1. https://supabase.com/dashboard খুলুন এবং **New project** নির্বাচন করুন।
2. Project name দিন (যেমন `earn-app-prod-new`), নিরাপদ database password দিন এবং region নির্বাচন করুন।
3. Project তৈরি শেষ হলে **Project Settings → API Keys** (বা Dashboard-এর API section) খুলুন।
4. Project URL এবং **Publishable key** নোট করুন। পুরোনো/legacy `anon` key-ও যদি dashboard-এ থাকে, সেটি public client key হিসেবে কাজ করতে পারে। **`sb_secret_...` বা `service_role` key কখনো website, APK, `VITE_` variable, ZIP বা chat-এ দেবেন না।**

## 2) নতুন, খালি database-এ SQL চালানোর ক্রম

নতুন URL ও Publishable key এই source ZIP-এ কনফিগার করা আছে। নতুন খালি database হলে Supabase → SQL Editor-এ নিচের ফাইলগুলো একবারে একটি করে এই ক্রমে চালান:

1. `supabase/schema.sql`
2. `supabase/migrations/20261023_activation_support_withdrawal.sql`
3. `supabase/migrations/20261023_task_workflow_security.sql`
4. `supabase/migrations/20261023_admin_user_controls.sql`
5. `supabase/migrations/20261023_security_hardening.sql`
6. `supabase/migrations/20261025_dynamic_business_controls.sql`
7. `supabase/migrations/20261027_referral_bonus_on_activation.sql`
8. `supabase/migrations/20261028_google_profile_phone_nullable.sql`

প্রতিটি ধাপ সফল হয়েছে কি না যাচাই করে তারপর পরেরটি চালাবেন। কোনো SQL error হলে থামুন। এই ক্রমটি শুধু **নতুন ও খালি** project-এর জন্য; আগে থেকে tables/data থাকলে আগে backup ও schema inspection করুন। বিস্তারিত: `supabase/NEW-PROJECT-SETUP-BN.md`।

## 3) Auth সেটিংস

- Authentication → Sign In / Providers-এ Phone provider চালু আছে কি না দেখুন।
- SMS OTP ব্যবহারের জন্য Supabase-এ সমর্থিত SMS provider ও credentials/configuration লাগতে পারে; এগুলো Dashboard-এ সেট করুন। SMS provider সেট না থাকলে OTP-ভিত্তিক signup/reset কাজ নাও করতে পারে।
- SMS OTP ছাড়া phone + password signup চালাতে Phone provider চালু রেখে **Confirm phone / Phone confirmations বন্ধ** করুন (Dashboard-এর UI label বদলাতে পারে)। Google login ব্যবহার করলে Google provider ও redirect URL আলাদাভাবে configure করুন।
- নতুন project-এ পুরোনো project-এর user account স্বয়ংক্রিয়ভাবে থাকবে না; ব্যবহারকারীকে নতুন project-এ পুনরায় নিবন্ধন করতে হতে পারে, যদি না আপনি নিরাপদে user migration করেন।

## 4) প্রথম Admin তৈরি

1. নতুন project-এ নিজের নিয়ন্ত্রিত ফোন নম্বর দিয়ে একটি account তৈরি ও sign in করুন।
2. SQL Editor-এ নিচের query চালান; `YOUR_PHONE_HERE`-এর জায়গায় নিজের account-এর exact phone value বসান:

```sql
update public.profiles
set role = 'admin'
where phone = 'YOUR_PHONE_HERE';
```

3. নিশ্চিত করুন ঠিক একটি row update হয়েছে। কোনো row update না হলে phone value/profile creation যাচাই করুন। Admin access অন্য কাউকে দেবেন না।

## 5) Netlify environment variables

Netlify → Site configuration / Project configuration → Environment variables-এ যোগ করুন:

- `VITE_SUPABASE_URL` = নতুন project-এর Project URL
- `VITE_SUPABASE_PUBLISHABLE_KEY` = নতুন project-এর Publishable key (অথবা dashboard-এ দেখানো public anon key)

তারপর **Deploys → Trigger deploy → Deploy site** দিন। Build সফল হওয়ার পর ওয়েবসাইট reload করে signup/login পরীক্ষা করুন। Variable-গুলোর নাম হুবহু ঠিক হতে হবে।

## 6) ZIP লোকালি চালালে

Project root-এ `.env.example` কপি করে `.env` বানান এবং উপরের দুই public value বসান। `.env` ফাইল ZIP বা public repository-তে যোগ করবেন না।

## 7) চালুর আগে যাচাই

- `npm install`
- `npm run typecheck`
- `npm run build`
- নতুন test user দিয়ে phone/password signup ও login পরীক্ষা; Google login ব্যবহার করলে সেটিও আলাদাভাবে পরীক্ষা
- user account দিয়ে অন্য user-এর wallet/transaction দেখা যায় কি না (যাওয়া উচিত নয়) পরীক্ষা
- activation request, task submission/review, withdrawal request/reject/pay এবং audit logs আলাদা test account-এ যাচাই
- bKash/Nagad/Rocket payment receipt ও TrxID হাতে যাচাই না করে activation approve করবেন না

`schema.sql` এবং migrations চালানো মানেই production verification সম্পন্ন নয়। Live Auth/RLS/financial workflow পরীক্ষা না হওয়া পর্যন্ত project-টিকে production-ready ধরে নেবেন না। এই গাইড কোনো Supabase project স্বয়ংক্রিয়ভাবে তৈরি বা configure করে না; Dashboard-এ কাজগুলো আপনাকেই করতে হবে।
