import type { MediaPlatform } from '../types'

export interface VerifiedMediaMetadata {
  ok: boolean
  platform: MediaPlatform
  canonicalUrl: string
  externalId: string
  title: string
  authorName: string
  thumbnailUrl: string
  verificationMethod: string
  message: string
}

const PROHIBITED_ENGAGEMENT_PATTERNS = [
  /buy\s+(views|likes|subscribers|followers|comments|shares)/i,
  /view\s+exchange/i,
  /sub\s*4\s*sub/i,
  /follow\s*4\s*follow/i,
  /like\s*4\s*like/i,
  /fake\s+(views|followers|subscribers|likes)/i,
  /watch\s*hour\s*bot/i,
  /ভিউ\s*কিনুন/i,
  /সাবস্ক্রাইব(ার)?\s*কিনুন/i,
  /ফলোয়ার\s*কিনুন/i,
  /লাইক\s*কিনুন/i,
]

export function checkMediaPolicyText(text: string): { ok: boolean; reason?: string } {
  const clean = (text || '').trim()
  for (const rx of PROHIBITED_ENGAGEMENT_PATTERNS) {
    if (rx.test(clean)) {
      return {
        ok: false,
        reason:
          'নীতিমালা লঙ্ঘন: ভিউ, লাইক, সাবস্ক্রাইব, ফলো, কমেন্ট বা শেয়ার কেনাবেচা নিষিদ্ধ। অনুগ্রহ করে বৈধ ক্রিয়েটর কন্টেন্ট বা শিক্ষামূলক বিবরণ লিখুন।',
      }
    }
  }
  return { ok: true }
}

function normalizeInputUrl(rawUrl: string): string {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return ''
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<any | null> {
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null
  const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : null
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller ? controller.signal : undefined,
    })
    if (!res.ok) return null
    return await res.json()
  } catch {
    return null
  } finally {
    if (timer !== null) window.clearTimeout(timer)
  }
}

export function extractYouTubeVideoId(rawUrl: string): string | null {
  try {
    const normalized = normalizeInputUrl(rawUrl)
    if (!normalized) return null
    const parsed = new URL(normalized)
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '')
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0]
      return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'music.youtube.com') {
      if (parsed.pathname === '/watch') {
        const v = parsed.searchParams.get('v')
        return v && /^[a-zA-Z0-9_-]{11}$/.test(v) ? v : null
      }
      const parts = parsed.pathname.split('/').filter(Boolean)
      if (parts.length >= 2 && ['shorts', 'embed', 'live', 'v'].includes(parts[0])) {
        return /^[a-zA-Z0-9_-]{11}$/.test(parts[1]) ? parts[1] : null
      }
    }
    return null
  } catch {
    return null
  }
}

export function extractFacebookVideoInfo(rawUrl: string): { canonicalUrl: string; externalId: string } | null {
  try {
    const normalized = normalizeInputUrl(rawUrl)
    if (!normalized) return null
    let parsed = new URL(normalized)
    let host = parsed.hostname.toLowerCase().replace(/^(www\.|m\.|mbasic\.|web\.|touch\.|lm\.|l\.)+/g, '')

    // Unwrap l.facebook.com/l.php?u=... redirect links if pasted directly
    if (parsed.pathname === '/l.php' && parsed.searchParams.get('u')) {
      const inner = parsed.searchParams.get('u') || ''
      parsed = new URL(normalizeInputUrl(inner))
      host = parsed.hostname.toLowerCase().replace(/^(www\.|m\.|mbasic\.|web\.|touch\.|lm\.|l\.)+/g, '')
    }

    if (!['facebook.com', 'fb.watch', 'fb.com', 'fb.gg'].includes(host)) {
      return null
    }

    const parts = parsed.pathname.split('/').filter(Boolean)

    if (host === 'fb.watch' || host === 'fb.gg') {
      const code = parts[0] === 'v' && parts[1] ? parts[1] : parts[0]
      if (!code || code.length < 3) return null
      return { canonicalUrl: `https://${host}/${code}/`, externalId: code }
    }

    // Query-based ?v=... (e.g. /watch/?v=..., /watch/live/?v=..., /video.php?v=...)
    const vParam = parsed.searchParams.get('v')
    if (vParam && /^[a-zA-Z0-9_-]{4,64}$/.test(vParam)) {
      return { canonicalUrl: `https://www.facebook.com/watch/?v=${vParam}`, externalId: vParam }
    }

    // /story.php?story_fbid=... or /permalink.php?story_fbid=...
    const storyFbid = parsed.searchParams.get('story_fbid')
    if (storyFbid && /^[a-zA-Z0-9_-]{4,80}$/.test(storyFbid)) {
      const pageId = parsed.searchParams.get('id')
      const canonical = pageId
        ? `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(storyFbid)}&id=${encodeURIComponent(pageId)}`
        : `https://www.facebook.com/permalink.php?story_fbid=${encodeURIComponent(storyFbid)}`
      return { canonicalUrl: canonical, externalId: storyFbid }
    }

    // /reel/<id> or /reels/<id>
    const reelIdx = parts.findIndex((seg) => seg === 'reel' || seg === 'reels')
    if (reelIdx !== -1 && parts[reelIdx + 1] && /^[a-zA-Z0-9_-]{5,80}$/.test(parts[reelIdx + 1])) {
      const id = parts[reelIdx + 1]
      return { canonicalUrl: `https://www.facebook.com/reel/${id}/`, externalId: id }
    }

    // /<page>/videos/<id> or /videos/<id>
    const videosIdx = parts.indexOf('videos')
    if (videosIdx !== -1) {
      const candidate =
        [...parts.slice(videosIdx + 1)].reverse().find((seg) => /^[0-9]{5,30}$/.test(seg)) ||
        parts[videosIdx + 1]
      if (candidate && /^[a-zA-Z0-9._-]{4,80}$/.test(candidate)) {
        const owner = parts[0] && parts[0] !== 'videos' ? parts[0] : 'watch'
        return {
          canonicalUrl: `https://www.facebook.com/${owner}/videos/${candidate}/`,
          externalId: candidate,
        }
      }
    }

    // /share/v/<id>, /share/r/<id>, /share/p/<id>, or /share/<id>
    if (parts[0] === 'share') {
      if (['v', 'r', 'p'].includes(parts[1] || '') && parts[2]) {
        return {
          canonicalUrl: `https://www.facebook.com/share/${parts[1]}/${parts[2]}/`,
          externalId: parts[2],
        }
      }
      if (parts[1]) {
        return {
          canonicalUrl: `https://www.facebook.com/share/${parts[1]}/`,
          externalId: parts[1],
        }
      }
    }

    // /<page>/posts/<pfbid_or_id>
    const postsIdx = parts.indexOf('posts')
    if (postsIdx !== -1 && parts[postsIdx + 1] && /^[a-zA-Z0-9._-]{5,100}$/.test(parts[postsIdx + 1])) {
      const owner = parts[0] && parts[0] !== 'posts' ? parts[0] : 'watch'
      return {
        canonicalUrl: `https://www.facebook.com/${owner}/posts/${parts[postsIdx + 1]}/`,
        externalId: parts[postsIdx + 1],
      }
    }

    // /watch/<id>
    if (parts[0] === 'watch' && parts[1] && /^[0-9]{5,30}$/.test(parts[1])) {
      return {
        canonicalUrl: `https://www.facebook.com/watch/?v=${parts[1]}`,
        externalId: parts[1],
      }
    }

    return null
  } catch {
    return null
  }
}

export function buildYouTubeEmbedUrl(videoIdOrUrl: string, autoplay = false): string | null {
  const id = /^[a-zA-Z0-9_-]{11}$/.test(videoIdOrUrl) ? videoIdOrUrl : extractYouTubeVideoId(videoIdOrUrl)
  if (!id) return null
  const params = new URLSearchParams({
    rel: '0',
    playsinline: '1',
    enablejsapi: '1',
    controls: '0',
    disablekb: '1',
    fs: '0',
    iv_load_policy: '3',
    modestbranding: '1',
  })
  if (autoplay) {
    params.set('autoplay', '1')
  }
  if (typeof window !== 'undefined' && window.location?.origin) {
    params.set('origin', window.location.origin)
  }
  return `https://www.youtube.com/embed/${id}?${params.toString()}`
}

export function formatCompactVideoLink(rawUrl: string, platform?: MediaPlatform): string {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return ''
  try {
    const normalized = normalizeInputUrl(trimmed)
    const parsed = new URL(normalized)
    const host = parsed.hostname.toLowerCase().replace(/^(www\.|m\.|mbasic\.|web\.|touch\.|lm\.|l\.)+/g, '')

    if (platform === 'YouTube' || host.includes('youtube.com') || host === 'youtu.be') {
      const id = extractYouTubeVideoId(normalized)
      if (id) return `youtube.com/watch?v=${id}`
    }

    if (platform === 'Facebook' || host.includes('facebook.com') || host === 'fb.watch' || host === 'fb.gg') {
      const fb = extractFacebookVideoInfo(normalized)
      if (fb?.canonicalUrl) {
        return fb.canonicalUrl.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '')
      }
    }

    const cleanPath = parsed.pathname.replace(/\/+$/, '')
    return `${host}${cleanPath}`.slice(0, 72)
  } catch {
    return trimmed.replace(/^https?:\/\/(www\.)?/i, '').split('?')[0].slice(0, 72)
  }
}

const TRUSTED_YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtu.be',
])

const TRUSTED_FACEBOOK_HOSTS = new Set([
  'facebook.com',
  'm.facebook.com',
  'mbasic.facebook.com',
  'web.facebook.com',
  'touch.facebook.com',
  'fb.watch',
  'fb.gg',
  'fb.com',
])

export function sanitizePlatformLaunchUrl(
  rawUrl: string,
  expectedPlatform?: MediaPlatform
): string | null {
  const trimmed = (rawUrl || '').trim()
  if (!trimmed) return null
  if (/^(javascript|data|vbscript|file|content|about|blob):/i.test(trimmed)) return null
  if (/^intent:/i.test(trimmed)) return null
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed) && !/^https?:/i.test(trimmed)) return null

  try {
    const parsed = new URL(normalizeInputUrl(trimmed))
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null
    parsed.protocol = 'https:'
    const bareHost = parsed.hostname.toLowerCase().replace(/^www\./, '')
    const isYt = TRUSTED_YOUTUBE_HOSTS.has(bareHost)
    const isFb = TRUSTED_FACEBOOK_HOSTS.has(bareHost)

    if (expectedPlatform === 'YouTube' && !isYt) return null
    if (expectedPlatform === 'Facebook' && !isFb) return null
    if (!expectedPlatform && !isYt && !isFb) return null

    return parsed.toString()
  } catch {
    return null
  }
}

export function getSafeMediaWebUrl(rawUrl: string, platform: MediaPlatform): string {
  if (platform === 'YouTube') {
    const id = /^[a-zA-Z0-9_-]{11}$/.test(rawUrl) ? rawUrl : extractYouTubeVideoId(rawUrl)
    if (id) return `https://www.youtube.com/watch?v=${id}`
    return sanitizePlatformLaunchUrl(rawUrl, 'YouTube') || ''
  }
  const fbInfo = extractFacebookVideoInfo(rawUrl)
  if (fbInfo?.canonicalUrl) {
    return sanitizePlatformLaunchUrl(fbInfo.canonicalUrl, 'Facebook') || ''
  }
  return sanitizePlatformLaunchUrl(rawUrl, 'Facebook') || ''
}

export function buildYouTubeAppLaunchUrl(
  videoIdOrUrl: string
): { webUrl: string; androidIntentUrl: string } | null {
  const id = /^[a-zA-Z0-9_-]{11}$/.test(videoIdOrUrl) ? videoIdOrUrl : extractYouTubeVideoId(videoIdOrUrl)
  if (!id) return null
  const webUrl = sanitizePlatformLaunchUrl(`https://www.youtube.com/watch?v=${id}`, 'YouTube')
  if (!webUrl) return null
  const androidIntentUrl = `intent://www.youtube.com/watch?v=${id}#Intent;package=com.google.android.youtube;scheme=https;S.browser_fallback_url=${encodeURIComponent(
    webUrl
  )};end`
  return { webUrl, androidIntentUrl }
}

export function buildFacebookAppLaunchUrl(
  videoUrl: string
): { webUrl: string; androidIntentUrl: string } | null {
  const info = extractFacebookVideoInfo(videoUrl)
  const webUrl = sanitizePlatformLaunchUrl(info?.canonicalUrl || videoUrl, 'Facebook')
  if (!webUrl) return null
  const noProto = webUrl.replace(/^https?:\/\//i, '')
  const androidIntentUrl = `intent://${noProto}#Intent;package=com.facebook.katana;scheme=https;S.browser_fallback_url=${encodeURIComponent(
    webUrl
  )};end`
  return { webUrl, androidIntentUrl }
}

export function isFacebookShareLink(videoUrl: string): boolean {
  return /facebook\.com\/share\/|fb\.watch|fb\.gg/i.test(videoUrl || '')
}

export function isFacebookDirectEmbeddable(videoUrl: string): boolean {
  const info = extractFacebookVideoInfo(videoUrl)
  if (!info) return false
  if (isFacebookShareLink(info.canonicalUrl)) return false
  return (
    /\/videos\/\d+/i.test(info.canonicalUrl) ||
    /[?&]v=\d+/i.test(info.canonicalUrl) ||
    /\/reel\/\d+/i.test(info.canonicalUrl) ||
    /story_fbid=/i.test(info.canonicalUrl)
  )
}

export function buildFacebookEmbedUrl(videoUrl: string, autoplay = false): string | null {
  const info = extractFacebookVideoInfo(videoUrl)
  if (!info || !isFacebookDirectEmbeddable(info.canonicalUrl)) return null

  // Meta's plugins/video.php embeds numeric Reel IDs more reliably via watch/?v=<id>
  let embedHref = info.canonicalUrl
  const reelMatch = embedHref.match(/facebook\.com\/reel\/(\d+)/i)
  if (reelMatch?.[1]) {
    embedHref = `https://www.facebook.com/watch/?v=${reelMatch[1]}`
  }

  const params = new URLSearchParams({
    href: embedHref,
    show_text: 'false',
    width: '560',
    allowfullscreen: 'true',
  })
  if (autoplay) {
    params.set('autoplay', 'true')
  }
  return `https://www.facebook.com/plugins/video.php?${params.toString()}`
}

const facebookLiveMetaCache = new Map<string, VerifiedMediaMetadata>()

function extractFacebookPageSlug(url: string): string {
  try {
    const parsed = new URL(normalizeInputUrl(url))
    const parts = parsed.pathname.split('/').filter(Boolean)
    const first = (parts[0] || '').trim()
    if (
      first &&
      !['watch', 'reel', 'reels', 'share', 'videos', 'permalink.php', 'story.php', 'video.php', 'plugins'].includes(
        first.toLowerCase()
      )
    ) {
      return first.replace(/[._-]+/g, ' ').trim()
    }
    return ''
  } catch {
    return ''
  }
}

function cleanFacebookTitleAndAuthor(
  rawTitle: string,
  rawDescription: string,
  fallbackId: string,
  rawAuthor?: string,
  resolvedUrl?: string
): { title: string; authorName: string } {
  const withoutBrand = (rawTitle || '')
    .replace(/\s*[|\-–—]\s*Facebook\s*$/i, '')
    .trim()

  const parts = withoutBrand
    .split(/\s*\|\s*/)
    .map((s) => s.trim())
    .filter(Boolean)

  // Drop leading view/reaction metrics if Facebook included e.g. "174K views · 2.5K reactions"
  const meaningfulParts = parts.filter(
    (p, idx) =>
      !(
        idx === 0 &&
        parts.length > 1 &&
        /(views|reactions|likes|comments|shares|বার দেখা|রিঅ্যাকশন)/i.test(p)
      )
  )

  let authorName = (rawAuthor || '').trim()
  let title = ''

  if (meaningfulParts.length >= 2) {
    if (!authorName) {
      authorName = meaningfulParts[meaningfulParts.length - 1]
    }
    title = meaningfulParts.slice(0, -1).join(' | ').trim()
  } else if (meaningfulParts.length === 1) {
    title = meaningfulParts[0]
  }

  const cleanDesc = (rawDescription || '').trim()
  if ((!title || /^facebook$/i.test(title) || /^watch$/i.test(title)) && cleanDesc) {
    title = cleanDesc
  }
  if (!title) {
    title = `Facebook Video (${fallbackId.slice(0, 14)})`
  }
  if (!authorName || /^facebook\.com$/i.test(authorName)) {
    const slugAuthor = resolvedUrl ? extractFacebookPageSlug(resolvedUrl) : ''
    authorName = slugAuthor || 'Facebook Page / Profile'
  }

  return {
    title: title.slice(0, 140),
    authorName: authorName.slice(0, 100),
  }
}

function isUsableThumbUrl(url: unknown): url is string {
  if (typeof url !== 'string') return false
  const clean = url.trim()
  if (!/^https?:\/\//i.test(clean)) return false
  if (/\.ico(\?|$)/i.test(clean)) return false
  if (/static\.xx\.fbcdn\.net\/rsrc\.php/i.test(clean)) return false
  if (/z-m-static\.xx\.fbcdn\.net\/rsrc\.php/i.test(clean)) return false
  return true
}

export async function verifyYouTubeLink(rawUrl: string): Promise<VerifiedMediaMetadata> {
  const id = extractYouTubeVideoId(rawUrl)
  if (!id) {
    return {
      ok: false,
      platform: 'YouTube',
      canonicalUrl: rawUrl.trim(),
      externalId: '',
      title: '',
      authorName: '',
      thumbnailUrl: '',
      verificationMethod: 'youtube_id_parse',
      message: 'সঠিক YouTube ভিডিও লিংক দিন (watch?v=..., youtu.be/..., অথবা shorts/...)।',
    }
  }

  const canonicalUrl = `https://www.youtube.com/watch?v=${id}`
  const fallbackThumb = `https://i.ytimg.com/vi/${id}/hqdefault.jpg`

  const data = await fetchJsonWithTimeout(
    `https://www.youtube.com/oembed?url=${encodeURIComponent(canonicalUrl)}&format=json`,
    4500
  )
  if (data && data.title) {
    return {
      ok: true,
      platform: 'YouTube',
      canonicalUrl,
      externalId: id,
      title: String(data.title || 'Verified YouTube Video'),
      authorName: String(data.author_name || 'YouTube Creator'),
      thumbnailUrl: String(data.thumbnail_url || fallbackThumb),
      verificationMethod: 'youtube_oembed_live',
      message: 'YouTube ভিডিও ও চ্যানেল মেটাডাটা সফলভাবে যাচাই হয়েছে।',
    }
  }

  const altData = await fetchJsonWithTimeout(
    `https://noembed.com/embed?url=${encodeURIComponent(canonicalUrl)}`,
    4500
  )
  if (altData && !altData.error && altData.title) {
    return {
      ok: true,
      platform: 'YouTube',
      canonicalUrl,
      externalId: id,
      title: String(altData.title),
      authorName: String(altData.author_name || 'YouTube Creator'),
      thumbnailUrl: String(altData.thumbnail_url || fallbackThumb),
      verificationMethod: 'youtube_noembed_live',
      message: 'YouTube ভিডিও মেটাডাটা সফলভাবে যাচাই হয়েছে।',
    }
  }

  const microRes = await fetchJsonWithTimeout(
    `https://api.microlink.io/?url=${encodeURIComponent(canonicalUrl)}`,
    5000
  )
  if (microRes?.status === 'success' && microRes?.data?.title) {
    return {
      ok: true,
      platform: 'YouTube',
      canonicalUrl,
      externalId: id,
      title: String(microRes.data.title).replace(/\s*-\s*YouTube\s*$/i, '').trim() || 'Verified YouTube Video',
      authorName: String(microRes.data.author || 'YouTube Creator'),
      thumbnailUrl: isUsableThumbUrl(microRes.data.image?.url) ? microRes.data.image.url : fallbackThumb,
      verificationMethod: 'youtube_microlink_live',
      message: 'YouTube ভিডিও মেটাডাটা সফলভাবে যাচাই হয়েছে।',
    }
  }

  return {
    ok: false,
    platform: 'YouTube',
    canonicalUrl,
    externalId: id,
    title: '',
    authorName: '',
    thumbnailUrl: '',
    verificationMethod: 'youtube_oembed_error',
    message: 'YouTube লিংক যাচাই করা যায়নি। ইন্টারনেট সংযোগ বা লিংকের পাবলিক স্ট্যাটাস পরীক্ষা করুন।',
  }
}

export async function verifyFacebookLink(rawUrl: string): Promise<VerifiedMediaMetadata> {
  const info = extractFacebookVideoInfo(rawUrl)
  if (!info) {
    return {
      ok: false,
      platform: 'Facebook',
      canonicalUrl: rawUrl.trim(),
      externalId: '',
      title: '',
      authorName: '',
      thumbnailUrl: '',
      verificationMethod: 'facebook_url_parse',
      message:
        'সঠিক Facebook Video, Watch, Reel অথবা Share লিংক দিন (যেমন: facebook.com/.../videos/..., reel/..., share/v/..., fb.watch/...)।',
    }
  }

  const cached = facebookLiveMetaCache.get(info.canonicalUrl)
  if (cached) return cached

  const [microRes, noembedRes] = await Promise.all([
    fetchJsonWithTimeout(`https://api.microlink.io/?url=${encodeURIComponent(info.canonicalUrl)}`, 5500),
    fetchJsonWithTimeout(`https://noembed.com/embed?url=${encodeURIComponent(info.canonicalUrl)}`, 4000),
  ])

  const mData = microRes?.status === 'success' ? microRes.data : null
  const nData = noembedRes && !noembedRes.error ? noembedRes : null

  const resolvedInfo =
    (mData?.url && extractFacebookVideoInfo(String(mData.url))) ||
    (nData?.url && extractFacebookVideoInfo(String(nData.url))) ||
    info

  const rawTitle = String(mData?.title || nData?.title || '')
  const rawDesc = String(mData?.description || '')
  const rawAuthor = String(nData?.author_name || mData?.author || '')
  const { title, authorName } = cleanFacebookTitleAndAuthor(
    rawTitle,
    rawDesc,
    resolvedInfo.externalId,
    rawAuthor,
    resolvedInfo.canonicalUrl
  )

  const resolvedThumb = isUsableThumbUrl(mData?.image?.url)
    ? mData.image.url
    : isUsableThumbUrl(nData?.thumbnail_url)
    ? nData.thumbnail_url
    : '/icons/referral-banner-hero.jpg'

  const hasLiveMetadata = Boolean(rawTitle || rawDesc || isUsableThumbUrl(resolvedThumb))
  const finalEmbeddable = isFacebookDirectEmbeddable(resolvedInfo.canonicalUrl)

  const result: VerifiedMediaMetadata = {
    ok: true,
    platform: 'Facebook',
    canonicalUrl: resolvedInfo.canonicalUrl,
    externalId: resolvedInfo.externalId,
    title,
    authorName,
    thumbnailUrl: resolvedThumb,
    verificationMethod: hasLiveMetadata
      ? mData
        ? 'facebook_microlink_live'
        : 'facebook_oembed_live'
      : 'facebook_id_structural_verified',
    message: finalEmbeddable
      ? hasLiveMetadata
        ? 'Facebook ভিডিওর আসল থাম্বনেইল, টাইটেল ও প্লেয়ার লিংক সফলভাবে যাচাই হয়েছে!'
        : 'Facebook ভিডিও লিংক যাচাই হয়েছে! ক্যাম্পেইন চালু করলেই সরাসরি Watch ফিডে লাইভ হবে।'
      : 'Facebook Share লিংক যাচাই হয়েছে (Facebook অ্যাপ মোডে প্লে হবে)।',
  }

  if (hasLiveMetadata) {
    facebookLiveMetaCache.set(info.canonicalUrl, result)
    facebookLiveMetaCache.set(resolvedInfo.canonicalUrl, result)
  }

  return result
}

export async function resolveFacebookVideoForDisplay(
  videoUrl: string,
  currentTitle?: string,
  currentThumb?: string
): Promise<VerifiedMediaMetadata | null> {
  const needsUpgrade =
    isFacebookShareLink(videoUrl) ||
    !currentThumb ||
    currentThumb.includes('referral-banner-hero') ||
    /^Facebook Video \(/i.test(currentTitle || '')

  if (!needsUpgrade) return null
  const meta = await verifyFacebookLink(videoUrl)
  if (!meta.ok) return null
  return meta
}

export async function verifyMediaLinkByPlatform(
  platform: MediaPlatform,
  rawUrl: string
): Promise<VerifiedMediaMetadata> {
  return platform === 'YouTube' ? verifyYouTubeLink(rawUrl) : verifyFacebookLink(rawUrl)
}

export function formatTakaFromPaisa(paisa: number): string {
  const taka = (Number(paisa) || 0) / 100
  return `৳${taka.toLocaleString('en-US', {
    minimumFractionDigits: taka % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })}`
}

export function formatPoints(points: number): string {
  return `${Math.max(0, Math.round(Number(points) || 0)).toLocaleString('en-US')} pts`
}

export function getCampaignStatusMeta(status: string): { label: string; toneClass: string } {
  switch (status) {
    case 'running':
      return { label: 'চলমান', toneClass: 'text-emerald-300 border-emerald-400/40 bg-emerald-500/15' }
    case 'pending_approval':
      return { label: 'অনুমোদনের অপেক্ষায়', toneClass: 'text-amber-300 border-amber-400/40 bg-amber-500/15' }
    case 'paused':
      return { label: 'বিরতিতে', toneClass: 'text-sky-300 border-sky-400/40 bg-sky-500/15' }
    case 'completed':
      return { label: 'সম্পন্ন', toneClass: 'text-cyan-300 border-cyan-400/40 bg-cyan-500/15' }
    case 'rejected':
      return { label: 'বাতিল (রিজেক্ট)', toneClass: 'text-rose-300 border-rose-400/40 bg-rose-500/15' }
    case 'cancelled':
      return { label: 'বাতিলকৃত', toneClass: 'text-slate-300 border-slate-400/40 bg-slate-500/15' }
    default:
      return { label: status, toneClass: 'text-slate-300 border-slate-500/40 bg-slate-800/60' }
  }
}

export function translateMultiPlatformError(err: any): string {
  const msg = String(err?.message || err || '')
  if (/activation_required/i.test(msg)) {
    return 'এই সুবিধা ব্যবহার করতে প্রথমে এককালীন অ্যাকাউন্ট অ্যাক্টিভেশন সম্পন্ন করতে হবে।'
  }
  if (/insufficient_all_balances/i.test(msg)) {
    return 'আপনার Active Balance অথবা Bonus Balance — কোনোটিতেই পর্যাপ্ত টাকা নেই। প্রথমে অ্যাড মানি করুন।'
  }
  if (/insufficient_active_balance/i.test(msg)) {
    return 'আপনার Active Balance (কারেন্ট ব্যালেন্স)-এ পর্যাপ্ত টাকা নেই। পর্যাপ্ত টাকা থাকলে Bonus Balance সিলেক্ট করুন অথবা অ্যাড মানি করুন।'
  }
  if (/insufficient_bonus_balance/i.test(msg)) {
    return 'আপনার Bonus Balance (রেফার/বোনাস ব্যালেন্স)-এ পর্যাপ্ত টাকা নেই। Active Balance সিলেক্ট করুন অথবা অ্যাড মানি করুন।'
  }
  if (/insufficient_points/i.test(msg)) {
    return 'আপনার পর্যাপ্ত পয়েন্ট নেই। VIP Point Store থেকে পয়েন্ট সংগ্রহ বা ভিডিও দেখে আয় করুন।'
  }
  if (/cannot_watch_own_campaign/i.test(msg)) {
    return 'আপনি নিজের তৈরি ক্যাম্পেইন ভিডিও দেখে পয়েন্ট অর্জন করতে পারবেন না। অন্য ক্রিয়েটরের ভিডিও দেখুন।'
  }
  if (/video_already_watched/i.test(msg)) {
    return 'আপনি এই ভিডিওটি ইতোমধ্যে একবার দেখে সম্পন্ন করেছেন।'
  }
  if (/daily_watch_limit_reached/i.test(msg)) {
    return 'আজকের দৈনিক ভিডিও দেখার সীমা পূর্ণ হয়েছে। আগামীকাল আবার চেষ্টা করুন।'
  }
  if (/platform_disabled/i.test(msg)) {
    return 'এই প্ল্যাটফর্মের Watch & Earn সাময়িকভাবে বন্ধ রয়েছে।'
  }
  if (/session_blocked_by_admin/i.test(msg)) {
    return 'এই ওয়াচ সেশনটি অ্যাডমিন কর্তৃক স্থগিত বা বাতিল করা হয়েছে।'
  }
  if (/session_not_found/i.test(msg)) {
    return 'ওয়াচ সেশনটি খুঁজে পাওয়া যায়নি। ভিডিও পুনরায় চালু করে চেষ্টা করুন।'
  }
  if (/video_not_available|video_not_found/i.test(msg)) {
    return 'এই ভিডিওটি বর্তমানে আর উপলব্ধ নেই।'
  }
  if (/auth_required/i.test(msg)) {
    return 'পয়েন্ট অর্জন করতে অনুগ্রহ করে লগইন করুন।'
  }
  if (/insufficient_watch_time/i.test(msg)) {
    return 'ন্যূনতম নির্ধারিত সময় ভিডিও দেখা এখনো সম্পন্ন হয়নি।'
  }
  if (/policy_violation_artificial_engagement/i.test(msg)) {
    return 'নীতিমালা লঙ্ঘন: ভিউ, লাইক, সাবস্ক্রাইব, ফলো বা কমেন্ট কেনাবেচার ক্যাম্পেইন অনুমোদিত নয়।'
  }
  if (/invalid_video_url/i.test(msg)) {
    return 'অনুগ্রহ করে শুধুমাত্র বৈধ YouTube বা Facebook ভিডিও লিংক ব্যবহার করুন।'
  }
  if (/video_url_required/i.test(msg)) {
    return 'সঠিক ভিডিও লিংক প্রদান করুন।'
  }
  if (/campaign_name_too_short/i.test(msg)) {
    return 'ক্যাম্পেইনের নাম কমপক্ষে ২ অক্ষরের হতে হবে।'
  }
  if (/category_platform_mismatch/i.test(msg)) {
    return 'নির্বাচিত ক্যাটাগরি এই প্ল্যাটফর্মের জন্য প্রযোজ্য নয়।'
  }
  if (/package_not_found_or_inactive|invalid_package|package_required/i.test(msg)) {
    return 'এই পয়েন্ট প্যাকেজটি বর্তমানে সক্রিয় বা উপলব্ধ নেই।'
  }
  if (/invalid_balance_source/i.test(msg)) {
    return 'সঠিক ব্যালেন্স উৎস (Active বা Bonus Balance) নির্বাচন করুন।'
  }
  if (/link_verification_required/i.test(msg)) {
    return 'ক্যাম্পেইন জমা দেওয়ার আগে অনুগ্রহ করে "Verify" বাটনে ক্লিক করে ভিডিও লিংক যাচাই করুন।'
  }
  if (/campaign_budget_out_of_range/i.test(msg)) {
    return 'ক্যাম্পেইন বাজেট নির্ধারিত সর্বনিম্ন ও সর্বোচ্চ পয়েন্ট সীমার মধ্যে হতে হবে।'
  }
  if (/campaign_creation_disabled/i.test(msg)) {
    return 'এই মুহূর্তে এই প্ল্যাটফর্মে নতুন ক্যাম্পেইন তৈরি সাময়িকভাবে বন্ধ রয়েছে।'
  }
  if (/user_cancel_disabled/i.test(msg)) {
    return 'ক্যাম্পেইন শেষ না হওয়া পর্যন্ত ইউজার নিজে ক্যাম্পেইন বাতিল বা পয়েন্ট রিফান্ড করতে পারবেন না। শুধুমাত্র অ্যাডমিন এটি নিয়ন্ত্রণ করতে পারেন।'
  }
  if (/admin_required|forbidden/i.test(msg)) {
    return 'এই কার্যক্রমটি শুধুমাত্র অ্যাডমিনের জন্য সংরক্ষিত।'
  }
  if (/video_title_required/i.test(msg)) {
    return 'ভিডিওর শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।'
  }
  if (/report_not_found/i.test(msg)) {
    return 'রিপোর্টটি খুঁজে পাওয়া যায়নি।'
  }
  if (/invalid_report_status/i.test(msg)) {
    return 'রিপোর্টের স্ট্যাটাস সঠিক নয়।'
  }
  if (/session_already_reviewed/i.test(msg)) {
    return 'এই ওয়াচ সেশনটি ইতোমধ্যে রিভিউ সম্পন্ন হয়েছে।'
  }
  if (/package_not_found|package_name_required/i.test(msg)) {
    return 'পয়েন্ট প্যাকেজের সঠিক তথ্য দিন অথবা প্যাকেজ খুঁজে পাওয়া যায়নি।'
  }
  if (/rule_not_found|rule_title_required/i.test(msg)) {
    return 'রিওয়ার্ড রুলের সঠিক তথ্য দিন অথবা রুল খুঁজে পাওয়া যায়নি।'
  }
  if (/category_name_required/i.test(msg)) {
    return 'ক্যাটাগরির নাম কমপক্ষে ২ অক্ষরের হতে হবে।'
  }
  if (/invalid_campaign_state|campaign_already_closed/i.test(msg)) {
    return 'এই ক্যাম্পেইনের বর্তমান স্ট্যাটাসে এই কার্যক্রমটি করা যাবে না।'
  }
  if (/account_banned_or_missing/i.test(msg)) {
    return 'আপনার অ্যাকাউন্ট স্থগিত বা খুঁজে পাওয়া যায়নি।'
  }
  if (/could not find the function|does not exist/i.test(msg)) {
    return 'ডাটাবেজে Multi-Platform SQL মাইগ্রেশন এখনো রান করা হয়নি। অনুগ্রহ করে SQL Editor-এ সর্বশেষ SQL রান করুন।'
  }
  return msg || 'অজানা ত্রুটি ঘটেছে। পুনরায় চেষ্টা করুন।'
}
