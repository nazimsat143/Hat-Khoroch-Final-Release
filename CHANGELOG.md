# Hat Khoroch (হাত খরচ) — Release Changelog

## Final Release — 2026-12-06 (Audit, Optimization, Global Refresh, Error Monitor & Diagnostics)
### Added
- **Database Migration (`supabase/migrations/20261206_global_refresh_diagnostics_errors.sql`)**:
  - `app_refresh_commands` table + `issue_global_refresh_command` RPC (with 8s duplicate-click cooldown, Realtime publication, and 100-row retention cap).
  - `app_error_logs` table + `report_app_error_batch` RPC (server-side JWT/key scrubbing + fingerprint upsert + 500-row cap) + `admin_update_error_log_status` RPC.
  - `diagnostic_runs` table + `record_diagnostic_run` RPC (100-row retention cap).
  - `admin_verify_system_health` RPC checking 15 tables, RLS status, 9 core RPCs, `supabase_realtime` publication tables, and `app-assets` bucket.
- **Safe Global App Refresh & Recovery Engine (`src/lib/globalRefresh.ts`)**:
  - Realtime + startup/visibility/online-retry command listener for both User App and Admin App (`GlobalRefreshBridge` in `src/App.tsx`).
  - Staggered jitter delay (`250ms–3200ms`) prevents thundering-herd spikes across Supabase.
  - Preserves auth sessions (`sb-*`, `hat-khoroch-admin-auth-token`), passwords, balances, referrals, and drafts while clearing CacheStorage / updating Service Worker and triggering `'hat-khoroch:soft-data-refresh'` across `AppSettingsContext`, `Dashboard`, `Wallet`, and `AdminApp`.
- **Automatic Error Monitor & 8-Point Simple Bangla Explainer (`src/lib/errorMonitor.ts`)**:
  - Global `window` error, resource load, unhandled promise rejection, and React `AppErrorBoundary` (`src/main.tsx`) capture.
  - Automatic PII/JWT masking, fingerprint grouping, rate-limited batch reporting, and clear 8-point Bangla explanations explicitly separating **Confirmed Cause** vs **Probable Cause**.
- **One-Click Full Project Diagnostic & 8-File ZIP Export (`src/lib/projectDiagnostics.ts`, `src/lib/zipBuilder.ts`)**:
  - Honest verification returning `PASS`, `FAIL`, `WARNING`, `BLOCKED`, or `NOT TESTABLE` (never fakes external Netlify API or local APK compilation).
  - Tracks diagnostic history and regression diffs (`newIssues`, `fixedIssues`, `repeatedIssues`).
  - Browser-native PKZIP export (`Hat-Khoroch-Full-Diagnostic-Report.zip`) containing all 8 files: `SUMMARY.md`, `ERROR-REPORT.json`, `SYSTEM-HEALTH.md`, `FAILED-CHECKS.md`, `WARNING-CHECKS.md`, `SUGGESTED-FIXES.md`, `APP-VERSION.txt`, and `DIAGNOSTIC-METADATA.json`.
- **Admin Diagnostic & Refresh Center (`src/components/admin/AdminDiagnosticRefreshCenter.tsx`)**:
  - Integrated into `AdminApp.tsx` (Sidebar, Mobile Drawer, Dashboard Quick Action, and Release ZIP footer).
  - Live HTTP `HEAD` availability checker for all **7 Final Release ZIP Packages**.
- **Comprehensive Documentation**:
  - Added `FUTURE-UPDATE-GUIDE.md`, `CHATGPT-PROJECT-HANDOVER.md`, `CHANGELOG.md`, `DATABASE-SCHEMA-BACKUP-README.md`, and `DIAGNOSTIC-AND-REFRESH-GUIDE-BN.md`.

### Updated
- `scripts/pack_release_zip.py` & `public/_headers`: Generates and serves all 7 Final Release ZIP packages cleanly without recursive `.zip` nesting.
- `supabase/schema.sql` & `Hat-Khoroch-Final-Supabase-Migration.sql`: Synchronized with 2026-12-06 migration.

---

## Previous Milestones
- **2026-12-05 — Admin Home UI/UX Redesign & Live Business Financial Overview**:
  - Added simple Bangla Live Business Financial Overview (`AdminLiveFinancialOverview.tsx`, `get_admin_live_financial_overview` RPC), excluding admin accounts consistently from user counts and separating cash liquidity, user bonus liabilities, net balance, and category income.
- **2026-11-21 — Task Marketplace Removal & Backup PIN Recovery**:
  - Removed legacy Tasks marketplace (`Tasks.tsx`, `OwnerTasks.tsx`) in favor of YouTube/Facebook View Booster + VIP Point Store, and hardened 4-digit backup PIN recovery in `account_recovery_secrets`.
