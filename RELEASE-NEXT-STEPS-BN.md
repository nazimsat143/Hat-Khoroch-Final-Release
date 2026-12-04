# Earn App — বর্তমান Release Gate (বাংলা)

## যাচাইকৃত ফল
- [x] Source ZIP extract ও reference files সংরক্ষণ
- [x] Static QA: ৪১/৪১ PASS
- [x] TypeScript/TSX syntax transpile: ১৭ ফাইল, ০ diagnostics
- [x] Demo/mock UI data ও client-side Admin PIN সরানো
- [x] Activation fee, support/APK links, referral trigger ও withdrawal RPC-এর source/schema যোগ
- [x] Capacitor Android wrapper config ও scripts যোগ
- [ ] npm dependencies install — timeout / offline cache miss
- [ ] Full `npm run typecheck`
- [ ] `npm run build`
- [ ] Supabase staging RLS/RPC tests
- [ ] Android SDK/Gradle build ও physical-device test

## পরবর্তী ধাপ
1. Network-enabled computer-এ `npm install` চালান।
2. `npm run validate:static`, `npm run typecheck`, `npm run build` চালিয়ে সব compile/build error ঠিক করুন।
3. নতুন Supabase project-এ `supabase/schema.sql`, অথবা existing database-এ review করে `supabase/migrations/20261023_activation_support_withdrawal.sql` এবং `supabase/migrations/20261023_task_workflow_security.sql` চালান। দুটো অন্ধভাবে একসঙ্গে চালাবেন না।
4. Supabase Phone Auth configure করুন এবং প্রথম trusted admin-কে SQL Editor থেকে role দিন।
5. Staging-এ activation receipt review, referral attribution, withdrawal reservation/paid/rejection, duplicate TrxID এবং RLS negative tests করুন।
6. Android SDK/Gradle setup করে `npm run android:add` (একবার), `npm run android:sync`, তারপর Android Studio থেকে signed APK/AAB build করুন।

## Release decision
এই ZIP একটি আপডেটেড source/release candidate; production-ready APK নয়। Dependency install, full build, Supabase integration, payment verification এবং Android device tests এখনো পাস করেনি।
