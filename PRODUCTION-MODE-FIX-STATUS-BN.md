# হাত খরচ — Production Mode Fix Status

## এই আপডেটে করা হয়েছে
- Splash screen-এর `শুরু করুন` বোতাম আর localStorage preview bypass চালু করে না; এটি বাস্তব signup route-এ যায় এবং `?ref=` থাকলে referral parameter ধরে রাখে।
- Protected dashboard, tasks, wallet, referral, support, profile ও admin routes-এর জন্য authenticated Supabase user প্রয়োজন।
- Preview-only fake task/reward data সরানো হয়েছে, যাতে UI-তে নমুনা balance/reward-কে বাস্তব ডেটা বলে দেখানো না হয়।
- পুরনো `hk_preview_access` localStorage flag splash screen-এ পরিষ্কার করা হয়।
- Supabase project URL এবং publishable client key `.env.production`-এ আছে। Publishable key browser-এ ব্যবহারযোগ্য; service-role key নেই।
- Service Worker source (`public/sw.js`) আছে এবং manifest/icon references বজায় আছে।

## যাচাই
- Static validation: 91/91 passed.
- আগের ব্যবহারকারীর কম্পিউটারে এই source-এর আগের সংস্করণের build সফল হয়েছিল।
- এই পরিবেশে dependency installation timeout হওয়ায় patched source-এর নতুন TypeScript/build check সম্পন্ন করা যায়নি। তাই এই ZIP-কে build-tested production release বলা হচ্ছে না।
- Live Supabase signup/login, Google OAuth, SQL migrations, referral activation bonus, admin approval এবং real device install এখানে চালিয়ে পরীক্ষা করা হয়নি।

## Netlify ও Supabase সম্পর্কে গুরুত্বপূর্ণ
1. এই ZIP হলো source project। Netlify-তে source ZIP drag-drop করলে নিজে থেকে build হয় না। Source project deploy করলে Build command `npm run build`, Publish directory `dist` ব্যবহার করতে হবে; অথবা কম্পিউটারে build করে `dist`-এর ভেতরের ফাইল Netlify Drop-এ দিতে হবে।
2. `.env.production`-এ URL/key থাকলেও Supabase Auth provider, redirect URLs, database schema/migrations, RLS ও admin account ঠিকভাবে সেট করা না থাকলে app পুরোপুরি চলবে না।
3. Supabase database migration ZIP upload করে চালু হয় না; SQL Editor-এ migration পরিকল্পনা অনুযায়ী প্রয়োগ করতে হয়। Production database-এ SQL চালানোর আগে backup ও migration review জরুরি।
4. PWA Install App browser/OS support ও HTTPS-এর ওপর নির্ভর করে। এটি signed APK নয়। Referral URL নতুন user-কে signup page-এ আনতে পারে; সরাসরি APK download চাইলে signed APK build করে HTTPS-এ host করতে হবে। Android নীরবে install অনুমতি দেয় না।
5. Google login-এর জন্য Supabase-এ Google provider credentials এবং site/callback URLs কনফিগার করতে হবে। Phone OTP signup-এর জন্য Supabase phone provider ও SMS provider/settings দরকার।

## পরবর্তী কম্পিউটার ধাপ
Project root-এ:
- `npm.cmd install`
- `npm.cmd run typecheck`
- `npm.cmd run build`
- `npm.cmd run validate:static`

Build সফল হলে `dist` folder deploy করুন। Live workflow test চালাবেন না যতক্ষণ না dedicated test accounts এবং explicit confirmation প্রস্তুত আছে।
