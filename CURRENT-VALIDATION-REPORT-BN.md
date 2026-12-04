# হাত খরচ — সর্বশেষ ZIP যাচাই রিপোর্ট

তারিখ: ২৯ অক্টোবর ২০২৬

## এই রান-এ যাচাই
- মূল `Hat-Khoroch-Source-Download-20261029.zip` archive integrity: PASS; ZIP-এর ভিতরের entries test করা হয়েছে।
- `node scripts/validate-static.mjs`: 101/101 PASS, 0 FAIL (validator-এর পুরোনো SMS OTP assertions বর্তমান নির্বাচিত phone+password/no-SMS-OTP flow-এর সঙ্গে মিলিয়ে সংশোধনের পরে)।
- Netlify config-এ `npm run build`, `dist` publish directory, SPA fallback এবং `/admin` routes উপস্থিত।
- Supabase client key client-side publishable key হিসেবে ব্যবহৃত; service-role key source-এ পাওয়া যায়নি।
- Auth source-এ Bangladeshi phone normalization, password validation, Supabase signUp/signIn calls এবং auth user-created profile trigger/schema উপস্থিত।

## এই রান-এ BLOCKED / NOT VERIFIED
- `npm install --no-audit --no-fund` network DNS error (`EAI_AGAIN` registry.npmjs.org) হওয়ায় timeout করেছে। `node_modules` পাওয়া যায়নি।
- তাই `npm run typecheck` এবং `npm run build` চালিয়ে সফল ফল পাওয়া যায়নি; নতুন `dist/` তৈরি হয়েছে বলে দাবি করা হচ্ছে না।
- Supabase live database-এ migrations/RLS/RPC প্রয়োগ বা যাচাই করা হয়নি।
- Live signup/login, admin authorization, referral attribution, task rewards, wallet/withdrawal, OAuth এবং Netlify deploy end-to-end পরীক্ষা করা হয়নি।

## গুরুত্বপূর্ণ configuration dependency
- বর্তমান UX নির্বাচিত phone+password, no-SMS-OTP flow। Supabase Dashboard-এ phone confirmation enabled থাকলে signUp-এর পরে session না পাওয়া স্বাভাবিক হতে পারে এবং login-এর আগে confirmation লাগতে পারে। Free testing-এ SMS OTP না চাইলে Supabase Auth-এর phone confirmation setting বর্তমান নীতির সঙ্গে সামঞ্জস্যপূর্ণ করতে হবে; এটি Dashboard-এর live setting, ZIP থেকে নিশ্চিত করা যায় না।
- Production deploy করার আগে dependencies install, TypeScript check এবং production build সফল হতে হবে।
- Database-এ schema/migrations চালানোর আগে `DATABASE-MIGRATION-PLAN-BN.md` অনুসারে বর্তমান live schema পরীক্ষা করতে হবে; অন্ধভাবে সব SQL চালানো যাবে না।

## Release status
**SOURCE UPDATE — NOT YET PRODUCTION-BUILD VERIFIED.** Static validation passed, কিন্তু build ও live service verification পরিবেশগতভাবে সম্পন্ন হয়নি। এই রিপোর্ট সফল build বা live deployment-এর দাবি করে না।
