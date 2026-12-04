# হাত খরচ — আপডেটেড প্যাকেজের অবস্থা

## এই ZIP-এ আছে
- বর্তমান React/Vite সোর্স ও Neon Blue / Crystal Glass UI
- Supabase baseline schema ও migrations (`supabase/schema.sql`, `supabase/migrations/`)
- PWA manifest, service worker ও app icons
- বিদ্যমান Admin Dashboard: users, tasks, activation requests, withdrawals, referrals, support, support links
- Splash screen-এর স্থায়ী Install App বাটন সরানো হয়েছে; “শুরু করুন” বাটনে দ্রুত দুইবার ক্লিক করলে browser install prompt চাওয়া হয়।

## গুরুত্বপূর্ণ সীমাবদ্ধতা
- ব্রাউজার `beforeinstallprompt` ইভেন্ট না দিলে ওয়েবসাইট কোড দিয়ে জোর করে native install prompt দেখানো যায় না।
- Admin Dashboard-এ থাকা সব বোতাম চালাতে হলে Supabase schema ও সংশ্লিষ্ট migrations প্রয়োগ করতে হবে এবং প্রথম admin account-কে নিরাপদভাবে `admin` role দিতে হবে।
- Referral relationship tracking আছে, কিন্তু schema-তে বর্ণিত/স্ক্রিনে দেখানো কমিশন সেটিংস স্বয়ংক্রিয়ভাবে তৈরি হয়—এমন ধরে নেবেন না। টাকা-সংক্রান্ত commission, activation fee এবং withdrawal fee live ব্যবহার করার আগে server-side SQL/RPC-তে implement ও test করতে হবে।
- `VITE_SUPABASE_URL` এবং `VITE_SUPABASE_PUBLISHABLE_KEY` আপনার Supabase project-এর মান দিয়ে Netlify-তে সেট করে নতুন deploy করতে হবে। Secret/service_role key কখনো frontend-এ দেবেন না।
- Live Supabase credentials ছাড়া authentication, SMS OTP, wallet, admin RPC বা cross-device data-কে live-tested বলা যায় না।

## প্রস্তাবিত সেটআপ ক্রম
1. Supabase SQL Editor-এ `supabase/schema.sql` একবার review করে প্রয়োগ করুন।
2. এরপর migrations-গুলো তাদের উদ্দেশ্য ও schema-এর সঙ্গে মিলিয়ে ক্রমানুসারে প্রয়োগ করুন; আগে baseline-এর সঙ্গে duplicate table/function আছে কি না যাচাই করুন।
3. Supabase Auth-এর Phone OTP চালু করতে SMS provider লাগতে পারে; Free plan নিজে থেকে SMS delivery বিনামূল্যে নিশ্চিত করে না।
4. Netlify environment variables সেট করে fresh deploy দিন।
5. নতুন test account, referral, task reward, activation এবং withdrawal flow দিয়ে পরীক্ষা করুন; real payment শুরু করার আগে server-side safeguards যাচাই করুন।
