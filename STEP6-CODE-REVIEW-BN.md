# Step 6 — কোড রিভিউ ও নিরাপত্তা আপডেট

## এই ধাপে করা কাজ
- `admin_review_activation_request`-এ অতিরিক্ত সার্ভার-সাইড যাচাই যোগ করা হয়েছে: নিষিদ্ধ (`is_banned=true`) অ্যাকাউন্টের অ্যাক্টিভেশন ফি অনুমোদন করতে গেলে `banned_user_cannot_be_activated` error দিয়ে পুরো review transaction বন্ধ হবে।
- একই নিয়ম `supabase/schema.sql` (নতুন প্রকল্প) এবং `supabase/migrations/20261023_activation_support_withdrawal.sql` (আগের প্রকল্প আপডেট) — দুই জায়গাতেই রাখা হয়েছে।
- Static validator-এ এই নিরাপত্তা নিয়মের পরীক্ষা যোগ হয়েছে।
- ডিজাইন/CSS/রং/পেজ লেআউট পরিবর্তন করা হয়নি।

## যাচাইয়ের ফলাফল
- Static checks: **42/42 PASS**।
- ZIP integrity: তৈরি করা release ZIP-এ `unzip -t` চালিয়ে যাচাই করতে হবে; ফলাফল release handover-এ লিখতে হবে।
- পূর্ণ TypeScript typecheck/Vite production build এখনও যাচাই করা যায়নি: `npm install --ignore-scripts --no-audit --no-fund` 120 সেকেন্ডে timeout হয়েছে।
- Live Supabase database-এ migration চালানো বা বাস্তব payment/withdrawal/task flow পরীক্ষা করা হয়নি।

## এখনও বাকি (সার্ভার/ব্যবসায়িক সিদ্ধান্ত/পরিবেশ নির্ভর)
1. Referral commission-এর পরিমাণ ও eligibility rule নির্দিষ্ট করে secure server-side commission/ledger workflow তৈরি ও staging-এ পরীক্ষা। বর্তমান কোড referral attribution/count দেখায়, কিন্তু commission credit সম্পূর্ণ নয়।
2. Supabase project config, Phone OTP provider, RLS/migrations apply এবং live tests।
3. Android SDK/Gradle পরিবেশে APK build, install ও device test।
4. Profile notification settings এখনও placeholder; বাস্তব notification workflow নয়।
5. Activation fee bKash/Nagad/Rocket-এর receipt/TrxID অ্যাডমিন নিজে যাচাই করবেন; automatic payment gateway নেই।

## গুরুত্বপূর্ণ
এটি source-code security patch; production-ready বা live-tested release-এর প্রমাণ নয়। Production-এ চালানোর আগে database backup, migration review এবং staging test আবশ্যক।
