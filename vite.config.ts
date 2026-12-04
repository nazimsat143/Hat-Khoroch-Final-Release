import fs from 'node:fs'
import path from 'node:path'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

// Keep synchronized with src/lib/pwa.ts
const USER_APP_VERSION = '1.0.0'
const USER_APK_VERSION_NAME = '1.0.0'
const USER_APK_VERSION_CODE = 1
const ADMIN_APP_VERSION = '1.0.0'
const ADMIN_APK_VERSION_NAME = '1.0.0'
const ADMIN_APK_VERSION_CODE = 1

const BUILD_ID = `${USER_APP_VERSION}-${Date.now().toString(36)}`
const BUILT_AT = new Date().toISOString()

function getVersionManifestPayload() {
  return {
    appName: 'হাত খরচ',
    userAppVersion: USER_APP_VERSION,
    userApkVersionName: USER_APK_VERSION_NAME,
    userApkVersionCode: USER_APK_VERSION_CODE,
    adminAppVersion: ADMIN_APP_VERSION,
    adminApkVersionName: ADMIN_APK_VERSION_NAME,
    adminApkVersionCode: ADMIN_APK_VERSION_CODE,
    buildId: BUILD_ID,
    builtAt: BUILT_AT,
  }
}

function hatKhorochVersionManifestPlugin(): Plugin {
  const sendManifest = (res: any) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
    res.setHeader('Pragma', 'no-cache')
    res.setHeader('Expires', '0')
    res.end(JSON.stringify(getVersionManifestPayload(), null, 2))
  }

  return {
    name: 'hat-khoroch-version-manifest',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0]
        if (cleanUrl === '/dev-sw.js' || cleanUrl === '/sw.js') {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
          res.end(
            `self.addEventListener('install', () => self.skipWaiting());\nself.addEventListener('activate', (e) => { e.waitUntil(self.registration.unregister().then(() => self.clients.claim())); });\n`
          )
          return
        }
        if (cleanUrl === '/manifest.webmanifest') {
          res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
          res.end(
            JSON.stringify({
              id: '/',
              name: 'হাত খরচ',
              short_name: 'হাত খরচ',
              start_url: '/',
              display: 'standalone',
              background_color: '#071225',
              theme_color: '#071225',
            })
          )
          return
        }
        if (cleanUrl.endsWith('.zip')) {
          const fname = path.basename(cleanUrl)
          res.setHeader('Content-Type', 'application/zip')
          res.setHeader('Content-Disposition', `attachment; filename="${fname}"`)
          res.setHeader('Cache-Control', 'no-store')
        }
        next()
      })
      server.middlewares.use('/version.json', (_req, res) => sendManifest(res))
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => {
        const cleanUrl = (req.url || '').split('?')[0]
        if (cleanUrl.endsWith('.zip')) {
          const fname = path.basename(cleanUrl)
          res.setHeader('Content-Type', 'application/zip')
          res.setHeader('Content-Disposition', `attachment; filename="${fname}"`)
          res.setHeader('Cache-Control', 'no-store')
        }
        next()
      })
      server.middlewares.use('/version.json', (_req, res) => {
        const distFile = path.resolve(process.cwd(), 'dist', 'version.json')
        if (fs.existsSync(distFile)) {
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate')
          res.setHeader('Pragma', 'no-cache')
          res.setHeader('Expires', '0')
          res.end(fs.readFileSync(distFile, 'utf8'))
          return
        }
        sendManifest(res)
      })
    },
    writeBundle(outputOptions) {
      const outDir = outputOptions.dir || path.resolve(process.cwd(), 'dist')
      fs.mkdirSync(outDir, { recursive: true })
      fs.writeFileSync(
        path.join(outDir, 'version.json'),
        JSON.stringify(getVersionManifestPayload(), null, 2),
        'utf8'
      )
    },
  }
}

export default defineConfig({
  define: {
    __APP_BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [
    react(),
    tailwindcss(),
    hatKhorochVersionManifestPlugin(),
    VitePWA({
      registerType: 'prompt',
      manifestFilename: 'manifest.webmanifest',
      includeAssets: [
        'favicon.ico',
        'favicon.png',
        'icons/icon-192.png',
        'icons/icon-512.png',
        'icons/icon-512-maskable.png',
        'icons/apple-touch-icon.png',
        'icons/header-logo.png',
        'icons/hat-khoroch-approved-logo.png',
      ],
      manifest: {
        id: '/',
        name: 'হাত খরচ',
        short_name: 'হাত খরচ',
        description: 'হাত খরচ — কাজ করুন, শিখুন, আয় করুন।',
        lang: 'bn-BD',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        display_override: ['standalone', 'minimal-ui'],
        orientation: 'portrait-primary',
        background_color: '#071225',
        theme_color: '#071225',
        categories: ['finance', 'productivity', 'utilities'],
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: '/icons/icon-512-maskable.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        cleanupOutdatedCaches: true,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        globIgnores: ['**/*.zip', 'version.json', 'admin-app/**', 'admin-download/**', '.well-known/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [
          /^\/version\.json/,
          /^\/\.well-known/,
          /^\/admin-app/,
          /^\/admin-download/,
          /^\/download\.html/,
          /^\/api/,
          /\.zip$/,
          /\.sql$/,
          /\.md$/,
        ],
        runtimeCaching: [
          {
            urlPattern: /\/version\.json(?:\?.*)?$/i,
            handler: 'NetworkOnly',
          },
          {
            urlPattern: /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
            handler: 'StaleWhileRevalidate',
            options: {
              cacheName: 'google-fonts-cache',
              expiration: { maxEntries: 16, maxAgeSeconds: 60 * 60 * 24 * 30 },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
        suppressWarnings: true,
      },
    }),
  ],
  server: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
  },
  preview: {
    port: 3000,
    host: '0.0.0.0',
    allowedHosts: true,
  },
})
