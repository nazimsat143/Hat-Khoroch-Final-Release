# Hat Khoroch (হাত খরচ) — Database Schema & Migrations Backup README

## 1. What Is Inside `Hat-Khoroch-Final-Database-Backup.zip`
This archive is a **code-and-schema-only** database backup designed for safe disaster recovery, fresh Supabase setup, or version auditing:
- `supabase/schema.sql` — Consolidated master schema, triggers, RLS policies, and RPCs.
- `supabase/migrations/*.sql` — Incremental, chronological, idempotent database migrations.
- `Hat-Khoroch-Final-Supabase-Migration.sql` — Single raw SQL file ready to paste into **Supabase SQL Editor**.
- `supabase/diagnostics/*.sql` & root maintenance SQL files (including `CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql`).
- `DATABASE-SCHEMA-BACKUP-README.md` — This guide.

**Privacy Notice:** Zero user accounts, zero phone numbers, zero passwords/PINs, zero wallet balances, and zero financial records are stored inside this ZIP. Live user data lives exclusively inside your private Supabase PostgreSQL database (`https://zeeinbrbljsuaysdotow.supabase.co`).

---

## 2. How to Apply Updates on Your Live Database Safely
1. Open **Supabase Dashboard → SQL Editor → New Query**.
2. Paste the contents of the latest incremental migration (`supabase/migrations/20261206_global_refresh_diagnostics_errors.sql`) OR run `Hat-Khoroch-Final-Supabase-Migration.sql`.
3. Click **Run** — all statements use `if not exists`, `create or replace`, and safe `begin ... commit` transactions so existing user data, wallets, deposits, withdrawals, and referrals remain untouched.
4. Confirm `Success. No rows returned` and then run `RUN FULL DIAGNOSTIC` inside the Admin Panel to verify every table, RLS policy, RPC, and Realtime publication.

---

## 3. Recommended Live Data Backup Strategy
Because schema SQL files do not export live rows:
- Use **Supabase Dashboard → Database → Backups** (daily automated backups / Point-in-Time Recovery on paid Supabase tiers) or `pg_dump` via private server/CLI credentials for live user row snapshots.
- Never commit live database dumps (`*.dump`, `.sql` with user `INSERT` rows) into public GitHub repositories or client-downloadable ZIPs.
