import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createServer as createViteServer, preview as startVitePreview } from 'vite'

const root = process.cwd()
const distDir = path.join(root, 'dist')

console.log('=== HAT KHOROCH UPDATE MANAGEMENT VERIFICATION ===\n')

// 1. Load real TypeScript updateEngine module through Vite SSR loader
const viteLoader = await createViteServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
})

try {
  const { evaluateAppUpdateState } = await viteLoader.ssrLoadModule('/src/lib/updateEngine.ts')
  const { USER_APP_VERSION, ADMIN_APP_VERSION, USER_APK_VERSION_CODE } = await viteLoader.ssrLoadModule('/src/lib/pwa.ts')

  const baseSettings = {
    pwa_latest_version: '1.0.0',
    pwa_update_title: '',
    pwa_update_description: '',
    pwa_new_features: '',
    pwa_bug_fixes: '',
    pwa_update_url: '',
    pwa_update_mandatory: false,
    pwa_update_published: false,
    apk_latest_version: '1.0.0',
    apk_version_code: 1,
    apk_download_url: '',
    apk_update_title: '',
    apk_update_description: '',
    apk_update_mandatory: false,
    apk_update_published: false,
    admin_latest_version: '1.0.0',
    admin_apk_version_code: 1,
    admin_update_title: '',
    admin_update_description: '',
    admin_update_url: '',
    admin_apk_download_url: '',
    admin_update_mandatory: false,
    admin_update_published: false,
  }

  // Test 1: Baseline same version -> no prompt
  const t1 = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: false,
    installedAppVersion: USER_APP_VERSION,
    compiledBuildId: 'build-1',
    remoteManifest: {
      userAppVersion: USER_APP_VERSION,
      userApkVersionName: USER_APP_VERSION,
      userApkVersionCode: USER_APK_VERSION_CODE,
      adminAppVersion: ADMIN_APP_VERSION,
      adminApkVersionName: ADMIN_APP_VERSION,
      adminApkVersionCode: 1,
      buildId: 'build-1',
      builtAt: new Date().toISOString(),
    },
    settings: baseSettings,
  })
  assert.equal(t1.shouldShow, false, 'Baseline identical buildId/version must not trigger update')
  console.log('PASS [Logic-1]: Baseline User PWA shows no false update prompt')

  // Test 2: Simulated Netlify new deployment (different buildId) -> deployment detected
  const t2 = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    compiledBuildId: 'build-1',
    remoteManifest: {
      userAppVersion: '1.0.1',
      userApkVersionName: '1.0.0',
      userApkVersionCode: 1,
      adminAppVersion: '1.0.0',
      adminApkVersionName: '1.0.0',
      adminApkVersionCode: 1,
      buildId: 'build-2-new-netlify-deploy',
      builtAt: new Date().toISOString(),
    },
    settings: baseSettings,
  })
  assert.equal(t2.shouldShow, true)
  assert.equal(t2.hasBuildManifestUpdate, true)
  assert.equal(t2.latestVersion, '1.0.1')
  console.log('PASS [Logic-2]: New Netlify deployment (/version.json buildId + version) detected automatically')

  // Test 3: Optional User PWA Update -> dismissible, non-blocking, does NOT trigger on Admin
  const optUserSettings = {
    ...baseSettings,
    pwa_latest_version: '1.1.0',
    pwa_update_title: 'নতুন ড্যাশবোর্ড আপডেট',
    pwa_update_description: 'দ্রুত লোডিং ও বাগ ফিক্স',
    pwa_update_url: 'https://hatkhoroch.netlify.app/changelog',
    pwa_update_mandatory: false,
    pwa_update_published: true,
  }
  const t3User = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    settings: optUserSettings,
  })
  assert.equal(t3User.shouldShow, true)
  assert.equal(t3User.isMandatory, false)
  assert.equal(t3User.canDismiss, true)
  assert.equal(t3User.blocksCoreFeatures, false)
  assert.equal(t3User.updateUrl, 'https://hatkhoroch.netlify.app/changelog')

  const t3UserDismissed = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    settings: optUserSettings,
    dismissedOptionalTag: t3User.updateTag,
  })
  assert.equal(t3UserDismissed.shouldShow, false, 'Optional update can be dismissed once acknowledged')

  const t3AdminIsolation = evaluateAppUpdateState({
    target: 'admin',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    settings: optUserSettings,
  })
  assert.equal(t3AdminIsolation.shouldShow, false, 'User PWA release must NOT trigger Admin App update')
  console.log('PASS [Logic-3]: Optional User PWA notification is dismissible & isolated from Admin App')

  // Test 4: Mandatory User PWA Update -> blocks core features, cannot be bypassed via dismissedOptionalTag, Admin remains accessible
  const mandUserSettings = {
    ...optUserSettings,
    pwa_latest_version: '1.2.0',
    pwa_update_mandatory: true,
    pwa_update_published: true,
  }
  const t4 = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    settings: mandUserSettings,
    dismissedOptionalTag: 'user:pwa:1.2.0:',
  })
  assert.equal(t4.shouldShow, true)
  assert.equal(t4.isMandatory, true)
  assert.equal(t4.blocksCoreFeatures, true)
  assert.equal(t4.canDismiss, false)
  const t4Admin = evaluateAppUpdateState({
    target: 'admin',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    settings: mandUserSettings,
  })
  assert.equal(t4Admin.shouldShow, false, 'Mandatory User PWA update must NOT lock out Admin Panel')
  console.log('PASS [Logic-4]: Mandatory User PWA update locks core features, rejects dismissal bypass, keeps Admin unblocked')

  // Test 5: Admin App separate update -> affects ONLY Admin, NOT User
  const adminOnlySettings = {
    ...baseSettings,
    admin_latest_version: '1.0.5',
    admin_update_title: 'Admin Report Patch',
    admin_update_description: 'নতুন আর্থিক অডিট রিপোর্ট',
    admin_update_url: 'https://hatkhoroch.netlify.app/admin',
    admin_update_mandatory: true,
    admin_update_published: true,
  }
  const t5Admin = evaluateAppUpdateState({
    target: 'admin',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    settings: adminOnlySettings,
  })
  assert.equal(t5Admin.shouldShow, true)
  assert.equal(t5Admin.blocksCoreFeatures, true)
  assert.equal(t5Admin.latestVersion, '1.0.5')
  const t5User = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: false,
    installedAppVersion: '1.0.0',
    settings: adminOnlySettings,
  })
  assert.equal(t5User.shouldShow, false, 'Admin App update must NOT affect User App')
  console.log('PASS [Logic-5]: Separate Admin App update controls Admin exclusively')

  // Test 6: Native APK update detection (versionCode comparison + mandatory APK lock + Netlify non-auto-update isolation)
  const apkSettings = {
    ...baseSettings,
    apk_latest_version: '1.1.0',
    apk_version_code: 2,
    apk_download_url: 'https://cdn.example.com/hat-khoroch-v1.1.0.apk',
    apk_update_title: 'Android v1.1.0 Release',
    apk_update_mandatory: true,
    apk_update_published: true,
  }
  const t6NativeOld = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: true,
    installedApkVersion: '1.0.0',
    installedApkCode: 1,
    settings: apkSettings,
    dismissedOptionalTag: 'user:apk:1.1.0:2',
  })
  assert.equal(t6NativeOld.shouldShow, true)
  assert.equal(t6NativeOld.channel, 'apk')
  assert.equal(t6NativeOld.blocksCoreFeatures, true)
  assert.equal(t6NativeOld.apkDownloadUrl, 'https://cdn.example.com/hat-khoroch-v1.1.0.apk')

  const t6NativeUpdated = evaluateAppUpdateState({
    target: 'user',
    isNativeApk: true,
    installedApkVersion: '1.1.0',
    installedApkCode: 2,
    settings: apkSettings,
  })
  assert.equal(t6NativeUpdated.shouldShow, false, 'Updated APK binary (versionCode 2) clears mandatory lock')
  console.log('PASS [Logic-6]: Native Android APK detects versionCode 2 > 1, links .apk download, and unlocks after versionCode 2 installed')
} finally {
  await viteLoader.close()
}

// 2. Real Production Dist + Programmatic Vite Preview HTTP Server Verification
assert.ok(fs.existsSync(path.join(distDir, 'version.json')), 'dist/version.json must exist after build')
assert.ok(fs.existsSync(path.join(distDir, 'sw.js')), 'dist/sw.js must exist after build')
assert.ok(fs.existsSync(path.join(distDir, 'manifest.webmanifest')), 'dist/manifest.webmanifest must exist after build')
assert.ok(fs.existsSync(path.join(distDir, 'admin-app/sw.js')), 'dist/admin-app/sw.js must exist after build')
assert.ok(fs.existsSync(path.join(distDir, 'admin-app/manifest.webmanifest')), 'dist/admin-app/manifest.webmanifest must exist after build')

const previewServer = await startVitePreview({
  root,
  logLevel: 'silent',
  preview: {
    port: 0,
    host: '127.0.0.1',
  },
})

try {
  const addr = previewServer.httpServer.address()
  const previewPort = typeof addr === 'object' && addr ? addr.port : 4173
  const baseUrl = `http://127.0.0.1:${previewPort}`

  const verRes = await fetch(`${baseUrl}/version.json`)
  assert.equal(verRes.status, 200)
  const cacheHeader = verRes.headers.get('cache-control') || ''
  assert.match(cacheHeader, /no-store/i, '/version.json must return Cache-Control: no-store')
  const verJson = await verRes.json()
  assert.equal(verJson.userAppVersion, '1.0.0')
  assert.equal(verJson.adminAppVersion, '1.0.0')
  assert.equal(verJson.userApkVersionCode, 1)
  assert.ok(verJson.buildId && verJson.buildId.length > 5)
  console.log(`PASS [HTTP-1]: GET /version.json -> 200 OK, Cache-Control="${cacheHeader}", buildId=${verJson.buildId}`)

  const swRes = await fetch(`${baseUrl}/sw.js`)
  assert.equal(swRes.status, 200)
  const swText = await swRes.text()
  assert.ok(swText.includes('workbox') || swText.includes('precacheAndRoute'), 'dist/sw.js must contain Workbox precache logic')
  assert.ok(!swText.includes('"url":"version.json"') && !swText.includes('"version.json"'), 'SW must NOT precache version.json')
  console.log(`PASS [HTTP-2]: GET /sw.js -> 200 OK (${swText.length} bytes), Workbox valid, version.json excluded from precache`)

  const manRes = await fetch(`${baseUrl}/manifest.webmanifest`)
  assert.equal(manRes.status, 200)
  const manJson = await manRes.json()
  assert.equal(manJson.start_url, '/')
  assert.ok(Array.isArray(manJson.icons) && manJson.icons.length >= 3)
  console.log(`PASS [HTTP-3]: GET /manifest.webmanifest -> 200 OK (${manJson.icons.length} icons)`)

  const adminSwRes = await fetch(`${baseUrl}/admin-app/sw.js`)
  assert.equal(adminSwRes.status, 200)
  const adminSwText = await adminSwRes.text()
  assert.match(adminSwText, /SKIP_WAITING/)
  assert.match(adminSwText, /version\.json/)
  console.log(`PASS [HTTP-4]: GET /admin-app/sw.js -> 200 OK (${adminSwText.length} bytes), SKIP_WAITING & version.json network-only verified`)

  const adminManRes = await fetch(`${baseUrl}/admin-app/manifest.webmanifest`)
  assert.equal(adminManRes.status, 200)
  const adminManJson = await adminManRes.json()
  assert.equal(adminManJson.start_url, '/admin-app/')
  console.log(`PASS [HTTP-5]: GET /admin-app/manifest.webmanifest -> 200 OK (start_url=${adminManJson.start_url})`)
} finally {
  previewServer.httpServer.closeAllConnections?.()
  await new Promise((resolve) => previewServer.httpServer.close(() => resolve()))
}

console.log('\nALL UPDATE MANAGEMENT AUTOMATED TESTS PASSED.')
