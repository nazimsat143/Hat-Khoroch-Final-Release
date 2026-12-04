# হাত খরচ — অটোমেটিক কাজের অগ্রগতি ও যাচাই রিপোর্ট

**তারিখ:** ২৬ অক্টোবর ২০২৬  
**প্যাকেজ:** `hat-khoroch-android-twa-prep-2026-10-26`  
**সততা নীতি:** যে পরীক্ষা বাস্তবে চালানো হয়নি বা সফল হয়নি, তাকে PASS বলা হয়নি।

## সেকশন ১ — সোর্স ও Netlify কনফিগারেশন

- PASS: `package.json` JSON parse এবং build script উপস্থিত।
- PASS: `netlify.toml`-এ `npm run build`, `dist` publish directory ও SPA fallback আছে।
- PASS: Vite, TypeScript config, `index.html`, PWA manifest, service worker এবং app entry files আছে।
- PASS: `node scripts/validate-static.mjs` — 85/85 static checks passed.
- NOT VERIFIED: Netlify-তে live deployment সফল কি না। এই প্যাকেজ থেকে Netlify account-এ deploy করা হয়নি।

## সেকশন ২ — Dependency / production build

- BLOCKED: `npm install` এই পরিবেশে network timeout করেছে।
- FAIL / INCOMPLETE ENVIRONMENT: `npm run build`-এ React, React Router, Vite types এবং Supabase package resolve হয়নি, কারণ `node_modules` অসম্পূর্ণ।
- এই ফলাফল দিয়ে source-code compile error নিশ্চিত করা যায় না; dependency install সম্পূর্ণ না হওয়া পর্যন্ত build status UNKNOWN।
- Production build PASS দাবি করা হচ্ছে না।

## সেকশন ৩ — Backend ও authentication

- বর্তমান সোর্স `@supabase/supabase-js` ব্যবহার করে; Firebase migration সম্পন্ন নয়।
- `.env.example`-এ `VITE_SUPABASE_URL` ও `VITE_SUPABASE_ANON_KEY` placeholder আছে। Netlify environment variables বাস্তবে সেট করা হয়েছে কি না জানা নেই।
- Signup/login/SMS OTP live test করা হয়নি; Supabase project configuration ও SMS provider সেটআপ প্রয়োজন।
- Service-role key, admin PIN বা payment secret frontend `VITE_` variable-এ রাখা যাবে না।

## সেকশন ৪ — Database, financial logic ও authorization

- Static checks schema/migrations, RLS, wallet ledger idempotency, task reward RPC, withdrawal review, referral attribution ও admin controls-এর উপস্থিতি যাচাই করেছে।
- Static presence check live SQL correctness বা production database-এ migration সফল হওয়ার প্রমাণ নয়।
- Live migration, RLS adversarial tests, wallet arithmetic/concurrency tests এবং referral end-to-end tests চালানো হয়নি।
- Production database-এ migration চালানোর আগে backup এবং `DATABASE-MIGRATION-PLAN-BN.md` অনুসরণ করতে হবে।

## সেকশন ৫ — PWA / Android

- PWA manifest, icons, service worker ও Capacitor configuration ফাইল উপস্থিত।
- PWA installability বাস্তব Android/Chrome-এ পরীক্ষা করা হয়নি।
- Signed APK তৈরি, APK installation, App Links / Digital Asset Links এবং referral install attribution live test হয়নি।

## পরবর্তী কাজের অগ্রাধিকার

1. Netlify Deploy log থেকে install/build error সংগ্রহ করুন; অথবা network-সক্ষম build environment-এ `npm ci`/`npm install` সম্পন্ন করুন।
2. Dependencies install হওয়ার পর `npm run typecheck`, `npm run build`, `npm run validate:static` চালান; প্রকৃত compile error থাকলে ঠিক করুন।
3. স্থির Supabase/Firebase architecture সিদ্ধান্ত নিন। এই ZIP Supabase-based; Firebase-এ বদলাতে হলে আলাদা migration implementation ও testing দরকার।
4. Staging database-এ migration, auth, RLS, referral, task reward ও withdrawal tests চালান।
5. Android/PWA বাস্তব ডিভাইসে পরীক্ষা করে release ZIP/APK প্রস্তুত করুন।

## চূড়ান্ত অবস্থা

**Static source/config checks: PASS (85/85).**  
**Dependency install: BLOCKED / timeout.**  
**Production build: NOT VERIFIED.**  
**Live backend / Netlify / Android end-to-end: NOT RUN.**

এই ZIP-কে এখনো production-ready real-money earning platform বলা যাবে না।
