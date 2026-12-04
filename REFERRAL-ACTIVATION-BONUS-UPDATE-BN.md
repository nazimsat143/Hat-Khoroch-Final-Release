# রেফারেল বোনাস — অ্যাক্টিভেশনে জমা

## কোডে করা পরিবর্তন
- নতুন migration `supabase/migrations/20261027_referral_bonus_on_activation.sql` যোগ করা হয়েছে।
- Admin কোনো activation request approve করলে referred user-এর referrer-এর জন্য এক স্তরের referral bonus একই database transaction-এ wallet ও ledger-এ জমা দেওয়ার ব্যবস্থা রয়েছে।
- Bonus-এর default মান ৳৭৫ (7500 paisa); `app_business_settings.referral_commission_paisa`-এ admin-এর নির্ধারিত মান ব্যবহার হবে।
- `referral_commissions.referral_relationship_id` uniqueness ও ledger idempotency key দিয়ে duplicate credit প্রতিরোধের ব্যবস্থা করা হয়েছে।
- নিজেকে refer করা নিষিদ্ধ; banned referrer bonus পাবে না।
- পুরনো migration মুছে ফেলা হয়নি, যাতে বিদ্যমান project upgrade করা যায়। নতুন migration-টি সবার শেষে চালাতে হবে।

## সীমাবদ্ধতা
- এটি source-code পরিবর্তন; Supabase-এ migration চালানো বা live transaction পরীক্ষা করা হয়নি।
- বিদ্যমান database-এ আগে থেকেই first-withdrawal referral commission credit হয়ে থাকলে তা স্বয়ংক্রিয়ভাবে ফেরত/সংশোধন করা হয় না।
- Production-এ চালানোর আগে staging database-এ activation approval, wallet delta, ledger row এবং duplicate approval পরীক্ষা করতে হবে।
