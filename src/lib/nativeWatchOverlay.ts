import type { MediaPlatform } from '../types'

export interface NativeOverlayStartPayload {
  sessionId: string
  videoUrl: string
  platform: MediaPlatform
  appName: string
  totalSeconds: number
  rewardPoints: number
  title: string
}

export interface NativeOverlayStartResult {
  started: boolean
  reason?: string
}

export interface NativeWatchStatus {
  active: boolean
  sessionId?: string
  elapsedSeconds?: number
  remainingSeconds?: number
  rewardPoints?: number
  completed?: boolean
  playbackVerified?: boolean
  timerSource?: string
}

export interface NativeOverlayDiagnostics {
  sdkInt: number | null
  overlaySupported: boolean
  overlayPermissionGranted: boolean
  notificationPermissionGranted: boolean
  serviceActive: boolean
}

interface HatKhorochAndroidBridge {
  isOverlaySupported?: () => boolean
  hasOverlayPermission?: () => boolean
  hasNotificationPermission?: () => boolean
  getOverlayDiagnosticsJson?: () => string
  openAppSettings?: () => boolean
  requestOverlayPermission?: () => void
  startWatchOverlay?: (payloadJson: string) => string | boolean
  stopWatchOverlay?: () => void
  getWatchStatus?: () => string
  copyToClipboard?: (text: string) => boolean
  readClipboardText?: () => string
  openExternalUrl?: (url: string) => boolean
  openMediaPlatformApp?: (videoUrl: string, platform: string) => boolean
  shareText?: (title: string, text: string) => boolean
  shareToApp?: (platform: string, text: string, url: string) => string
  consumePendingDeepLinkUrl?: () => string
  getBridgeCapabilitiesJson?: () => string
}

declare global {
  interface Window {
    HatKhorochWatchOverlay?: HatKhorochAndroidBridge
    Capacitor?: {
      isNativePlatform?: () => boolean
      getPlatform?: () => string
      Plugins?: {
        App?: {
          getInfo?: () => Promise<{ version?: string; build?: string }>
          getLaunchUrl?: () => Promise<{ url?: string } | null>
          addListener?: (
            eventName: string,
            cb: (event: { url?: string; isActive?: boolean }) => void
          ) => Promise<{ remove?: () => Promise<void> }>
        }
        Share?: {
          share?: (opts: {
            title?: string
            text?: string
            url?: string
            dialogTitle?: string
          }) => Promise<{ activityType?: string }>
        }
        WatchOverlay?: {
          hasOverlayPermission?: () => Promise<{ granted: boolean }>
          requestOverlayPermission?: () => Promise<{ granted: boolean }>
          startWatchOverlay?: (opts: NativeOverlayStartPayload) => Promise<NativeOverlayStartResult>
          stopWatchOverlay?: () => Promise<void>
          getWatchStatus?: () => Promise<NativeWatchStatus>
        }
      }
    }
  }
}

export const NATIVE_WATCH_COMPLETE_EVENT = 'hk-native-watch-complete'
export const NATIVE_WATCH_EXPAND_EVENT = 'hk-native-watch-expand'
export const NATIVE_WATCH_CANCELLED_EVENT = 'hk-native-watch-cancelled'
export const NATIVE_APP_RESUMED_EVENT = 'hk-native-app-resumed'

export function isNativeOverlayAvailable(): boolean {
  if (typeof window === 'undefined') return false
  if (window.HatKhorochWatchOverlay?.isOverlaySupported) {
    try {
      return Boolean(window.HatKhorochWatchOverlay.isOverlaySupported())
    } catch {
      return false
    }
  }
  return Boolean(
    window.Capacitor?.isNativePlatform?.() && window.Capacitor?.Plugins?.WatchOverlay?.startWatchOverlay
  )
}

export async function hasNativeOverlayPermission(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (window.HatKhorochWatchOverlay?.hasOverlayPermission) {
    try {
      return Boolean(window.HatKhorochWatchOverlay.hasOverlayPermission())
    } catch {
      return false
    }
  }
  if (window.Capacitor?.Plugins?.WatchOverlay?.hasOverlayPermission) {
    try {
      const res = await window.Capacitor.Plugins.WatchOverlay.hasOverlayPermission()
      return Boolean(res?.granted)
    } catch {
      return false
    }
  }
  return false
}

export async function requestNativeOverlayPermission(): Promise<void> {
  if (typeof window === 'undefined') return
  if (window.HatKhorochWatchOverlay?.requestOverlayPermission) {
    window.HatKhorochWatchOverlay.requestOverlayPermission()
    return
  }
  if (window.Capacitor?.Plugins?.WatchOverlay?.requestOverlayPermission) {
    await window.Capacitor.Plugins.WatchOverlay.requestOverlayPermission()
  }
}

export async function startNativeWatchOverlay(
  payload: NativeOverlayStartPayload
): Promise<NativeOverlayStartResult> {
  if (typeof window === 'undefined') return { started: false, reason: 'no_window' }

  if (window.HatKhorochWatchOverlay?.startWatchOverlay) {
    try {
      const raw = window.HatKhorochWatchOverlay.startWatchOverlay(JSON.stringify(payload))
      if (typeof raw === 'string') {
        return JSON.parse(raw) as NativeOverlayStartResult
      }
      return { started: Boolean(raw) }
    } catch (err: any) {
      return { started: false, reason: err?.message || 'bridge_error' }
    }
  }

  if (window.Capacitor?.Plugins?.WatchOverlay?.startWatchOverlay) {
    try {
      return await window.Capacitor.Plugins.WatchOverlay.startWatchOverlay(payload)
    } catch (err: any) {
      return { started: false, reason: err?.message || 'capacitor_error' }
    }
  }

  return { started: false, reason: 'not_supported' }
}

export async function stopNativeWatchOverlay(): Promise<void> {
  if (typeof window === 'undefined') return
  try {
    window.HatKhorochWatchOverlay?.stopWatchOverlay?.()
    await window.Capacitor?.Plugins?.WatchOverlay?.stopWatchOverlay?.()
  } catch {
    // ignore cleanup errors
  }
}

export async function getNativeWatchStatus(): Promise<NativeWatchStatus> {
  if (typeof window === 'undefined') return { active: false }
  if (window.HatKhorochWatchOverlay?.getWatchStatus) {
    try {
      const raw = window.HatKhorochWatchOverlay.getWatchStatus()
      return raw ? (JSON.parse(raw) as NativeWatchStatus) : { active: false }
    } catch {
      return { active: false }
    }
  }
  if (window.Capacitor?.Plugins?.WatchOverlay?.getWatchStatus) {
    try {
      return await window.Capacitor.Plugins.WatchOverlay.getWatchStatus()
    } catch {
      return { active: false }
    }
  }
  return { active: false }
}

export async function getNativeOverlayDiagnostics(): Promise<NativeOverlayDiagnostics> {
  const supported = isNativeOverlayAvailable()
  if (typeof window === 'undefined' || !supported) {
    return {
      sdkInt: null,
      overlaySupported: false,
      overlayPermissionGranted: false,
      notificationPermissionGranted: false,
      serviceActive: false,
    }
  }

  const bridge = window.HatKhorochWatchOverlay
  if (bridge?.getOverlayDiagnosticsJson) {
    try {
      const parsed = JSON.parse(bridge.getOverlayDiagnosticsJson()) as Partial<NativeOverlayDiagnostics>
      return {
        sdkInt: typeof parsed.sdkInt === 'number' ? parsed.sdkInt : null,
        overlaySupported: Boolean(parsed.overlaySupported ?? true),
        overlayPermissionGranted: Boolean(parsed.overlayPermissionGranted),
        notificationPermissionGranted: Boolean(parsed.notificationPermissionGranted),
        serviceActive: Boolean(parsed.serviceActive),
      }
    } catch {
      // fallback to individual getters
    }
  }

  const overlayPermissionGranted = await hasNativeOverlayPermission()
  return {
    sdkInt: null,
    overlaySupported: supported,
    overlayPermissionGranted,
    notificationPermissionGranted: bridge?.hasNotificationPermission ? Boolean(bridge.hasNotificationPermission()) : true,
    serviceActive: false,
  }
}

export function openNativeMediaPlatformApp(videoUrl: string, platform: MediaPlatform): boolean {
  if (typeof window === 'undefined') return false
  const cleanUrl = (videoUrl || '').trim()
  if (!/^https?:\/\//i.test(cleanUrl)) return false

  const bridge = window.HatKhorochWatchOverlay
  if (bridge?.openMediaPlatformApp) {
    try {
      return Boolean(bridge.openMediaPlatformApp(cleanUrl, platform))
    } catch {
      return false
    }
  }
  if (bridge?.openExternalUrl) {
    try {
      return Boolean(bridge.openExternalUrl(cleanUrl))
    } catch {
      return false
    }
  }
  return false
}
