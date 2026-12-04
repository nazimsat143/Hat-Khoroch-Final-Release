#!/usr/bin/env bash
set -euo pipefail

# Hat Khoroch — Production Android Release APK Builder
# Builds BOTH:
#   1) User App  (com.hatkhoroch.app)
#   2) Admin App (com.hatkhoroch.admin)
#
# Refuses to fall back to Debug builds if signing credentials or Android tooling are missing.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT_DIR"

echo "=== Hat Khoroch Production Release APK Build ==="

# 1. Verify toolchain
missing_tools=()
for cmd in node npm java keytool; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    missing_tools+=("$cmd")
  fi
done

if [ -z "${ANDROID_HOME:-}" ] && [ -z "${ANDROID_SDK_ROOT:-}" ]; then
  missing_tools+=("ANDROID_HOME_or_ANDROID_SDK_ROOT")
fi

if [ "${#missing_tools[@]}" -gt 0 ]; then
  echo "ERROR: Missing required Android build tools: ${missing_tools[*]}" >&2
  echo "Install Node.js 20+, Temurin JDK 21, and Android SDK (API 35 / build-tools 35.0.0) before running this script." >&2
  exit 1
fi

SDK_DIR="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ ! -d "$SDK_DIR/platforms" ] || [ ! -d "$SDK_DIR/build-tools" ]; then
  echo "ERROR: Android SDK directory '$SDK_DIR' is missing 'platforms' or 'build-tools'." >&2
  exit 1
fi

# 2. Verify production signing credentials (never fall back to Debug)
missing_secrets=()
if [ -z "${ANDROID_KEYSTORE_PATH:-}" ] && [ -z "${ANDROID_KEYSTORE_BASE64:-}" ]; then
  missing_secrets+=("ANDROID_KEYSTORE_PATH or ANDROID_KEYSTORE_BASE64")
fi
[ -z "${ANDROID_KEYSTORE_PASSWORD:-}" ] && missing_secrets+=("ANDROID_KEYSTORE_PASSWORD")
[ -z "${ANDROID_KEY_ALIAS:-}" ] && missing_secrets+=("ANDROID_KEY_ALIAS")
[ -z "${ANDROID_KEY_PASSWORD:-}" ] && missing_secrets+=("ANDROID_KEY_PASSWORD")

if [ "${#missing_secrets[@]}" -gt 0 ]; then
  echo "ERROR: Missing production signing credentials: ${missing_secrets[*]}" >&2
  echo "Refusing to fall back to Debug APK. Supply your .jks keystore and credentials first." >&2
  exit 1
fi

TEMP_KEYSTORE=""
cleanup() {
  if [ -n "$TEMP_KEYSTORE" ] && [ -f "$TEMP_KEYSTORE" ]; then
    rm -f "$TEMP_KEYSTORE"
  fi
}
trap cleanup EXIT

if [ -n "${ANDROID_KEYSTORE_PATH:-}" ]; then
  if [ ! -f "$ANDROID_KEYSTORE_PATH" ]; then
    echo "ERROR: ANDROID_KEYSTORE_PATH does not exist: $ANDROID_KEYSTORE_PATH" >&2
    exit 1
  fi
  KEYSTORE_ABS="$(cd "$(dirname "$ANDROID_KEYSTORE_PATH")" && pwd)/$(basename "$ANDROID_KEYSTORE_PATH")"
else
  TEMP_KEYSTORE="$(mktemp /tmp/hatkhoroch-release-XXXXXX.jks)"
  printf '%s' "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$TEMP_KEYSTORE"
  KEYSTORE_ABS="$TEMP_KEYSTORE"
fi

echo "Verifying keystore alias '$ANDROID_KEY_ALIAS'..."
keytool -list -v -keystore "$KEYSTORE_ABS" -alias "$ANDROID_KEY_ALIAS" -storepass "$ANDROID_KEYSTORE_PASSWORD" | grep -iE "Alias name:|SHA256:" || true

# 3. Install dependencies & build web bundles
export VITE_SUPABASE_URL="${VITE_SUPABASE_URL:-https://zeeinbrbljsuaysdotow.supabase.co}"
export VITE_SUPABASE_PUBLISHABLE_KEY="${VITE_SUPABASE_PUBLISHABLE_KEY:-sb_publishable_3w6c-_NKj-mNn4bzQCqwEg_M53A3aGS}"

npm install
npm run typecheck
npm run build
VITE_APP_FLAVOR=admin npx vite build --outDir admin-android-source/dist-admin

# 4. Prepare & compile User Release APK (com.hatkhoroch.app)
npm install --no-save @capacitor/core@^7.0.0 @capacitor/cli@^7.0.0 @capacitor/android@^7.0.0 @capacitor/app@^7.0.0 @capacitor/share@^7.0.0
# Persist capacitor plugins into package.json only if not present so cap sync registers @capacitor/app & @capacitor/share
node -e "
const fs = require('fs');
const pkg = JSON.parse(fs.readFileSync('package.json','utf8'));
for (const d of ['@capacitor/core','@capacitor/android','@capacitor/app','@capacitor/share']) {
  if (!pkg.dependencies[d]) pkg.dependencies[d] = '^7.0.0';
}
pkg.devDependencies = pkg.devDependencies || {};
if (!pkg.devDependencies['@capacitor/cli']) pkg.devDependencies['@capacitor/cli'] = '^7.0.0';
fs.writeFileSync('package.json', JSON.stringify(pkg, null, 2) + '\n');
"
if [ ! -d "android" ]; then
  npx cap add android
fi
test -f android/gradlew || { echo "ERROR: android/gradlew missing" >&2; exit 1; }
test -f android/gradle/wrapper/gradle-wrapper.properties || { echo "ERROR: gradle-wrapper.properties missing" >&2; exit 1; }
node scripts/setup-android-overlay.mjs
npx cap sync android

(
  cd android
  chmod +x gradlew
  ./gradlew --version
  ./gradlew assembleRelease \
    -Pandroid.injected.signing.store.file="$KEYSTORE_ABS" \
    -Pandroid.injected.signing.store.password="$ANDROID_KEYSTORE_PASSWORD" \
    -Pandroid.injected.signing.key.alias="$ANDROID_KEY_ALIAS" \
    -Pandroid.injected.signing.key.password="$ANDROID_KEY_PASSWORD"
)

# 5. Prepare & compile Admin Release APK (com.hatkhoroch.admin)
(
  cd admin-android-source
  npm install
  if [ ! -d "android" ]; then
    npx cap add android
  fi
  test -f android/gradlew || { echo "ERROR: admin android/gradlew missing" >&2; exit 1; }
  test -f android/gradle/wrapper/gradle-wrapper.properties || { echo "ERROR: admin gradle-wrapper.properties missing" >&2; exit 1; }
  node ../scripts/setup-admin-android.mjs
  npx cap sync android
  cd android
  chmod +x gradlew
  ./gradlew --version
  ./gradlew assembleRelease \
    -Pandroid.injected.signing.store.file="$KEYSTORE_ABS" \
    -Pandroid.injected.signing.store.password="$ANDROID_KEYSTORE_PASSWORD" \
    -Pandroid.injected.signing.key.alias="$ANDROID_KEY_ALIAS" \
    -Pandroid.injected.signing.key.password="$ANDROID_KEY_PASSWORD"
)

# 6. Verify outputs, Package IDs & non-Debug Release signatures
mkdir -p release-apks
USER_APK="android/app/build/outputs/apk/release/app-release.apk"
ADMIN_APK="admin-android-source/android/app/build/outputs/apk/release/app-release.apk"

[ -s "$USER_APK" ] || { echo "ERROR: Missing User Release APK at $USER_APK" >&2; exit 1; }
[ -s "$ADMIN_APK" ] || { echo "ERROR: Missing Admin Release APK at $ADMIN_APK" >&2; exit 1; }

cp "$USER_APK" "release-apks/Hat-Khoroch-User-Release.apk"
cp "$ADMIN_APK" "release-apks/Hat-Khoroch-Admin-Release.apk"

APKSIGNER_BIN="$(find "$SDK_DIR/build-tools" -name apksigner 2>/dev/null | sort -V | tail -n 1 || true)"
AAPT2_BIN="$(find "$SDK_DIR/build-tools" -name aapt2 2>/dev/null | sort -V | tail -n 1 || true)"

verify_apk() {
  local apk="$1"
  local expected_pkg="$2"
  local cert_out=""
  if [ -n "$APKSIGNER_BIN" ]; then
    cert_out="$("$APKSIGNER_BIN" verify --print-certs "$apk")"
  else
    cert_out="$(keytool -printcert -jarfile "$apk")"
  fi
  echo "$cert_out"
  if echo "$cert_out" | grep -qi "CN=Android Debug"; then
    echo "ERROR: $apk is signed with Android Debug certificate!" >&2
    exit 1
  fi
  if [ -n "$AAPT2_BIN" ]; then
    local badging
    badging="$("$AAPT2_BIN" dump badging "$apk" | head -n 5)"
    echo "$badging"
    echo "$badging" | grep -q "name='$expected_pkg'" || {
      echo "ERROR: $apk package ID mismatch (expected $expected_pkg)" >&2
      exit 1
    }
  fi
  sha256sum "$apk" | tee "${apk}.sha256"
}

verify_apk "release-apks/Hat-Khoroch-User-Release.apk" "com.hatkhoroch.app"
verify_apk "release-apks/Hat-Khoroch-Admin-Release.apk" "com.hatkhoroch.admin"

echo "SUCCESS: Both signed Release APKs created and verified in release-apks/"
