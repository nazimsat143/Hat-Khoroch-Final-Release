# হাত খরচ (Pocket Money) — Final Build & Release Verification Report

**Report Date:** 2026-11-30  
**User App Version:** `v1.0.0` (Android `versionCode: 10000`, Package: `com.hatkhoroch.app`)  
**Admin App Version:** `v1.0.0` (Android `versionCode: 10000`, Package: `com.hatkhoroch.admin`)  
**Target Repository:** `https://github.com/nazimsat143/Pocket-Money-pro`  
**Live Web/PWA Target:** `https://hatkhoroch.netlify.app`

---

## ১. এই সংস্করণে সম্পন্ন মূল আপডেট ও ফিক্সসমূহ

1. **Google AI Studio `VITE_USER_APK_DOWNLOAD_URL` Blocking Prompt সমাধান:**
   - `.env.example`, `src/lib/referralAttribution.ts`, এবং `.github/workflows/build-user-apk.yml` থেকে বাধ্যতামূলক `VITE_USER_APK_DOWNLOAD_URL` env reference অপসারণ করা হয়েছে।
   - APK ডাউনলোড URL এখন সম্পূর্ণভাবে Admin Panel (`support_settings.apk_download_url` / `admin_apk_download_url`) থেকে ডাইনামিক্যালি নিয়ন্ত্রিত; স্থায়ী URL সেট না থাকলে কোনো placeholder ব্যবহার না করে ডাউনলোড বাটন নিরাপদভাবে hidden/unavailable থাকে এবং Build/ZIP জেনারেশন বাধাগ্রস্ত হয় না।
2. **YouTube ও Facebook Native Watch Overlay + Auto Return:**
   - `WatchOverlayService.java`: `SystemClock.elapsedRealtime()` ভিত্তিক ড্রিফট-মুক্ত কাউন্টডাউন, Notification `PendingIntent`, চারকোনা ফ্লোটিং উইন্ডো + `"পুরো স্ক্রিন দেখুন"` ব্র্যান্ডেড পপ-আপ বক্স, এবং নির্ধারিত সময় শেষ হলে Hat Khoroch অ্যাপে Auto-Return।
   - `WatchOverlayBridge.java` ও `MainActivity-snippet.java`: YouTube/Facebook অ্যাপ সত্যিই চালু হয়েছে কি না তা যাচাই করেই কেবল সেশন শুরু করা এবং অসমাপ্ত অবস্থায় অ্যাপে ফিরে এলে `hk-native-watch-cancelled` ইভেন্ট দিয়ে ভুয়া ক্রেডিট বন্ধ করা।
   - `MediaHub.tsx`: YouTube Points, Facebook Points ও VIP Store পয়েন্ট আলাদা কার্ড এবং আলাদা ফিল্টার করা Ledger ট্যাব।
3. **Referral Attribution, Offline Recovery & Admin Homepage Download Section:**
   - `InviteWelcome.tsx` + `Register.tsx`: Silent clipboard attribution (`HK-CODE`), window `focus` পুনঃযাচাই, one-level referral ও dynamic Admin Bonus সংরক্ষিত।
   - `OfflineBanner.tsx`: সংযোগ বিচ্ছিন্ন হলে সতর্কবার্তা ও ইন্টারনেট ফিরলে স্বয়ংক্রিয় Soft Data Revalidation।
   - `AdminApp.tsx` (Homepage Download Section): Final Complete Source ZIP, User/Admin APK স্ট্যাটাস, Supabase SQL, Build Report, Testing & Limitations Report, Setup Guide ও Backup ZIP সবগুলোর Version, Date, Description ও কার্যকর ডাউনলোড যুক্ত করা হয়েছে।

---

## ২. Automated Build & QA Verification (Sandbox)

| Check / Suite | Command | Status |
|---|---|---|
| TypeScript Type Check | `npm run typecheck` (`tsc --noEmit`) | PASS |
| Production Web + PWA Build | `npm run build` | PASS |
| Static Security & Architecture Audit | `npm run validate:static` | PASS (131/131) |
| Referral System Regression Tests | `npm run test:referral` | PASS |
| PWA & APK Update System Tests | `npm run test:update` | PASS |
| Android Overlay Bridge Contract Tests | `npm run test:android` | PASS |
| Release ZIP Packaging & CRC Verify (`testzip`) | `python3 scripts/pack_release_zip.py` | PASS |

---

## ৩. যে অংশগুলো Sandbox-এর বাইরে (GitHub / Real Device Pending)

1. **Android `.apk` Binary Compilation (User & Admin):**
   - এই স্যান্ডবক্স সার্ভারে Android SDK / Gradle / Java JDK না থাকায় সরাসরি `.apk` বাইনারি কম্পাইল হয়নি।
   - `Hat-Khoroch-Final-GitHub-Upload-Package.zip` GitHub-এ (`nazimsat143/Pocket-Money-pro`) পুশ করলে `.github/workflows/build-user-apk.yml` ও `.github/workflows/build-admin-apk.yml` থেকে উভয় APK (Keystore Secrets থাকলে Signed Release APK, নাহলে Debug APK) তৈরি হবে।
2. **GitHub Direct Push:**
   - এই পরিবেশে `.git` রিপোজিটরি বা GitHub push credentials না থাকায় সরাসরি remote push করা যায়নি। প্রস্তুত পরিচ্ছন্ন প্যাকেজ `Hat-Khoroch-Final-GitHub-Upload-Package.zip` থেকে আপলোড করতে হবে।
3. **Supabase Live SQL Execution & Physical Phone Test:**
   - `HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql` এবং `HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql` Supabase Dashboard → SQL Editor-এ রান করার পর বাস্তব Android ফোনে YouTube/Facebook Overlay ও Referral Attribution টেস্ট করতে হবে।
