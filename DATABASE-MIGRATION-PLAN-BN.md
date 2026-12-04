# Earn App — Supabase Database Check & Migration Plan (বাংলা)

## গুরুত্বপূর্ণ অবস্থা

আপনি নিশ্চিত করেছেন `hat-khoroch` Supabase প্রজেক্টটি নতুন এবং `public` schema-তে কোনো base table নেই। সেই কারণে এই ZIP-এ baseline schema ও migrations চালানোর ক্রম দেওয়া হয়েছে। অন্য কোনো data/table যোগ হয়ে থাকলে আগে থামুন, backup নিন এবং schema তুলনা করুন।

**নতুন প্রজেক্টে হলেও একসঙ্গে সব SQL পেস্ট করবেন না।** প্রতিটি ফাইল আলাদা query হিসেবে চালান এবং সফলতার পরেই পরের ফাইলে যান।

## নিরাপদ যাচাই

`supabase/diagnostics/inspect_current_database.sql` ফাইলে চারটি read-only query আছে:

1. public টেবিল ও RLS status
2. সব টেবিলের কলাম
3. RLS policies
4. foreign keys

SQL Editor-এ **একবারে একটি query section** কপি করে চালান। এগুলো metadata পড়ে, কোনো row/table পরিবর্তন করে না। ফলাফল সংরক্ষণ করে সোর্স Schema-র সঙ্গে তুলনা করতে হবে।

## প্রস্তাবিত Migration ক্রম — তুলনা ও backup-এর পরেই

1. `supabase/schema.sql` — শুধু যদি existing schema-র সঙ্গে নিরাপদে মেলানো হয় এবং conflict সমাধান করা হয়।
2. `supabase/migrations/20261023_activation_support_withdrawal.sql`
3. `supabase/migrations/20261023_task_workflow_security.sql`
4. `supabase/migrations/20261023_admin_user_controls.sql`
5. `supabase/migrations/20261023_security_hardening.sql`
6. `supabase/migrations/20261025_dynamic_business_controls.sql`
7. `supabase/migrations/20261027_referral_bonus_on_activation.sql` — referral bonus at activation approval.
8. `supabase/migrations/20261028_google_profile_phone_nullable.sql` — permits OAuth profiles without a phone; phone/password signup still requires a phone.

এই ক্রমটি ফাইলগুলোর dependency comments-এর ভিত্তিতে প্রাথমিক পরিকল্পনা; বর্তমান database audit না করে এটিকে production-এ চালানোর অনুমোদন হিসেবে ধরবেন না। Migration ব্যর্থ হলে পরেরটি চালাবেন না।

## Production নিরাপত্তা

- আগে Supabase backup/export নিন।
- Secret/service-role key কখনো frontend, APK, `.env`-এ `VITE_` variable হিসেবে বা চ্যাটে রাখবেন না।
- লাইভ workflow test-এর জন্য আলাদা test user, আলাদা admin test account এবং আলাদা active test task ব্যবহার করুন।
- `scripts/test-task-reward-live.mjs` test account-এর wallet-এ স্থায়ী test rows ও reward তৈরি করে; production account-এ চালাবেন না।
- Phone/password signup-এ SMS OTP না চাইলে Phone confirmations বন্ধ রাখুন। Google OAuth ব্যবহার করলে Google provider/callback URL configure করুন।

## এই ZIP-এ যাচাইয়ের অবস্থা

Static validation script চালানো হয়েছে: 80/80 checks passed। এটি source-text assertions; TypeScript build, production build, database migration, live authentication, live wallet/reward, এবং APK build-এর সফলতার প্রমাণ নয়। Dependency installation এই পরিবেশে সময়সীমার মধ্যে শেষ হয়নি, তাই build/typecheck নিশ্চিত করা যায়নি।
