# হাত খরচ — মোবাইল থেকে কাজ চালানোর নির্দেশনা

এই নথি প্রকল্পের সোর্স ZIP-এর সঙ্গে রাখুন। মোবাইল থেকে কোড এডিট বা কমান্ড চালানোর দরকার নেই, কিন্তু Netlify/Supabase-এর কিছু সেটিংস তাদের ড্যাশবোর্ডে প্রয়োগ করতে হবে।

## জরুরি অবস্থা
- এই ZIP সোর্স প্রজেক্ট; এটি আগে থেকে build করা `dist` প্যাকেজ নয়। Netlify Drop-এ সরাসরি সোর্স ZIP দিলে অ্যাপ তৈরি হবে না।
- Netlify সাইটের build settings: Build command `npm run build`, Publish directory `dist`। এই সেটিংস কেবল তখন কাজ করবে যখন সোর্স Git-এ সংযুক্ত বা Netlify-তে source build প্রক্রিয়ায় দেওয়া হয়।
- Supabase-এ ZIP আপলোড করে ডেটাবেস তৈরি হয় না। `supabase/schema.sql` এবং `supabase/migrations/`-এর ফাইলগুলো migration plan অনুযায়ী প্রয়োগ করতে হবে; production database-এ অন্ধভাবে সব SQL একসাথে চালাবেন না।
- `.env.production`-এ browser-এ ব্যবহারযোগ্য Supabase URL ও publishable key রয়েছে। Service-role key কখনো ব্রাউজার/ZIP-এ যোগ করবেন না।

## লাইভ করার আগে বাধ্যতামূলক পরীক্ষা
1. `npm run typecheck` ও `npm run build` সফল হতে হবে।
2. Supabase Auth-এর Phone provider, Google provider (যদি ব্যবহার করবেন), site URL ও redirect URL ঠিক থাকতে হবে। Phone confirmation চালু থাকলে বর্তমান signup flow-তে SMS OTP প্রয়োজন হবে এবং SMS provider কনফিগার করতে হবে।
3. Schema/migrations প্রয়োগের পর RLS, admin role, activation, referral bonus, task reward, withdrawal reservation ও review RPC পরীক্ষা করতে হবে।
4. আলাদা test account দিয়ে signup/login, admin access denial, task approval, duplicate approval এবং referral attribution পরীক্ষা করতে হবে।
5. Netlify production deploy-এ পুরোনো banner/asset এলে deploy cache ও published commit পরীক্ষা করতে হবে।

## Install ও referral সম্পর্কে
- `Install App` হলো browser-supported PWA install prompt; এটি signed APK download নয়। সব ব্রাউজারে prompt সব সময় আসে না।
- অ্যাডমিনের generated referral URL নতুন user-কে `?ref=`-সহ app-এ পাঠায়। Referral attribution ও bonus বাস্তবে কাজ করতে database trigger/migrations এবং end-to-end test সফল হতে হবে।
- আলাদা Admin APK এবং User APK-এর জন্য Android build, signing, hosting ও device install test এখনও আলাদা release কাজ।

## নিরাপত্তা
- Admin role কখনো client-side flag বা localStorage দিয়ে নির্ধারণ করবেন না; Supabase-এ server-side role/RLS-ই কর্তৃত্বপূর্ণ।
- বাস্তব টাকা ব্যবহারের আগে activation/withdrawal ও ledger পরীক্ষা করুন।
