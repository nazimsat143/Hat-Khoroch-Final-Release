# হাত খরচ — Netlify + Supabase + Admin/User APK Release Guide
তারিখ: 2026-10-28

## আগে গুরুত্বপূর্ণ বাস্তব অবস্থা
এই ZIP হলো source project। ZIP integrity পরীক্ষা করা হয়েছে, কিন্তু এই পরিবেশে `npm install`, `npm run build`, Netlify deploy, live Supabase tests, Android SDK/Gradle build, APK signing বা বাস্তব ফোনে পরীক্ষা করা হয়নি। তাই একে production-verified release বা APK-সহ ZIP বলা যাবে না।

## Netlify-তে কী আপলোড করবেন
1. ZIP-টি extract/unzip করুন।
2. Netlify-তে project folder deploy/build করার জন্য build command `npm run build` এবং publish directory `dist` ব্যবহার করুন।
3. Netlify UI যদি manual drag-and-drop deploy চায়, source ZIP সরাসরি deploy নয়—প্রথমে build output `dist` তৈরি করতে হবে। Build settings সহ Netlify Git deploy-এ repository connect করা যায়, অথবা স্থানীয়/cloud build থেকে `dist` deploy করা যায়।
4. `public/admin-app/` এবং `public/admin-download/` Vite build-এর সময় `dist/admin-app/` এবং `dist/admin-download/`-এ কপি হওয়ার কথা। Deploy-এর পরে নিচের পাথগুলো পরীক্ষা করুন:
   - `/admin-app/`
   - `/admin-download/`
5. SPA fallback মূল User App-এর জন্য রাখা আছে। Static admin paths-ও build output-এ আছে কি না deploy-এর পরে নিশ্চিত করুন।

## Supabase configuration
- Frontend-এ শুধু Project URL এবং publishable/anon key ব্যবহার করুন।
- `service_role` বা secret key কখনো `.env.production`, Vite `VITE_*`, Admin App JavaScript বা public repository-তে দেবেন না।
- Netlify build environment variables হিসেবে `VITE_SUPABASE_URL` এবং `VITE_SUPABASE_PUBLISHABLE_KEY` সেট করুন; source `.env.production`-এ থাকা মানগুলোর সঙ্গে মিলিয়ে নিন।
- Supabase-এ SQL schema ও migrations README/`supabase/migrations/`-এর নির্ধারিত ক্রমে চালাতে হবে।
- Phone provider, phone+password sign-in, confirmation policy, redirect URLs এবং Google provider (যদি ব্যবহার করেন) আলাদাভাবে কনফিগার করুন।
- Admin App-এ লগইন করতে Supabase Auth-এ বিদ্যমান অ্যাকাউন্ট থাকা এবং `profiles.role = 'admin'` সার্ভারে অনুমোদিত হওয়া প্রয়োজন। Frontend-এ role বদলে admin হওয়া যাবে না।
- সব Admin RPC function, table grants ও RLS policies বাস্তবে পরীক্ষা না করে live আর্থিক অপারেশন চালাবেন না।

## Admin App এবং User App download/install
- `/admin-download/` বর্তমানে একটি নির্দেশনা/landing page; এটি নিজে APK তৈরি করে না।
- `/admin-app/` হলো web/PWA admin interface; এটি native APK নয়।
- User App-এর referral page-এ APK URL যোগ করার field/setting থাকলেও, সেটিতে একটি বাস্তব `.apk` file-এর HTTPS URL না দেওয়া পর্যন্ত download কাজ করবে না।
- Netlify deploy নিজে Android APK তৈরি করে না।
- Native APK তৈরির জন্য Android build environment (JDK, Android SDK, Gradle/Capacitor) বা উপযুক্ত cloud build দরকার। Build, signing এবং install test শেষ হলে APK-কে HTTPS hosting-এ রাখতে হবে এবং সেই URL Admin App settings ও User App settings-এ বসাতে হবে।
- Android সরাসরি web link থেকে APK নীরবে ইনস্টল করে না; ব্যবহারকারীকে download ও Android-এর install confirmation দিতে হবে।
- Full-screen native app-এ browser address bar থাকে না। TWA ব্যবহার করলে verified Digital Asset Links দরকার; Capacitor native app-এ native shell ও build configuration দরকার।

## Admin App-এর বর্তমান API/schema নির্ভরতা
Admin web app যে টেবিল/ফাংশন ব্যবহার করে সেগুলোর নাম ZIP-এর `public/admin-app/app.js`-এ আছে। SQL migrations-এর সঙ্গে প্রত্যেকটি table/column/RPC মিলিয়ে নিন। কোনো টেবিল/কলাম/RPC অনুপস্থিত হলে সংশ্লিষ্ট screen কাজ নাও করতে পারে। UI-তে কোনো error না দেখালেও live test জরুরি।

## আর্থিক নিয়ম
৳100 activation fee থেকে referrer-কে ৳75 এবং সাইটের অংশ ৳25 দেওয়ার নিয়ম বাস্তবায়িত থাকলেও তা backend ledger-এ যাচাই করতে হবে। Withdrawal-এর 25% commission, provider fee, user net amount, refund, duplicate request, rounding এবং payout reconciliation আলাদাভাবে পরীক্ষা করুন। UI-তে দেখানো সংখ্যাকে verified profit ধরে নেবেন না; actual ledger ও settlement মিলিয়ে হিসাব করুন।

## Release checklist (PASS/FAIL/NOT RUN)
- [ ] `npm ci` বা `npm install`
- [ ] `npm run typecheck`
- [ ] `npm run validate:static`
- [ ] `npm run build`
- [ ] Netlify deploy succeeds
- [ ] `/admin-app/` loads and login rejects non-admin accounts
- [ ] `/admin-download/` loads and clearly indicates APK availability
- [ ] Supabase migrations applied in correct order
- [ ] RLS checks: ordinary user cannot read/change admin data
- [ ] Activation approval updates status and ledger exactly once
- [ ] Task approval credits reward exactly once
- [ ] Referral activation credits one-level bonus exactly once
- [ ] Withdrawal fees/net amount and refund logic verified
- [ ] Native User APK built, signed, installed and tested
- [ ] Native Admin APK built, signed, installed and tested
- [ ] APK URLs and referral attribution tested on real Android device

## User interface preservation
The request is to preserve the existing User App interface. This guide does not authorize redesigning or replacing User App screens. Review the source diff before release and smoke-test all User App routes.
