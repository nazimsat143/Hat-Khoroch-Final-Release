# হাত খরচ — Admin Control Setup (বাংলা)

## আপনার স্ক্রিনে কেন “Admin অনুমতি নেই” দেখায়
Admin App প্রথমে Supabase Auth দিয়ে ইমেইল/পাসওয়ার্ড যাচাই করে। তারপর `public.profiles` টেবিলের একই user ID-তে `role = 'admin'` আছে কি না দেখে। Auth login সফল হলেও profile role admin না হলে অ্যাপ নিরাপত্তার জন্য প্রবেশ বন্ধ করে।

## একবারের নিরাপদ সেটআপ
1. Supabase Dashboard খুলুন → SQL Editor → New query।
2. ZIP-এর `ADMIN-ROLE-SETUP.sql` ফাইল খুলে SQL কপি করুন।
3. `YOUR_ADMIN_EMAIL@example.com`-এর জায়গায় আপনার Supabase Auth-এ নিবন্ধিত অ্যাডমিন ইমেইল বসান।
4. Run করুন। 0 rows updated হলে থামুন; profiles row/schema যাচাই না করে অনুমতি অনুমান করে যোগ করবেন না।
5. Admin App-এ লগআউট করে আবার লগইন করুন।

## অ্যাডমিন ড্যাশবোর্ডের বিভাগ
বর্তমান সোর্সে Dashboard, Users, Activation, Withdrawals, Referrals/App Link, Tasks/Rewards, Finance, Settings, Support এবং Security বিভাগ রয়েছে। রেফারেন্স ছবির মতো পূর্ণাঙ্গ নেভিগেশন ও প্রতিটি বিভাগের লাইভ ডেটা ঠিকমতো দেখা নির্ভর করে Supabase schema, RLS policies এবং migration-এর ওপর।

## গুরুত্বপূর্ণ যাচাই
এই প্যাকেজে SQL সেটআপ নির্দেশিকা যোগ করা হয়েছে। এটি নিজে থেকে Supabase-এ চালানো হয় না এবং লাইভ Netlify deployment বা production build সফল হয়েছে—এমন দাবি নয়। SQL চালানোর আগে নিশ্চিত করুন যে ইমেইলটি আপনার নিজের অনুমোদিত অ্যাডমিন অ্যাকাউন্ট।
