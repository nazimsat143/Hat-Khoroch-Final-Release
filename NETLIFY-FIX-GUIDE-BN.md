# হাত খরচ — Netlify Install ও Login/Signup ঠিক করার নির্দেশনা

## 1) Install App বাটন কেন সরাসরি prompt দেখায় না

`beforeinstallprompt` ইভেন্টটি ব্রাউজার নিজে পাঠায়। JavaScript দিয়ে জোর করে এই ইভেন্ট তৈরি করা বা প্রতিটি ব্রাউজারে prompt দেখানো যায় না। ব্রাউজার, PWA install criteria, ইতিপূর্বে dismiss করা, manifest/icon/service worker এবং HTTPS-এর ওপর এটি নির্ভর করে। `public/manifest.webmanifest`, `public/sw.js`, `src/main.tsx` এবং `src/pages/Splash.tsx` এই ZIP-এ আছে।

পরীক্ষা:
1. Netlify deploy-এর URL `https://...netlify.app` দিয়ে খুলুন (HTTPS থাকা জরুরি)।
2. Android-এ Chrome ব্যবহার করুন এবং সাইটটি refresh করুন।
3. Chrome-এর ⋮ মেনুতে `Install app` অথবা `Add to Home screen` থাকলে সেটি বেছে নিন। সব browser-এ একই নাম/প্রম্পট আসে না।
4. সাইটের পুরনো service worker/cache থাকলে Chrome Site settings থেকে site data মুছে URL আবার খুলুন। তারপরও prompt না এলে ব্রাউজার ওই মুহূর্তে prompt সমর্থন/অনুমোদন করছে না।

## 2) Login/Signup-এ “সার্ভার কনফিগারেশন সম্পন্ন হয়নি”

এটি সাধারণত Netlify build-এ Supabase environment variables না থাকার কারণে হয়। শুধু ZIP upload করলে Supabase project স্বয়ংক্রিয়ভাবে তৈরি বা সংযুক্ত হয় না।

Netlify-তে:
1. Site configuration (বা Site settings) → Environment variables খুলুন।
2. দুটি variable যোগ করুন:
   - `VITE_SUPABASE_URL` = আপনার Supabase project-এর Project URL (উদাহরণস্বরূপ `https://xxxx.supabase.co`)
   - `VITE_SUPABASE_PUBLISHABLE_KEY` = একই project-এর publishable/anon key
3. Save করুন এবং **Clear cache and deploy site** / নতুন deploy চালান। Vite-এর `VITE_` variables build-time-এ যোগ হয়; variable যোগ করলেই পুরনো deploy বদলায় না।
4. Supabase Dashboard → Authentication → Providers/Sign In-এ Phone provider চালু আছে কি না, SMS provider এবং phone OTP settings সঠিক কি না যাচাই করুন। এই অ্যাপের বর্তমান signup flow ফোন OTP ব্যবহার করে। SMS provider configure না থাকলে signup verification ব্যর্থ হতে পারে।
5. অ্যাপের প্রয়োজনীয় SQL schema/migrations ওই একই Supabase project-এ চালানো হয়েছে কি না নিশ্চিত করুন। `profiles` table ও RLS policy অনুপস্থিত/ভুল হলে auth সফল হলেও profile/dashboard/referral-এর অংশ ব্যর্থ হতে পারে।

**নিরাপত্তা:** `service_role` key কখনো Netlify frontend `VITE_` variable-এ দেবেন না। শুধু project URL ও public anon/publishable key ব্যবহার করুন।

## 3) Referral link

লিংকে `?ref=REFERRER_CODE` থাকলে Splash সেটি localStorage-এ রেখে Register route-এ পাঠায়। কিন্তু referral সম্পর্কটি ডেটাবেসে নিশ্চিত করতে Supabase signup-এর `referral_code` metadata-কে গ্রহণ করে server-side/database trigger বা নিরাপদ backend logic দিয়ে profiles/referrals table-এ সংরক্ষণ করতে হবে। কেবল browser localStorage দিয়ে বিভিন্ন ফোনের referral ও balance এক Admin Panel-এ একত্র করা যায় না।

## 4) যাচাইয়ের সীমা

এই ZIP-এ UI/স্থির কনফিগারেশন আপডেট করা হয়েছে; এখানে আপনার Netlify/Supabase account access নেই। তাই live login, SMS delivery, database policies, install prompt বা cross-device referral পরীক্ষা করা হয়েছে বলে ধরে নেবেন না। Environment variables ও SQL ঠিক করার পর live test করতে হবে।
