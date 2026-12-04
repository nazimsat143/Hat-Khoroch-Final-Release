# হাত খরচ — বর্তমান কাজের অবস্থা (২৮ অক্টোবর ২০২৬)

## এই সোর্সে যাচাই করা হয়েছে
- Static validation: 91/91 checks passed.
- Netlify build config: `npm run build`, publish directory `dist`, SPA fallback আছে।
- Production splash থেকে preview-access bypass সরানো হয়েছে; UI source-এ পুরোনো Firebase/preview banner text পাওয়া যায়নি।
- Supabase URL ও publishable key configuration file আছে; service-role key source env-এ নেই।
- Referral link generator UI ও activation-approval-এ one-level referral bonus-এর migration source আছে।

## এখনও সম্পন্ন বলে ঘোষণা করা যাবে না
- এই প্যাকেজের TypeScript check ও production build: dependency install timeout হওয়ায় চালানো যায়নি।
- Supabase schema/migrations live database-এ প্রয়োগ হয়েছে কি না: যাচাই করা হয়নি।
- Live signup/login, Google OAuth, admin authorization, wallet/ledger, task reward, withdrawal এবং referral end-to-end: যাচাই করা হয়নি।
- Signed User APK / Admin APK: এই ZIP থেকে তৈরি বা device-এ ইনস্টল পরীক্ষা করা হয়নি।

এই ZIP-কে source update হিসেবে ধরুন, production-tested release হিসেবে নয়।
