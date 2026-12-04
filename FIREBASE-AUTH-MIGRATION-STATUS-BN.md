# Pocket Money — Firebase Authentication Update Status

## এই ZIP-এর বর্তমান অবস্থা
- বর্তমান অ্যাপের Authentication Context এখনো Supabase ব্যবহার করে।
- Firebase Console-এ Phone ও Google provider চালু করা হয়েছে বলে ব্যবহারকারী স্ক্রিনশট দিয়ে নিশ্চিত করেছেন।
- Firebase Phone Authentication সাধারণত ফোন নম্বর যাচাইয়ের জন্য SMS OTP ব্যবহার করে। প্রতিবার লগইনে OTP না লাগার জন্য সঠিক persistent session রাখতে হবে।
- Firebase Google provider চালু থাকলেই অ্যাপের Google Sign-In বোতাম বা কোড তৈরি হয় না।
- এই ZIP-এ Firebase-এ সম্পূর্ণ authentication/data migration করা হয়েছে বলে দাবি করা হচ্ছে না।

## নিরাপদ পরবর্তী কাজের ক্রম
1. Firebase Web App তৈরি করে Firebase web config সংগ্রহ করা (কনফিগারেশন মানগুলো এখানে চ্যাটে গোপনীয় কী হিসেবে পাঠানোর দরকার নেই; service-account/private key কখনো ক্লায়েন্টে বসাবেন না)।
2. Netlify-এর সঠিক hostname Firebase Authentication → Settings → Authorized domains-এ যোগ আছে কি না যাচাই করা।
3. অ্যাপে Firebase SDK ও Phone OTP + Google sign-in flow যোগ করা এবং error/loading/session persistence পরীক্ষা করা।
4. Firebase UID-কে অ্যাপের profile, referral, wallet ledger, tasks, support ও admin role-এর সঙ্গে একক authoritative database-এ সঠিকভাবে যুক্ত করা।
5. Admin authorization client-side PIN বা UI hide দিয়ে নয়, server-side rules/claims দিয়ে enforce করা।
6. পুরোনো Supabase ডেটা দরকার হলে backup ও migration plan যাচাই না করে Supabase মুছবেন না বা SQL migration চালাবেন না। একই সময়ে দুই database-এ wallet/ledger চালাবেন না।
7. Dependencies install, typecheck, production build এবং test accounts দিয়ে live flow যাচাইয়ের পরেই Netlify-তে নতুন ZIP প্রকাশ করা।

## Netlify সম্পর্কে
এই ZIP-কে Firebase login সম্পূর্ণ কাজ করছে এমন final release হিসেবে এখনই Netlify-তে আপলোড করবেন না। Code migration ও build/test verification বাকি।
