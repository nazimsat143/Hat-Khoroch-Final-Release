# হাত খরচ — এই আপডেটের পরিবর্তন

- Activation form-এ অ্যাডমিনের bKash/Nagad/Rocket নম্বর দেখানো ও কপি করার সুবিধা।
- TrxID ও প্রেরক নম্বর জমা দিলে অ্যাকাউন্ট Pending; Admin approval না হওয়া পর্যন্ত Active নয়।
- Admin approval-এ একবারের Level-1 referral bonus referrer wallet/ledger-এ যোগ হয় এবং notification তৈরি হয়।
- Referral dashboard-এ মোট signup, pending এবং active referral আলাদা গণনা।
- Referral bonus আর first withdrawal-এ দেওয়া হয় না।
- প্রথমসহ প্রতিটি withdrawal-এ Admin নির্ধারিত শতাংশ কমিশন প্রযোজ্য।
- Withdrawal preview-তে প্রতিবারের কমিশন দেখানো হয়; বাহ্যিক MFS cash-out fee অনুমান করা হয় না।
- Admin settings-এর label ও Bengali business-rules guide সংশোধিত।
- Supabase URL এবং publishable key নতুন প্রকল্পের জন্য আপডেট করা হয়েছে।

## যাচাই সীমা

ZIP build/typecheck/static checks সফল না হওয়া পর্যন্ত এটিকে release-ready বলা যাবে না। Netlify deployment এবং Supabase live RPC execution আলাদাভাবে ব্যবহারকারীর প্রকল্পে পরীক্ষা করতে হবে।
