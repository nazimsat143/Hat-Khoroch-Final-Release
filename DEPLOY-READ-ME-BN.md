# হাত খরচ — Netlify আপলোডের আগে গুরুত্বপূর্ণ কথা

## কী করা হয়েছে
- প্রথম স্ক্রিনের শিরোনাম “হাত খরচ” করা হয়েছে; প্রকল্পের অভ্যন্তরীণ নাম Earn App থাকতে পারে।
- PWA manifest, SVG অ্যাপ আইকন, service worker এবং Install App বোতাম যোগ করা হয়েছে।
- Android Chrome-এ সাইটটি HTTPS-এ চালু হলে সমর্থিত ক্ষেত্রে ইনস্টল প্রম্পট আসবে। ইনস্টল করা অ্যাপ standalone মোডে খুলবে।

## Netlify-তে ZIP আপলোড করলেই কি সরাসরি চলবে?
এটি Vite/React source project, আগে build করতে হয়। Netlify-তে Build command `npm run build` এবং Publish directory `dist` সেট করুন; environment variables যোগ করুন। ZIP-এ `dist` তৈরি করা নেই।

## Supabase/Auth
`.env.example`-এর `VITE_SUPABASE_URL` ও `VITE_SUPABASE_PUBLISHABLE_KEY`-এ নিজের Supabase Project URL ও publishable/anon key দিন। `supabase/schema.sql` এবং নতুন খালি প্রকল্পের জন্য README-তে দেওয়া migration ক্রম অনুসরণ করুন। কোনো service-role key ব্রাউজার/Netlify frontend env-এ দেবেন না।

## OTP সম্পর্কে নিরাপত্তা
ইচ্ছাকৃতভাবে কোনো স্থায়ী/default OTP (যেমন 123456) রাখা হয়নি। এটি দিলে যে কেউ অন্যের নম্বরের অ্যাকাউন্ট খুলতে বা পাসওয়ার্ড বদলাতে পারে। বিনা খরচে শুরু করতে চাইলে Supabase-এ phone SMS OTP বাধ্যতামূলক না করে ফোন+পাসওয়ার্ড Auth ব্যবহার করা যেতে পারে, তবে তাতে ফোন নম্বর সত্যিকারের মালিকের কি না যাচাই হয় না। Google login-এর জন্য Google OAuth provider এবং redirect URL কনফিগার করতে হবে।

## সীমাবদ্ধতা
- PWA ইনস্টল অ্যাপের মতো চলে, কিন্তু Play Store-এ প্রকাশিত native APK নয়। ব্যবহারকারীর ডিভাইস/ব্রাউজার ইনস্টল-সাপোর্ট নিয়ন্ত্রণ করে।
- রেফারেল লিংক নতুন ব্যবহারকারীকে একই hosted app-এর signup route-এ নিয়ে যেতে পারে; আলাদা APK/সরাসরি background install করাতে পারে না।
- লাইভ Supabase credentials না থাকায় real signup/login, Google OAuth, referral attribution, database migrations এবং production build end-to-end পরীক্ষা করা হয়নি।

## Production-mode update (2026-10-28)
বর্তমান আপডেটে `শুরু করুন` আর preview bypass-এ যায় না; signup page-এ যায়। Protected pages-এর জন্য authenticated Supabase user লাগে এবং fake preview tasks সরানো হয়েছে। দেখুন `PRODUCTION-MODE-FIX-STATUS-BN.md`।


## আলাদা Native Android App (ফ্রি টুলচেইন)
`NATIVE-ANDROID-FREE-BUILD-BN.md` দেখুন। Admin App-এর আলাদা Capacitor Android source `admin-android-source/`-এ রাখা হয়েছে। এই ZIP-এ APK বাইনারি নেই; APK তৈরি করে হোস্ট করার পরেই ডাউনলোড লিংক কাজ করবে। Netlify শুধু ZIP আপলোড করলেই APK বানায় না।
