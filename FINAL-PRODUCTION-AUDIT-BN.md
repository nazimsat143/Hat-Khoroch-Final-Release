# হাত খরচ — Production Readiness Audit ও Handover

তারিখ: ২৭ অক্টোবর ২০২৬

## এই প্যাকেজে যাচাই করা হয়েছে
- ZIP extraction এবং archive integrity: সফল।
- `node scripts/validate-static.mjs`: ৮৮/৮৮ PASS, ০ FAIL।
- `package.json` parse, মূল source/config/migration ফাইলের উপস্থিতি এবং Netlify build config যাচাই।
- Netlify build command `npm run build`, publish directory `dist`, SPA fallback যাচাই।
- Supabase schema/migrations-এ RLS, admin-gated activation review, task reward ledger, withdrawal reservation, referral relationships এবং idempotency protections-এর কোড-স্তরের উপস্থিতি যাচাই।
- `20261027_referral_bonus_on_activation.sql`-এ activation approval-এর সময় একবার referral bonus credit করার ব্যবস্থা আছে। পরিমাণ `7500` paisa = ৳75; business settings-এর মান ব্যবহার করে, না থাকলে fallback ৳75।

## Build যাচাইয়ের বর্তমান ফল
- `package-lock.json` বা অন্য npm lockfile প্যাকেজে নেই। ফলে dependency resolution পুনরাবৃত্তিযোগ্যভাবে pin করা নেই।
- `npm install --no-audit --no-fund` এই পরিবেশে সময়সীমা অতিক্রম করেছে; offline retry-তে npm cache-এ প্যাকেজ অনুপস্থিত (`ENOTCACHED`) ছিল। পুনরায় চালানো install-ও সময়সীমার মধ্যে শেষ হয়নি।
- `node_modules` তৈরি হয়নি। তাই `npm run typecheck` ও `npm run build` চালিয়ে সফল ফল নিশ্চিত করা যায়নি।

## Supabase/production সীমাবদ্ধতা
- Supabase database-এ migration চালানো হয়নি; live auth/OTP/Google OAuth/SQL/RPC পরীক্ষা করা হয়নি; Netlify deploy test করা হয়নি।
- `20261025_dynamic_business_controls.sql`-এ প্রথম withdrawal-এ referral commission দেওয়ার পুরোনো function আছে; পরে `20261027_referral_bonus_on_activation.sql` সেটিকে activation approval-এ bonus দেওয়ার function দিয়ে replace করে। Fresh setup-এ migration order বজায় রাখতে হবে; শুধু `schema.sql` চালিয়ে থেমে গেলে চূড়ান্ত ব্যবসায়িক নিয়ম কার্যকর নাও হতে পারে।
- Static checks source/config-এর নির্দিষ্ট শর্ত যাচাই করে; runtime correctness নিশ্চিত করে না।

## কম্পিউটারে ব্যবহারকারীর ন্যূনতম ধাপ
1. ZIP extract করে প্রজেক্ট ফোল্ডারে Node.js LTS ও npm ব্যবহার করে `npm install --no-audit --no-fund` চালান। ব্যর্থ হলে পুরো error log/স্ক্রিনশট দিন; আন্দাজে dependency version পরিবর্তন করবেন না।
2. install সফল হলে `npm run typecheck` এবং `npm run build` চালান। দুটিই সফল না হওয়া পর্যন্ত Netlify production deploy করবেন না।
3. Supabase-এর বর্তমান schema যাচাই করে migration plan অনুযায়ী migration একে একে প্রয়োগ করুন; production database-এ অন্ধভাবে সব SQL পুনরায় চালাবেন না।
4. staging-এ signup OTP, login, Google OAuth, activation approval, one-time referral bonus, task reward, withdrawal এবং PWA/install পরীক্ষা করুন।
5. build ও staging পরীক্ষা সফল হলেই Netlify production deployment করুন।

## Release status
**PREPARATION ZIP — NOT YET PRODUCTION-VERIFIED.** Static validation passed, but build and live service tests remain unverified. Zero-error first deployment-এর নিশ্চয়তা দেওয়া যায় না।
