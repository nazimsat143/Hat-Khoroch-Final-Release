# হাত খরচ — আপডেট স্ট্যাটাস

এই আপডেটে লগইন ও সাইন-আপ স্ক্রিনের ব্র্যান্ডিং আপডেট করা হয়েছে:
- বড় বাংলা ব্র্যান্ড নাম: “হাত খরচ”
- ঠিক নিচে ছোট ইংরেজি সাবটাইটেল: “Pocket Money”
- গোলাকার লোগো-ধাঁচের আইকন এবং আগের Neon Blue / Crystal Glass স্টাইল রাখা হয়েছে।

## গুরুত্বপূর্ণ সীমাবদ্ধতা
- এই ZIP এখনো Supabase-ভিত্তিক; Firebase-এ সম্পূর্ণ মাইগ্রেশন করা হয়নি।
- ফোন নম্বর সাইন-আপে বর্তমানে SMS OTP flow আছে। নিয়মিত লগইন ফোন নম্বর ও পাসওয়ার্ডে হয়।
- Google sign-in ও phone/password একই UID-তে নিরাপদে link করা এই আপডেটে যোগ করা হয়নি।
- অ্যাডমিন প্যানেলের বর্তমান activation/referral settings টাকার অঙ্কে সংরক্ষিত; activation fee থেকে user percentage এবং remainder percentage-এ পূর্ণ মাইগ্রেশন এখনো করা হয়নি।
- অ্যাডমিন প্যানেল থেকে লোগো আপলোড/পরিবর্তনের পূর্ণ ফিচার এই আপডেটে যোগ করা হয়নি।
- Static validation passed, কিন্তু dependencies ইনস্টল করে TypeScript/Vite production build চালানো হয়নি।

Firebase config, Authentication provider, database rules, migration and live end-to-end testing না হওয়া পর্যন্ত production-ready বলা যাবে না।
