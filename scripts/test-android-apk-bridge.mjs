import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()

console.log('=== POCKET MONEY ANDROID APK BRIDGE & GITHUB WORKFLOW VERIFICATION ===')

// 1. GitHub Actions APK Workflow includes @capacitor/app and @capacitor/share + overlay patch
const wf = fs.readFileSync(path.join(root, '.github/workflows/build-user-apk.yml'), 'utf8')
assert.match(wf, /@capacitor\/core/, 'Workflow must install @capacitor/core')
assert.match(wf, /@capacitor\/android/, 'Workflow must install @capacitor/android')
assert.match(wf, /@capacitor\/app/, 'Workflow must install @capacitor/app for deep links & App.getInfo')
assert.match(wf, /@capacitor\/share/, 'Workflow must install @capacitor/share for native share sheet')
assert.ok(!/npm install\s+--no-save[\s\S]*@capacitor\/app/.test(wf), 'Workflow must NOT pass --no-save so npx cap sync android discovers plugins from package.json')
assert.match(wf, /node scripts\/setup-android-overlay\.mjs/, 'Workflow must run setup-android-overlay.mjs')
assert.match(wf, /npx cap sync android/, 'Workflow must sync Capacitor Android project')
console.log('PASS [Android-1]: GitHub Actions workflow installs Capacitor App & Share plugins and runs overlay setup')

// 2. Native Java Bridge exposes Share, Social Intents, Clipboard, External URL, and Deep Link Bridge
const bridgeJava = fs.readFileSync(path.join(root, 'android-overlay-source/WatchOverlayBridge.java'), 'utf8')
for (const method of [
  'copyToClipboard',
  'readClipboardText',
  'openExternalUrl',
  'shareText',
  'shareToApp',
  'consumePendingDeepLinkUrl',
  'getBridgeCapabilitiesJson',
  'recordIncomingDeepLink',
]) {
  assert.ok(bridgeJava.includes(method), `WatchOverlayBridge.java missing method: ${method}`)
}
console.log('PASS [Android-2]: WatchOverlayBridge.java exposes native Share, Social Intents, Clipboard, External URL & Deep Link bridge')

// 3. MainActivity attaches WebView DownloadListener & forwards onNewIntent deep links
const mainActivityJava = fs.readFileSync(path.join(root, 'android-overlay-source/MainActivity-snippet.java'), 'utf8')
assert.match(mainActivityJava, /setDownloadListener/, 'MainActivity must attach WebView DownloadListener for .apk downloads')
assert.match(mainActivityJava, /onNewIntent/, 'MainActivity must override onNewIntent for warm-start deep links')
assert.match(mainActivityJava, /WatchOverlayBridge\.recordIncomingDeepLink/, 'MainActivity must forward deep links to WatchOverlayBridge')
console.log('PASS [Android-3]: MainActivity-snippet.java configures WebView DownloadListener & warm/cold deep-link capture')

// 4. Android 11+ <queries> & deep link intent-filters present in setup-android-overlay.mjs & Manifest snippet
const setupScript = fs.readFileSync(path.join(root, 'scripts/setup-android-overlay.mjs'), 'utf8')
const manifestSnippet = fs.readFileSync(path.join(root, 'android-overlay-source/AndroidManifest-overlay-snippet.xml'), 'utf8')
for (const pkg of [
  'com.whatsapp',
  'com.facebook.orca',
  'com.imo.android.imoim',
  'org.telegram.messenger',
  'android.intent.action.SEND',
]) {
  assert.ok(setupScript.includes(pkg), `setup-android-overlay.mjs missing Android 11+ query: ${pkg}`)
  assert.ok(manifestSnippet.includes(pkg), `AndroidManifest-overlay-snippet.xml missing query: ${pkg}`)
}
assert.match(setupScript, /android:scheme="hatkhoroch" android:host="invite"/, 'setup-android-overlay.mjs must register custom scheme deep link')
assert.match(setupScript, /android:host="pocket-money-pro\.netlify\.app" android:pathPrefix="\/invite"/, 'setup-android-overlay.mjs must register HTTPS App Link')
console.log('PASS [Android-4]: AndroidManifest queries & deep-link intent-filters cover WhatsApp, Messenger, IMO, Telegram & /invite')

// 5. Frontend pages use Android-safe nativeBridge instead of raw crashing fb-messenger:// redirects
const referralUi = fs.readFileSync(path.join(root, 'src/pages/Referral.tsx'), 'utf8')
const dashboardUi = fs.readFileSync(path.join(root, 'src/pages/Dashboard.tsx'), 'utf8')
const inviteUi = fs.readFileSync(path.join(root, 'src/pages/InviteWelcome.tsx'), 'utf8')
const registerUi = fs.readFileSync(path.join(root, 'src/pages/Register.tsx'), 'utf8')
const attrLib = fs.readFileSync(path.join(root, 'src/lib/referralAttribution.ts'), 'utf8')

assert.ok(!/window\.location\.href\s*=\s*`fb-messenger:\/\//.test(referralUi), 'Referral.tsx must not use raw fb-messenger:// window.location redirect')
assert.ok(!/window\.location\.href\s*=\s*`fb-messenger:\/\//.test(dashboardUi), 'Dashboard.tsx must not use raw fb-messenger:// window.location redirect')
assert.match(referralUi, /shareToSocialAppReliably/, 'Referral.tsx must use shareToSocialAppReliably')
assert.match(referralUi, /nativeShareReliably/, 'Referral.tsx must use nativeShareReliably')
assert.match(referralUi, /copyTextReliably/, 'Referral.tsx must use copyTextReliably')
assert.match(dashboardUi, /shareToSocialAppReliably/, 'Dashboard.tsx must use shareToSocialAppReliably')
assert.match(inviteUi, /openExternalUrlReliably/, 'InviteWelcome.tsx must route WebView APK click via openExternalUrlReliably')
assert.match(registerUi, /readClipboardReliably/, 'Register.tsx must use readClipboardReliably')
assert.match(attrLib, /consumePendingDeepLinkUrl/, 'referralAttribution.ts must check consumePendingDeepLinkUrl')
assert.match(attrLib, /hk-native-deep-link/, 'referralAttribution.ts must listen for hk-native-deep-link')
console.log('PASS [Android-5]: Frontend uses unified nativeBridge for sharing, clipboard, download, and deep links')

// 6. assetlinks.json validity
const assetLinks = JSON.parse(fs.readFileSync(path.join(root, 'public/.well-known/assetlinks.json'), 'utf8'))
assert.ok(Array.isArray(assetLinks) && assetLinks[0]?.target?.package_name === 'com.hatkhoroch.app', 'assetlinks.json must target com.hatkhoroch.app')
console.log('PASS [Android-6]: assetlinks.json valid for com.hatkhoroch.app')

// 7. Adaptive Launcher Icon safe-zone inset generation
assert.match(setupScript, /ic_launcher_foreground_inset\.xml/, 'setup-android-overlay.mjs must generate adaptive foreground inset XML')
assert.match(setupScript, /<adaptive-icon/, 'setup-android-overlay.mjs must write mipmap-anydpi-v26 adaptive icon XML')
const adminSetupScript = fs.readFileSync(path.join(root, 'scripts/setup-admin-android.mjs'), 'utf8')
assert.match(adminSetupScript, /ic_launcher_foreground_inset\.xml/, 'setup-admin-android.mjs must generate adaptive foreground inset XML')
console.log('PASS [Android-7]: Adaptive Launcher Icon (19% safe-zone inset) configured for User & Admin APKs')

// 8. WatchOverlayService & Bridge runtime safety, Close button, Admin isolation, and MediaHub server sync
const overlayServiceJava = fs.readFileSync(path.join(root, 'android-overlay-source/WatchOverlayService.java'), 'utf8')
assert.match(overlayServiceJava, /overlay_closed_by_user/, 'WatchOverlayService must support explicit user Close action')
assert.match(overlayServiceJava, /onTaskRemoved/, 'WatchOverlayService must clean up on app task removal')
assert.match(overlayServiceJava, /onDestroy/, 'WatchOverlayService must clean up resources onDestroy')
assert.match(overlayServiceJava, /canDrawOverlays/, 'WatchOverlayService must guard overlay permission safely')
assert.ok(overlayServiceJava.includes('\\"playbackVerified\\":false'), 'WatchOverlayService must never fake external playback verification')
assert.match(overlayServiceJava, /UPSIDE_DOWN_CAKE/, 'WatchOverlayService must gate specialUse FGS type on Android 14+ (UPSIDE_DOWN_CAKE)')
assert.match(overlayServiceJava, /FOREGROUND_SERVICE_TYPE_SPECIAL_USE/, 'WatchOverlayService must use FOREGROUND_SERVICE_TYPE_SPECIAL_USE')
assert.ok(!/FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK/.test(overlayServiceJava), 'WatchOverlayService must NOT declare mediaPlayback FGS type')
assert.match(setupScript, /FOREGROUND_SERVICE_SPECIAL_USE/, 'setup-android-overlay.mjs must declare FOREGROUND_SERVICE_SPECIAL_USE')
assert.match(setupScript, /foregroundServiceType="specialUse"/, 'setup-android-overlay.mjs must set specialUse service type')
assert.match(setupScript, /PROPERTY_SPECIAL_USE_FGS_SUBTYPE/, 'setup-android-overlay.mjs must set PROPERTY_SPECIAL_USE_FGS_SUBTYPE')
assert.ok(!/foregroundServiceType="mediaPlayback"/.test(setupScript), 'setup-android-overlay.mjs must NOT set mediaPlayback')
assert.match(manifestSnippet, /FOREGROUND_SERVICE_SPECIAL_USE/, 'AndroidManifest snippet must declare FOREGROUND_SERVICE_SPECIAL_USE')
assert.match(manifestSnippet, /foregroundServiceType="specialUse"/, 'AndroidManifest snippet must set specialUse service type')
assert.match(manifestSnippet, /PROPERTY_SPECIAL_USE_FGS_SUBTYPE/, 'AndroidManifest snippet must set PROPERTY_SPECIAL_USE_FGS_SUBTYPE')
assert.ok(!/FOREGROUND_SERVICE_MEDIA_PLAYBACK|mediaPlayback/.test(manifestSnippet), 'AndroidManifest snippet must NOT use mediaPlayback')
assert.match(bridgeJava, /clearActiveWebView/, 'WatchOverlayBridge must release WebView WeakReference on destroy')
assert.match(bridgeJava, /hk-native-app-resumed/, 'WatchOverlayBridge must dispatch resume events to WebView')
assert.match(mainActivityJava, /onDestroy/, 'MainActivity must clean up WatchOverlayBridge onDestroy')

const adminAppTsx = fs.readFileSync(path.join(root, 'src/pages/AdminApp.tsx'), 'utf8')
const adminDashboardTsx = fs.readFileSync(path.join(root, 'src/pages/AdminDashboard.tsx'), 'utf8')
assert.ok(!/nativeWatchOverlay|WatchOverlayService|SYSTEM_ALERT_WINDOW/.test(adminSetupScript), 'Admin Android setup must NOT include overlay service or permission')
assert.ok(!/nativeWatchOverlay|HatKhorochWatchOverlay/.test(adminAppTsx) && !/nativeWatchOverlay|HatKhorochWatchOverlay/.test(adminDashboardTsx), 'Admin App must NOT import or mount User overlay controls')

const mediaHubTsx = fs.readFileSync(path.join(root, 'src/pages/MediaHub.tsx'), 'utf8')
assert.match(mediaHubTsx, /syncActiveWatchSessionFromServer/, 'MediaHub must re-sync Watch Session from server on resume/reconnect')
assert.match(mediaHubTsx, /NATIVE_APP_RESUMED_EVENT/, 'MediaHub must listen to hk-native-app-resumed event')
console.log('PASS [Android-8]: Overlay lifecycle hardening, permission fallback, Admin isolation & server sync verified')

console.log('\nALL ANDROID APK BRIDGE & WORKFLOW CHECKS PASSED.')

