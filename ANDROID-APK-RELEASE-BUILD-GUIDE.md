# Hat Khoroch — Final Android Release APK Build & Signing Guide

This guide gives step-by-step instructions to compile, sign, verify, and distribute the two **production Release APKs** for the existing `nazimsat143/Pocket-Money-pro` repository:

1. **User App (`com.hatkhoroch.app`)**
2. **Admin App (`com.hatkhoroch.admin`)**

---

## 1. Why APKs Are Not Compiled Inside AI Studio
The AI Studio container includes Node.js 20+ and Python, **without** Java JDK 21, Android SDK, Gradle, or signing keystores. Therefore, APK binary compilation (`./gradlew assembleRelease`) must run either:
- In **GitHub Actions** (`.github/workflows/build-user-apk.yml` and `.github/workflows/build-admin-apk.yml` — recommended), or
- In a **local/cloud Linux or macOS machine** with Java 21 + Android SDK installed using `scripts/build-release-apks.sh`.

Both workflows **refuse to fall back to Debug APKs** if production signing credentials are missing.

---

## 2. Required Build Environment Prerequisites
- **Node.js:** `20.x` (with `npm`)
- **Java JDK:** `21` (Eclipse Temurin / OpenJDK 21)
- **Android SDK (`ANDROID_HOME`):**
  - `platform-tools`
  - `platforms;android-35`
  - `build-tools;35.0.0`
- **Capacitor CLI & Android Platform:** `@capacitor/core@^7.0.0`, `@capacitor/cli@^7.0.0`, `@capacitor/android@^7.0.0` (automatically installed by the build scripts/workflows, which then generate `android/` and `android/gradlew` + `gradle/wrapper/gradle-wrapper.properties` before patching native overlay/admin files).

---

## 3. Create & Back Up One Permanent Signing Keystore
You MUST use the **same signing certificate (`.jks`)** for every future app update; otherwise Android rejects updates over previously installed APKs.

Run this **once** on a trusted machine (never commit the `.jks` file or passwords to GitHub or any ZIP):

```bash
keytool -genkeypair -v \
  -keystore hatkhoroch-release.jks \
  -alias hatkhoroch_release \
  -keyalg RSA -keysize 2048 -validity 10000
```

Print and save the **SHA-256 certificate fingerprint**:

```bash
keytool -list -v -keystore hatkhoroch-release.jks -alias hatkhoroch_release
```

Copy the `SHA256:` fingerprint into `public/.well-known/assetlinks.json` (replace `REPLACE_WITH_YOUR_RELEASE_KEYSTORE_SHA256_FINGERPRINT`) and redeploy the web app so Android App Links (`https://pocket-money-pro.netlify.app/invite/...`) auto-verify cleanly.

---

## 4. Option A — Build Automatically via GitHub Actions (Recommended)
1. Push the complete source (`Hat-Khoroch-Android-Build-Ready-Source.zip`) to `nazimsat143/Pocket-Money-pro`.
2. Encode your keystore to Base64:
   - Linux/macOS: `base64 -w 0 hatkhoroch-release.jks` (or `base64 -i hatkhoroch-release.jks | tr -d '\n'` on macOS)
   - Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("hatkhoroch-release.jks"))`
3. In GitHub repo **Settings → Secrets and variables → Actions**, create these 4 Repository Secrets:
   - `ANDROID_KEYSTORE_BASE64`
   - `ANDROID_KEYSTORE_PASSWORD`
   - `ANDROID_KEY_ALIAS` (`hatkhoroch_release`)
   - `ANDROID_KEY_PASSWORD`
4. Trigger or re-run both workflows in the **Actions** tab:
   - **Build Hat Khoroch User Android Release APK** → artifact `Hat-Khoroch-User-App-Release-APK` (`app-release.apk` + `.sha256`)
   - **Build Hat Khoroch Admin Android Release APK** → artifact `Hat-Khoroch-Admin-App-Release-APK` (`app-release.apk` + `.sha256`)

---

## 5. Option B — Build Locally / in External Container
Extract `Hat-Khoroch-Android-Build-Ready-Source.zip`, set your environment variables, and run `scripts/build-release-apks.sh`:

```bash
export ANDROID_HOME=/path/to/android-sdk
export ANDROID_KEYSTORE_PATH=/secure/path/hatkhoroch-release.jks
export ANDROID_KEYSTORE_PASSWORD="YOUR_KEYSTORE_PASSWORD"
export ANDROID_KEY_ALIAS="hatkhoroch_release"
export ANDROID_KEY_PASSWORD="YOUR_KEY_PASSWORD"

chmod +x scripts/build-release-apks.sh
./scripts/build-release-apks.sh
```

Signed outputs will be verified and copied to:
- `release-apks/Hat-Khoroch-User-Release.apk` (+ `.sha256`)
- `release-apks/Hat-Khoroch-Admin-Release.apk` (+ `.sha256`)

---

## 6. Post-Build Verification Commands
Before publishing, verify Package ID, Version Code, and Signature:

```bash
$ANDROID_HOME/build-tools/35.0.0/aapt2 dump badging release-apks/Hat-Khoroch-User-Release.apk | head -n 5
$ANDROID_HOME/build-tools/35.0.0/aapt2 dump badging release-apks/Hat-Khoroch-Admin-Release.apk | head -n 5
$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs release-apks/Hat-Khoroch-User-Release.apk
$ANDROID_HOME/build-tools/35.0.0/apksigner verify --print-certs release-apks/Hat-Khoroch-Admin-Release.apk
```

Expected:
- User APK package name: `com.hatkhoroch.app`
- Admin APK package name: `com.hatkhoroch.admin`
- Verified release signature (never `Android Debug`)

---

## 7. Publishing Future In-App Updates
1. Increment versions with `node scripts/bump-apk-version.mjs --user 1.0.1 --user-code 2` (or `--admin` flags for Admin App).
2. Rebuild and sign with the **exact same `.jks` keystore**.
3. Host the new signed APK on HTTPS (e.g. GitHub Releases or Netlify/CDN) and update the URL + version code in Admin Panel → **Update Management Center**.
