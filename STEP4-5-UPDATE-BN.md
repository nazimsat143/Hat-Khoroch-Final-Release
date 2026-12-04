# Earn App — ধাপ ৪ ও ৫ অগ্রগতি (২০২৬-১০-২৩)

## ধাপ ৪ — Task submission, Admin Approval, Reward Wallet persistence

**কোড পর্যালোচনা ও workflow প্রস্তুতি সম্পন্ন।** `submit_task` RPC সক্রিয় task, authenticated user, activation/ban status এবং cooldown যাচাই করে; direct client submission insert বন্ধ। Admin review RPC submission row lock করে, শুধু pending/submitted workflow approve/reject করে, approval-এ wallet balance ও lifetime earnings বাড়ায়, `transaction_ledger`-এ `task_reward` record লেখে এবং audit log তৈরি করে। একই submission-এর reward idempotency key `task-reward:<submission UUID>` দিয়ে একবারের বেশি credit আটকানোর ব্যবস্থা আছে। UI-তে task submission এবং admin review RPC-ই ব্যবহার করা হচ্ছে।

## ধাপ ৫ — Live database/integration verification

**রানযোগ্য live integration test script ও নির্দেশিকা তৈরি; বাস্তব live run এখনও বাকি।** `scripts/test-task-reward-live.mjs` আলাদা test user/admin এবং নির্দিষ্ট test task ব্যবহার করে:

- submission তৈরি ও ownership/status যাচাই;
- non-admin approval প্রত্যাখ্যাত হয় কি না;
- admin approval-এর পরে wallet balance/lifetime earnings সঠিক পরিমাণে বাড়ে কি না;
- ঠিক একটি ledger record তৈরি হয় কি না;
- duplicate approval প্রত্যাখ্যাত হয় এবং দ্বিতীয়বার credit না হয়।

Script-টি wallet-এ test reward যোগ করে এবং database rows রেখে দেয়। তাই আলাদা Supabase test project ও dedicated test accounts আবশ্যক। এখানে Supabase credentials/test account না থাকায় live database-এ RPC চালানো হয়নি। **Live integration pass দাবি করা হচ্ছে না।**

## এই প্যাকেজে যাচাই

- Static QA: **80/80 PASS, 0 FAIL**.
- `node --check` দিয়ে live test script ও static QA script syntax check: PASS.
- ZIP integrity: package তৈরি হওয়ার পর যাচাই করতে হবে।
- `npm install` এই পরিবেশে timeout হয়েছে; dependencies ইনস্টল না হওয়ায় TypeScript typecheck ও Vite production build সম্পন্ন হয়নি।
- Android APK build করা হয়নি।

## এখনও বাকি

1. আলাদা Supabase test project-এ baseline schema ও migrations সঠিক ক্রমে apply করা।
2. Dedicated user/admin/test task তৈরি করে `npm run test:workflow:live` চালানো; সব PASS output এবং database state যাচাই করা।
3. Dependencies ইনস্টল করে `npm run typecheck` এবং `npm run build` পাস করানো।
4. Build সফল হওয়ার পরে Capacitor/Android Studio, Android SDK/JDK দিয়ে APK তৈরি ও ফোনে পরীক্ষা করা।
5. Production deployment-এর আগে RLS, migration, OTP SMS provider, withdrawal/manual payment এবং admin access চূড়ান্তভাবে যাচাই করা।

## নিরাপত্তা নোট

- `service_role` key কখনো frontend, `.env.local` client config বা ZIP-এ রাখবেন না।
- Live test-এ শুধু test account এবং test data ব্যবহার করবেন।
- Migration apply করার আগে বিদ্যমান database backup ও schema diff করুন; production database-এ অন্ধভাবে baseline schema চালাবেন না।
