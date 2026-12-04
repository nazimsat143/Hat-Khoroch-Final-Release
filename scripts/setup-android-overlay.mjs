import fs from 'node:fs'
import path from 'node:path'

const root = process.cwd()
const androidDir = path.join(root, 'android')
const appSrcDir = path.join(androidDir, 'app', 'src', 'main')
const javaDir = path.join(appSrcDir, 'java', 'com', 'hatkhoroch', 'app')
const manifestPath = path.join(appSrcDir, 'AndroidManifest.xml')
const buildGradlePath = path.join(androidDir, 'app', 'build.gradle')
const overlaySourceDir = path.join(root, 'android-overlay-source')

if (!fs.existsSync(androidDir)) {
  console.error('Error: android/ directory not found. Run `npx cap add android` first.')
  process.exit(1)
}

fs.mkdirSync(javaDir, { recursive: true })

// 1. Copy native floating overlay service & WebView bridge
for (const file of ['WatchOverlayService.java', 'WatchOverlayBridge.java']) {
  const src = path.join(overlaySourceDir, file)
  const dest = path.join(javaDir, file)
  fs.copyFileSync(src, dest)
  console.log(`Copied ${file} -> ${path.relative(root, dest)}`)
}

// 2. Write MainActivity.java with WatchOverlayBridge JavascriptInterface
const mainActivitySrc = path.join(overlaySourceDir, 'MainActivity-snippet.java')
const mainActivityDest = path.join(javaDir, 'MainActivity.java')
fs.copyFileSync(mainActivitySrc, mainActivityDest)
console.log(`Updated ${path.relative(root, mainActivityDest)}`)

// 3. Patch AndroidManifest.xml with overlay permissions, <queries>, service & deep links
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8')

  const permissionBlock = `
    <uses-permission android:name="android.permission.SYSTEM_ALERT_WINDOW" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />

    <queries>
        <package android:name="com.google.android.youtube" />
        <package android:name="com.facebook.katana" />
        <package android:name="com.facebook.lite" />
        <package android:name="com.whatsapp" />
        <package android:name="com.whatsapp.w4b" />
        <package android:name="com.facebook.orca" />
        <package android:name="com.imo.android.imoim" />
        <package android:name="com.imo.android.imoimhd" />
        <package android:name="com.imo.android.imoimbeta" />
        <package android:name="org.telegram.messenger" />
        <package android:name="org.thunderdog.challegram" />
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <category android:name="android.intent.category.BROWSABLE" />
            <data android:scheme="https" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="vnd.youtube" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="fb" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="fb-messenger" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="whatsapp" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="tg" />
        </intent>
        <intent>
            <action android:name="android.intent.action.VIEW" />
            <data android:scheme="imo" />
        </intent>
        <intent>
            <action android:name="android.intent.action.SEND" />
            <data android:mimeType="text/plain" />
        </intent>
    </queries>
`

  if (!manifest.includes('android.permission.SYSTEM_ALERT_WINDOW')) {
    manifest = manifest.replace('<application', `${permissionBlock}\n    <application`)
  }

  if (!manifest.includes('android:hardwareAccelerated=')) {
    manifest = manifest.replace('<application', '<application\n        android:hardwareAccelerated="true"')
  }
  if (!manifest.includes('android:usesCleartextTraffic=')) {
    manifest = manifest.replace('<application', '<application\n        android:usesCleartextTraffic="false"')
  }

  if (manifest.includes('android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK')) {
    manifest = manifest.replace(
      /android\.permission\.FOREGROUND_SERVICE_MEDIA_PLAYBACK/g,
      'android.permission.FOREGROUND_SERVICE_SPECIAL_USE'
    )
  }

  const serviceBlock = `
        <service
            android:name="com.hatkhoroch.app.WatchOverlayService"
            android:enabled="true"
            android:exported="false"
            android:foregroundServiceType="specialUse">
            <property
                android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="Floating watch timer overlay while viewing external videos" />
        </service>
`
  if (!manifest.includes('com.hatkhoroch.app.WatchOverlayService')) {
    manifest = manifest.replace('</application>', `${serviceBlock}\n    </application>`)
  } else if (!manifest.includes('PROPERTY_SPECIAL_USE_FGS_SUBTYPE')) {
    manifest = manifest.replace(/<service[\s\S]*?WatchOverlayService[\s\S]*?(?:\/>|<\/service>)/, serviceBlock.trim())
  }

  const deepLinkBlock = `
            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="hatkhoroch" android:host="invite" />
                <data android:scheme="hatkhoroch" android:host="r" />
            </intent-filter>
            <intent-filter android:autoVerify="true">
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="https" android:host="pocket-money-pro.netlify.app" android:pathPrefix="/invite" />
                <data android:scheme="https" android:host="pocket-money-pro.netlify.app" android:pathPrefix="/r" />
            </intent-filter>
`
  if (!manifest.includes('android:scheme="hatkhoroch"')) {
    manifest = manifest.replace('</activity>', `${deepLinkBlock}\n        </activity>`)
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8')
  console.log('Patched AndroidManifest.xml cleanly.')
}

// 4. Sync versionCode, versionName & enforce Package ID from src/lib/pwa.ts
const pwaTsPath = path.join(root, 'src', 'lib', 'pwa.ts')
if (fs.existsSync(pwaTsPath) && fs.existsSync(buildGradlePath)) {
  const pwaSrc = fs.readFileSync(pwaTsPath, 'utf8')
  const codeMatch = pwaSrc.match(/USER_APK_VERSION_CODE\s*=\s*(\d+)/)
  const nameMatch = pwaSrc.match(/USER_APK_VERSION_NAME\s*=\s*['"]([^'"]+)['"]/)
  let gradle = fs.readFileSync(buildGradlePath, 'utf8')
  gradle = gradle.replace(/applicationId\s+["'][^"']+["']/, 'applicationId "com.hatkhoroch.app"')
  if (codeMatch) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${codeMatch[1]}`)
  }
  if (nameMatch) {
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${nameMatch[1]}"`)
  }
  fs.writeFileSync(buildGradlePath, gradle, 'utf8')
  console.log(`Synced Gradle appId=com.hatkhoroch.app versionCode=${codeMatch?.[1] || '1'} versionName=${nameMatch?.[1] || '1.0.0'}`)
}

// 5. Apply Hat Khoroch Adaptive + Legacy launcher icons so APK icon fits cleanly on all Android masks without cropping
const resDir = path.join(appSrcDir, 'res')
const logo192 = path.join(root, 'public', 'icons', 'icon-192.png')
const logo512 = path.join(root, 'public', 'icons', 'icon-512.png')
const approvedLogo = path.join(root, 'public', 'icons', 'hat-khoroch-approved-logo.png')
const chosenIcon = fs.existsSync(logo512)
  ? logo512
  : fs.existsSync(logo192)
  ? logo192
  : fs.existsSync(approvedLogo)
  ? approvedLogo
  : null

if (chosenIcon && fs.existsSync(resDir)) {
  const valuesDir = path.join(resDir, 'values')
  const drawableDir = path.join(resDir, 'drawable')
  const drawableNodpiDir = path.join(resDir, 'drawable-nodpi')
  const anyDpiDir = path.join(resDir, 'mipmap-anydpi-v26')

  fs.mkdirSync(valuesDir, { recursive: true })
  fs.mkdirSync(drawableDir, { recursive: true })
  fs.mkdirSync(drawableNodpiDir, { recursive: true })
  fs.mkdirSync(anyDpiDir, { recursive: true })

  // Dedicated launcher background color (avoids duplicate resource collisions with Capacitor defaults)
  fs.writeFileSync(
    path.join(valuesDir, 'hk_launcher_colors.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="hk_launcher_background">#020A24</color>\n</resources>\n`,
    'utf8'
  )

  // Copy high-res icon to drawable-nodpi & wrap in 19% inset so entire logo stays inside Android's 66dp/108dp safe zone
  fs.copyFileSync(chosenIcon, path.join(drawableNodpiDir, 'hk_launcher_logo.png'))
  fs.writeFileSync(
    path.join(drawableDir, 'ic_launcher_foreground_inset.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<inset xmlns:android="http://schemas.android.com/apk/res/android"\n    android:drawable="@drawable/hk_launcher_logo"\n    android:insetTop="19%"\n    android:insetRight="19%"\n    android:insetBottom="19%"\n    android:insetLeft="19%" />\n`,
    'utf8'
  )

  const adaptiveXml = `<?xml version="1.0" encoding="utf-8"?>\n<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">\n    <background android:drawable="@color/hk_launcher_background"/>\n    <foreground android:drawable="@drawable/ic_launcher_foreground_inset"/>\n</adaptive-icon>\n`
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher.xml'), adaptiveXml, 'utf8')
  fs.writeFileSync(path.join(anyDpiDir, 'ic_launcher_round.xml'), adaptiveXml, 'utf8')

  for (const density of ['mipmap-mdpi', 'mipmap-hdpi', 'mipmap-xhdpi', 'mipmap-xxhdpi', 'mipmap-xxxhdpi']) {
    const dir = path.join(resDir, density)
    if (fs.existsSync(dir)) {
      fs.copyFileSync(chosenIcon, path.join(dir, 'ic_launcher.png'))
      fs.copyFileSync(chosenIcon, path.join(dir, 'ic_launcher_round.png'))
    }
  }
  console.log(`Applied Hat Khoroch adaptive + legacy launcher icon from ${path.relative(root, chosenIcon)}`)
}

