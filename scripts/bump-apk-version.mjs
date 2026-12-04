#!/usr/bin/env node
import fs from 'node:fs'
import path from 'node:path'

const args = process.argv.slice(2)
function readArg(flag) {
  const idx = args.indexOf(flag)
  return idx !== -1 && args[idx + 1] ? args[idx + 1].trim() : null
}

const nextUserVer = readArg('--user')
const nextUserCodeRaw = readArg('--user-code')
const nextAdminVer = readArg('--admin')
const nextAdminCodeRaw = readArg('--admin-code')

if (!nextUserVer && !nextUserCodeRaw && !nextAdminVer && !nextAdminCodeRaw) {
  console.log('Usage: node scripts/bump-apk-version.mjs [--user 1.0.1] [--user-code 2] [--admin 1.0.1] [--admin-code 2]')
  process.exit(0)
}

const root = process.cwd()
const updateTextFile = (relPath, replacer) => {
  const full = path.join(root, relPath)
  if (!fs.existsSync(full)) return false
  const prev = fs.readFileSync(full, 'utf8')
  const next = replacer(prev)
  if (next !== prev) {
    fs.writeFileSync(full, next, 'utf8')
    console.log(`Updated: ${relPath}`)
  }
  return true
}

const nextUserCode = nextUserCodeRaw ? Math.max(1, parseInt(nextUserCodeRaw, 10)) : null
const nextAdminCode = nextAdminCodeRaw ? Math.max(1, parseInt(nextAdminCodeRaw, 10)) : null

updateTextFile('src/lib/pwa.ts', (txt) => {
  let out = txt
  if (nextUserVer) {
    out = out.replace(/export const USER_APP_VERSION = '[^']*'/, `export const USER_APP_VERSION = '${nextUserVer}'`)
    out = out.replace(/export const USER_APK_VERSION_NAME = '[^']*'/, `export const USER_APK_VERSION_NAME = '${nextUserVer}'`)
  }
  if (nextUserCode) {
    out = out.replace(/export const USER_APK_VERSION_CODE = \d+/, `export const USER_APK_VERSION_CODE = ${nextUserCode}`)
  }
  if (nextAdminVer) {
    out = out.replace(/export const ADMIN_APP_VERSION = '[^']*'/, `export const ADMIN_APP_VERSION = '${nextAdminVer}'`)
    out = out.replace(/export const ADMIN_APK_VERSION_NAME = '[^']*'/, `export const ADMIN_APK_VERSION_NAME = '${nextAdminVer}'`)
  }
  if (nextAdminCode) {
    out = out.replace(/export const ADMIN_APK_VERSION_CODE = \d+/, `export const ADMIN_APK_VERSION_CODE = ${nextAdminCode}`)
  }
  return out
})

updateTextFile('vite.config.ts', (txt) => {
  let out = txt
  if (nextUserVer) {
    out = out.replace(/const USER_APP_VERSION = '[^']*'/, `const USER_APP_VERSION = '${nextUserVer}'`)
    out = out.replace(/const USER_APK_VERSION_NAME = '[^']*'/, `const USER_APK_VERSION_NAME = '${nextUserVer}'`)
  }
  if (nextUserCode) {
    out = out.replace(/const USER_APK_VERSION_CODE = \d+/, `const USER_APK_VERSION_CODE = ${nextUserCode}`)
  }
  if (nextAdminVer) {
    out = out.replace(/const ADMIN_APP_VERSION = '[^']*'/, `const ADMIN_APP_VERSION = '${nextAdminVer}'`)
    out = out.replace(/const ADMIN_APK_VERSION_NAME = '[^']*'/, `const ADMIN_APK_VERSION_NAME = '${nextAdminVer}'`)
  }
  if (nextAdminCode) {
    out = out.replace(/const ADMIN_APK_VERSION_CODE = \d+/, `const ADMIN_APK_VERSION_CODE = ${nextAdminCode}`)
  }
  return out
})

for (const adminJsPath of ['public/admin-app/app.js', 'admin-android-source/www/app.js']) {
  updateTextFile(adminJsPath, (txt) => {
    let out = txt
    if (nextAdminVer) {
      out = out.replace(/const ADMIN_APP_VERSION = '[^']*';/, `const ADMIN_APP_VERSION = '${nextAdminVer}';`)
    }
    if (nextAdminCode) {
      out = out.replace(/const ADMIN_APK_VERSION_CODE = \d+;/, `const ADMIN_APK_VERSION_CODE = ${nextAdminCode};`)
    }
    return out
  })
}

if (nextUserVer) {
  updateTextFile('package.json', (txt) => {
    const pkg = JSON.parse(txt)
    pkg.version = nextUserVer
    return JSON.stringify(pkg, null, 2) + '\n'
  })
}

updateTextFile('android/app/build.gradle', (txt) => {
  let out = txt
  if (nextUserCode) out = out.replace(/versionCode\s+\d+/, `versionCode ${nextUserCode}`)
  if (nextUserVer) out = out.replace(/versionName\s+"[^"]*"/, `versionName "${nextUserVer}"`)
  return out
})
