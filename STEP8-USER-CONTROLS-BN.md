# Step 8 — User Management Controls

- In-app Admin Dashboard-এ ব্যবহারকারীর ban/unban control যুক্ত হয়েছে।
- Client UI সরাসরি `profiles.is_banned` update করে না; `admin_set_user_banned` RPC কল করে।
- RPC server-side admin role যাচাই করে, নিজের account suspend করা এবং admin account পরিবর্তন করা আটকায়, এবং audit_logs-এ actor/action/target/note/status রাখে।
- Migration: `supabase/migrations/20261023_admin_user_controls.sql`।
- Static QA: 48/48 passed.
- Live database/build/APK verification এখনও বাকি।
