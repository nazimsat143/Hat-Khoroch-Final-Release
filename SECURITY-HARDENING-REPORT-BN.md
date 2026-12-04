# Security Hardening Report (বাংলা)

## এই ধাপে করা পরিবর্তন

- `supabase/migrations/20261023_security_hardening.sql` নামে নতুন, পুনরায় চালানো-উপযোগী hardening migration যোগ করা হয়েছে।
- পুরোনো `withdrawals_insert_own` policy সরানো হয়েছে; withdrawal এখন `request_withdrawal()` RPC দিয়েই তৈরি হবে, যাতে balance reserve ও ledger entry একই database transaction-এ হয়।
- wallet, transaction ledger, withdrawal, referral commission/relationship, audit log এবং task submission টেবিলে client-side mutation privilege প্রত্যাহার করা হয়েছে।
- activation request-এ client-এর update/delete বন্ধ; user request জমা দিতে পারে, কিন্তু review admin RPC-র মাধ্যমে হবে।
- গুরুত্বপূর্ণ RPC-গুলোর default `PUBLIC` execute privilege প্রত্যাহার করে `authenticated` role-এ সীমাবদ্ধ করা হয়েছে। Admin RPC-গুলো নিজের ভেতরেও `is_admin()` যাচাই করে।
- একই hardening baseline `supabase/schema.sql`-এ যোগ করা হয়েছে, যাতে নতুন database সেটআপেও নিয়মগুলো থাকে।
- static validation-এ নতুন migration, privilege hardening ও direct withdrawal insert policy বন্ধ থাকার জন্য checks যোগ করা হয়েছে।

## যাচাইয়ের ফল

- `node scripts/validate-static.mjs`: **59/59 passed, 0 failed**।
- এটি source-pattern/static check; PostgreSQL parser বা live Supabase security test নয়। এই পরিবেশে `psql` পাওয়া যায়নি এবং Supabase project credentials সংযুক্ত নেই, তাই migration live database-এ চালানো হয়নি।

## প্রয়োগের আগে সতর্কতা

1. Production database-এর backup নিন।
2. Supabase SQL Editor বা migration runner-এ `20261023_security_hardening.sql` প্রয়োগ করুন।
3. Test user দিয়ে withdrawal request, task submission, admin review এবং RLS denial/allow cases পরীক্ষা করুন।
4. migration-এর পর `authenticated` role-এ client সরাসরি wallet/ledger/withdrawal write করতে পারে না তা database-এ যাচাই করুন।

এই রিপোর্টে live database-এ migration প্রয়োগ হয়েছে বলে দাবি করা হচ্ছে না।
