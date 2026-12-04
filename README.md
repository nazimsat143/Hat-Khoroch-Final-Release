# হাত খরচ (Hat Khoroch) — Production Web App & Admin Panel

Mobile-first React + TypeScript + Vite + Tailwind CSS + PWA application backed by Supabase (Auth, PostgreSQL RPCs, Storage, and Realtime).

## Local Development

1. Install Node.js 20+.
2. Copy `.env.example` to `.env.local` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. Install dependencies and run the dev server:
   ```bash
   npm install
   npm run dev
   ```
4. Validate static checks, typecheck, and build:
   ```bash
   npm run validate:static
   npm run typecheck
   npm run build
   ```

## Required Supabase SQL Migration

Before using the newly added branding, developer email, avatar upload (`app-assets` bucket), instant activation from Main Balance, deposit approval ledger sync, or PWA release notification features against a remote Supabase project, execute the consolidated idempotent SQL migration in **Supabase Dashboard → SQL Editor**:

- `supabase/migrations/20261113_complete_final_sync_and_features.sql`
- `supabase/migrations/20261120_task_marketplace_system.sql` (Complete Task Marketplace upgrade: Worker Marketplace, Task Owner Create & Private Dashboard, Private `task-proofs` bucket, Admin Worker/Owner Management, and Free Plan Usage Monitor)
- Setup & Deployment Guide: `TASK-MARKETPLACE-SETUP-AND-DEPLOY-BN.md`
- Testing & Known Limitations: `TESTING-AND-LIMITATIONS-REPORT.md`

*(Base schema and earlier ordered migrations are located in `supabase/schema.sql`, `supabase/migrations/`, and `Hat-Khoroch-Final-Supabase-Migration.sql`.)*

## Deployment (Netlify Drop / Static Hosting)

- **Netlify Drop (`Hat-Khoroch-Netlify-Production.zip`):** Drag and drop `Hat-Khoroch-Netlify-Production.zip` (which contains the built `dist/` contents at root, including `_redirects`, `sw.js`, and `manifest.webmanifest`) directly onto Netlify Drop.
- **Git / CI Deployment (`Hat-Khoroch-Complete-Source.zip`):** Connect the source repository with build command `npm run build` and publish directory `dist` (already configured in `netlify.toml`), adding `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in environment variables.

## Security Notes

- Never place Supabase `service_role` or secret keys in client `.env` files or source code.
- Financial operations (`submit_task`, `request_withdrawal`, `activate_account_with_main_balance`, `admin_review_*`) are enforced server-side via PostgreSQL `SECURITY DEFINER` RPCs and Row Level Security.
