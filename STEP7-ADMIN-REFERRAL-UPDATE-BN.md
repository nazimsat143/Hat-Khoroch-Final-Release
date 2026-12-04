# Step 7 — In-app Admin Panel ও এক স্তরের Referral

- Neon Blue / Crystal Glass theme ও #02091F অপরিবর্তিত।
- /admin-এ Referral tab যোগ: direct referral সম্পর্ক ও commission record পর্যবেক্ষণ।
- কমিশনের হার/যোগ্যতা নির্ধারিত না হওয়ায় auto-credit চালু নয়।
- Withdrawal ম্যানুয়াল: provider transfer যাচাইয়ের পর Paid; Reject করলে reserved balance ফেরত।
- Static QA: 45/45 checks passed.

## বাকি
- Referral commission rate এবং qualifying event মালিকের সিদ্ধান্ত দরকার।
- Supabase migration apply ও live test বাকি।
- npm install, typecheck, production build এবং APK build বাকি।
