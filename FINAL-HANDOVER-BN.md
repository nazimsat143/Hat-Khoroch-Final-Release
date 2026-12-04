# Earn App — Final Handover (বাংলা)

## এই প্যাকেটে যা আছে
- আগের Neon Blue / Crystal Glass UI ও নেভি `#02091F` থিম অপরিবর্তিত।
- Supabase schema এবং activation/withdrawal ও task workflow migrations।
- In-app Admin Dashboard: users, tasks, activation requests, manual withdrawals, one-level referrals, support, settings।
- নতুন `admin_set_user_banned` RPC: কেবল server-verified admin ব্যবহার করতে পারবে; নিজেকে বা অন্য admin-কে suspend করা যাবে না; প্রতিটি পরিবর্তন audit_logs-এ লেখা হয়।
- নতুন migration: `supabase/migrations/20261023_admin_user_controls.sql`।
- `scripts/validate-static.mjs` static validation: 59/59 checks passed (এই রান-এ পুনরায় যাচাই করা হয়েছে)।
- `CURRENT-VALIDATION-REPORT-BN.md` সর্বশেষ যাচাই, বাধা ও পরবর্তী কাজের বাস্তব অবস্থা।

## Referral নীতি
এই প্যাকেটে কেবল direct/one-level referral attribution ও monitoring আছে। কমিশনের হার, eligibility, payout/cancel rules ব্যবসায়িকভাবে নির্ধারিত না হওয়ায় কোনো স্বয়ংক্রিয় referral commission credit চালু করা হয়নি।

## আপনার কম্পিউটারে একবারে করার ক্রম
1. ZIP extract করুন।
2. Node.js LTS ইনস্টল থাকলে প্রজেক্ট ফোল্ডারে terminal খুলুন।
3. `npm install`
4. `.env.example` দেখে `.env` তৈরি করে Supabase URL এবং anon/publishable key দিন। কোনো service-role key client-এ দেবেন না।
5. নতুন Supabase project-এ `supabase/schema.sql` চালান। আগে schema চালানো থাকলে সব migration ক্রমানুসারে চালান, বিশেষ করে `20261023_activation_support_withdrawal.sql`, `20261023_task_workflow_security.sql`, `20261023_admin_user_controls.sql`। একই SQL পুনরায় চালানোর আগে migration status যাচাই করুন।
6. নিরাপদ trusted-admin provisioning পদ্ধতিতে প্রথম admin role সেট করুন; public signup থেকে role পরিবর্তনের অনুমতি দেবেন না।
7. `npm run typecheck`
8. `npm run validate:static`
9. `npm run build`
10. Auth, activation, task submit/review, wallet ledger, withdrawal reject/paid, referral visibility এবং ban/unban staging data দিয়ে পরীক্ষা করুন।
11. Android build-এর জন্য Android Studio/JDK/SDK সেটআপ করে `npm run android:add` (শুধু প্রথমবার), `npm run android:sync`, তারপর Android Studio থেকে APK build করুন।

## যাচাইয়ের সীমা
এই প্যাকেট তৈরি করার সময় `node scripts/validate-static.mjs` চালানো হয়েছে: **59/59 passed**। ZIP integrity-ও পাস করেছে। `npm install` সময়সীমার মধ্যে শেষ হয়নি এবং offline cache-এ প্রয়োজনীয় package নেই; তাই TypeScript typecheck, production build, Supabase live migration/RLS test এবং APK build সম্পন্ন বা নিশ্চিত করা যায়নি। বিস্তারিত `CURRENT-VALIDATION-REPORT-BN.md`-এ আছে।

## Production-এর আগে অবশ্যই
- staging Supabase-এ migrations চালিয়ে RLS ও RPC permissions পরীক্ষা করুন।
- activation payment হাতে যাচাই না করে approve করবেন না।
- provider-এ withdrawal transfer সম্পন্ন ও যাচাই করার পরেই Paid চাপুন।
- commission rate ও eligibility নির্ধারণ না হওয়া পর্যন্ত referral commission চালু করবেন না।
- audit logs, backups, privacy/terms এবং real-device QA যাচাই করুন।
