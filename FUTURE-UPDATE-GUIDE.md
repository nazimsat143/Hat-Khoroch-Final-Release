# Hat Khoroch (হাত খরচ) — Future Update & Release SOP

This guide explains how to safely release future updates to **User App**, **Admin App**, **Database**, **Netlify Web/PWA**, and **Android APKs** without breaking user sessions, balances, or referrals.

---

## 1. Before You Change Any Code
1. Pull or extract the latest clean source (`Hat-Khoroch-Final-Complete-Source.zip` or GitHub `main`).
2. Never hardcode private Supabase service-role keys, admin passwords, or keystore passwords in `src/`.
3. Check the static validator rules (`npm run validate:static`) — notably:
   - Never keep raw `tasks` marketplace files or demo/placeholder flags in `src/`.
   - Keep `public/admin-app/app.js` and `admin-android-source/www/app.js` synchronized if modifying legacy standalone admin assets.

---

## 2. Database Migration Workflow (Additive Only)
1. Create a new timestamped SQL file inside `supabase/migrations/YYYYMMDD_feature_name.sql`.
2. Make every DDL/DML idempotent (`create table if not exists`, `add column if not exists`, `create or replace function`, `drop policy if exists`).
3. Append the exact same SQL to `supabase/schema.sql` and `Hat-Khoroch-Final-Supabase-Migration.sql` (without Markdown backtick fences `` ``` ``).
4. Execute the migration SQL in **Supabase Dashboard → SQL Editor** before deploying frontend code that relies on new RPCs/columns, and finish with `notify pgrst, 'reload schema';`.

---

## 3. Version Bumping (PWA + Android APKs)
Update version constants consistently in **both** places:
- `src/lib/pwa.ts`:
  - `USER_APP_VERSION`, `USER_APK_VERSION_NAME`, `USER_APK_VERSION_CODE`
  - `ADMIN_APP_VERSION`, `ADMIN_APK_VERSION_NAME`, `ADMIN_APK_VERSION_CODE`
- `vite.config.ts` (top constants matching `src/lib/pwa.ts`)
- When releasing a new APK: also update `android/app/build.gradle` & `admin-android-source/android/app/build.gradle` (`versionCode` + `versionName`) or pass version overrides via GitHub Actions workflow inputs.

---

## 4. Verification Gates (Must Pass Before Release)
Run the full local verification suite:
```bash
npm run lint
npm run build
npm run validate:static
npm run test:update
npm run test:referral
python3 scripts/pack_release_zip.py
```

---

## 5. Deploying to Netlify & Notifying Active Devices
1. Upload `Hat-Khoroch-Final-Netlify-Build.zip` (or connect GitHub repo to Netlify with `npm run build` / `dist`).
2. Verify `/_headers` keeps `no-cache, no-store` on `/version.json`, `/sw.js`, and `/manifest.webmanifest`.
3. Open **Admin Panel → Diagnostics & Global Refresh**:
   - Click **RUN FULL DIAGNOSTIC** to verify Supabase tables, RLS, RPCs, and release ZIPs.
   - Use **Global App Refresh** (`All Apps` / `User App` / `Admin App`) to trigger a staggered safe cache/Service-Worker refresh across active devices. User logins, wallets, transactions, and form drafts stay intact.
4. If publishing a PWA/APK update notice banner, also update versions in **Admin Panel → PWA App Updates**.

---

## 6. Building Android APKs via GitHub Actions
1. Push `Hat-Khoroch-Final-GitHub-Upload-Package.zip` contents to your GitHub repository.
2. Open **GitHub → Actions**:
   - Run **Build Hat Khoroch User APK** (`.github/workflows/build-user-apk.yml`).
   - Run **Build Hat Khoroch Admin APK** (`.github/workflows/build-admin-apk.yml`).
3. Note on Release Signing: CI workflows default to Debug APK unless a production `.jks`/`.keystore` and GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, etc.) are configured. For Play Store / public release distribution, sign with your private release keystore locally or via encrypted CI secrets.
4. Upload the signed `.apk` to your hosting/GitHub Releases and paste the URL in **Admin Panel → PWA App Updates**.
