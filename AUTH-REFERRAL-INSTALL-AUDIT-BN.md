# Earn App — Login, Signup, Forgot Password, Referral & Install Audit

তারিখ: 2026-10-25

## ZIP-এ দেখা বর্তমান আচরণ

- `src/pages/Login.tsx`: `supabase.auth.signInWithPassword({ phone, password })` ব্যবহার করে। বাংলাদেশি ফোন নম্বরকে E.164 ফরম্যাটে স্বাভাবিক করার চেষ্টা আছে। Forgot Password বর্তমানে `signInWithOtp` এবং `verifyOtp` ব্যবহার করে, অর্থাৎ SMS OTP-নির্ভর।
- `src/pages/Register.tsx`: `AuthContext.signUp()` কল করে এবং পরে SMS OTP যাচাইয়ের UI দেখায়।
- `src/context/AuthContext.tsx`: Supabase Phone + Password signup/signin ব্যবহার করে। Signup সফলভাবে OTP ছাড়া কাজ করবে কি না তা Supabase Auth-এর Phone confirmation সেটিংস ও প্রকৃত প্রজেক্ট কনফিগারেশনের ওপর নির্ভরশীল।
- `src/pages/Referral.tsx`: লিংক তৈরি করে `${window.location.origin}/register?ref=...`; APK URL থাকলে সেটিও শেয়ার করে। বর্তমান কোড নিজে থেকে APK তৈরি বা ইনস্টল করাতে পারে না।
- `netlify.toml`: SPA fallback redirect আছে; এটি নিজে PWA install prompt বা Android APK সরবরাহ করে না।
- `index.html`: manifest বা service worker registration এই ফাইলে নেই।

## ব্যবহারকারীর অনুরোধের নিরাপত্তা/প্ল্যাটফর্ম সীমা

1. সবার জন্য স্থির/default PIN দিয়ে অন্যের password reset করা অনিরাপদ; এমন master PIN যোগ করা হবে না। নিরাপদ বিকল্প: ফোন নম্বরের মালিকানা যাচাই (SMS OTP), অথবা server-side admin support flow-তে সীমিত-মেয়াদের একবার-ব্যবহারযোগ্য reset code।
2. Phone + password signup-এ OTP বাদ দেওয়া Supabase Auth settings-এ phone confirmation disable করলে কিছু কনফিগারেশনে সম্ভব, কিন্তু এতে ফোনের মালিকানা যাচাই হয় না এবং ভুয়া/অন্যের নম্বর দিয়ে অ্যাকাউন্ট তৈরির ঝুঁকি বাড়ে। Production-এ এটি সিদ্ধান্ত নিয়ে, abuse protection যোগ করে করতে হবে।
3. Netlify/PWA-তে ওয়েবসাইট খুলে এক ক্লিকে নীরবে ইনস্টল করানো যায় না। Browser/OS-কে install prompt দেখানোর অনুমতি দিতে হয় এবং ব্যবহারকারীকে সম্মতি দিতে হয়। iOS/কিছু Android browser-এ আলাদা নির্দেশনা লাগে।
4. Android APK সরাসরি ডাউনলোড লিংক দিতে হলে প্রকৃত signed APK তৈরি ও HTTPS-এ হোস্ট করা আবশ্যক। Referral URL একটি install/download page-এ যেতে পারে; লিংক ক্লিক করেই নীরবে APK install করানো Android নিরাপত্তা নীতিতে অনুমোদিত নয়।

## পরবর্তী নিরাপদ কাজ

- Supabase Auth Phone provider, phone confirmation, password policy ও rate limits যাচাই।
- `users`/`profiles` schema mismatch এবং referral relationship trigger/RLS যাচাই।
- Reset flow-এর জন্য SMS recovery অথবা trusted server-side one-time recovery implementation বেছে নেওয়া।
- PWA manifest, যথাযথ icons, service worker ও install prompt যোগ করে browser install behavior পরীক্ষা করা।
- APK তৈরি হলে signed artifact host করে referral link থেকে download path পরীক্ষা করা।
- `npm run typecheck`, `npm run build`, real Supabase auth/reward tests সফল না হওয়া পর্যন্ত Production-ready ঘোষণা নয়।

## সততা-সংক্রান্ত অবস্থা

এই রিপোর্টটি ZIP-এর সোর্স কোড পর্যালোচনার ভিত্তিতে। Supabase live auth, browser install prompt, build, APK signing বা বাস্তব device test এই audit-এর মাধ্যমে সম্পন্ন হয়নি।
