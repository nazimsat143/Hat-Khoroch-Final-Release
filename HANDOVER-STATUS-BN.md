# Earn App — হ্যান্ডওভার ও রিলিজ স্ট্যাটাস (২০২৬-১০-২৩)

## এই আপডেটে করা হয়েছে
- বিদ্যমান React + TypeScript + Vite mobile-first প্রজেক্ট ও neon/glass UI বজায় রাখা হয়েছে।
- Splash, Login, Register, Dashboard, Tasks, Wallet, Referral, Profile, Support ও Admin Dashboard পেজ রাখা হয়েছে।
- UI-র fake user, fake balance, fake task, demo sign-in, fallback referral code ও client-side Admin PIN সরানো হয়েছে।
- Supabase কনফিগারেশন না থাকলে login/register বন্ধ থাকে; বাস্তব ব্যবহারকারীর ডেটা বা অর্থের নমুনা দেখানো হয় না।
- ফোন নম্বর validation, ন্যূনতম ৮ অক্ষরের পাসওয়ার্ড এবং বাংলা auth error mapping যোগ করা হয়েছে।
- Signup metadata থেকে referral code মিলিয়ে database trigger referral relationship তৈরি করে।
- Wallet-এ ৳১০০ activation fee submission, bKash/Nagad/Rocket নির্বাচন, sender number, TrxID এবং admin review status যোগ করা হয়েছে।
- Admin Dashboard থেকে activation request approve/reject করা যায়; অনুমোদন server-side RPC দিয়ে profile activate করে এবং audit log লেখে।
- `request_withdrawal` RPC wallet row lock করে balance যাচাই ও অর্থ reserve করে। `admin_review_withdrawal` RPC payout mark করার আগে admin role চেক করে এবং rejection-এ reserved balance ফেরত দেয়।
- Admin Dashboard-এ Telegram, WhatsApp ও direct APK URL সেটিংস; Support ও Referral পেজে live support/download links যোগ করা হয়েছে।
- Profile ছবিতে ৭ বার দ্রুত ট্যাপের hidden entry শুধু admin route খোলে; প্রকৃত অনুমতি Supabase profile role থেকে আসে। কোনো PIN client bundle-এ রাখা হয়নি।
- SQL schema ও existing database-এর জন্য migration অন্তর্ভুক্ত করা হয়েছে। Financial tables-এর পুরনো broad admin write policies সরিয়ে admin read-only policy এবং audited RPC flow ব্যবহার করা হয়েছে।

## যাচাইয়ের ফল
- Static validation: **৭৩/৭৩ PASS**।
- TypeScript/TSX syntax transpile: **১৭টি ফাইলে ০ syntax diagnostics**।
- `npm install` network timeout হয়েছে; offline cache-এ `@supabase/supabase-js` পাওয়া যায়নি। তাই পূর্ণ TypeScript typecheck ও Vite production build চালানো যায়নি।
- Supabase project/credentials সংযুক্ত নেই; live Auth, RLS, SQL function, payment receipt, Android device বা APK test করা হয়নি।

## Production-এ চালুর আগে আবশ্যক
1. Network-enabled computer-এ `npm install`, `npm run typecheck`, `npm run build` সফল করা।
2. নতুন Supabase project-এ `supabase/schema.sql` চালানো, অথবা বিদ্যমান schema থাকলে `supabase/migrations/20261023_activation_support_withdrawal.sql` এবং `supabase/migrations/20261023_task_workflow_security.sql` review করে চালানো। দুটো একসঙ্গে অন্ধভাবে চালাবেন না।
3. Phone Auth/password policy কনফিগার এবং প্রথম trusted admin account-এ SQL Editor থেকে `role='admin'` সেট করা।
4. bKash/Nagad/Rocket receipt ও TrxID হাতে যাচাই করে তবেই activation approve করা। এই build কোনো provider API দিয়ে payment auto-verify করে না।
5. Staging-এ withdrawal approve/reject, duplicate TrxID, concurrent requests, RLS negative tests এবং audit logs যাচাই করা।
6. Task submission-এর server-side cooldown ও admin reward approval RPC যোগ হয়েছে; তবে live database, duplicate/concurrent-request, referral commission ledger ও fraud tests এখনও staging-এ চালাতে হবে।
7. Android APK তৈরির জন্য Capacitor/Android wrapper, Android SDK ও Gradle সেটআপ এবং physical-device test সম্পন্ন করা। এই ZIP-এ APK নেই।

**Release decision:** এটি একটি আপডেটেড source ZIP / release candidate। পূর্ণ build, live backend validation এবং Android packaging পাস না হওয়া পর্যন্ত একে production-ready APK বলা যাবে না।
