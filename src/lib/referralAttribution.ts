export type ReferralInstallChannel = 'web' | 'pwa' | 'apk' | 'deep_link'

export interface PendingReferralAttribution {
  code: string
  token?: string
  channel: ReferralInstallChannel
  capturedAt: number
  expiresAt: number
}

export interface ParsedReferralLink {
  code: string
  token: string
  routePath: string | null
}

const STORAGE_KEY = 'hat_khoroch_pending_referral'
const META_STORAGE_KEY = 'hat_khoroch_pending_referral_meta'
const COOKIE_REF_NAME = 'hk_ref'
const COOKIE_ATT_NAME = 'hk_att'
const CACHE_NAME = 'hk-referral-attribution-v1'
const CACHE_URL = '/__hk_pending_referral.json'
const ATTRIBUTION_TTL_MS = 7 * 24 * 60 * 60 * 1000

export function normalizeReferralCode(raw: string | null | undefined): string {
  const cleaned = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/^HK-/, '')
    .replace(/[^A-Z0-9_-]/g, '')
  if (cleaned.length < 4 || cleaned.length > 24) return ''
  return cleaned
}

const DEFAULT_PUBLIC_APP_ORIGIN = 'https://pocket-money-pro.netlify.app'

export function resolvePublicAppOrigin(preferredOrigin?: string): string {
  const candidates = [
    preferredOrigin,
    typeof window !== 'undefined' ? window.location?.origin : '',
  ]
  for (const raw of candidates) {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '')
    if (!trimmed) continue
    try {
      const parsed = new URL(trimmed)
      const isHttps = parsed.protocol === 'https:'
      const isLocal = /^(localhost|127\.0\.0\.1)$/i.test(parsed.hostname)
      const isLegacyDomain = /^hatkhoroch\.netlify\.app$/i.test(parsed.hostname)
      if (isHttps && !isLocal && !isLegacyDomain) {
        return parsed.origin
      }
    } catch {
      // skip invalid origin
    }
  }
  return DEFAULT_PUBLIC_APP_ORIGIN
}

export function buildReferralDeepLink(code: string | null | undefined, origin?: string): string {
  const clean = normalizeReferralCode(code)
  const base = resolvePublicAppOrigin(origin)
  if (!clean) return `${base}/register`
  return `${base}/invite/${encodeURIComponent(clean)}`
}

const ADMIN_OR_TEMP_APK_URL_PATTERN =
  /(?:admin[-_]?apk|admin[-_]?app|admin[-_]?download|hat-khoroch-admin|pocket-money-admin|com\.hatkhoroch\.admin|(?:^|\/)admin(?:\/|$|\?|\.apk)|github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+\/artifacts)/i

export function isValidApkDownloadUrl(rawUrl: string | null | undefined): boolean {
  const u = String(rawUrl || '').trim()
  if (!u) return false
  if (ADMIN_OR_TEMP_APK_URL_PATTERN.test(u)) return false
  if (/replace_with|your[-_]?repo|example\.com\/placeholder/i.test(u)) return false
  if (u.startsWith('/') && u.length > 1) return true
  try {
    const parsed = new URL(u)
    if (parsed.protocol === 'https:') return true
    if (parsed.protocol === 'http:' && (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')) {
      return true
    }
    return false
  } catch {
    return false
  }
}

export function resolveUserApkDownloadUrl(
  ...candidates: Array<string | null | undefined>
): string {
  for (const item of candidates) {
    const trimmed = String(item || '').trim()
    if (isValidApkDownloadUrl(trimmed)) {
      return trimmed
    }
  }
  return ''
}

export function parseReferralFromUrl(rawUrl: string): ParsedReferralLink {
  const empty: ParsedReferralLink = { code: '', token: '', routePath: null }
  if (!rawUrl) return empty

  try {
    let urlObj: URL
    if (/^hatkhoroch:\/\//i.test(rawUrl)) {
      const normalized = rawUrl.replace(/^hatkhoroch:\/\//i, 'https://app.local/')
      urlObj = new URL(normalized)
    } else if (/^https?:\/\//i.test(rawUrl)) {
      urlObj = new URL(rawUrl)
    } else {
      urlObj = new URL(rawUrl, 'https://app.local')
    }

    const search = urlObj.searchParams
    const att = (search.get('att') || search.get('token') || '').trim()
    const queryRef = normalizeReferralCode(search.get('ref') || search.get('code') || search.get('referrer'))
    const path = urlObj.pathname.replace(/\/+$/, '')

    const inviteMatch = path.match(/^\/(?:invite|r)\/([^/]+)$/i)
    if (inviteMatch && inviteMatch[1]) {
      const pathCode = normalizeReferralCode(decodeURIComponent(inviteMatch[1]))
      if (pathCode) {
        return {
          code: pathCode,
          token: att,
          routePath: `/invite/${encodeURIComponent(pathCode)}${att ? `?att=${encodeURIComponent(att)}` : ''}`,
        }
      }
    }

    if (queryRef) {
      const isRegister = path === '/register' || path === '/user/register'
      return {
        code: queryRef,
        token: att,
        routePath: isRegister
          ? `/register?ref=${encodeURIComponent(queryRef)}${att ? `&att=${encodeURIComponent(att)}` : ''}`
          : `/invite/${encodeURIComponent(queryRef)}${att ? `?att=${encodeURIComponent(att)}` : ''}`,
      }
    }

    return { code: '', token: att, routePath: path || null }
  } catch {
    return empty
  }
}

export function extractReferralFromClipboardText(rawText: string | null | undefined): {
  code: string
  token: string
} {
  const text = String(rawText || '').trim()
  if (!text) return { code: '', token: '' }

  // 1. Check any embedded https://, http://, or hatkhoroch:// link inside share text
  const urlMatch = text.match(/(?:https?:\/\/|hatkhoroch:\/\/)[^\s<>"']+/i)
  if (urlMatch && urlMatch[0]) {
    const parsed = parseReferralFromUrl(urlMatch[0])
    if (parsed.code) {
      return { code: parsed.code, token: parsed.token }
    }
  }

  // 2. Check HK-CODE token inside share text or standalone input
  const hkMatch = text.match(/\bHK-([A-Z0-9_-]{4,24})\b/i)
  if (hkMatch && hkMatch[1]) {
    const code = normalizeReferralCode(hkMatch[1])
    if (code) return { code, token: '' }
  }

  // 3. Direct code fallback
  return { code: normalizeReferralCode(text), token: '' }
}

function writeCookie(name: string, value: string, maxAgeSeconds: number) {
  if (typeof document === 'undefined') return
  try {
    const secure = typeof window !== 'undefined' && window.location?.protocol === 'https:' ? '; Secure' : ''
    document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAgeSeconds}; SameSite=Lax${secure}`
  } catch {
    // ignore cookie errors
  }
}

function readCookie(name: string): string {
  if (typeof document === 'undefined') return ''
  try {
    const pairs = (document.cookie || '').split('; ')
    for (const pair of pairs) {
      const idx = pair.indexOf('=')
      if (idx === -1) continue
      const k = pair.slice(0, idx)
      if (k === name) return decodeURIComponent(pair.slice(idx + 1))
    }
  } catch {
    // ignore
  }
  return ''
}

export async function persistAttributionToCacheStorage(payload: PendingReferralAttribution): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return
  try {
    const cache = await window.caches.open(CACHE_NAME)
    await cache.put(
      CACHE_URL,
      new Response(JSON.stringify(payload), {
        headers: { 'Content-Type': 'application/json' },
      })
    )
  } catch {
    // CacheStorage may be blocked in restricted contexts
  }
}

export async function clearAttributionFromCacheStorage(): Promise<void> {
  if (typeof window === 'undefined' || !('caches' in window)) return
  try {
    const cache = await window.caches.open(CACHE_NAME)
    await cache.delete(CACHE_URL)
  } catch {
    // ignore
  }
}

export async function restorePendingReferralFromCache(): Promise<PendingReferralAttribution | null> {
  const sync = readPendingReferralAttribution()
  if (sync) return sync

  if (typeof window === 'undefined' || !('caches' in window)) return null
  try {
    const cache = await window.caches.open(CACHE_NAME)
    const match = await cache.match(CACHE_URL)
    if (!match) return null
    const parsed = (await match.json()) as PendingReferralAttribution
    const clean = normalizeReferralCode(parsed?.code)
    if (!clean || (parsed?.expiresAt && Date.now() > parsed.expiresAt)) {
      await cache.delete(CACHE_URL)
      return null
    }
    savePendingReferralAttribution({
      code: clean,
      token: parsed.token,
      channel: parsed.channel || 'pwa',
    })
    return readPendingReferralAttribution()
  } catch {
    return null
  }
}

export function savePendingReferralAttribution(input: {
  code: string
  token?: string
  channel?: ReferralInstallChannel
}): PendingReferralAttribution | null {
  const clean = normalizeReferralCode(input.code)
  if (!clean) return null

  let existingSameCode: PendingReferralAttribution | null = null
  if (typeof window !== 'undefined') {
    try {
      const rawMeta =
        window.localStorage.getItem(META_STORAGE_KEY) ||
        window.sessionStorage.getItem(META_STORAGE_KEY)
      if (rawMeta) {
        const parsed = JSON.parse(rawMeta) as PendingReferralAttribution
        if (
          normalizeReferralCode(parsed?.code) === clean &&
          (!parsed.expiresAt || Date.now() <= parsed.expiresAt)
        ) {
          existingSameCode = parsed
        }
      }
    } catch {
      // ignore storage read errors
    }
  }

  const now = Date.now()
  const resolvedToken =
    input.token?.trim() ||
    existingSameCode?.token?.trim() ||
    (readCookie(COOKIE_REF_NAME) === clean ? readCookie(COOKIE_ATT_NAME).trim() : '') ||
    undefined
  const payload: PendingReferralAttribution = {
    code: clean,
    token: resolvedToken,
    channel: input.channel || existingSameCode?.channel || 'web',
    capturedAt: existingSameCode?.capturedAt || now,
    expiresAt: now + ATTRIBUTION_TTL_MS,
  }

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(STORAGE_KEY, clean)
      window.localStorage.setItem(META_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // ignore storage quota errors
    }
    try {
      window.sessionStorage.setItem(STORAGE_KEY, clean)
      window.sessionStorage.setItem(META_STORAGE_KEY, JSON.stringify(payload))
    } catch {
      // ignore
    }
  }

  const maxAge = Math.floor(ATTRIBUTION_TTL_MS / 1000)
  writeCookie(COOKIE_REF_NAME, clean, maxAge)
  if (payload.token) {
    writeCookie(COOKIE_ATT_NAME, payload.token, maxAge)
  }
  void persistAttributionToCacheStorage(payload)

  return payload
}

export function readPendingReferralAttribution(ownReferralCode?: string | null): PendingReferralAttribution | null {
  const ownClean = normalizeReferralCode(ownReferralCode)
  const isSelf = (candidate: string) => Boolean(ownClean && candidate === ownClean)

  if (typeof window !== 'undefined') {
    const fromUrl = parseReferralFromUrl(window.location.href)
    if (fromUrl.code && !isSelf(fromUrl.code)) {
      return {
        code: fromUrl.code,
        token: fromUrl.token || undefined,
        channel: 'deep_link',
        capturedAt: Date.now(),
        expiresAt: Date.now() + ATTRIBUTION_TTL_MS,
      }
    }

    for (const store of [
      () => window.localStorage,
      () => window.sessionStorage,
    ]) {
      try {
        const s = store()
        const metaRaw = s.getItem(META_STORAGE_KEY)
        if (metaRaw) {
          const parsed = JSON.parse(metaRaw) as PendingReferralAttribution
          const clean = normalizeReferralCode(parsed?.code)
          if (clean && !isSelf(clean) && (!parsed.expiresAt || Date.now() <= parsed.expiresAt)) {
            return { ...parsed, code: clean }
          }
        }
        const rawCode = normalizeReferralCode(s.getItem(STORAGE_KEY))
        if (rawCode && !isSelf(rawCode)) {
          return {
            code: rawCode,
            token: readCookie(COOKIE_ATT_NAME) || undefined,
            channel: 'web',
            capturedAt: Date.now(),
            expiresAt: Date.now() + ATTRIBUTION_TTL_MS,
          }
        }
      } catch {
        // ignore storage access issues
      }
    }
  }

  const cookieCode = normalizeReferralCode(readCookie(COOKIE_REF_NAME))
  if (cookieCode && !isSelf(cookieCode)) {
    return {
      code: cookieCode,
      token: readCookie(COOKIE_ATT_NAME) || undefined,
      channel: 'web',
      capturedAt: Date.now(),
      expiresAt: Date.now() + ATTRIBUTION_TTL_MS,
    }
  }

  return null
}

export function clearPendingReferralAttribution(): void {
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(STORAGE_KEY)
      window.localStorage.removeItem(META_STORAGE_KEY)
    } catch {
      // ignore
    }
    try {
      window.sessionStorage.removeItem(STORAGE_KEY)
      window.sessionStorage.removeItem(META_STORAGE_KEY)
    } catch {
      // ignore
    }
  }
  writeCookie(COOKIE_REF_NAME, '', 0)
  writeCookie(COOKIE_ATT_NAME, '', 0)
  void clearAttributionFromCacheStorage()
}

export function generateClientAttributionToken(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return `ATT-${crypto.randomUUID().replace(/-/g, '').slice(0, 16).toUpperCase()}`
    }
  } catch {
    // fallback
  }
  return `ATT-${Math.random().toString(36).slice(2, 10).toUpperCase()}${Date.now().toString(36).toUpperCase()}`
}

export function setupCapacitorDeepLinkListener(onRoutePath: (routePath: string) => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const cap = (window as any).Capacitor
  const appPlugin = cap?.Plugins?.App

  let handle: { remove?: () => Promise<void> } | null = null
  let lastHandledUrl = ''
  let lastHandledAt = 0

  const processUrl = (url?: string | null) => {
    const cleanUrl = String(url || '').trim()
    if (!cleanUrl) return
    const now = Date.now()
    if (cleanUrl === lastHandledUrl && now - lastHandledAt < 1500) {
      return
    }
    lastHandledUrl = cleanUrl
    lastHandledAt = now

    const parsed = parseReferralFromUrl(cleanUrl)
    if (parsed.code) {
      savePendingReferralAttribution({
        code: parsed.code,
        token: parsed.token || undefined,
        channel: 'deep_link',
      })
    }
    if (parsed.routePath) {
      onRoutePath(parsed.routePath)
    }
  }

  // 1. Check native MainActivity/WatchOverlayBridge cold-start deep link URL
  try {
    const nativePendingUrl = (window as any).HatKhorochWatchOverlay?.consumePendingDeepLinkUrl?.()
    if (nativePendingUrl) {
      processUrl(nativePendingUrl)
    }
  } catch {
    // ignore bridge errors
  }

  // 2. Listen for warm-start deep link events dispatched from MainActivity.onNewIntent
  const onNativeDeepLink = (ev: Event) => {
    const customEv = ev as CustomEvent<{ url?: string }>
    try {
      (window as any).HatKhorochWatchOverlay?.consumePendingDeepLinkUrl?.()
    } catch {
      // ignore bridge errors
    }
    if (customEv?.detail?.url) {
      processUrl(customEv.detail.url)
    }
  }
  window.addEventListener('hk-native-deep-link', onNativeDeepLink)

  // 3. Capacitor App plugin listener (when @capacitor/app is present in APK build)
  try {
    if (appPlugin && typeof appPlugin.getLaunchUrl === 'function') {
      void Promise.resolve(appPlugin.getLaunchUrl()).then((res: any) => {
        if (res?.url) processUrl(res.url)
      })
    }
    if (appPlugin && typeof appPlugin.addListener === 'function') {
      Promise.resolve(
        appPlugin.addListener('appUrlOpen', (event: { url?: string }) => {
          processUrl(event?.url)
        })
      )
        .then((listener: any) => {
          handle = listener
        })
        .catch(() => {})
    }
  } catch {
    // ignore non-native bridge errors
  }

  return () => {
    window.removeEventListener('hk-native-deep-link', onNativeDeepLink)
    try {
      void handle?.remove?.()
    } catch {
      // ignore
    }
  }
}
