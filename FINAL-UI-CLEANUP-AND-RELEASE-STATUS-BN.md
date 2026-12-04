# হাত খরচ — UI Cleanup ও Release Status

## UI পর্যালোচনার ফল
- অ্যাপের `src`, `public` এবং `index.html` UI source-এ “demo”, “trial”, “পরীক্ষামূলক” বা “ডেমো ভার্সন” ধরনের দৃশ্যমান লেবেল অনুসন্ধান করা হয়েছে; কোনো matching label পাওয়া যায়নি।
- Neon Blue & Crystal Glass স্টাইল, Splash screen, “শুরু করুন” entry point, referral query capture এবং PWA install prompt flow রাখা হয়েছে।
- Signup/Login screens-এ form switching-এর জন্য route links রয়েছে; authentication implementation Supabase configuration-এর ওপর নির্ভরশীল।
- Referral, wallet, withdrawal, task workflow এবং Admin Panel-এর কোড ও database migrations প্যাকেজে রয়েছে। এগুলোর live end-to-end operation এই static review দিয়ে প্রমাণিত হয় না।

## স্বয়ংক্রিয় যাচাই
- `node scripts/validate-static.mjs`: **85/85 static checks passed**।
- মূল ZIP integrity check: passed।
- Dependencies install করা হয়নি; তাই TypeScript typecheck, Vite production build এবং browser runtime test এই পরিবেশে সম্পন্ন হয়নি।

## Deploy করার আগে বাধ্যতামূলক
1. নতুন/নির্ধারিত Supabase project তৈরি করে SQL migrations পরিকল্পিত ক্রমে review ও apply করুন। Production database-এ blind migration চালাবেন না।
2. Netlify Environment Variables-এ `VITE_SUPABASE_URL` এবং `VITE_SUPABASE_PUBLISHABLE_KEY` বসান। `service_role` key বা payment secret কখনো frontend-এ দেবেন না।
3. Supabase Phone Auth/SMS OTP settings, profile creation trigger/policies এবং admin role নিরাপদে configure করুন।
4. Dependencies install করে `npm run typecheck`, `npm run build`, এবং staging-এ signup/login/referral/task/wallet/withdrawal/admin end-to-end tests চালান।
5. বাস্তব payment integration না হওয়া পর্যন্ত withdrawals manual verification workflow হিসেবেই থাকবে।

## গুরুত্বপূর্ণ অবস্থা
এই ZIP হলো UI-cleanup ও static-validation পাস করা source package; Supabase credentials, live deployment এবং full runtime/end-to-end tests ছাড়া একে সম্পূর্ণ production-ready বলে ঘোষণা করা যাবে না।
