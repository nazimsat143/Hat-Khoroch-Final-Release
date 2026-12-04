import fs from 'node:fs'
import path from 'node:path'

const cwd = process.cwd()
const isInsideAdminDir = path.basename(cwd) === 'admin-android-source'
const root = isInsideAdminDir ? path.resolve(cwd, '..') : cwd
const adminSourceDir = path.join(root, 'admin-android-source')
const androidDir = path.join(adminSourceDir, 'android')
const appSrcDir = path.join(androidDir, 'app', 'src', 'main')
const javaDir = path.join(appSrcDir, 'java', 'com', 'hatkhoroch', 'admin')
const manifestPath = path.join(appSrcDir, 'AndroidManifest.xml')
const buildGradlePath = path.join(androidDir, 'app', 'build.gradle')

if (!fs.existsSync(androidDir)) {
  console.error('Error: admin-android-source/android/ directory not found. Run `npx cap add android` inside admin-android-source first.')
  process.exit(1)
}

fs.mkdirSync(javaDir, { recursive: true })

// 1. Write optimized MainActivity.java with hardware acceleration & persistent DOM storage
const mainActivityJava = `package com.hatkhoroch.admin;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.WebSettings;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    if (getBridge() != null && getBridge().getWebView() != null) {
      WebView webView = getBridge().getWebView();
      webView.setLayerType(View.LAYER_TYPE_HARDWARE, null);
      WebSettings settings = webView.getSettings();
      settings.setDomStorageEnabled(true);
      settings.setDatabaseEnabled(true);
      webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
        if (url == null || url.trim().isEmpty()) return;
        try {
          Uri parsed = Uri.parse(url.trim());
          String scheme = parsed.getScheme();
          if (scheme == null || (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme))) {
            return;
          }
          Intent downloadIntent = new Intent(Intent.ACTION_VIEW, parsed);
          downloadIntent.addCategory(Intent.CATEGORY_BROWSABLE);
          downloadIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
          startActivity(downloadIntent);
        } catch (Exception ignored) {
        }
      });
    }
  }
}
`
const mainActivityPath = path.join(javaDir, 'MainActivity.java')
fs.writeFileSync(mainActivityPath, mainActivityJava, 'utf8')
console.log(`Updated ${path.relative(root, mainActivityPath)}`)

// 2. Patch AndroidManifest.xml with hardware acceleration, HTTPS security, and notifications permission
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8')

  if (!manifest.includes('android.permission.POST_NOTIFICATIONS')) {
    manifest = manifest.replace(
      '<application',
      `    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />\n\n    <application`
    )
  }

  if (!manifest.includes('android:hardwareAccelerated=')) {
    manifest = manifest.replace('<application', '<application android:hardwareAccelerated="true"')
  }

  if (!manifest.includes('android:usesCleartextTraffic=')) {
    manifest = manifest.replace('<application', '<application android:usesCleartextTraffic="false"')
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8')
  console.log('Patched admin-android-source AndroidManifest.xml cleanly.')
}

// 3. Sync Gradle applicationId, versionCode & versionName from src/lib/pwa.ts (ADMIN_APK_VERSION_CODE / NAME)
const pwaTsPath = path.join(root, 'src', 'lib', 'pwa.ts')
if (fs.existsSync(pwaTsPath) && fs.existsSync(buildGradlePath)) {
  const pwaSrc = fs.readFileSync(pwaTsPath, 'utf8')
  const codeMatch = pwaSrc.match(/ADMIN_APK_VERSION_CODE\s*=\s*(\d+)/)
  const nameMatch = pwaSrc.match(/ADMIN_APK_VERSION_NAME\s*=\s*['"]([^'"]+)['"]/)
  let gradle = fs.readFileSync(buildGradlePath, 'utf8')
  gradle = gradle.replace(/applicationId\s+["'][^"']+["']/, 'applicationId "com.hatkhoroch.admin"')
  if (codeMatch) {
    gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${codeMatch[1]}`)
  }
  if (nameMatch) {
    gradle = gradle.replace(/versionName\s+"[^"]+"/, `versionName "${nameMatch[1]}"`)
  }
  fs.writeFileSync(buildGradlePath, gradle, 'utf8')
  console.log(`Synced Admin Gradle appId=com.hatkhoroch.admin versionCode=${codeMatch?.[1] || '1'} versionName=${nameMatch?.[1] || '1.0.0'}`)
}

// 4. Apply Hat Khoroch Adaptive + Legacy launcher icons so Admin APK icon fits cleanly on all Android masks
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

  fs.writeFileSync(
    path.join(valuesDir, 'hk_launcher_colors.xml'),
    `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="hk_launcher_background">#020A24</color>\n</resources>\n`,
    'utf8'
  )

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
  console.log(`Applied Admin APK adaptive + legacy launcher icon from ${path.relative(root, chosenIcon)}`)
}

