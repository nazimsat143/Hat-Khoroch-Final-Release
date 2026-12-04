# Earn App — এই আপডেটের রিপোর্ট (২০২৬-১০-২৩)

## এই ZIP-এ পরিবর্তন
- UI-তে কৃত্রিম user/balance/task fallback এবং demo-mode sign-in সরানো হয়েছে। Supabase কনফিগার না থাকলে login/register বন্ধ থাকে এবং পরিষ্কার বাংলা বার্তা দেখায়।
- Phone/password auth-এ বাংলাদেশি ফোন নম্বর যাচাই ও বাংলায় সাধারণ auth error mapping যোগ করা হয়েছে; registration password minimum 8 characters।
- Referral URL-এর `ref` query parameter register form-এ prefill হয়; signup trigger referral code মিলিয়ে সম্পর্ক তৈরি করে।
- Wallet-এ balance, referral count, ৳১০০ activation fee submission (provider, sender number, TrxID), status display এবং activation না হওয়া পর্যন্ত withdrawal lock যোগ করা হয়েছে।
- `request_withdrawal` RPC wallet row lock করে available balance থেকে pending balance-এ অর্থ reserve করে; client থেকে balance update হয় না।
- Admin Dashboard-এ pending activation request review এবং Telegram/WhatsApp support link settings যোগ করা হয়েছে।
- Support page database-এর live Telegram/WhatsApp URL পড়ে দেখায়।
- Profile-এর ৭-বার tap trigger শুধু admin route খোলে; access-এর জন্য server-validated `profiles.role='admin'` আবশ্যক। কোনো client-side PIN রাখা হয়নি।
- SQL schema-তে activation_requests, support_settings, referral attribution trigger, RLS policies এবং activation review RPC যোগ করা হয়েছে।
- Neon blue / dark navy glass UI classes অক্ষত রাখা হয়েছে।

## এখনো যাচাই বাকি
- `npm install` পরিবেশে timeout হওয়ায় TypeScript ও Vite production build চালানো যায়নি।
- Supabase project/credentials সংযুক্ত না থাকায় live Auth, RLS, SQL function এবং mobile browser test চালানো হয়নি।
- bKash/Nagad/Rocket payment gateway API নেই; activation fee manual receipt + TrxID verification, automatic payment verification নয়।
- Withdrawal request reserve করার RPC আছে, কিন্তু admin payout/rejection/reversal lifecycle production launch-এর আগে সম্পূর্ণ ও staging-tested করতে হবে।
- Task reward crediting/anti-fraud server-side workflow এখনও আলাদা implementation ও test চায়।

**Release decision:** Updated source ZIP প্রস্তুত; production-ready বা APK built বলে দাবি করা হচ্ছে না। Live money চালুর আগে checklist-এর সব release gates পাস করতে হবে।
