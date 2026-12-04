# Pocket Money — Firebase Setup Notes

## Firebase Console-এ যা নিশ্চিত হয়েছে
- Phone provider: Enabled
- Google provider: Enabled
- Email/Password provider: Disabled
- SMS region policy-তে Bangladesh (BD) নির্বাচিত

## পরবর্তী Firebase Console কাজ
1. Project Overview → Add app → Web app (</>) নির্বাচন করে অ্যাপ রেজিস্টার করুন।
2. App nickname দিতে পারেন `Pocket Money Web`। Firebase Hosting এখনই সেটআপ করার দরকার নেই; সাইট Netlify-তেই থাকবে।
3. Firebase SDK-এর web config সংগ্রহ করুন। এটি Firebase client configuration; service-account JSON/private key নয়।
4. Authentication → Settings → Authorized domains-এ আপনার প্রকৃত Netlify hostname আছে কি না পরীক্ষা করুন। hostname-এর আগে `https://` দেবেন না।
5. Authentication → Sign-in method-এ Phone ও Google Enabled এবং Email/Password Disabled আছে কি না যাচাই করুন।

## গুরুত্বপূর্ণ সীমাবদ্ধতা
- Phone provider চালু থাকা মানেই ফোন+পাসওয়ার্ড লগইন নয়; Firebase Phone Auth সাধারণত SMS OTP দিয়ে ফোন যাচাই করে।
- নতুন প্রকল্পের SMS quota কম থাকতে পারে; পরীক্ষার সময় quota সতর্কতা লক্ষ্য করুন।
- Google sign-in code, account linking, profile provisioning ও database security অ্যাপের কোডে আলাদাভাবে বাস্তবায়ন করতে হবে।
- কোনো Firebase service-account private key, Supabase service-role key বা payment secret VITE_ environment variable-এ রাখবেন না।
