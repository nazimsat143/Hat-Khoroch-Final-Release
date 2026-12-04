# ধাপ ৯ — Referral Share Fix ও যাচাই

তারিখ: ২৭ অক্টোবর ২০২৬

## এই ধাপে করা পরিবর্তন
- Referral পেজে Android APK URL থাকলে আগের share action `url: apkUrl || url` ব্যবহার করত। এতে শেয়ার করা মূল URL APK-তে চলে যেত এবং `?ref=...` referral attribution হারানোর ঝুঁকি ছিল।
- এখন share action-এর মূল URL সবসময় অ্যাপের referral URL (`/?ref=...`)। APK URL থাকলে সেটি শেয়ার বার্তার অতিরিক্ত পাঠ্য হিসেবে থাকে।
- এতে নতুন ব্যবহারকারী referral query-সহ অ্যাপ খুলতে পারে; তবে প্রকৃত referral attribution সফল কি না তা Supabase-এ live signup পরীক্ষা করে নিশ্চিত করতে হবে।

## যাচাই
- `node scripts/validate-static.mjs`: 85/85 passed, 0 failed.
- ZIP archive integrity: verified separately with `unzip -t`.
- TypeScript / production build: এখনও যাচাই হয়নি, কারণ `node_modules` নেই এবং dependency install এই পরিবেশে আগে সময়সীমার মধ্যে শেষ হয়নি।
- Supabase migration/RLS, phone OTP, Google OAuth, reward ledger এবং live referral attribution: live test বাকি।

## সতর্কতা
এই পরিবর্তন referral link share-এর client-side bug ঠিক করে। এটি referral bonus auto-credit বা live backend validation সম্পন্ন হওয়ার প্রমাণ নয়। Production deploy-এর আগে build ও Supabase staging test আবশ্যক।
