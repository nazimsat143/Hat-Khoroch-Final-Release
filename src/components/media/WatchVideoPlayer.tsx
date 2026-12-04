import type React from 'react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ExternalLink, Maximize2, Minimize2, Move, Play, ShieldCheck, X } from 'lucide-react'
import {
  buildFacebookAppLaunchUrl,
  buildFacebookEmbedUrl,
  buildYouTubeAppLaunchUrl,
  buildYouTubeEmbedUrl,
  getSafeMediaWebUrl,
  isFacebookShareLink,
} from '../../lib/multiPlatform'
import { openNativeMediaPlatformApp } from '../../lib/nativeWatchOverlay'
import type { PlatformVideo, VideoWatchSession } from '../../types'
import { useAppSettings } from '../../context/AppSettingsContext'

export interface YouTubePlaybackInfo {
  apiReady: boolean
  playerState: number | null
  isPlaying: boolean
  isBuffering: boolean
  isEnded: boolean
  hasError: boolean
  errorCode?: number
  isMuted: boolean
}

interface WatchVideoPlayerProps {
  video: PlatformVideo
  videoSession?: VideoWatchSession
  isPlaying: boolean
  isTimerActive: boolean
  busy: boolean
  playRequestNonce: number
  watchedSeconds: number
  requiredSeconds: number
  completedPoints: number | null
  completionOutcome?: 'approved' | 'pending_review' | 'already_completed' | 'rejected' | null
  autoPlayCountdown: number | null
  autoPlayTotalSeconds: number
  isImmersiveExpanded: boolean
  nativeOverlayActive: boolean
  nativeOverlaySupported: boolean
  nativeOverlayPermissionMissing: boolean
  externalAppActive?: boolean
  onExternalAppClick?: () => void
  onToggleImmersive: (expanded: boolean) => void
  onPlay: (opts?: { launchedExternalApp?: boolean; playbackConfirmed?: boolean }) => void
  onPlayNext: () => void
  onCancelAutoPlay: () => void
  onYouTubePlaybackChange?: (info: YouTubePlaybackInfo) => void
  onFacebookPlaybackChange?: (isPlaying: boolean) => void
}

export default function WatchVideoPlayer({
  video,
  videoSession,
  isPlaying,
  isTimerActive,
  busy,
  playRequestNonce: _playRequestNonce,
  watchedSeconds,
  requiredSeconds,
  completedPoints,
  completionOutcome = null,
  autoPlayCountdown,
  autoPlayTotalSeconds,
  isImmersiveExpanded,
  nativeOverlayActive,
  nativeOverlaySupported,
  nativeOverlayPermissionMissing,
  externalAppActive = false,
  onExternalAppClick,
  onToggleImmersive,
  onPlay,
  onPlayNext,
  onCancelAutoPlay,
  onYouTubePlaybackChange,
  onFacebookPlaybackChange,
}: WatchVideoPlayerProps) {
  const { settings } = useAppSettings()
  const brandName = settings.project_name?.trim() || 'হাত খরচ'
  const brandLogo = settings.app_logo_url || '/icons/hat-khoroch-approved-logo.png'
  const iframeRef = useRef<HTMLIFrameElement | null>(null)
  const stageRef = useRef<HTMLDivElement | null>(null)
  const floatingCardRef = useRef<HTMLDivElement | null>(null)
  const dragOffsetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })
  const dragCleanupRef = useRef<(() => void) | null>(null)
  const suppressExpandClickRef = useRef(false)
  const iframeLoadedRef = useRef(false)
  const youtubePlayingRef = useRef(false)
  const fallbackTimerRef = useRef<number | null>(null)
  const hardReloadTimerRef = useRef<number | null>(null)
  const isPlayingRef = useRef(isPlaying)
  const isTimerActiveRef = useRef(isTimerActive)
  const busyRef = useRef(busy)
  const isCompletedRef = useRef(false)
  const nativeOverlayActiveRef = useRef(nativeOverlayActive)
  const externalAppActiveRef = useRef(externalAppActive)
  const ytHasErrorRef = useRef(false)
  const [isDraggingCard, setIsDraggingCard] = useState(false)
  const [preserveLoadedYtSrc, setPreserveLoadedYtSrc] = useState(false)
  const [fbPlaybackStarted, setFbPlaybackStarted] = useState(false)
  const [fbLockFullFrame, setFbLockFullFrame] = useState(false)
  const [ytStatus, setYtStatus] = useState<YouTubePlaybackInfo>({
    apiReady: false,
    playerState: null,
    isPlaying: false,
    isBuffering: false,
    isEnded: false,
    hasError: false,
    isMuted: false,
  })

  const isBlockedSession =
    completionOutcome === 'rejected' ||
    videoSession?.status === 'rejected' ||
    videoSession?.status === 'fraud_flagged'
  const isPendingReview =
    !isBlockedSession &&
    (completionOutcome === 'pending_review' || videoSession?.status === 'pending_review')
  const isAlreadyCompleted =
    !isBlockedSession &&
    !isPendingReview &&
    (completionOutcome === 'already_completed' ||
      (videoSession?.status === 'approved' && completedPoints === null))
  const isApprovedNow =
    !isBlockedSession &&
    !isPendingReview &&
    !isAlreadyCompleted &&
    completedPoints !== null &&
    (completionOutcome === 'approved' || completionOutcome === null)
  const isCompleted = isBlockedSession || isPendingReview || isAlreadyCompleted || isApprovedNow

  useEffect(() => {
    isPlayingRef.current = isPlaying
  }, [isPlaying])

  useEffect(() => {
    isTimerActiveRef.current = isTimerActive
  }, [isTimerActive])

  useEffect(() => {
    busyRef.current = busy
  }, [busy])

  useEffect(() => {
    isCompletedRef.current = isCompleted
  }, [isCompleted])

  useEffect(() => {
    nativeOverlayActiveRef.current = nativeOverlayActive
  }, [nativeOverlayActive])

  useEffect(() => {
    externalAppActiveRef.current = externalAppActive
  }, [externalAppActive])

  useEffect(() => {
    onYouTubePlaybackChange?.(ytStatus)
  }, [ytStatus, onYouTubePlaybackChange])

  const clearFallbackTimer = useCallback(() => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current)
      fallbackTimerRef.current = null
    }
    if (hardReloadTimerRef.current !== null) {
      window.clearTimeout(hardReloadTimerRef.current)
      hardReloadTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    onFacebookPlaybackChange?.(fbPlaybackStarted)
  }, [fbPlaybackStarted, onFacebookPlaybackChange])

  // Reset per-video player refs when active video changes
  useEffect(() => {
    iframeLoadedRef.current = false
    youtubePlayingRef.current = false
    ytHasErrorRef.current = false
    setPreserveLoadedYtSrc(false)
    setFbPlaybackStarted(false)
    setFbLockFullFrame(false)
    setYtStatus({
      apiReady: false,
      playerState: null,
      isPlaying: false,
      isBuffering: false,
      isEnded: false,
      hasError: false,
      isMuted: false,
    })
    clearFallbackTimer()
    return () => clearFallbackTimer()
  }, [video.id, clearFallbackTimer])

  // Clear playback state & fallback timers when timer/playback stops
  useEffect(() => {
    if (!isPlaying) {
      youtubePlayingRef.current = false
      ytHasErrorRef.current = false
      setPreserveLoadedYtSrc(false)
      setFbPlaybackStarted(false)
      setFbLockFullFrame(false)
      setYtStatus((prev) => ({
        ...prev,
        playerState: null,
        isPlaying: false,
        isBuffering: false,
        isEnded: false,
        hasError: false,
        errorCode: undefined,
      }))
      clearFallbackTimer()
    }
  }, [isPlaying, clearFallbackTimer])

  // Listen for YouTube IFrame JS API playback & mute state events
  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (!ev.origin || (!ev.origin.includes('youtube.com') && !ev.origin.includes('youtube-nocookie.com'))) {
        return
      }
      let payload: any = ev.data
      if (typeof payload === 'string') {
        try {
          payload = JSON.parse(payload)
        } catch {
          return
        }
      }
      if (!payload || typeof payload !== 'object') return

      const rawState =
        payload?.event === 'onStateChange'
          ? payload?.info
          : payload?.event === 'infoDelivery'
          ? payload?.info?.playerState
          : undefined
      const hasMutedInfo =
        payload?.event === 'infoDelivery' && typeof payload?.info?.muted === 'boolean'

      if (payload?.event === 'onReady') {
        setYtStatus((prev) => ({ ...prev, apiReady: true }))
      }

      if (payload?.event === 'onError') {
        youtubePlayingRef.current = false
        ytHasErrorRef.current = true
        clearFallbackTimer()
        const code = typeof payload?.info === 'number' ? payload.info : undefined
        setYtStatus((prev) => ({
          ...prev,
          apiReady: true,
          playerState: null,
          isPlaying: false,
          isBuffering: false,
          isEnded: false,
          hasError: true,
          errorCode: code,
        }))
        return
      }

      if (typeof rawState === 'number') {
        const playingNow = rawState === 1 && !ytHasErrorRef.current
        const bufferingNow = rawState === 3
        const endedNow = rawState === 0
        youtubePlayingRef.current = playingNow
        if (playingNow) {
          ytHasErrorRef.current = false
          clearFallbackTimer()
          // Start watch session automatically when user taps directly on YouTube player
          if (
            !isTimerActiveRef.current &&
            !isCompletedRef.current &&
            !busyRef.current &&
            !nativeOverlayActiveRef.current
          ) {
            setPreserveLoadedYtSrc(true)
            isPlayingRef.current = true
            onPlay({ playbackConfirmed: true })
          }
        } else if (
          (rawState === 2 || rawState === 0 || rawState === 5) &&
          !ytHasErrorRef.current &&
          isPlayingRef.current &&
          isTimerActiveRef.current &&
          !isCompletedRef.current &&
          !nativeOverlayActiveRef.current &&
          !externalAppActiveRef.current &&
          (typeof document === 'undefined' || document.visibilityState === 'visible') &&
          iframeRef.current?.contentWindow
        ) {
          try {
            if (rawState === 0) {
              iframeRef.current.contentWindow.postMessage(
                JSON.stringify({ event: 'command', func: 'seekTo', args: [0, true] }),
                '*'
              )
            }
            iframeRef.current.contentWindow.postMessage(
              JSON.stringify({ event: 'command', func: 'unMute', args: [] }),
              '*'
            )
            iframeRef.current.contentWindow.postMessage(
              JSON.stringify({ event: 'command', func: 'playVideo', args: [] }),
              '*'
            )
          } catch {
            // ignore cross-origin errors
          }
        }
        setYtStatus((prev) => ({
          apiReady: true,
          playerState: rawState,
          isPlaying: playingNow,
          isBuffering: bufferingNow,
          isEnded: endedNow,
          hasError: rawState === 1 ? false : prev.hasError,
          errorCode: rawState === 1 ? undefined : prev.errorCode,
          isMuted: hasMutedInfo ? Boolean(payload.info.muted) : prev.isMuted,
        }))
      } else if (hasMutedInfo) {
        setYtStatus((prev) => ({
          ...prev,
          apiReady: true,
          isMuted: Boolean(payload.info.muted),
        }))
      }
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [clearFallbackTimer, onPlay])

  const sendYouTubeListening = useCallback(() => {
    const win = iframeRef.current?.contentWindow
    if (!win) return
    try {
      win.postMessage(JSON.stringify({ event: 'listening' }), '*')
      win.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onReady'] }), '*')
      win.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onStateChange'] }), '*')
      win.postMessage(JSON.stringify({ event: 'command', func: 'addEventListener', args: ['onError'] }), '*')
    } catch {
      // ignore cross-origin postMessage errors
    }
  }, [])

  const dispatchYouTubePlay = useCallback(() => {
    const win = iframeRef.current?.contentWindow
    if (!win || ytHasErrorRef.current) return
    sendYouTubeListening()
    try {
      win.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*')
      win.postMessage(JSON.stringify({ event: 'command', func: 'setVolume', args: [100] }), '*')
      win.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*')
    } catch {
      // ignore cross-origin postMessage errors
    }
  }, [sendYouTubeListening])

  // Pause in-app player & require fresh playback confirmation when app/tab goes to background
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden' && !nativeOverlayActiveRef.current) {
        youtubePlayingRef.current = false
        setYtStatus((prev) => ({ ...prev, isPlaying: false, isBuffering: false }))
        if (video.platform === 'YouTube' && iframeRef.current?.contentWindow) {
          try {
            iframeRef.current.contentWindow.postMessage(
              JSON.stringify({ event: 'command', func: 'pauseVideo', args: [] }),
              '*'
            )
          } catch {
            // ignore cross-origin errors
          }
        }
        if (video.platform === 'Facebook') {
          setFbPlaybackStarted(false)
          setFbLockFullFrame(false)
          onFacebookPlaybackChange?.(false)
        }
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [onFacebookPlaybackChange, video.platform])

  // Anti-pause watchdog: keep YouTube playing automatically with sound if paused/stopped mid-session while visible & error-free
  useEffect(() => {
    if (
      video.platform !== 'YouTube' ||
      !isPlaying ||
      !isTimerActive ||
      isCompleted ||
      nativeOverlayActive ||
      externalAppActive ||
      ytStatus.hasError
    ) {
      return
    }
    const id = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return
      if (ytHasErrorRef.current) return
      const win = iframeRef.current?.contentWindow
      if (!win) return
      if (!youtubePlayingRef.current) {
        try {
          sendYouTubeListening()
          win.postMessage(JSON.stringify({ event: 'command', func: 'unMute', args: [] }), '*')
          win.postMessage(JSON.stringify({ event: 'command', func: 'playVideo', args: [] }), '*')
        } catch {
          // ignore
        }
      }
    }, 650)
    return () => window.clearInterval(id)
  }, [
    video.platform,
    isPlaying,
    isTimerActive,
    isCompleted,
    nativeOverlayActive,
    externalAppActive,
    ytStatus.hasError,
    sendYouTubeListening,
  ])

  // Detect real user tap inside Facebook embedded player (starts session/timer only once user plays real video)
  useEffect(() => {
    if (
      video.platform !== 'Facebook' ||
      isCompleted ||
      nativeOverlayActive ||
      externalAppActive
    ) {
      return
    }
    const onWindowBlur = () => {
      window.setTimeout(() => {
        if (document.activeElement === iframeRef.current) {
          setFbPlaybackStarted(true)
          onFacebookPlaybackChange?.(true)
          if (!isTimerActiveRef.current && !isCompletedRef.current && !busyRef.current) {
            onPlay({ playbackConfirmed: true })
          }
        }
      }, 80)
    }
    window.addEventListener('blur', onWindowBlur)
    return () => {
      window.removeEventListener('blur', onWindowBlur)
    }
  }, [
    video.platform,
    isCompleted,
    nativeOverlayActive,
    externalAppActive,
    onFacebookPlaybackChange,
    onPlay,
  ])

  // Lock Facebook player controls ONLY 1.2s AFTER genuine playback tap has been confirmed
  useEffect(() => {
    if (
      video.platform !== 'Facebook' ||
      !fbPlaybackStarted ||
      !isTimerActive ||
      isCompleted ||
      nativeOverlayActive ||
      externalAppActive
    ) {
      setFbLockFullFrame(false)
      return
    }
    const timer = window.setTimeout(() => {
      setFbLockFullFrame(true)
    }, 1200)
    return () => {
      window.clearTimeout(timer)
    }
  }, [
    video.platform,
    fbPlaybackStarted,
    isTimerActive,
    isCompleted,
    nativeOverlayActive,
    externalAppActive,
  ])

  const handleIframeLoad = useCallback(() => {
    iframeLoadedRef.current = true
    if (video.platform === 'YouTube') {
      sendYouTubeListening()
      window.setTimeout(() => {
        sendYouTubeListening()
      }, 300)
      if (isPlayingRef.current) {
        dispatchYouTubePlay()
      }
    }
  }, [dispatchYouTubePlay, sendYouTubeListening, video.platform])

  const platformAppLaunchInfo = useMemo(() => {
    if (video.platform === 'YouTube') {
      return buildYouTubeAppLaunchUrl(video.video_external_id || video.video_url)
    }
    return buildFacebookAppLaunchUrl(video.video_url)
  }, [video.platform, video.video_external_id, video.video_url])

  const trustedWebUrl = useMemo(() => {
    return platformAppLaunchInfo?.webUrl || getSafeMediaWebUrl(video.video_url, video.platform)
  }, [platformAppLaunchInfo?.webUrl, video.platform, video.video_url])

  const directPlatformHref = useMemo(() => {
    if (!trustedWebUrl) return '#'
    if (nativeOverlaySupported) {
      return trustedWebUrl
    }
    const isAndroid = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
    const isTopWindow = typeof window !== 'undefined' && window.self === window.top
    return isAndroid && isTopWindow && platformAppLaunchInfo?.androidIntentUrl
      ? platformAppLaunchInfo.androidIntentUrl
      : trustedWebUrl
  }, [nativeOverlaySupported, platformAppLaunchInfo?.androidIntentUrl, trustedWebUrl])

  const handleDirectPlatformClick = useCallback(
    (e: React.MouseEvent<HTMLAnchorElement>, markExternalActive = false) => {
      if (!trustedWebUrl) {
        e.preventDefault()
        return
      }
      if (nativeOverlaySupported) {
        e.preventDefault()
        openNativeMediaPlatformApp(trustedWebUrl, video.platform)
      }
      if (markExternalActive) {
        onExternalAppClick?.()
      }
    },
    [nativeOverlaySupported, onExternalAppClick, trustedWebUrl, video.platform]
  )

  // Explicit play function shared by the Play button — starts real playback & watch verification
  const playVideo = useCallback(
    (opts?: { launchedExternalApp?: boolean; playbackConfirmed?: boolean }) => {
      if (busy) return
      if (video.platform === 'YouTube' && iframeLoadedRef.current && !nativeOverlaySupported) {
        setPreserveLoadedYtSrc(true)
        isPlayingRef.current = true
        dispatchYouTubePlay()
      }
      onPlay(opts)
    },
    [busy, dispatchYouTubePlay, nativeOverlaySupported, onPlay, video.platform]
  )

  const shouldUseAutoplayUrl =
    video.platform === 'YouTube' ? isPlaying && !preserveLoadedYtSrc : false

  const isFbShareUrl = video.platform === 'Facebook' && isFacebookShareLink(video.video_url)

  const embedUrl = useMemo(() => {
    return video.platform === 'YouTube'
      ? buildYouTubeEmbedUrl(video.video_external_id || video.video_url, shouldUseAutoplayUrl)
      : buildFacebookEmbedUrl(video.video_url, shouldUseAutoplayUrl)
  }, [video.platform, video.video_external_id, video.video_url, shouldUseAutoplayUrl])

  const iframeKey = video.id

  const safeRequired = Math.max(1, requiredSeconds || video.min_watch_seconds || 30)
  const remainingSeconds = Math.max(0, safeRequired - watchedSeconds)
  const progressRatio = Math.min(1, Math.max(0, watchedSeconds / safeRequired))
  const miniRingCircumference = 144.5
  const miniRingOffset = miniRingCircumference * (1 - progressRatio)

  const expandedTheaterActive = isImmersiveExpanded && isTimerActive && !isCompleted && !nativeOverlayActive

  const applyFloatingTransform = useCallback((x: number, y: number) => {
    dragOffsetRef.current = { x, y }
    if (floatingCardRef.current) {
      floatingCardRef.current.style.transform = `translate3d(${Math.round(x)}px, ${Math.round(y)}px, 0)`
    }
  }, [])

  const clampFloatingCardToStage = useCallback(() => {
    const stageEl = stageRef.current
    const cardEl = floatingCardRef.current
    if (!stageEl || !cardEl) return
    const stageRect = stageEl.getBoundingClientRect()
    const cardRect = cardEl.getBoundingClientRect()
    let adjustX = 0
    let adjustY = 0
    if (cardRect.left < stageRect.left + 8) adjustX += stageRect.left + 8 - cardRect.left
    if (cardRect.right > stageRect.right - 8) adjustX += stageRect.right - 8 - cardRect.right
    if (cardRect.top < stageRect.top + 8) adjustY += stageRect.top + 8 - cardRect.top
    if (cardRect.bottom > stageRect.bottom - 8) adjustY += stageRect.bottom - 8 - cardRect.bottom
    applyFloatingTransform(dragOffsetRef.current.x + adjustX, dragOffsetRef.current.y + adjustY)
  }, [applyFloatingTransform])

  useEffect(() => {
    if (!expandedTheaterActive) {
      dragCleanupRef.current?.()
      dragCleanupRef.current = null
      setIsDraggingCard(false)
      return
    }
    const frameId = window.requestAnimationFrame(() => {
      applyFloatingTransform(dragOffsetRef.current.x, dragOffsetRef.current.y)
      clampFloatingCardToStage()
    })
    const onResize = () => clampFloatingCardToStage()
    window.addEventListener('resize', onResize)
    return () => {
      window.cancelAnimationFrame(frameId)
      window.removeEventListener('resize', onResize)
      dragCleanupRef.current?.()
      dragCleanupRef.current = null
    }
  }, [expandedTheaterActive, applyFloatingTransform, clampFloatingCardToStage])

  const handleFloatingCardPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return
      const stageEl = stageRef.current
      const cardEl = floatingCardRef.current
      if (!stageEl || !cardEl) return

      dragCleanupRef.current?.()
      const stageRect = stageEl.getBoundingClientRect()
      const cardRect = cardEl.getBoundingClientRect()
      const minDx = stageRect.left + 8 - cardRect.left
      const maxDx = stageRect.right - 8 - cardRect.right
      const minDy = stageRect.top + 8 - cardRect.top
      const maxDy = stageRect.bottom - 8 - cardRect.bottom

      const startClientX = e.clientX
      const startClientY = e.clientY
      const originX = dragOffsetRef.current.x
      const originY = dragOffsetRef.current.y
      const pointerId = e.pointerId
      let moved = false

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        const rawDx = ev.clientX - startClientX
        const rawDy = ev.clientY - startClientY
        if (!moved && Math.hypot(rawDx, rawDy) > 6) {
          moved = true
          setIsDraggingCard(true)
        }
        if (moved) {
          const clampedDx = Math.max(minDx, Math.min(maxDx, rawDx))
          const clampedDy = Math.max(minDy, Math.min(maxDy, rawDy))
          applyFloatingTransform(originX + clampedDx, originY + clampedDy)
        }
      }

      const finish = (ev: PointerEvent) => {
        if (ev.pointerId !== pointerId) return
        cleanup()
        if (moved) {
          suppressExpandClickRef.current = true
          window.setTimeout(() => {
            suppressExpandClickRef.current = false
          }, 150)
        }
        setIsDraggingCard(false)
      }

      const cleanup = () => {
        window.removeEventListener('pointermove', onMove)
        window.removeEventListener('pointerup', finish)
        window.removeEventListener('pointercancel', finish)
        dragCleanupRef.current = null
      }

      dragCleanupRef.current = cleanup
      window.addEventListener('pointermove', onMove, { passive: true })
      window.addEventListener('pointerup', finish)
      window.addEventListener('pointercancel', finish)
    },
    [applyFloatingTransform]
  )

  const useNativeExternalFlow = nativeOverlaySupported && !nativeOverlayPermissionMissing

  return (
    <div className="space-y-3">
      {/* Playback Mode Status Strip (Never prompts user for new Android permissions) */}
      {!isCompleted && (
        nativeOverlaySupported ? (
          nativeOverlayPermissionMissing ? (
            <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck size={14} className="text-sky-300 shrink-0" />
                <span className="text-[11px] font-semibold text-sky-100/90 leading-snug">
                  In-App Floating Mode · বাইরের অ্যাপের ওপর সিস্টেম ওভারলে দেখাতে Android Display over other apps প্রি-অ্যাক্টিভ প্রয়োজন (ইন-অ্যাপ প্লেয়ার সক্রিয়)
                </span>
              </div>
              <span className="shrink-0 rounded-md border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-black text-sky-200">
                In-App
              </span>
            </div>
          ) : (
            <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 px-3 py-2 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck size={14} className="text-emerald-300 shrink-0" />
                <span className="text-[11px] font-bold text-emerald-200 truncate">
                  Overlay Mode Active · অফিশিয়াল {video.platform} অ্যাপ + ফ্লোটিং টাইমার প্রস্তুত
                </span>
              </div>
              <span className="shrink-0 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-black text-emerald-200">
                Ready
              </span>
            </div>
          )
        ) : (
          <div className="rounded-xl border border-sky-400/25 bg-sky-500/10 px-3 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <ShieldCheck size={14} className="text-sky-300 shrink-0" />
              <span className="text-[11px] font-semibold text-sky-100/90 truncate">
                Web Player Mode · ইন-অ্যাপ প্লেয়ার ওয়াচ টাইমার সক্রিয় (সিস্টেম ওভারলে শুধু Android APK-তে)
              </span>
            </div>
            <span className="shrink-0 rounded-md border border-sky-400/35 bg-sky-500/15 px-2 py-0.5 text-[10px] font-black text-sky-200">
              Fallback
            </span>
          </div>
        )
      )}

      {/* Single persistent Player Container (seamlessly switches between Inline Card & Full-Screen Theater without reloading iframe) */}
      <div
        className={
          expandedTheaterActive
            ? 'fixed inset-0 z-50 flex flex-col justify-between bg-black'
            : 'relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-black shadow-2xl'
        }
      >
        {/* Theater Top Bar when expanded (Back button pinned top-left so top-right overlays never block it) */}
        {expandedTheaterActive && (
          <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-[#080c14]/95 px-3 py-2.5 backdrop-blur-md">
            <div className="min-w-0 flex items-center gap-2">
              <button
                type="button"
                onClick={() => onToggleImmersive(false)}
                className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-white/25 bg-white/15 px-2.5 py-1.5 text-[11px] font-black text-white hover:bg-white/25 transition"
              >
                <Minimize2 size={13} />
                <span>অ্যাপে ফিরুন</span>
              </button>
              {(!embedUrl || nativeOverlayActive) && (
                <a
                  href={directPlatformHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => handleDirectPlatformClick(e, true)}
                  className={`inline-flex shrink-0 items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-black text-white transition ${
                    video.platform === 'YouTube'
                      ? 'border-rose-500/60 bg-rose-600/90 hover:bg-rose-500'
                      : 'border-sky-400/60 bg-sky-600/90 hover:bg-sky-500'
                  }`}
                >
                  <ExternalLink size={12} />
                  <span>{video.platform} অ্যাপ</span>
                </a>
              )}
              <div className="min-w-0 hidden sm:flex items-center gap-1.5 pl-1">
                <img
                  src={brandLogo}
                  alt={brandName}
                  referrerPolicy="no-referrer"
                  className="h-5 w-5 rounded-md object-contain bg-[#020a24] p-0.5 shrink-0 border border-white/15"
                />
                <p className="truncate text-xs font-black text-white">{video.title}</p>
              </div>
            </div>
          </div>
        )}

        {/* Top-right reward overlay badge (Inline view only) */}
        {!expandedTheaterActive && (
          <div className="pointer-events-none absolute top-2.5 right-2.5 z-10 rounded-full border border-amber-400/60 bg-black/80 px-2.5 py-1 text-[11px] font-black text-amber-300 tabular-nums backdrop-blur-sm">
            +{video.points_reward} pts
          </div>
        )}

        {/* Main Video Stage */}
        {isCompleted ? (
          <div
            className={`flex h-full w-full flex-col items-center justify-center border-2 p-4 text-center rounded-2xl ${
              isBlockedSession
                ? 'border-rose-500/60 bg-gradient-to-b from-[#230b12] to-[#0a1019]'
                : isPendingReview
                ? 'border-amber-500/60 bg-gradient-to-b from-[#241a07] to-[#0a1019]'
                : 'border-emerald-500/60 bg-gradient-to-b from-[#071f18] to-[#0a1019]'
            }`}
          >
            {isBlockedSession ? (
              <>
                <p className="text-sm sm:text-base font-black text-rose-300">
                  ⛔ এই ওয়াচ সেশনটি স্থগিত/বাতিল করা হয়েছে
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  অ্যাডমিন রিভিউ বা সিকিউরিটি যাচাইয়ে এটি ক্রেডিটযোগ্য হিসেবে অনুমোদিত হয়নি।
                </p>
              </>
            ) : isPendingReview ? (
              <>
                <p className="text-sm sm:text-base font-black text-amber-300">
                  ⏳ অ্যাডমিন রিভিউর অপেক্ষায় (Pending Review)
                </p>
                <p className="mt-1 text-[11px] text-amber-100/90">
                  আপনার ওয়াচ সেশন জমা হয়েছে — অ্যাডমিন অনুমোদন করলে +{video.points_reward} পয়েন্ট যোগ হবে।
                </p>
              </>
            ) : isAlreadyCompleted ? (
              <>
                <p className="text-sm sm:text-base font-black text-cyan-300">
                  ✔ এই ভিডিওটি পূর্বেই সম্পন্ন ও ক্রেডিট হয়েছে
                </p>
                <p className="mt-1 text-[11px] text-slate-300">
                  ডুপ্লিকেট সুরক্ষার কারণে একই ভিডিওতে দ্বিতীয়বার পয়েন্ট যোগ হয় না।
                </p>
              </>
            ) : (
              <p className="text-sm sm:text-base font-black text-emerald-300">
                🎉 +{completedPoints ?? video.points_reward} Points Added!
              </p>
            )}

            {autoPlayCountdown !== null && !isBlockedSession ? (
              <div className="mt-3 flex flex-col items-center gap-2">
                <div className="relative flex h-16 w-16 items-center justify-center">
                  <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
                    <circle
                      cx="32"
                      cy="32"
                      r="27"
                      fill="none"
                      stroke="rgba(16,185,129,0.2)"
                      strokeWidth="5"
                    />
                    <circle
                      cx="32"
                      cy="32"
                      r="27"
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={170}
                      strokeDashoffset={
                        170 - (170 * autoPlayCountdown) / Math.max(10, autoPlayTotalSeconds)
                      }
                    />
                  </svg>
                  <span className="absolute text-xs font-black text-white tabular-nums">
                    {autoPlayCountdown} SEC
                  </span>
                </div>
                <p className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-200">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Next video will start automatically</span>
                </p>
                <div className="flex items-center gap-2 mt-1">
                  <button
                    type="button"
                    onClick={onPlayNext}
                    className="min-h-[36px] rounded-xl bg-emerald-500 px-3.5 text-xs font-black text-slate-950"
                  >
                    Play Now
                  </button>
                  <button
                    type="button"
                    onClick={onCancelAutoPlay}
                    className="min-h-[36px] rounded-xl border border-white/20 px-3 text-xs font-bold text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : (
              <div className="mt-3 flex flex-col items-center gap-2.5">
                <p className="text-xs text-slate-300">
                  {isPendingReview
                    ? 'অপেক্ষা না করে অন্য ভিডিও দেখে পয়েন্ট অর্জন করতে পারেন।'
                    : isBlockedSession
                    ? 'তালিকার পরবর্তী উপলব্ধ ভিডিও দেখুন।'
                    : 'Video completed. Ready for the next one?'}
                </p>
                <button
                  type="button"
                  onClick={onPlayNext}
                  className="min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 px-5 text-xs font-black text-slate-950 shadow-lg hover:brightness-110 transition"
                >
                  <Play size={14} className="fill-slate-950" />
                  <span>Play Next Video</span>
                </button>
              </div>
            )}
          </div>
        ) : nativeOverlayActive ? (
          <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-gradient-to-b from-[#0b1324] to-[#060911] p-4 text-center">
            <div className="relative flex h-16 w-16 items-center justify-center">
              <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
                <circle cx="32" cy="32" r="23" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="5" />
                <circle
                  cx="32"
                  cy="32"
                  r="23"
                  fill="none"
                  stroke="#ef4444"
                  strokeWidth="5"
                  strokeLinecap="round"
                  strokeDasharray={miniRingCircumference}
                  strokeDashoffset={miniRingOffset}
                />
              </svg>
              <span className="absolute text-sm font-black text-white tabular-nums">{remainingSeconds}s</span>
            </div>
            <p className="text-xs font-bold text-slate-200">
              {video.platform} অ্যাপে আসল ভিডিও চলছে — ফ্লোটিং ওভারলে টাইমার শেষ হলে অটো এখানে ফিরে আসবে
            </p>
            <a
              href={directPlatformHref}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => handleDirectPlatformClick(e, true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/50 bg-sky-500/15 px-3 py-1.5 text-xs font-bold text-sky-200"
            >
              <ExternalLink size={13} />
              <span>{video.platform} অ্যাপ খুলুন</span>
            </a>
          </div>
        ) : !useNativeExternalFlow && embedUrl ? (
          <div
            ref={stageRef}
            className={
              expandedTheaterActive
                ? 'relative flex-1 flex items-center justify-center bg-black overflow-hidden'
                : 'relative h-full w-full'
            }
          >
            <iframe
              ref={iframeRef}
              key={iframeKey}
              src={embedUrl}
              title={video.title}
              className={expandedTheaterActive ? 'aspect-video w-full max-h-full border-0 bg-black' : 'h-full w-full border-0 bg-black'}
              allow="autoplay; accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share; fullscreen"
              allowFullScreen
              onLoad={handleIframeLoad}
            />

            {/* Transparent drag shield over iframe while dragging so fast finger/mouse drags stay tracked */}
            {expandedTheaterActive && isDraggingCard && (
              <div className="fixed inset-0 z-20 cursor-grabbing touch-none" />
            )}

            {/* Non-blocking tap/buffering/error hint when user clicked Watch button */}
            {isPlaying &&
              isTimerActive &&
              !isCompleted &&
              !nativeOverlayActive &&
              video.platform === 'YouTube' &&
              ytStatus.hasError ? (
                <div className="pointer-events-none absolute top-3 left-3 right-3 z-20 rounded-xl border border-rose-400/70 bg-black/90 px-3 py-2 text-[11px] font-black text-rose-200 shadow-lg backdrop-blur-sm">
                  ⚠ এই YouTube ভিডিওটি ইন-অ্যাপ প্লেয়ারে চালু করা যায়নি (Error {ytStatus.errorCode ?? 'Embed'}) — টাইমার স্থগিত আছে।
                </div>
              ) : (
                isPlaying &&
                isTimerActive &&
                !isCompleted &&
                !nativeOverlayActive &&
                !externalAppActive &&
                ((video.platform === 'YouTube' && !ytStatus.isPlaying) ||
                  (video.platform === 'Facebook' && !fbPlaybackStarted)) && (
                  <div className="pointer-events-none absolute top-3 left-3 z-20 rounded-full border border-amber-400/60 bg-black/85 px-3 py-1.5 text-[11px] font-black text-amber-200 shadow-lg backdrop-blur-sm">
                    {video.platform === 'YouTube' && ytStatus.isBuffering
                      ? '⏳ ভিডিও বাফারিং হচ্ছে — চালু হলে টাইমার এগোবে'
                      : '▶ ভিডিও চালাতে মাঝখানের Play বাটনে ট্যাপ করুন'}
                  </div>
                )
              )}

            {/* Interaction-lock shields ONLY AFTER real playback is confirmed: prevent pausing video OR clicking channel/page links */}
            {isPlaying && isTimerActive && !isCompleted && !nativeOverlayActive && !externalAppActive && (
              video.platform === 'YouTube' ? (
                ytStatus.isPlaying && (
                  <div
                    role="presentation"
                    onClick={(e) => {
                      e.preventDefault()
                      e.stopPropagation()
                      dispatchYouTubePlay()
                    }}
                    className="absolute inset-0 z-20 cursor-default bg-transparent"
                    aria-hidden="true"
                  />
                )
              ) : (
                fbPlaybackStarted && (
                  <>
                    {/* Block clicking Facebook Page/Profile name/avatar at top & controls/Facebook link at bottom */}
                    <div
                      role="presentation"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                      }}
                      className="absolute top-0 left-0 right-0 h-16 z-20 bg-transparent"
                      aria-hidden="true"
                    />
                    <div
                      role="presentation"
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                      }}
                      className="absolute bottom-0 left-0 right-0 h-14 z-20 bg-transparent"
                      aria-hidden="true"
                    />
                    {fbLockFullFrame && (
                      <div
                        role="presentation"
                        onClick={(e) => {
                          e.preventDefault()
                          e.stopPropagation()
                        }}
                        className="absolute inset-0 z-20 cursor-default bg-transparent"
                        aria-hidden="true"
                      />
                    )}
                  </>
                )
              )
            )}

            {/* Theater video area stays unobstructed; top bar & draggable floating View Booster card handle controls cleanly */}

            {/* Floating Mini 4-Cornered View-Booster Countdown Overlay Card (Freely draggable anywhere + Close + Expand) */}
            {expandedTheaterActive && (
              <div
                ref={floatingCardRef}
                onPointerDown={handleFloatingCardPointerDown}
                className={`absolute bottom-5 right-4 z-30 w-[215px] touch-none select-none rounded-2xl border bg-[#0b0f17]/95 p-3 shadow-[0_14px_40px_rgba(0,0,0,0.85)] backdrop-blur-md transition-colors ${
                  isDraggingCard
                    ? 'cursor-grabbing border-amber-400/75 ring-2 ring-amber-400/35'
                    : 'cursor-grab border-white/25'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-center gap-1 text-[9px] font-bold text-slate-400">
                  <Move size={10} className="text-slate-400" />
                  <span>হাত দিয়ে টেনে যেকোনো দিকে রাখুন</span>
                </div>

                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <img
                      src={brandLogo}
                      alt={brandName}
                      referrerPolicy="no-referrer"
                      className="h-5 w-5 rounded-md object-contain bg-[#020a24] p-0.5 shrink-0 pointer-events-none"
                    />
                    <span className="truncate text-[11px] font-black text-white">{brandName}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="rounded-full border border-amber-400/60 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black text-amber-300 tabular-nums">
                      +{video.points_reward} pts
                    </span>
                    <button
                      type="button"
                      aria-label="ফ্লোটিং ওভারলে বন্ধ করুন"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleImmersive(false)
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded-full border border-white/25 bg-white/10 text-slate-200 hover:bg-white/25 transition"
                    >
                      <X size={11} />
                    </button>
                  </div>
                </div>

                <p className="mt-2 text-center text-[9px] font-black tracking-wider text-slate-400 uppercase">
                  TIME LEFT
                </p>
                <div className="my-1.5 flex justify-center">
                  <div className="relative flex h-14 w-14 items-center justify-center">
                    <svg className="h-14 w-14 -rotate-90" viewBox="0 0 64 64">
                      <circle cx="32" cy="32" r="23" fill="none" stroke="#222a3a" strokeWidth="5" />
                      <circle
                        cx="32"
                        cy="32"
                        r="23"
                        fill="none"
                        stroke="#ef4444"
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={miniRingCircumference}
                        strokeDashoffset={miniRingOffset}
                      />
                    </svg>
                    <span className="absolute text-xs font-black text-white tabular-nums">
                      {remainingSeconds}s
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-center gap-1.5 rounded-full border border-white/10 bg-[#161c29] px-2.5 py-1 text-[10px] font-bold text-slate-200">
                  <span
                    className={`h-1.5 w-1.5 rounded-full shrink-0 ${
                      video.platform === 'YouTube' && ytStatus.hasError
                        ? 'bg-rose-500'
                        : nativeOverlayActive ||
                          (video.platform === 'YouTube' && !ytStatus.isPlaying) ||
                          (video.platform === 'Facebook' && !fbPlaybackStarted)
                        ? 'bg-amber-400'
                        : 'bg-emerald-400 animate-pulse'
                    }`}
                  />
                  <span className="truncate">
                    {video.platform === 'YouTube'
                      ? ytStatus.hasError
                        ? 'প্লেয়ার ত্রুটি • টাইমার স্থগিত'
                        : ytStatus.isBuffering
                        ? 'বাফারিং… টাইমার স্থগিত'
                        : ytStatus.isPlaying
                        ? `Watching · Earning +${video.points_reward} Points`
                        : 'ভিডিও Play ট্যাপ করুন'
                      : fbPlaybackStarted
                      ? `Watching · Earning +${video.points_reward} Points`
                      : 'ভিডিও Play ট্যাপ করুন'}
                  </span>
                </div>

                {/* Centered 4-Cornered View Box Button — clicking expands back to full Hat Khoroch app screen */}
                <button
                  type="button"
                  onClick={() => {
                    if (suppressExpandClickRef.current) return
                    onToggleImmersive(false)
                  }}
                  aria-label="পুরো স্ক্রিন ভিউ করুন"
                  className="mt-2.5 w-full flex items-center justify-center gap-2 rounded-lg border-2 border-white/40 bg-white/12 px-2.5 py-2 text-[11px] font-black text-white shadow-inner hover:bg-white/25 active:scale-95 transition"
                >
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/75 bg-black/50">
                    <Maximize2 size={11} className="text-white" />
                  </span>
                  <span className="truncate">পুরো স্ক্রিন দেখুন</span>
                </button>
              </div>
            )}
          </div>
        ) : (
          <div
            ref={stageRef}
            className={
              expandedTheaterActive
                ? 'relative flex-1 flex flex-col items-center justify-center bg-gradient-to-b from-[#0b162c] via-[#08101f] to-[#050811] p-5 text-center overflow-hidden'
                : 'relative flex h-full w-full flex-col items-center justify-center gap-2.5 bg-gradient-to-b from-[#0b162c] to-[#070b14] p-4 text-center'
            }
          >
            {isTimerActive ? (
              <div className="flex flex-col items-center justify-center gap-3 max-w-xs">
                <div className="relative flex h-16 w-16 items-center justify-center">
                  <svg className="h-16 w-16 -rotate-90" viewBox="0 0 64 64">
                    <circle cx="32" cy="32" r="23" fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="5" />
                    <circle
                      cx="32"
                      cy="32"
                      r="23"
                      fill="none"
                      stroke="#38bdf8"
                      strokeWidth="5"
                      strokeLinecap="round"
                      strokeDasharray={miniRingCircumference}
                      strokeDashoffset={miniRingOffset}
                    />
                  </svg>
                  <span className="absolute text-sm font-black text-white tabular-nums">{remainingSeconds}s</span>
                </div>
                <p className="text-xs font-black text-white line-clamp-1">{video.title}</p>
                <p className="text-[11px] font-semibold text-amber-200 leading-snug">
                  বাইরের {video.platform} অ্যাপের প্লেব্যাক অবস্থা এই অ্যাপ থেকে যাচাই করা সম্ভব নয়। শুধু ইন-অ্যাপ প্লেয়ার বা অনুমোদিত APK ওভারলে সেশনেই টাইমার গণনা হয়।
                </p>
                <a
                  href={directPlatformHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => handleDirectPlatformClick(e, true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#1877F2] px-4 py-2 text-xs font-black text-white shadow-lg hover:brightness-110 transition"
                >
                  <ExternalLink size={14} />
                  <span>{video.platform} অ্যাপে ভিডিও খুলুন</span>
                </a>
              </div>
            ) : (
              <a
                href={directPlatformHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => {
                  if (busy || !trustedWebUrl) {
                    e.preventDefault()
                    return
                  }
                  if (nativeOverlaySupported) {
                    e.preventDefault()
                  }
                  playVideo({ launchedExternalApp: true })
                }}
                className="group flex flex-col items-center justify-center gap-2.5 max-w-xs"
              >
                <div className="relative">
                  <img
                    src={video.thumbnail_url || '/icons/referral-banner-hero.jpg'}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                    }}
                    className="h-20 w-36 rounded-xl object-cover border border-white/15 opacity-80 group-hover:opacity-100 transition"
                  />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex h-10 w-12 items-center justify-center rounded-xl bg-[#1877F2] shadow-xl group-hover:scale-105 transition">
                      <Play size={18} className="fill-white text-white ml-0.5" />
                    </span>
                  </span>
                </div>
                <div className="space-y-0.5">
                  <p className="text-xs font-black text-white">
                    {isFbShareUrl ? 'Facebook অ্যাপে ভিডিও খুলুন' : `অফিশিয়াল ${video.platform} অ্যাপে খুলুন`}
                  </p>
                  <p className="text-[10px] text-sky-200/85">
                    {useNativeExternalFlow
                      ? `ট্যাপ করলে ${video.platform} অ্যাপ খুলবে ও ফ্লোটিং ওভারলে টাইমার চালু হবে`
                      : `নিরাপদ লিংক দিয়ে ${video.platform} অ্যাপে খুলুন`}
                  </p>
                </div>
              </a>
            )}

            {/* Floating Mini Timer Card in Theater Mode when embedUrl is null */}
            {expandedTheaterActive && isTimerActive && (
              <div
                ref={floatingCardRef}
                onPointerDown={handleFloatingCardPointerDown}
                className={`absolute bottom-5 right-4 z-30 w-[215px] touch-none select-none rounded-2xl border bg-[#0b0f17]/95 p-3 shadow-[0_14px_40px_rgba(0,0,0,0.85)] backdrop-blur-md transition-colors ${
                  isDraggingCard
                    ? 'cursor-grabbing border-amber-400/75 ring-2 ring-amber-400/35'
                    : 'cursor-grab border-white/25'
                }`}
              >
                <div className="mb-1.5 flex items-center justify-center gap-1 text-[9px] font-bold text-slate-400">
                  <Move size={10} className="text-slate-400" />
                  <span>হাত দিয়ে টেনে যেকোনো দিকে রাখুন</span>
                </div>
                <div className="flex items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <img
                      src={brandLogo}
                      alt={brandName}
                      referrerPolicy="no-referrer"
                      className="h-5 w-5 rounded-md object-contain bg-[#020a24] p-0.5 shrink-0 pointer-events-none"
                    />
                    <span className="truncate text-[11px] font-black text-white">{brandName}</span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <span className="rounded-full border border-amber-400/60 bg-amber-500/15 px-2 py-0.5 text-[10px] font-black text-amber-300 tabular-nums">
                      +{video.points_reward} pts
                    </span>
                    <button
                      type="button"
                      aria-label="ফ্লোটিং ওভারলে বন্ধ করুন"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation()
                        onToggleImmersive(false)
                      }}
                      className="flex h-5 w-5 items-center justify-center rounded-full border border-white/25 bg-white/10 text-slate-200 hover:bg-white/25 transition"
                    >
                      <X size={11} />
                    </button>
                  </div>
                </div>
                <p className="mt-2 text-center text-[9px] font-black tracking-wider text-slate-400 uppercase">
                  TIME LEFT
                </p>
                <div className="my-1.5 flex justify-center">
                  <div className="relative flex h-14 w-14 items-center justify-center">
                    <svg className="h-14 w-14 -rotate-90" viewBox="0 0 64 64">
                      <circle cx="32" cy="32" r="23" fill="none" stroke="#222a3a" strokeWidth="5" />
                      <circle
                        cx="32"
                        cy="32"
                        r="23"
                        fill="none"
                        stroke="#38bdf8"
                        strokeWidth="5"
                        strokeLinecap="round"
                        strokeDasharray={miniRingCircumference}
                        strokeDashoffset={miniRingOffset}
                      />
                    </svg>
                    <span className="absolute text-xs font-black text-white tabular-nums">{remainingSeconds}s</span>
                  </div>
                </div>
                <p className="mb-2 text-center text-[10px] font-bold text-amber-200 truncate">
                  {video.platform} লিংক • প্লেব্যাক যাচাইযোগ্য নয়
                </p>
                <button
                  type="button"
                  onClick={() => {
                    if (suppressExpandClickRef.current) return
                    onToggleImmersive(false)
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-lg border-2 border-white/40 bg-white/12 px-2.5 py-2 text-[11px] font-black text-white shadow-inner hover:bg-white/25 transition"
                >
                  <Maximize2 size={11} />
                  <span className="truncate">পুরো স্ক্রিন দেখুন</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* Theater bottom hint bar */}
        {expandedTheaterActive && (
          <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-[#080c14]/95 px-3.5 py-2 text-[11px] text-slate-300">
            <span className="truncate">
              {!embedUrl
                ? `⚠ বাইরের ${video.platform} অ্যাপে প্লেব্যাক অবস্থা যাচাই করা যায় না`
                : video.platform === 'YouTube'
                ? ytStatus.hasError
                  ? '⚠ YouTube প্লেয়ারে ত্রুটি — টাইমার স্থগিত'
                  : ytStatus.isBuffering
                  ? '⏳ ভিডিও বাফারিং হচ্ছে — টাইমার স্থগিত'
                  : !ytStatus.isPlaying
                  ? '▶ ভিডিও চালাতে প্লেয়ারের Play বাটনে ট্যাপ করুন (অপেক্ষমাণ)'
                  : '● রিয়েল প্লেব্যাক সক্রিয় — টাইমার চলছে'
                : !fbPlaybackStarted
                ? '▶ ভিডিও চালাতে Facebook প্লেয়ারের Play বাটনে ট্যাপ করুন'
                : '● Facebook এম্বেড সক্রিয় (সীমিত প্লেব্যাক যাচাই)'}
            </span>
            {(!embedUrl || nativeOverlayActive) && (
              <a
                href={directPlatformHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => handleDirectPlatformClick(e, true)}
                className="inline-flex shrink-0 items-center gap-1 font-bold text-sky-300 underline"
              >
                <ExternalLink size={11} />
                <span>{video.platform} অ্যাপ</span>
              </a>
            )}
          </div>
        )}
      </div>

      {/* Live Playback Verification Status + Full-Screen Floating Widget Toggle (Inline mode) */}
      {isTimerActive && !isCompleted && !expandedTheaterActive && (
        <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0d1422] px-3 py-2 text-[11px]">
          <span
            className={`font-semibold truncate ${
              !embedUrl ||
              (video.platform === 'YouTube' && (!ytStatus.isPlaying || ytStatus.hasError)) ||
              (video.platform === 'Facebook' && !fbPlaybackStarted)
                ? 'text-amber-300'
                : 'text-emerald-300'
            }`}
          >
            {nativeOverlayActive
              ? `● ${video.platform} ওভারলে টাইমার (${remainingSeconds}s বাকি — বাইরের প্লেব্যাক যাচাইযোগ্য নয়)`
              : !embedUrl
              ? `⚠ বাইরের ${video.platform} অ্যাপে প্লেব্যাক যাচাইযোগ্য নয় (টাইমার স্থগিত)`
              : video.platform === 'YouTube'
              ? ytStatus.hasError
                ? '⚠ YouTube প্লেয়ার ত্রুটি — টাইমার স্থগিত'
                : ytStatus.isBuffering
                ? '⏳ ভিডিও বাফারিং হচ্ছে — টাইমার স্থগিত'
                : ytStatus.isPlaying
                ? `● YouTube প্লেব্যাক সক্রিয় (${remainingSeconds}s বাকি)`
                : '▶ প্লেয়ারের Play বাটনে ট্যাপ করলে কাউন্টডাউন চলবে'
              : fbPlaybackStarted
              ? `● Facebook এম্বেড সক্রিয় (${remainingSeconds}s বাকি • সীমিত যাচাই)`
              : '▶ প্লেয়ারের Play বাটনে ট্যাপ করলে কাউন্টডাউন চলবে'}
          </span>
          <div className="flex items-center gap-2 shrink-0">
            {!nativeOverlayActive && (
              <button
                type="button"
                onClick={() => onToggleImmersive(true)}
                className="inline-flex items-center gap-1 rounded-lg border border-white/15 bg-white/10 px-2 py-1 text-[10px] font-bold text-white hover:bg-white/20 transition"
              >
                <Maximize2 size={10} />
                <span>মিনি ওভারলে ভিউ</span>
              </button>
            )}
            {(!embedUrl || nativeOverlayActive) && (
              <a
                href={directPlatformHref}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => handleDirectPlatformClick(e, true)}
                className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10px] font-bold transition ${
                  video.platform === 'YouTube'
                    ? 'border-rose-500/40 bg-rose-500/15 text-rose-200 hover:bg-rose-500/30'
                    : 'border-sky-500/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/30'
                }`}
              >
                <ExternalLink size={11} />
                <span>{video.platform} অ্যাপ</span>
              </a>
            )}
          </div>
        </div>
      )}

      {/* Explicit Play Button Bar — opens Official App + Overlay when active, or In-App Player */}
      {!isTimerActive && !isCompleted && (
        !useNativeExternalFlow && embedUrl ? (
          <button
            type="button"
            disabled={busy}
            onClick={(e) => {
              e.stopPropagation()
              playVideo()
            }}
            data-action="play-video"
            aria-label={`Play ${video.platform} video`}
            className={`min-h-[46px] w-full flex items-center justify-center gap-2 rounded-2xl text-sm font-black text-white shadow-lg hover:brightness-110 active:scale-[0.99] transition disabled:opacity-50 ${
              video.platform === 'YouTube'
                ? 'bg-gradient-to-r from-rose-600 to-red-600'
                : 'bg-gradient-to-r from-sky-500 to-blue-600'
            }`}
          >
            <Play size={16} className="fill-white" />
            <span>
              {busy
                ? 'Starting Watch Timer…'
                : nativeOverlaySupported
                ? `ইন-অ্যাপ প্লেয়ারে দেখুন (${video.min_watch_seconds}s) • +${video.points_reward} pts`
                : `Watch ${video.min_watch_seconds}s & Earn +${video.points_reward} Points`}
            </span>
          </button>
        ) : (
          <a
            href={directPlatformHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={(e) => {
              if (busy || !trustedWebUrl) {
                e.preventDefault()
                return
              }
              if (nativeOverlaySupported) {
                e.preventDefault()
              }
              playVideo({ launchedExternalApp: true })
            }}
            data-action="play-video"
            aria-label={`Open ${video.platform} video in app`}
            className={`min-h-[46px] w-full flex items-center justify-center gap-2 rounded-2xl text-sm font-black text-white shadow-lg hover:brightness-110 active:scale-[0.99] transition ${
              video.platform === 'YouTube'
                ? 'bg-gradient-to-r from-rose-600 to-red-600'
                : 'bg-gradient-to-r from-sky-500 to-blue-600'
            }`}
          >
            <ExternalLink size={16} />
            <span>
              {busy
                ? 'Starting Watch Timer…'
                : `${video.platform} অ্যাপে দেখুন (${video.min_watch_seconds}s) • +${video.points_reward} pts`}
            </span>
          </a>
        )
      )}
    </div>
  )
}
