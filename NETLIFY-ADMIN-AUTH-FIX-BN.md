# Netlify Admin ও Supabase Config Fix

- Root PWA manifest-এর start_url এখন `/admin-app/`; ইনস্টল করা root PWA খুললে Admin App-এ যাবে।
- Admin PWA-এর নিজস্ব manifest `/admin-app/manifest.webmanifest`-এ আগের মতোই আলাদা রাখা হয়েছে।
- `src/lib/supabase.ts`-এ Vite environment variables না থাকলে প্রজেক্টের public Supabase URL ও publishable key fallback হিসেবে ব্যবহার করা হয়। Secret/service-role key যোগ করা হয়নি।
- Admin app-এর আলাদা config `public/admin-app/config.js` অক্ষত রাখা হয়েছে।

গুরুত্বপূর্ণ: কোডে config fallback থাকলেও Supabase project চালু থাকা, Phone provider enabled, Phone confirmations/OTP policy, RLS policies ও schema ঠিক থাকা আলাদাভাবে Supabase-এ যাচাই করতে হবে। এখানে live signup/login বা Netlify production build চালিয়ে নিশ্চিত করা হয়নি। Netlify redeploy-এর পর পুরোনো PWA cache থাকলে অ্যাপটি uninstall করে নতুন করে `/admin-app/` থেকে install করুন।
