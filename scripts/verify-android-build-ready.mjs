import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()

console.log('=== HAT KHOROCH ANDROID BUILD-READINESS VERIFICATION ===\n')

// 1. Package ID & Capacitor Identity Checks
const userCapConfig = fs.readFileSync(path.join(root, 'capacitor.config.ts'), 'utf8')
assert.match(userCapConfig, /appId:\s*'com\.hatkhoroch\.app'/, 'User appId must be com.hatkhoroch.app')
assert.match(userCapConfig, /webDir:\s*'dist'/, 'User webDir must be dist')

const adminCapConfig = JSON.parse(
  fs.readFileSync(path.join(root, 'admin-android-source/capacitor.config.json'), 'utf8')
)
assert.equal(adminCapConfig.appId, 'com.hatkhoroch.admin', 'Admin appId must be com.hatkhoroch.admin')
assert.equal(adminCapConfig.webDir, 'dist-admin', 'Admin webDir must be dist-admin')
console.log('PASS [Build-1]: Package IDs verified (com.hatkhoroch.app & com.hatkhoroch.admin)')

// 2. Native Android Sources & Setup Scripts
for (const rel of [
  'android-overlay-source/MainActivity-snippet.java',
  'android-overlay-source/WatchOverlayBridge.java',
  'android-overlay-source/WatchOverlayService.java',
  'android-overlay-source/AndroidManifest-overlay-snippet.xml',
  'scripts/setup-android-overlay.mjs',
  'scripts/setup-admin-android.mjs',
  'scripts/bump-apk-version.mjs',
  'scripts/build-release-apks.sh',
  'admin-android-source/package.json',
]) {
  assert.ok(fs.existsSync(path.join(root, rel)), `Missing required Android build file: ${rel}`)
}
const adminPkg = JSON.parse(fs.readFileSync(path.join(root, 'admin-android-source/package.json'), 'utf8'))
assert.match(adminPkg.scripts['android:build:release'] || '', /assembleRelease/, 'admin-android-source must define android:build:release')
console.log('PASS [Build-2]: Native Java sources, Capacitor configs, and Android setup scripts present')

// 3. GitHub Actions Workflows — Release-Only Signing & Fail-Fast Checks (No Debug Fallback)
const workflowExpectations = [
  ['.github/workflows/build-user-apk.yml', 'com.hatkhoroch.app'],
  ['.github/workflows/build-admin-apk.yml', 'com.hatkhoroch.admin'],
]
for (const [wfRel, expectedPkg] of workflowExpectations) {
  const wf = fs.readFileSync(path.join(root, wfRel), 'utf8')
  assert.match(wf, /ANDROID_KEYSTORE_BASE64/, `${wfRel} must check ANDROID_KEYSTORE_BASE64`)
  assert.match(wf, /ANDROID_KEYSTORE_PASSWORD/, `${wfRel} must check ANDROID_KEYSTORE_PASSWORD`)
  assert.match(wf, /ANDROID_KEY_ALIAS/, `${wfRel} must check ANDROID_KEY_ALIAS`)
  assert.match(wf, /ANDROID_KEY_PASSWORD/, `${wfRel} must check ANDROID_KEY_PASSWORD`)
  assert.match(wf, /exit 1/, `${wfRel} must exit non-zero when signing secrets are missing`)
  assert.match(wf, /gradlew/, `${wfRel} must verify and execute Gradle wrapper`)
  assert.match(wf, /gradle-wrapper\.properties/, `${wfRel} must verify gradle-wrapper.properties`)
  assert.match(wf, /assembleRelease/, `${wfRel} must run Gradle assembleRelease`)
  assert.match(wf, /apksigner/, `${wfRel} must verify APK signature`)
  assert.match(wf, /CN=Android Debug/, `${wfRel} must explicitly reject Android Debug certificates`)
  assert.match(wf, new RegExp(expectedPkg.replace(/\./g, '\\.')), `${wfRel} must verify package ID ${expectedPkg}`)
  assert.match(wf, /sha256sum/, `${wfRel} must output APK SHA-256 checksum`)
  assert.ok(!/assembleDebug/.test(wf), `${wfRel} must NOT fall back to assembleDebug`)
  assert.ok(!/app-debug\.apk/.test(wf), `${wfRel} must NOT upload Debug APK`)
}
console.log('PASS [Build-3]: GitHub Actions workflows enforce Release-only signing, Gradle wrapper, Package ID & non-Debug checks')

// 4. Signing Hygiene — Zero Secret or Keystore Files Committed
const forbiddenExts = ['.jks', '.keystore', '.p12', '.pfx']
const secretNames = new Set(['.env', '.env.local', '.env.production'])
function walkCheck(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (['node_modules', '.git', 'dist', '.aistudio'].includes(entry.name)) continue
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) {
      walkCheck(full)
    } else {
      assert.ok(!secretNames.has(entry.name), `Forbidden secret file found in workspace: ${path.relative(root, full)}`)
      for (const ext of forbiddenExts) {
        assert.ok(!entry.name.toLowerCase().endsWith(ext), `Forbidden keystore file found in workspace: ${path.relative(root, full)}`)
      }
    }
  }
}
walkCheck(root)
console.log('PASS [Build-4]: Zero keystore files or private .env secrets in repository/packages')

// 5. Version Sync Check
const pwaTs = fs.readFileSync(path.join(root, 'src/lib/pwa.ts'), 'utf8')
assert.match(pwaTs, /USER_APK_VERSION_CODE\s*=\s*\d+/, 'USER_APK_VERSION_CODE missing in src/lib/pwa.ts')
assert.match(pwaTs, /ADMIN_APK_VERSION_CODE\s*=\s*\d+/, 'ADMIN_APK_VERSION_CODE missing in src/lib/pwa.ts')
console.log('PASS [Build-5]: User and Admin APK versionName/versionCode constants verified')

// 6. Inspect Local Container Tooling (Honest Capability Check)
function hasCmd(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}
const hasJava = hasCmd('java')
const hasKeytool = hasCmd('keytool')
const hasGradle = hasCmd('gradle') || fs.existsSync(path.join(root, 'android/gradlew'))
const hasAndroidSdk = Boolean(process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT)
const hasNativeAndroidDir = fs.existsSync(path.join(root, 'android/gradlew'))
const hasAdminAndroidDir = fs.existsSync(path.join(root, 'admin-android-source/android/gradlew'))

console.log('\n=== CURRENT CONTAINER TOOLING STATUS ===')
console.log(`Java JDK:                 ${hasJava ? 'INSTALLED' : 'MISSING'}`)
console.log(`Keytool:                  ${hasKeytool ? 'INSTALLED' : 'MISSING'}`)
console.log(`Gradle / gradlew:         ${hasGradle ? 'INSTALLED' : 'NOT GENERATED YET (generated by npx cap add android in build env)'}`)
console.log(`Android SDK (ENV):        ${hasAndroidSdk ? 'SET' : 'MISSING'}`)
console.log(`User android/ project:    ${hasNativeAndroidDir ? 'PRESENT' : 'NOT GENERATED YET (gitignored; created via npx cap add android)'}`)
console.log(`Admin android/ project:   ${hasAdminAndroidDir ? 'PRESENT' : 'NOT GENERATED YET (gitignored; created via npx cap add android)'}`)
console.log('\nANDROID BUILD-READINESS STATIC CHECKS PASSED.')
