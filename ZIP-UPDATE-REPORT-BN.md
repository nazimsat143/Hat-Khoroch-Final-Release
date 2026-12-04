# ZIP আপডেট রিপোর্ট — ২৭ অক্টোবর ২০২৬

## সম্পন্ন
- ব্যবহারকারীর দেওয়া Supabase Project URL `.env.production`-এ যোগ করা হয়েছে।
- ব্যবহারকারীর দেওয়া client-side Publishable key `VITE_SUPABASE_ANON_KEY`-এ যোগ করা হয়েছে।
- Supabase config status নোট যোগ করা হয়েছে।
- বিদ্যমান Login, Sign Up, SMS OTP, Google OAuth, Task, Wallet, Referral, Admin এবং SQL/migration ফাইল রাখা হয়েছে।
- `npm run validate:static`: 85/85 checks passed.

## এখনও নিশ্চিত নয়
- `npm install` এই পরিবেশে timeout করেছে; তাই `npm run typecheck` এবং `npm run build` সম্পন্ন/পাস হয়েছে বলা যাচ্ছে না।
- Supabase Dashboard-এ phone/SMS provider, Google OAuth credentials/callback URL এবং authorized domains live যাচাই করা হয়নি।
- SQL schema/migrations remote Supabase database-এ চালানো হয়নি; production database-এ অন্ধভাবে SQL চালাবেন না।
- লাইভ SMS OTP, Google OAuth, database RLS, referral/wallet/withdrawal workflow এবং Netlify deploy পরীক্ষা করা হয়নি।

## Netlify
ZIP-এ `.env.production` রাখা হয়েছে, কিন্তু Netlify build environment-এ একই `VITE_SUPABASE_URL` ও `VITE_SUPABASE_ANON_KEY` Environment Variables হিসেবে সেট করাই সুপারিশ করা হচ্ছে। Publishable key client bundle-এ দৃশ্যমান হতে পারে; RLS ও policies অবশ্যই সঠিক থাকতে হবে। Service-role/secret key কখনো frontend-এ রাখবেন না।
