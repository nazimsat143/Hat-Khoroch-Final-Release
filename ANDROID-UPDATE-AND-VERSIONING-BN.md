# হাত খরচ — Update Management, PWA Cache & Native APK Versioning গাইড

## ১. কেন Web/PWA Update আর Native APK Update আলাদা?
- **Web / PWA (Netlify):** যখন `npm run build` করে Netlify-তে deploy করা হয়, তখন নতুন `dist/version.json`, hashed JS/CSS এবং `sw.js` সার্ভারে যায়। ব্রাউজার বা PWA সার্ভিস ওয়ার্কার `version.json` এবং `sw.js` মিলিয়ে নতুন deployment শনাক্ত করে ও reload-এ আপডেট নেয়।
- **Native Android APK (Capacitor / Gradle):** ইউজারের ফোনে ইনস্টল করা `.apk` ফাইলের ভেতরে কম্পাইল করা web bundle ও native manifest (`versionName` এবং `versionCode`) প্যাকেজ করা থাকে। **শুধু Netlify-তে নতুন ওয়েব কোড Deploy করলে ইনস্টল থাকা APK নিজে থেকে আপডেট হয় না।**

## ২. User App ও Admin App আলাদা ভার্সন কাঠামো
- **User App:** `USER_APP_VERSION` (`src/lib/pwa.ts`), `USER_APK_VERSION_CODE`, এবং ডাটাবেসে `pwa_*` + `apk_*` কলাম।
- **Admin App:** `ADMIN_APP_VERSION` (`src/lib/pwa.ts` ও `public/admin-app/app.js`), `ADMIN_APK_VERSION_CODE`, এবং ডাটাবেসে `admin_*` কলাম।
- এক অ্যাপে Mandatory Update চালু করলেও অন্য অ্যাপ আলাদাভাবে কাজ করে (যেমন User App-এ Mandatory Update থাকলেও `/admin` লক হয় না)।

## ৩. নতুন Native Android APK রিলিজ করার ধাপ
১. ভার্সন ও `versionCode` বাড়ান (উদাহরণ: `1.0.0` Code `1` → `1.0.1` Code `2`):
   ```bash
   node scripts/bump-apk-version.mjs --user 1.0.1 --user-code 2
   ```
২. প্রজেক্ট বিল্ড ও Capacitor Android sync করুন:
   ```bash
   npm run build
   npx cap sync android
   ```
৩. `android/app/build.gradle`-এ যাচাই করুন `versionCode 2` ও `versionName "1.0.1"` আছে। (Android Studio-তে **একই Signing Keystore** ব্যবহার করে Release APK বিল্ড করুন।)
৪. তৈরি হওয়া `.apk` ফাইল নিরাপদ HTTPS সার্ভারে (যেমন GitHub Releases / Netlify / CDN) আপলোড করুন।
৫. Admin Panel → **Update Management Center → ২. User App — Native Android APK Update** অংশে:
   - নতুন APK ভার্সন (`1.0.1`)
   - নতুন Version Code (`2`)
   - সরাসরি APK ডাউনলোড লিংক (`https://.../hat-khoroch-v1.0.1.apk`)
   - Optional অথবা Mandatory বেছে নিয়ে **APK আপডেট প্রকাশ** চাপুন।
৬. ইউজার অ্যাপে APK আপডেট নোটিশ দেখালে ইউজার ডাউনলোড করে পূর্বের ইনস্টল থাকা অ্যাপের ওপর **Update / Install** করতে পারবেন।
