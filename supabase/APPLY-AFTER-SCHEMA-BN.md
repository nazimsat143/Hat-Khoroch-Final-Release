# নতুন Supabase প্রজেক্টে SQL প্রয়োগের ক্রম

এই ZIP-এ `supabase/schema.sql` হলো বেস স্কিমা। একেবারে নতুন প্রজেক্টে প্রথমে এটি একবার চালান। এরপর নিচের migration ফাইলগুলো ক্রমানুসারে চালান:

1. `migrations/20261023_activation_support_withdrawal.sql`
2. `migrations/20261023_task_workflow_security.sql`
3. `migrations/20261023_admin_user_controls.sql`
4. `migrations/20261023_security_hardening.sql`
5. `migrations/20261025_dynamic_business_controls.sql`
6. `migrations/20261027_referral_bonus_on_activation.sql`
7. `migrations/20261028_google_profile_phone_nullable.sql` (Google OAuth profile-এর phone NULL সমর্থন)

**গুরুত্বপূর্ণ:** এই ZIP-এর 20261025 migration-এ প্রথম উইথড্রসহ প্রতিবার কমিশন কাটার নিয়ম সংশোধন করা হয়েছে। 20261027 migration-এ রেফার বোনাস শুধু অ্যাক্টিভেশন অনুমোদনের পর একবার যোগ হয়। পুরোনো SQL আলাদা করে আবার চালাবেন না।

Admin Panel-এর Settings-এ অ্যাক্টিভেশন ফি, রেফার বোনাস, প্রতিবারের উইথড্র কমিশন এবং সর্বনিম্ন উইথড্র সেট করা যায়। bKash/Nagad নম্বরও সেখানে বসাতে হবে।

সার্ভার কী / service_role / secret key কখনো `.env` বা ZIP-এ রাখবেন না। Browser app-এ কেবল Supabase URL ও publishable key ব্যবহার করুন।
