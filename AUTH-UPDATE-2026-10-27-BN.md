# Pocket Money — Authentication UI update (27 Oct 2026)

## এই আপডেটে বাস্তবে যা বদলানো হয়েছে
- Login screen-এ Google OAuth শুরু করার `Google দিয়ে চালিয়ে যান` বোতাম যোগ করা হয়েছে। এটি বর্তমান Supabase Auth client-এর Google provider ব্যবহার করে এবং `/dashboard`-এ ফেরার redirect দেয়।
- `পাসওয়ার্ড ভুলে গেছেন?`-এর জায়গায় Support page-এ যাওয়ার লিংক দেওয়া হয়েছে, ব্যবহারকারীর নির্ধারিত UX অনুযায়ী।
- বর্তমান Signup flow-তে ফোন নম্বর + password, SMS OTP verification এবং resend flow আগে থেকেই ছিল; সেটি রাখা হয়েছে।
- Existing wallet/tasks/referral/admin database integration বদলানো হয়নি।

## অত্যন্ত গুরুত্বপূর্ণ: এই ZIP Firebase-এ সম্পূর্ণ migrated নয়
বর্তমান source-এ authentication ও data access এখনও Supabase-ভিত্তিক। তাই Firebase Console-এ Phone/Google enable করলেই এই ZIP Firebase ব্যবহার করবে না। Google বোতাম কাজ করতে Supabase Dashboard-এ Google provider, OAuth client, callback URL এবং deployed domain ঠিকভাবে configure করতে হবে। Phone signup SMS OTP চালাতে Supabase Auth phone provider ও SMS settings-ও লাগবে।

## নিরাপত্তা ও যাচাই অবস্থা
- `npm run validate:static`: 85/85 checks passed.
- TypeScript/production build: এই আপডেটের পরও verify করা হয়নি; dependency install/build environment সফলভাবে সম্পন্ন হয়নি।
- Live Google OAuth, SMS OTP, database migrations, RLS, wallet/referral integration: live test করা হয়নি।
- Netlify-তে deploy করার আগে dependency install, typecheck/build এবং OAuth callback configuration যাচাই আবশ্যক।

## কেন সরাসরি Firebase migration করা হয়নি
এই project-এর wallet, tasks, referrals, withdrawals ও admin dashboard সরাসরি Supabase tables/RPC ব্যবহার করে। শুধু auth provider বদলালে user ID এবং database authorization mismatch হতে পারে। পূর্ণ migration-এর জন্য পরিকল্পিতভাবে identity mapping, backend rules/functions, data migration এবং regression tests দরকার; যাচাই ছাড়া সেটিকে সম্পন্ন বলা নিরাপদ নয়।
