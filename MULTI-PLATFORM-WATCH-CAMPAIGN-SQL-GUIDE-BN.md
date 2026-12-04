# Hat Khoroch — Multi-Platform Video Watch & Creator Campaign SQL সেটআপ গাইড

আপনার বিদ্যমান Supabase প্রজেক্টে কোনো ইউজার ডাটা, ওয়ালেট ব্যালেন্স, রেফারেল বা পূর্বের টাস্ক মার্কেটপ্লেস নষ্ট না করে নতুন **Multi-Platform Video Watch & Creator Campaign (YouTube + Facebook + Dual-Balance VIP Point Store)** সিস্টেম চালু করতে নিচের ধাপ অনুসরণ করুন।

## ১. কোন SQL ফাইল রান করবেন?
- **বিদ্যমান প্রজেক্ট আপডেট করলে:** `supabase/migrations/20261120_multi_platform_watch_campaigns.sql` ফাইলের সম্পূর্ণ SQL কপি করে **Supabase Dashboard → SQL Editor → New Query**-তে পেস্ট করে **Run** করুন।
- **একদম নতুন Supabase প্রজেক্টে শুরু করলে:** `Hat-Khoroch-Final-Supabase-Migration.sql` রান করুন (এটিতে সব পুরোনো ও নতুন টেবিল একসাথে রয়েছে)।

## ২. কী কী যুক্ত হবে?
1. ১২টি নতুন RLS ও Realtime-সক্ষম টেবিল: `platform_categories`, `platform_settings`, `point_reward_rules`, `platform_videos`, `video_watch_sessions`, `video_reports`, `user_point_wallets`, `point_transactions`, `point_packages`, `creator_campaigns`, `campaign_budgets`, `campaign_events`, `campaign_reviews`।
2. `purchase_point_package` অ্যাটমিক RPC: ইউজার VIP Point Store থেকে প্যাকেজ কেনার সময় **Active Balance (`active_balance`)** অথবা **Bonus Balance (`refer_balance`)** — যে ব্যালেন্সে পর্যাপ্ত টাকা আছে তা নির্বাচন করে পয়েন্ট কিনতে পারবেন, এবং `transaction_ledger` ও `point_transactions`-এ ডুপ্লিকেট-প্রুফ (`idempotency_key`) রেকর্ড যুক্ত হবে।
3. YouTube ও Facebook আলাদা ওয়াচ সেশন, অ্যান্টি-ডুপ্লিকেট টাইমার ভেরিফিকেশন, পয়েন্ট রিফান্ডসহ ক্রিয়েটর ক্যাম্পেইন এবং অ্যাডমিন রিভিউ RPC।
