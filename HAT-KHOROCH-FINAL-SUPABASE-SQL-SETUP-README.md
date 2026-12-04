# Hat Khoroch (হাত খরচ) — Final Supabase SQL Setup Guide (README)

লাইভ Supabase ডাটাবেজ (`https://zeeinbrbljsuaysdotow.supabase.co`) যাচাই করে দেখা গেছে যে আপনার বিদ্যমান সব মূল টেবিল ও ২০২৬-১২-০৫ পর্যন্ত মাইগ্রেশন (`profiles`, `wallets`, `deposit_requests`, `withdrawal_requests`, `notification_campaigns`, `get_admin_live_financial_overview`) **ইতিমধ্যেই লাইভ ডাটাবেজে চালু আছে**।

তবে নতুন **Global App Refresh**, **Automatic Error Monitoring**, **Diagnostic History**, এবং **System Health Verification** সিস্টেমগুলো লাইভে চালু করতে `HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql` ফাইলটি Supabase SQL Editor-এ রান করা **আবশ্যক**।

---

## ১. কোন SQL কোড কেন রান করতে হবে?
`HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql` এখন **একটি Unified ও Hardened প্যাকেজ**, যা নিচের সব কাজ একসাথে করে:
1. **`public.is_admin()` ও `SECURITY DEFINER` RPC Hardening:** Admin যাচাইয়ের সময় `role = 'admin'` এবং `is_banned = false` নিশ্চিত করে এবং কোর ফিন্যান্সিয়াল/অ্যাডমিন RPC-তে `PUBLIC`/`anon` এক্সিকিউট বন্ধ করে।
2. **`app_refresh_commands` + `issue_global_refresh_command`:** Admin Panel থেকে সকল ইউজার/অ্যাডমিন ডিভাইসে নিরাপদ ও স্ট্যাগার্ড ক্যাশ/Service Worker রিফ্রেশ পাঠানোর জন্য (Realtime সহ, কোনো পুরোনো হিস্ট্রি Delete না করে)।
3. **`app_error_logs` + `app_error_rate_limits` + `report_app_error_batch` + `admin_update_error_log_status`:** Spam Protection, প্রতি ইউজার/IP ৩০টি/মিনিট ও গ্লোবাল ১২০টি/মিনিট Rate Limiting, ৩২ KB পেলোড সীমা, সার্ভার-সাইড ফোন/ইমেইল/JWT মাস্কিং এবং Admin-only স্ট্যাটাস আপডেট (সরাসরি টেবিল write ও অটো-DELETE সম্পূর্ণ বন্ধ)।
4. **`diagnostic_runs` + `record_diagnostic_run`:** Admin Panel-এর One-Click ডায়াগনস্টিক রান হিস্ট্রি ও Regression তুলনা সংরক্ষণের জন্য (সম্পূর্ণ হিস্ট্রি অক্ষত থাকে)।
5. **`admin_verify_system_health`:** লাইভ স্কিমার ১৯টি কোর টেবিল (যেমন `deposit_requests`, `wallets`, `creator_campaigns` ইত্যাদি), RLS স্ট্যাটাস, ১২টি RPC, Realtime পাবলিকেশন ও Storage বাকেট যাচাই করার জন্য।
6. **Idempotent Realtime ও Unified Verification Query:** `pg_publication_tables` আগে থেকেই যুক্ত আছে কি না তা যাচাই করে নিরাপদে Realtime চালু করে এবং শেষে টেবিল RLS, Policy, Grant, RPC ACL ও Realtime অবস্থার একটি Read-Only রিপোর্ট দেখায়।

### ঐচ্ছিক অংশ (Optional)
- **Verification SELECT Query (Section 7):** ফাইলের একদম শেষের অংশটি Read-Only যাচাইয়ের জন্য—সব টেবিল, পলিসি, গ্র্যান্ট, RPC এবং Realtime ঠিকভাবে সেটআপ হয়েছে কি না তা দেখায়।
- **নতুন খালি Supabase প্রজেক্ট হলে (Optional for Fresh DB ONLY):** যদি কখনো একদম নতুন ফাঁকা Supabase প্রজেক্টে সবকিছু নতুন করে সেটআপ করেন, তাহলে **আগে** `Hat-Khoroch-Final-Supabase-Migration.sql` রান করবেন, আর **বর্তমান লাইভ ডাটাবেজে শুধু `HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql` রান করলেই যথেষ্ট**।

---

## ২. কোন কোড আগে এবং কোনটি পরে রান করতে হবে?
বর্তমান লাইভ প্রজেক্ট (`zeeinbrbljsuaysdotow.supabase.co`)-এর জন্য:
1. **ধাপ ১ (একটি ফাইলই যথেষ্ট):** পুরো `HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql` ফাইলটি একবারে রান করুন (এতে Setup, RLS Hardening এবং Live Verification একসাথে সাজানো আছে)।
2. *(যদি একদম নতুন শূন্য ডাটাবেজ হয়: প্রথমে `Hat-Khoroch-Final-Supabase-Migration.sql`, এবং সবশেষে `HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql`।)*

---

## ৩. Supabase Dashboard-এর কোথায় গিয়ে কোড রান করবেন?
1. [Supabase Dashboard](https://supabase.com/dashboard)-এ লগইন করে আপনার প্রজেক্ট (`zeeinbrbljsuaysdotow`) খুলুন।
2. বাম পাশের মেনু থেকে **SQL Editor** → **+ New Query** ক্লিক করুন।
3. `HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql` ফাইলের সম্পূর্ণ কোড কপি করে এডিটরে পেস্ট করুন।
4. নিচের ডানদিকের সবুজ **Run** বাটনে ক্লিক করুন (অথবা `Ctrl+Enter` / `Cmd+Enter`)।

---

## ৪. কোড রান করার পর কীভাবে যাচাই করবেন?
1. SQL Editor-এর নিচের আউটপুট প্যানেলে ৫টি ক্যাটাগরিতে (`1_TABLE_RLS`, `2_POLICY`, `3_GRANT`, `4_RPC`, `5_REALTIME`) পূর্ণাঙ্গ লাইভ ভেরিফিকেশন তালিকা দেখাবে—সেখানে `rls_enabled=true`, `PUBLIC`/`anon` write না থাকা এবং `supabase_realtime => ACTIVE` নিশ্চিত করুন।
2. এরপর আপনার Admin App খুলে **Diagnostics & Global Refresh** ট্যাবে গিয়ে **RUN FULL DIAGNOSTIC** বাটনে চাপ দিন:
   - **"ডাটাবেজ টেবিল, RLS ও RPC যাচাই"** এবং **"গ্লোবাল রিফ্রেশ ও এরর মনিটর সিস্টেম"** উভয়ই **`PASS`** হয়ে যাবে।

---

## ৫. ডাটা নিরাপত্তা ও Conflict সতর্কতা (Zero Data Loss Guarantee)
- **কোনো Conflict হবে না:** সব টেবিল `create table if not exists`, সব ইনডেক্স `if not exists`, সব পলিসি `drop policy if exists ... create policy`, Realtime-এ `pg_publication_tables` চেক, এবং সব ফাংশন `create or replace function` ব্যবহার করে লেখা হয়েছে।
- **একই SQL একাধিকবার রান করলেও সমস্যা নেই (Idempotent)।**
- **Zero Auto-Delete & Zero Data Destruction:** কোনো Existing User Profile, Wallet Balance, Transaction Ledger, Deposit/Withdrawal History, Campaign, Referral History, Error Log, বা Diagnostic History Delete বা Reset হবে না।
