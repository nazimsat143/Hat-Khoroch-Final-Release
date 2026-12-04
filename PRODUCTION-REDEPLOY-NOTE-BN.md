# হাত খরচ — 2026-10-28 পুনঃডেপ্লয় নোট

## এই প্যাকেজে
- বর্তমান সোর্সে পুরনো “ইন্টারফেস প্রিভিউ মোড — Firebase/সার্ভার সংযুক্ত নয়” ব্যানার নেই। `src/` ও `public/`-এ ওই ব্যানারের স্ট্রিং পাওয়া যায়নি। লাইভ সাইটে ব্যানার থাকলে সেটি পুরনো Netlify deploy/artifact থেকে আসছে; এই সোর্স পুনঃডেপ্লয় করতে হবে।
- Supabase client `.env.production`-এ থাকা project URL ও publishable/anon client key ব্যবহার করে। কোনো service-role key browser bundle-এ রাখা হয়নি।
- অ্যাডমিন Referral ট্যাবে ব্যবহারকারী বেছে তার referral code-সহ shareable `/?ref=...` link তৈরি/কপি করার UI যোগ করা হয়েছে। এটি ওয়েব/PWA link; signed APK তৈরি বা স্বয়ংক্রিয়ভাবে Android-এ ইনস্টল করে না।
- Netlify config: build command `npm run build`, publish directory `dist`, SPA fallback `/index.html`।

## যাচাইয়ের ফল
- Static validation: 91/91 checks passed before this update; পুনরায় static validation-ও পাস করেছে।
- Dependency install timeout হওয়ায় এই আপডেটের TypeScript/build পরীক্ষা সম্পন্ন হয়নি। তাই ZIP-টিকে build-verified বা সম্পূর্ণ production-certified বলা হচ্ছে না।
- Live Supabase authentication, SQL migrations, admin RLS, referral attribution এবং PWA installation এখানে end-to-end পরীক্ষা করা হয়নি।

## Netlify-তে গুরুত্বপূর্ণ
এই ZIP হলো source project, prebuilt `dist` নয়। Netlify-তে source deploy করার সময় build command `npm run build` এবং publish directory `dist` সেট থাকতে হবে; drag-and-drop deploy চাইলে আগে build করে `dist/`-এর ভেতরের ফাইল আপলোড করতে হবে। Source ZIP-কে সরাসরি Netlify Drop-এ দিলে সেটি নিজে থেকে build হবে না।
