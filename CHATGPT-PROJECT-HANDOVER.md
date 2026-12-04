# Hat Khoroch (হাত খরচ) — AI & Developer Project Handover

This handover document gives any senior engineer or AI coding assistant the exact architecture, invariants, database contracts, and guardrails needed to continue work safely.

---

## 1. Tech Stack & Runtime
- **Frontend:** React 18, TypeScript, Vite (`vite.config.ts`), Tailwind CSS v4 (`@tailwindcss/vite`), Lucide Icons.
- **PWA:** `vite-plugin-pwa` (`registerType: 'prompt'`), runtime `version.json` manifest generated in `writeBundle`.
- **Backend / Database:** Supabase (`https://zeeinbrbljsuaysdotow.supabase.co`), PostgreSQL + Row-Level Security (RLS) + Security-Definer RPCs + Supabase Realtime + Storage (`app-assets`).
- **Mobile Wrappers:** Capacitor Android (`/android` for User App, `/admin-android-source` for Admin App) built in CI via `.github/workflows/build-user-apk.yml` and `.github/workflows/build-admin-apk.yml`.
- **Hosting:** Netlify (`netlify.toml`, `public/_redirects`, `public/_headers`).

---

## 2. Critical Architectural Invariants (DO NOT BREAK)
1. **Dual Isolated Supabase Clients (`src/lib/supabase.ts`)**:
   - `supabase`: User App session (default Supabase `sb-*` key).
   - `adminSupabase`: Admin App isolated session (`storageKey: 'hat-khoroch-admin-auth-token'`).
   - Logging out or testing in User App MUST NEVER overwrite Admin App's session.
2. **Dual Wallet Pool Accounting (`public.wallets`)**:
   - `active_balance`: Funded by approved `deposit_requests` (Add Money); spent on account activation (`activate_account_with_main_balance`) and VIP point purchases. Never directly withdrawable.
   - `refer_balance`: Credited by referral commissions, campaign prizes, and point/reward bonuses; withdrawable via `request_withdrawal`.
   - `available_balance`: Total pooled liquidity kept synchronized with `active_balance + refer_balance` in DB triggers/RPCs.
3. **Phone + Password + 4-Digit Backup PIN Authentication**:
   - Synthetic email mapping `<phone>@user.hatkhoroch.app` inside `AuthContext.tsx` / `Register.tsx` / `Login.tsx` / `ForgotPassword.tsx`.
   - 4-digit backup PIN stored hashed via `crypt(..., gen_salt('bf'))` inside `public.account_recovery_secrets` with 5-attempt lockout protection. No OTP or default PINs.
4. **Media Booster & Shared Point System**:
   - Task marketplace (`Tasks.tsx`, `OwnerTasks.tsx`, `taskMarketplace.ts`) was permanently retired and replaced by **MediaHub (`YouTube` & `Facebook` View Booster)** + **VIP Point Store**.
5. **Global Refresh Safety Contract (`src/lib/globalRefresh.ts`)**:
   - `app_refresh_commands` broadcasts staggered refresh commands (`min_delay_ms`..`max_delay_ms`) via Supabase Realtime + startup/visibility checks.
   - Client clears **ONLY** CacheStorage / Service Worker caches and dispatches `'hat-khoroch:soft-data-refresh'`.
   - **STRICTLY FORBIDDEN:** Never call `localStorage.clear()` or remove `sb-*`, `hat-khoroch-admin-auth-token`, referral attribution, or draft keys.
6. **Automatic Error Monitor & Diagnostic Zip (`src/lib/errorMonitor.ts`, `src/lib/projectDiagnostics.ts`)**:
   - Masks phone numbers, emails, JWTs, API keys, and passwords client-side AND server-side (`report_app_error_batch`).
   - Generates 8-point Bangla explanations distinguishing `Confirmed Cause` vs `Probable Cause`.
   - Exports 8-file `Hat-Khoroch-Full-Diagnostic-Report.zip` cleanly in browser via zero-dependency `src/lib/zipBuilder.ts`.

---

## 3. Database & RPC Key Map
- **Core Tables:** `profiles`, `account_recovery_secrets`, `wallets`, `transaction_ledger`, `deposit_requests`, `withdrawal_requests`, `activation_requests`, `payment_accounts`, `referral_relationships`, `referral_attributions`, `referral_commissions`, `referral_campaigns`, `campaign_winners`, `campaign_gift_claims`, `support_tickets`, `support_settings`, `app_business_settings`, `notifications`, `notification_campaigns`.
- **Media/Points Tables:** `platform_categories`, `platform_settings`, `point_reward_rules`, `platform_videos`, `video_watch_sessions`, `user_point_wallets`, `point_transactions`, `point_packages`, `creator_campaigns`, `campaign_budgets`, `video_reports`.
- **Operations & Monitoring Tables (2026-12-06):** `app_refresh_commands`, `app_error_logs`, `diagnostic_runs`.
- **Key Admin RPCs:** `is_admin()`, `get_admin_live_financial_overview()`, `admin_review_deposit_request()`, `admin_review_activation_request()`, `admin_review_withdrawal()`, `issue_global_refresh_command()`, `admin_update_error_log_status()`, `record_diagnostic_run()`, `admin_verify_system_health()`.

---

## 4. Static Validator Guardrails (`scripts/validate-static.mjs`)
Always run `npm run validate:static` after edits:
- **Zero forbidden keywords** in `src/` (no demo modes, no hardcoded `VITE_ADMIN_PIN`, no banned words).
- **No Markdown backtick fences** (` ``` `) in `Hat-Khoroch-Final-Supabase-Migration.sql`.
- **Preserve legacy compatibility files** (`src/pages/AdminDashboard.tsx`, `public/admin-app/app.js`, `admin-android-source/www/app.js`) unless updating `validate-static.mjs` intentionally.
- **No recursive `.zip` files** inside `Hat-Khoroch-Final-Netlify-Build.zip` or `Hat-Khoroch-Final-Complete-Source.zip`.
