# Earn App ZIP Update Report (বাংলা)

## এই আপডেটে যা যোগ/পরিবর্তন করা হয়েছে

- `supabase/diagnostics/inspect_current_database.sql`: বিদ্যমান public tables/RLS, columns, policies ও foreign keys দেখার জন্য read-only SQL query-সমূহ। প্রতিটি query আলাদা করে চালাতে হবে।
- `DATABASE-MIGRATION-PLAN-BN.md`: বর্তমান Supabase-এর চারটি দেখা টেবিল এবং source schema-র পার্থক্য, নিরাপদ inspection ধাপ, প্রাথমিক migration dependency order এবং production safety নির্দেশনা।
- `scripts/validate-static.mjs`: নতুন diagnostic file ও migration plan-এর উপস্থিতি/সতর্কতা যাচাই করার অতিরিক্ত চারটি static assertion।

## যাচাইয়ের ফলাফল

- Static validation: **84/84 passed**.
- ZIP-এর source file গুলো রাখা হয়েছে; UI/source structure ইচ্ছাকৃতভাবে বদলানো হয়নি।
- `npm install` নির্ধারিত সময়ের মধ্যে শেষ হয়নি; তাই `npm run typecheck` ও `npm run build` যাচাই করা যায়নি।
- Supabase SQL/Migration এই আপডেটের অংশ হিসেবে চালানো হয়নি।
- Live OTP, reward/withdrawal integration test এবং APK build চালানো হয়নি। APK কাজটি স্থগিত।

## গুরুত্বপূর্ণ

এই আপডেটটি safe database inspection ও migration planning যোগ করে; এটি নিজে থেকে production database পরিবর্তন করে না। বর্তমান Supabase schema-র কলাম/RLS ফলাফল না দেখে migration চালানো উচিত নয়।
