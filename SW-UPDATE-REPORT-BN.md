# Service Worker আপডেট রিপোর্ট

তারিখ: 2026-10-28

## পরিবর্তন
- Service Worker cache version `hat-khoroch-shell-v3` করা হয়েছে যাতে আগের shell cache নিরাপদে প্রতিস্থাপিত হয়।
- `activate` ইভেন্টে শুধু `hat-khoroch-shell-*` নামের পুরোনো app-shell cache মুছে ফেলা হয়; অন্য অ্যাপ/সাইটের cache মুছে ফেলা হয় না।
- Navigation request network-first; নেটওয়ার্ক না থাকলে cached `/` app shell ব্যবহার করে।
- Cache-এ রাখা হয়েছে শুধু নির্দিষ্ট shell asset ও `/assets/` ফাইল। একই origin-এর যেকোনো GET response নির্বিচারে cache করা হয় না।

## যাচাই
- `node --check public/sw.js`: পাস
- `scripts/validate-static.mjs`: 88/88 পাস
- ZIP-এর এই আপডেটের পরে পূর্ণ `npm run build` পুনরায় চালানো যায়নি: dependency installation environment-এ timeout হয়েছে। পূর্বে ব্যবহারকারীর Windows কম্পিউটারে build সফল হয়েছিল, কিন্তু এই Service Worker পরিবর্তনের পরে নতুন build-এর ফলাফল হিসেবে সেটিকে দাবি করা হচ্ছে না।

## গুরুত্বপূর্ণ সীমা
এই রিপোর্ট PWA shell caching-এর কোড যাচাই করে। Netlify deployment, browser install prompt, Supabase authentication, referral payout বা live wallet workflow-এর বাস্তব end-to-end পরীক্ষা এটি প্রমাণ করে না। Live workflow test চালাতে হলে আলাদা dedicated test account এবং ব্যবহারকারীর স্পষ্ট অনুমতি দরকার।
