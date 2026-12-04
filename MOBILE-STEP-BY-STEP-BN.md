# Earn App — মোবাইল ফোন দিয়ে নতুন Supabase সেটআপ

এই নির্দেশিকা Android ফোনের ব্রাউজার থেকে কাজ করার জন্য। এই ZIP-এ অ্যাপের সোর্স কোড ও SQL আছে; Supabase বা Netlify-তে কোনো পরিবর্তন স্বয়ংক্রিয়ভাবে করা হয়নি।

## শুরু করার আগে
- পুরোনো Supabase প্রজেক্ট মুছবেন না। পুরোনো ব্যবহারকারীর ডেটা দরকার হলে সেটি আলাদা করে ব্যাকআপ/মাইগ্রেশন করতে হবে।
- নতুন প্রজেক্টে পুরোনো user account স্বয়ংক্রিয়ভাবে থাকবে না।
- `sb_secret_...` বা `service_role` key কখনো চ্যাটে, Netlify-এর `VITE_` variable-এ বা অ্যাপের কোডে দেবেন না।

## ধাপ ১ — নতুন Supabase প্রজেক্ট তৈরি
1. Chrome খুলে https://supabase.com/dashboard যান এবং সাইন ইন করুন।
2. **New project** চাপুন।
3. Project name দিন, শক্তিশালী database password তৈরি করুন এবং region বাছুন। পাসওয়ার্ড নিরাপদ জায়গায় রাখুন; আমাকে পাঠাবেন না।
4. **Create new project** চাপুন। প্রজেক্ট প্রস্তুত হওয়া পর্যন্ত অপেক্ষা করুন।
5. প্রজেক্টের **Connect** বা **Project Settings → API Keys** অংশে যান। Project URL এবং **Publishable key** খুঁজে রাখুন। এই দুইটি পরে Netlify-তে বসবে; এখন চ্যাটে পাঠানোর প্রয়োজন নেই।

## ধাপ ২ — SQL চালানোর আগে
এই প্রজেক্টটি একেবারে নতুন ও খালি হলে তবেই নিচের ক্রমে SQL চালাতে হবে। SQL Editor-এ একবারে একটি ফাইলের সম্পূর্ণ SQL কপি করে চালান:
1. `supabase/schema.sql`
2. `supabase/migrations/20261023_activation_support_withdrawal.sql`
3. `supabase/migrations/20261023_task_workflow_security.sql`
4. `supabase/migrations/20261023_admin_user_controls.sql`
5. `supabase/migrations/20261023_security_hardening.sql`

মোবাইলে বড় SQL কপি/পেস্ট কঠিন হতে পারে। কোনো error এলে আর পরের SQL চালাবেন না; error-এর screenshot দিন, কিন্তু কোনো key/password যেন screenshot-এ না থাকে। SQL Editor-এ একসঙ্গে সব ফাইল মেশাবেন না।

## ধাপ ৩ — Phone OTP
1. Supabase → **Authentication → Sign In / Providers**-এ Phone provider আছে কি না দেখুন এবং চালু করুন।
2. SMS OTP-এর জন্য সমর্থিত SMS provider এবং credentials/configuration লাগতে পারে। সেটি কনফিগার না থাকলে OTP আসবে না।
3. Provider সেটআপের সময় কোনো secret key চ্যাটে পাঠাবেন না।

## ধাপ ৪ — Netlify সংযোগ
1. https://app.netlify.com/ খুলে আপনার বর্তমান সাইট নির্বাচন করুন।
2. **Site configuration / Project configuration → Environment variables** খুলুন।
3. `VITE_SUPABASE_URL` নামে variable যোগ করুন; value হবে নতুন Supabase Project URL।
4. `VITE_SUPABASE_PUBLISHABLE_KEY` নামে variable যোগ করুন; value হবে Supabase Publishable key (অথবা dashboard-এ দেখানো public anon key)।
5. Save করে **Deploys → Trigger deploy → Deploy site** দিন।
6. Deploy সফল হলে সাইটে গিয়ে signup/login পরীক্ষা করুন।

## ধাপ ৫ — যাচাই
- প্রথমে নতুন test account দিয়ে signup/login/OTP পরীক্ষা করুন।
- তারপর activation, task, referral, wallet ও withdrawal flow পরীক্ষা করুন।
- প্রকৃত bKash/Nagad/Rocket লেনদেন যাচাই না করে কোনো payment approve করবেন না।
- প্রথম admin role দেওয়ার SQL চালানোর আগে test account-এর সঠিক phone/profile row নিশ্চিত করুন। Admin role কাউকে অনিচ্ছাকৃতভাবে দেবেন না।

## পরীক্ষার সীমাবদ্ধতা
এই সোর্সের static validation চালানো হয়েছে এবং 84টি static check পাস করেছে। `npm run typecheck` চালানোর সময় এই রানটাইমে `node_modules`/প্রয়োজনীয় npm packages অনুপস্থিত থাকায় পরীক্ষা সম্পূর্ণ হয়নি; তাই TypeScript build সফল হয়েছে বলে দাবি করা হচ্ছে না। Live Supabase/OTP/Netlify পরীক্ষা এখনও করা হয়নি।
