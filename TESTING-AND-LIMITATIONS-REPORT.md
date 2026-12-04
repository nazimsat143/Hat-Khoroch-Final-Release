# Testing, Verification & Known Limitations Report — হাত খরচ (Pocket Money)

**Date:** 2026-11-30  
**Scope:** User App (`com.hatkhoroch.app`) + Admin App (`com.hatkhoroch.admin`) + Multi-Platform YouTube/Facebook View Booster + Referral Engine + Dual-Pool Wallet + Supabase PostgreSQL/Storage/Realtime + GitHub Actions Android CI

---

## 1. Local Verification Executed in Sandbox

- **TypeScript (`npm run typecheck` / `npx tsc --noEmit`)**: Compiles cleanly with zero TypeScript errors.
- **Production Build (`npm run build`)**: Generates `dist/` including Workbox PWA Service Worker (`dist/sw.js`), `manifest.webmanifest`, `version.json`, `admin-app/`, and `.well-known/assetlinks.json`.
- **Static Security & Architecture Audit (`npm run validate:static`)**: Verifies zero hardcoded secrets, zero `service_role` keys, zero client-side direct wallet writes, clean RPC guards, and preserved referral/admin paths.
- **Automated Regression Suites (`npm run test:referral`, `npm run test:update`, `npm run test:android`)**: Verifies referral welcome/deep-link rules, PWA/APK update comparator, and Android Java WebView bridge method signatures.

---

## 2. Production Architecture & Key Safeguards

1. **YouTube & Facebook Watch + Android Floating Overlay**:
   - **Web / PWA:** Embedded YouTube (`enablejsapi=1`) tracks genuine playback state (`isPlaying`, pauses when hidden/paused). Embedded Facebook videos require active playback confirmation before timer advance. Share links that cannot be embedded launch externally with visibility tracking.
   - **Native Android APK (`WatchOverlayService` + `WatchOverlayBridge`):** Uses monotonic `SystemClock.elapsedRealtime()` countdowns (immune to handler drift), checks that target YouTube/Facebook/browser intent launch succeeded before starting the timer, syncs live bridge status into `MediaHub.tsx`, includes notification `PendingIntent`, and cancels an incomplete countdown cleanly if the user returns early to the host app (`MainActivity.onResume` -> `hk-native-watch-cancelled`).
2. **Points Balance & History**:
   - View Booster Points (`available_points`, `lifetime_earned_points`, `used_points`, `purchased_points`) sync live via Supabase `get_multi_platform_user_summary` + Realtime, with per-platform YouTube vs Facebook earned/net breakdown and `All | YouTube | Facebook | VIP Store` filtered ledger tabs in `Wallet & Balance`.
3. **Offline & Network Resilience**:
   - `OfflineBanner` monitors `navigator.onLine` / browser `online` & `offline` events, shows retry controls when disconnected, and triggers soft data revalidation upon reconnect. `MediaHub.tsx` displays an inline retry bar on load failure.
4. **APK & PWA Branding Sync**:
   - Admin Branding updates (`project_name`, `app_logo_url`, `app_icon_url`, `app_tagline`, `referral_poster_url`) propagate live to every User App screen, `<title>`, and browser favicon via Supabase Realtime & `BroadcastChannel`.
   - Note: Home-screen Android Launcher icon & package name inside a pre-installed `.apk` are compiled into `res/mipmap-*` at APK build time.

---

## 3. Known Platform & Environment Limitations (Disclosed Honestly)

1. **Android 11+ External YouTube/Facebook Playback Detection**:
   - Due to Android OS app-sandbox security isolation, Hat Khoroch cannot read internal video playback/pause state inside third-party apps (`com.google.android.youtube` or `com.facebook.katana`).
   - Therefore, once the official app launches and the floating overlay (`SYSTEM_ALERT_WINDOW`) runs, the timer measures real wall-clock foreground watch duration in the external app while preventing fake crediting if the user returns early to Hat Khoroch (`onResume` early-return guard) or skips `Display over other apps` permission.
2. **Sandbox Build Boundary (No Android SDK / Physical Phone)**:
   - This cloud sandbox includes Node.js and Vite/TypeScript toolchains, **not** Java/Gradle Android SDK or an attached Android device.
   - Binary `.apk` generation (`User App APK` & `Admin App APK`) must run via `.github/workflows/build-user-apk.yml` and `.github/workflows/build-admin-apk.yml` on GitHub Actions.
3. **Release Signing & App Links (`assetlinks.json`)**:
   - Workflows automatically produce **Signed Release APKs** when GitHub Secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`) are configured, printing the SHA-256 fingerprint for `public/.well-known/assetlinks.json`. Without those secrets, workflows fall back to Debug APKs.
4. **Supabase Free Plan Quotas**:
   - Database quota is **500 MB** and Storage quota is **1 GB**. Monitor usage in Admin Diagnostics (`Supabase Usage Monitor`).

---

## 4. Required Manual Verification Checklist on Real Android Device

1. Install signed User APK (`com.hatkhoroch.app`) and grant **Display over other apps** when prompted.
2. Start a YouTube video watch -> confirm official YouTube opens with draggable mini overlay + 4-corner `"পুরো স্ক্রিন দেখুন"` box -> press Back early to confirm timer cancels without crediting -> complete full duration to verify auto-return + point credit.
3. Repeat for a Facebook Reel / Watch / `/share/v/` link.
4. Test Referral invite link -> click APK Download -> install & open Register -> confirm auto-filled or one-tap clipboard paste referral attribution.
5. Update branding/APK URL in Admin App (`com.hatkhoroch.admin` or `/admin`) and confirm live User App sync.
