import { isCapacitorNativePlatform } from './pwa'

export type SocialSharePlatform = 'whatsapp' | 'messenger' | 'imo' | 'telegram' | 'facebook'

export interface NativeShareResult {
  status: 'shared' | 'copied' | 'cancelled' | 'failed'
}

export interface SocialShareResult {
  status: 'opened' | 'chooser' | 'copied' | 'failed'
}

export interface AndroidBridgeDiagnostics {
  isCapacitorNative: boolean
  hasNativeOverlayBridge: boolean
  hasNativeShareBridge: boolean
  hasNativeSocialShareBridge: boolean
  hasNativeExternalUrlBridge: boolean
  hasNativeClipboardBridge: boolean
  hasNativeDeepLinkBridge: boolean
  hasCapacitorAppPlugin: boolean
  hasCapacitorSharePlugin: boolean
}

export function getAndroidBridgeDiagnostics(): AndroidBridgeDiagnostics {
  if (typeof window === 'undefined') {
    return {
      isCapacitorNative: false,
      hasNativeOverlayBridge: false,
      hasNativeShareBridge: false,
      hasNativeSocialShareBridge: false,
      hasNativeExternalUrlBridge: false,
      hasNativeClipboardBridge: false,
      hasNativeDeepLinkBridge: false,
      hasCapacitorAppPlugin: false,
      hasCapacitorSharePlugin: false,
    }
  }

  const bridge = window.HatKhorochWatchOverlay
  const cap = window.Capacitor
  return {
    isCapacitorNative: isCapacitorNativePlatform(),
    hasNativeOverlayBridge: Boolean(bridge?.isOverlaySupported),
    hasNativeShareBridge: Boolean(bridge?.shareText),
    hasNativeSocialShareBridge: Boolean(bridge?.shareToApp),
    hasNativeExternalUrlBridge: Boolean(bridge?.openExternalUrl),
    hasNativeClipboardBridge: Boolean(bridge?.copyToClipboard),
    hasNativeDeepLinkBridge: Boolean(bridge?.consumePendingDeepLinkUrl),
    hasCapacitorAppPlugin: Boolean(cap?.Plugins?.App?.addListener || cap?.Plugins?.App?.getInfo),
    hasCapacitorSharePlugin: Boolean(cap?.Plugins?.Share?.share),
  }
}

export async function copyTextReliably(text: string): Promise<boolean> {
  const value = String(text ?? '')
  if (!value || typeof window === 'undefined') return false

  try {
    if (window.HatKhorochWatchOverlay?.copyToClipboard?.(value)) {
      return true
    }
  } catch {
    // fallback to Web Clipboard API
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // fallback to execCommand copy for restricted WebViews
  }

  try {
    const ta = document.createElement('textarea')
    ta.value = value
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    ta.style.top = '0'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.focus()
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return Boolean(ok)
  } catch {
    return false
  }
}

export async function readClipboardReliably(): Promise<string> {
  if (typeof window === 'undefined') return ''

  try {
    const nativeText = window.HatKhorochWatchOverlay?.readClipboardText?.()
    if (nativeText && nativeText.trim()) return nativeText
  } catch {
    // fallback to Web Clipboard API
  }

  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
      const text = await navigator.clipboard.readText()
      if (text) return text
    }
  } catch {
    // ignore restricted clipboard read
  }

  return ''
}

export function openExternalUrlReliably(rawUrl: string): boolean {
  const url = String(rawUrl || '').trim()
  if (!url || typeof window === 'undefined') return false

  try {
    if (window.HatKhorochWatchOverlay?.openExternalUrl?.(url)) {
      return true
    }
  } catch {
    // fallback to browser anchor/open
  }

  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.target = '_blank'
    anchor.rel = 'noopener noreferrer'
    document.body.appendChild(anchor)
    anchor.click()
    document.body.removeChild(anchor)
    return true
  } catch {
    try {
      window.location.href = url
      return true
    } catch {
      return false
    }
  }
}

export async function nativeShareReliably(opts: {
  title: string
  text: string
  url?: string
}): Promise<NativeShareResult> {
  const title = String(opts.title || 'Pocket Money').trim()
  const text = String(opts.text || '').trim()
  const url = String(opts.url || '').trim()

  if (!text || typeof window === 'undefined') return { status: 'failed' }

  // 1. Prefer Capacitor Share plugin when bundled in native APK
  const capShare = window.Capacitor?.Plugins?.Share?.share
  if (typeof capShare === 'function') {
    try {
      await capShare({
        title,
        text,
        url: url || undefined,
        dialogTitle: title,
      })
      return { status: 'shared' }
    } catch (err: any) {
      const msg = String(err?.message || '')
      if (/cancel/i.test(msg)) {
        return { status: 'cancelled' }
      }
    }
  }

  // 2. Native Android JavascriptInterface System Share Chooser (guaranteed inside APK)
  if (window.HatKhorochWatchOverlay?.shareText) {
    try {
      if (window.HatKhorochWatchOverlay.shareText(title, text)) {
        return { status: 'shared' }
      }
    } catch {
      // continue to Web Share / Clipboard fallback
    }
  }

  // 3. Browser Web Share API
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title,
        text,
      })
      return { status: 'shared' }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        return { status: 'cancelled' }
      }
      // On NotAllowedError / WebView block, fall back cleanly to reliable copy
    }
  }

  // 4. Reliable Clipboard Fallback
  const copied = await copyTextReliably(text)
  return { status: copied ? 'copied' : 'failed' }
}

export async function shareToSocialAppReliably(
  platform: SocialSharePlatform,
  opts: {
    title: string
    text: string
    url: string
    note?: string
  }
): Promise<SocialShareResult> {
  const text = String(opts.text || '').trim()
  const url = String(opts.url || '').trim()
  const note = String(opts.note || text).trim()

  await copyTextReliably(text)

  // 1. Inside Android APK: use native Intent launcher (never crashes WebView with ERR_UNKNOWN_URL_SCHEME)
  if (typeof window !== 'undefined' && window.HatKhorochWatchOverlay?.shareToApp) {
    try {
      const res = window.HatKhorochWatchOverlay.shareToApp(platform, text, url)
      if (res === 'opened' || res === 'chooser') {
        return { status: res }
      }
    } catch {
      // fall through to web fallbacks
    }
  }

  // 2. Browser / PWA Fallbacks
  if (platform === 'whatsapp') {
    const ok = openExternalUrlReliably(`https://wa.me/?text=${encodeURIComponent(text)}`)
    return { status: ok ? 'opened' : 'copied' }
  }

  if (platform === 'telegram') {
    const ok = openExternalUrlReliably(
      `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(note)}`
    )
    return { status: ok ? 'opened' : 'copied' }
  }

  if (platform === 'facebook') {
    const ok = openExternalUrlReliably(
      `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}&quote=${encodeURIComponent(note)}`
    )
    return { status: ok ? 'opened' : 'copied' }
  }

  if (platform === 'messenger') {
    const shareRes = await nativeShareReliably({
      title: opts.title,
      text,
      url,
    })
    if (shareRes.status === 'shared') {
      return { status: 'chooser' }
    }
    if (!isCapacitorNativePlatform()) {
      openExternalUrlReliably(
        `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(url)}&quote=${encodeURIComponent(note)}`
      )
    }
    return { status: 'copied' }
  }

  if (platform === 'imo') {
    const shareRes = await nativeShareReliably({
      title: opts.title,
      text,
      url,
    })
    if (shareRes.status === 'shared') {
      return { status: 'chooser' }
    }
    return { status: 'copied' }
  }

  return { status: 'copied' }
}
