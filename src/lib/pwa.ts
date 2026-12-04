import { useState, useEffect, useCallback } from 'react'

// Separate compiled versions for User App vs Admin App and Native APK versionCode
export const USER_APP_VERSION = '1.0.0'
export const USER_APK_VERSION_NAME = '1.0.0'
export const USER_APK_VERSION_CODE = 1

export const ADMIN_APP_VERSION = '1.0.0'
export const ADMIN_APK_VERSION_NAME = '1.0.0'
export const ADMIN_APK_VERSION_CODE = 1

// Backward-compatible alias for User App compiled version
export const CURRENT_APP_VERSION = USER_APP_VERSION

export interface RemoteVersionManifest {
  appName?: string
  userAppVersion: string
  userApkVersionName: string
  userApkVersionCode: number
  adminAppVersion: string
  adminApkVersionName: string
  adminApkVersionCode: number
  buildId: string
  builtAt: string
}

export interface NativeAppBuildInfo {
  isNative: boolean
  platform: 'android' | 'ios' | 'web'
  versionName: string
  versionCode: number
}

export function getCompiledBuildId(): string {
  try {
    return typeof __APP_BUILD_ID__ === 'string' ? __APP_BUILD_ID__ : ''
  } catch {
    return ''
  }
}

export function normalizeVersion(v: string | undefined | null): string {
  return String(v || '1.0.0').trim().replace(/^v/i, '')
}

export function compareVersions(a: string, b: string): number {
  const pa = normalizeVersion(a).split('.').map((n) => parseInt(n, 10) || 0)
  const pb = normalizeVersion(b).split('.').map((n) => parseInt(n, 10) || 0)
  const len = Math.max(pa.length, pb.length, 3)
  for (let i = 0; i < len; i++) {
    const da = pa[i] || 0
    const db = pb[i] || 0
    if (da > db) return 1
    if (da < db) return -1
  }
  return 0
}

export function isCapacitorNativePlatform(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const cap = (window as any).Capacitor
    if (typeof cap?.isNativePlatform === 'function') {
      return Boolean(cap.isNativePlatform())
    }
    const p = cap?.getPlatform?.()
    return p === 'android' || p === 'ios'
  } catch {
    return false
  }
}

export async function getNativeAppBuildInfo(isAdminApp = false): Promise<NativeAppBuildInfo> {
  const defaultVersionName = isAdminApp ? ADMIN_APK_VERSION_NAME : USER_APK_VERSION_NAME
  const defaultVersionCode = isAdminApp ? ADMIN_APK_VERSION_CODE : USER_APK_VERSION_CODE

  if (typeof window === 'undefined') {
    return { isNative: false, platform: 'web', versionName: defaultVersionName, versionCode: defaultVersionCode }
  }

  try {
    const cap = (window as any).Capacitor
    const isNative = isCapacitorNativePlatform()
    const rawPlatform = cap?.getPlatform?.()
    const platform: 'android' | 'ios' | 'web' =
      rawPlatform === 'android' || rawPlatform === 'ios' ? rawPlatform : isNative ? 'android' : 'web'

    if (isNative && cap?.Plugins?.App?.getInfo) {
      const info = await cap.Plugins.App.getInfo()
      return {
        isNative: true,
        platform,
        versionName: normalizeVersion(info?.version || defaultVersionName),
        versionCode: Math.max(1, parseInt(String(info?.build || defaultVersionCode), 10) || defaultVersionCode),
      }
    }

    return {
      isNative,
      platform,
      versionName: defaultVersionName,
      versionCode: defaultVersionCode,
    }
  } catch {
    return {
      isNative: false,
      platform: 'web',
      versionName: defaultVersionName,
      versionCode: defaultVersionCode,
    }
  }
}

export async function fetchRemoteVersionManifest(): Promise<RemoteVersionManifest | null> {
  if (typeof fetch === 'undefined') return null
  try {
    const res = await fetch(`/version.json?_ts=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      headers: {
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
    })
    if (!res.ok) return null
    const data = await res.json()
    if (!data || typeof data !== 'object') return null
    return {
      appName: data.appName,
      userAppVersion: normalizeVersion(data.userAppVersion || USER_APP_VERSION),
      userApkVersionName: normalizeVersion(data.userApkVersionName || USER_APK_VERSION_NAME),
      userApkVersionCode: Math.max(1, Number(data.userApkVersionCode || USER_APK_VERSION_CODE) || 1),
      adminAppVersion: normalizeVersion(data.adminAppVersion || ADMIN_APP_VERSION),
      adminApkVersionName: normalizeVersion(data.adminApkVersionName || ADMIN_APK_VERSION_NAME),
      adminApkVersionCode: Math.max(1, Number(data.adminApkVersionCode || ADMIN_APK_VERSION_CODE) || 1),
      buildId: String(data.buildId || ''),
      builtAt: String(data.builtAt || ''),
    }
  } catch {
    return null
  }
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null)
  const [isInstalled, setIsInstalled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    const mq = window.matchMedia?.('(display-mode: standalone)')?.matches
    const iosStandalone = Boolean((window.navigator as any)?.standalone)
    return Boolean(mq || iosStandalone || isCapacitorNativePlatform())
  })
  const [isIOS, setIsIOS] = useState(false)

  useEffect(() => {
    const ua = window.navigator.userAgent || ''
    const ios = /iPad|iPhone|iPod/.test(ua) && !(window as any).MSStream
    setIsIOS(ios)

    const mq = window.matchMedia?.('(display-mode: standalone)')
    const onDisplayChange = (e: MediaQueryListEvent) => setIsInstalled(e.matches || isCapacitorNativePlatform())
    mq?.addEventListener?.('change', onDisplayChange)

    const onBeforeInstall = (e: Event) => {
      e.preventDefault()
      setDeferredPrompt(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => {
      setIsInstalled(true)
      setDeferredPrompt(null)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstall)
    window.addEventListener('appinstalled', onInstalled)

    return () => {
      mq?.removeEventListener?.('change', onDisplayChange)
      window.removeEventListener('beforeinstallprompt', onBeforeInstall)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return { outcome: 'unavailable' as const }
    await deferredPrompt.prompt()
    const choice = await deferredPrompt.userChoice
    if (choice.outcome === 'accepted') {
      setDeferredPrompt(null)
      setIsInstalled(true)
    }
    return choice
  }, [deferredPrompt])

  return {
    canPromptInstall: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    promptInstall,
  }
}

export function useOnlineStatus() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  )

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  return isOnline
}
