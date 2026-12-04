import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clipboard,
  Clock,
  Coins,
  Copy,
  Crown,
  ExternalLink,
  FileText,
  Flag,
  Flame,
  Gem,
  Home as HomeIcon,
  Layers,
  ListChecks,
  Mail,
  Moon,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Settings as SettingsIcon,
  Shield,
  ShieldCheck,
  SkipForward,
  Sparkles,
  Tv,
  Video,
  Wallet as WalletIcon,
  WifiOff,
  X,
  Zap,
} from 'lucide-react'
import Layout from '../components/common/Layout'
import ActivationModal from '../components/common/ActivationModal'
import WatchVideoPlayer, { type YouTubePlaybackInfo } from '../components/media/WatchVideoPlayer'
import { useAuth } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { supabase } from '../lib/supabase'
import {
  buildFacebookEmbedUrl,
  buildYouTubeEmbedUrl,
  checkMediaPolicyText,
  formatCompactVideoLink,
  formatTakaFromPaisa,
  getCampaignStatusMeta,
  getSafeMediaWebUrl,
  isFacebookDirectEmbeddable,
  resolveFacebookVideoForDisplay,
  sanitizePlatformLaunchUrl,
  translateMultiPlatformError,
  verifyMediaLinkByPlatform,
  type VerifiedMediaMetadata,
} from '../lib/multiPlatform'
import {
  getNativeWatchStatus,
  hasNativeOverlayPermission,
  isNativeOverlayAvailable,
  NATIVE_APP_RESUMED_EVENT,
  NATIVE_WATCH_CANCELLED_EVENT,
  NATIVE_WATCH_COMPLETE_EVENT,
  NATIVE_WATCH_EXPAND_EVENT,
  openNativeMediaPlatformApp,
  startNativeWatchOverlay,
  stopNativeWatchOverlay,
} from '../lib/nativeWatchOverlay'
import { copyTextReliably, readClipboardReliably } from '../lib/nativeBridge'
import type {
  CampaignBudget,
  CreatorCampaign,
  MediaPlatform,
  MultiPlatformUserSummary,
  PlatformCategory,
  PlatformSettings,
  PlatformVideo,
  PointPackage,
  PointTransaction,
  VideoWatchSession,
} from '../types'

type HubSection = 'home' | 'watch' | 'create' | 'campaigns' | 'settings' | 'wallet' | 'store'
type InitialHubSection = HubSection | 'studio'
type CampaignFilterTab = 'all' | 'running' | 'pending_approval' | 'paused' | 'completed' | 'rejected'

const INITIAL_SUMMARY: MultiPlatformUserSummary = {
  available_points: 0,
  pending_points: 0,
  used_points: 0,
  purchased_points: 0,
  lifetime_earned_points: 0,
  active_balance_paisa: 0,
  bonus_balance_paisa: 0,
  available_balance_paisa: 0,
  completed_tasks: 0,
  completed_watches: 0,
  total_campaigns: 0,
  running_campaigns: 0,
}

const VIEW_PRESETS = [10, 260, 505, 755, 1000]
const DURATION_PRESETS = [30, 175, 315, 460, 600]

function normalizeSection(raw: string | null | undefined): HubSection {
  if (!raw) return 'home'
  if (raw === 'studio') return 'create'
  if (['home', 'watch', 'create', 'campaigns', 'settings', 'wallet', 'store'].includes(raw)) {
    return raw as HubSection
  }
  return 'home'
}

function getEffectiveCountdownSeconds(raw?: number | null): number {
  const n = Number(raw)
  if (Number.isFinite(n) && n >= 10 && n <= 15) return Math.round(n)
  if (Number.isFinite(n) && n > 15) return 15
  return 12
}

function formatRelativeTime(isoDate?: string | null): string {
  if (!isoDate) return 'Just now'
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoDate).getTime()) / 1000))
  if (diffSec < 60) return 'Just now'
  const mins = Math.floor(diffSec / 60)
  if (mins < 60) return `${mins}m ago`
  const hrs = Math.floor(mins / 60)
  if (hrs < 24) return `${hrs}h ago`
  const days = Math.floor(hrs / 24)
  return `${days}d ago`
}

function getPackageTierIcon(index: number) {
  const icons = [Zap, Flame, Rocket, Sparkles, Crown, Gem, Layers]
  return icons[index % icons.length]
}

function getPackageRibbon(pkg: PointPackage, idx: number): { label: string; cls: string } | null {
  if (pkg.points >= 750000) return { label: 'BEST VALUE', cls: 'bg-amber-400 text-slate-950' }
  if (pkg.name === 'Standard Boost') return { label: 'RECOMMENDED', cls: 'bg-cyan-400 text-slate-950' }
  if (pkg.is_popular || idx === 1) return { label: 'POPULAR', cls: 'bg-rose-500 text-white' }
  return null
}

export default function MediaHub({
  forcedPlatform,
  initialSection,
}: {
  forcedPlatform?: MediaPlatform
  initialSection?: InitialHubSection
}) {
  const { user, profile, refreshProfile } = useAuth()
  const { settings } = useAppSettings()
  const isActivated = Boolean(profile?.is_activated)
  const [showActivationModal, setShowActivationModal] = useState(false)
  const [publishActivationNotice, setPublishActivationNotice] = useState<string | null>(null)
  const navigate = useNavigate()
  const params = useParams<{ platform?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()

  const routePlatform: MediaPlatform | null = useMemo(() => {
    if (forcedPlatform) return forcedPlatform
    const p = (params.platform || '').toLowerCase()
    if (p === 'youtube') return 'YouTube'
    if (p === 'facebook') return 'Facebook'
    return null
  }, [forcedPlatform, params.platform])

  const tabQuery = searchParams.get('tab')

  const [selectedPlatform, setSelectedPlatform] = useState<MediaPlatform>(routePlatform || 'YouTube')
  const [section, setSectionState] = useState<HubSection>(() =>
    tabQuery ? normalizeSection(tabQuery) : normalizeSection(initialSection)
  )

  useEffect(() => {
    if (routePlatform) setSelectedPlatform(routePlatform)
  }, [routePlatform])

  useEffect(() => {
    if (tabQuery) {
      setSectionState(normalizeSection(tabQuery))
    } else if (initialSection) {
      setSectionState(normalizeSection(initialSection))
    }
  }, [tabQuery, initialSection])

  const setSection = useCallback(
    (next: HubSection) => {
      setSectionState(next)
      if (searchParams.get('tab')) {
        const updated = new URLSearchParams(searchParams)
        updated.set('tab', next)
        setSearchParams(updated, { replace: true })
      }
    },
    [searchParams, setSearchParams]
  )

  const openGuardedSection = useCallback(
    (next: HubSection) => {
      setSection(next)
    },
    [setSection]
  )

  // Core Data States
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null)
  const [summary, setSummary] = useState<MultiPlatformUserSummary>(INITIAL_SUMMARY)
  const [categories, setCategories] = useState<PlatformCategory[]>([])
  const [platformSettingsMap, setPlatformSettingsMap] = useState<Record<string, PlatformSettings>>({})
  const [videos, setVideos] = useState<PlatformVideo[]>([])
  const [watchSessions, setWatchSessions] = useState<VideoWatchSession[]>([])
  const [pointTransactions, setPointTransactions] = useState<PointTransaction[]>([])
  const [pointPackages, setPointPackages] = useState<PointPackage[]>([])
  const [campaigns, setCampaigns] = useState<CreatorCampaign[]>([])

  // Watch & Earn States
  const [activeVideoId, setActiveVideoId] = useState<string | null>(null)
  const [activeSession, setActiveSession] = useState<VideoWatchSession | null>(null)
  const [watchedSeconds, setWatchedSeconds] = useState(0)
  const [isWatchingTimer, setIsWatchingTimer] = useState(false)
  const [playEmbedVideoId, setPlayEmbedVideoId] = useState<string | null>(null)
  const [playEmbedNonce, setPlayEmbedNonce] = useState(0)
  const [autoPlayEnabled, setAutoPlayEnabled] = useState(true)
  const [autoPlayCountdown, setAutoPlayCountdown] = useState<number | null>(null)
  const [earnedBannerPoints, setEarnedBannerPoints] = useState<number | null>(null)
  const [completionOutcome, setCompletionOutcome] = useState<
    'approved' | 'pending_review' | 'already_completed' | 'rejected' | null
  >(null)
  const [dailyLimitNotice, setDailyLimitNotice] = useState<string | null>(null)
  const [completingWatch, setCompletingWatch] = useState(false)
  const [isImmersiveExpanded, setIsImmersiveExpanded] = useState(false)
  const nativeOverlaySupported = useMemo(() => isNativeOverlayAvailable(), [])
  const [nativeOverlayActive, setNativeOverlayActive] = useState(false)
  const [nativeOverlayPermissionMissing, setNativeOverlayPermissionMissing] = useState(false)
  const [isOffline, setIsOffline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? !navigator.onLine : false
  )
  const [externalAppActive, setExternalAppActive] = useState(false)
  const [resolvedVideoOverrides, setResolvedVideoOverrides] = useState<
    Record<string, Partial<PlatformVideo>>
  >({})
  const [reportTargetVideo, setReportTargetVideo] = useState<PlatformVideo | null>(null)
  const [reportReason, setReportReason] = useState('')
  const [selectedWatchCategoryId, setSelectedWatchCategoryId] = useState<string>('all')
  const [watchFeedError, setWatchFeedError] = useState<string | null>(null)
  const watchPlayerTopRef = useRef<HTMLDivElement | null>(null)
  const watchIntervalRef = useRef<number | null>(null)
  const countdownIntervalRef = useRef<number | null>(null)
  const autoPlayWaitTotalRef = useRef(12)
  const completionTriggeredRef = useRef<string | null>(null)
  const completingLockRef = useRef<string | null>(null)
  const externalLinkClickedAtRef = useRef<number | null>(null)
  const externalHiddenAtRef = useRef<number | null>(null)
  const activeWatchedMsRef = useRef(0)
  const watchRunTokenRef = useRef(0)
  const activeTimerSessionIdRef = useRef<string | null>(null)
  const activeTimerVideoIdRef = useRef<string | null>(null)
  const sectionRef = useRef<HubSection>(section)
  const activeVideoIdRef = useRef<string | null>(activeVideoId)
  const ytPlaybackRef = useRef<YouTubePlaybackInfo>({
    apiReady: false,
    playerState: null,
    isPlaying: false,
    isBuffering: false,
    isEnded: false,
    hasError: false,
    isMuted: false,
  })
  const fbPlaybackConfirmedRef = useRef(false)
  const externalAppActiveRef = useRef(false)
  const nativeOverlayActiveRef = useRef(false)

  useEffect(() => {
    sectionRef.current = section
  }, [section])

  useEffect(() => {
    activeVideoIdRef.current = activeVideoId
  }, [activeVideoId])

  // Campaign Studio States
  const [campUrl, setCampUrl] = useState('')
  const [verifyingLink, setVerifyingLink] = useState(false)
  const [verifiedMeta, setVerifiedMeta] = useState<VerifiedMediaMetadata | null>(null)
  const [campTitle, setCampTitle] = useState('')
  const [campDetails, setCampDetails] = useState('')
  const [campCategoryId, setCampCategoryId] = useState('')
  const [targetViews, setTargetViews] = useState(10)
  const [watchDurationSec, setWatchDurationSec] = useState(30)
  const launchingCampaignLockRef = useRef(false)

  // Campaigns List & Detail States
  const [campaignFilter, setCampaignFilter] = useState<CampaignFilterTab>('all')
  const [detailCampaign, setDetailCampaign] = useState<CreatorCampaign | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  // Wallet & Store States
  const [hubLoadError, setHubLoadError] = useState<string | null>(null)
  const [txPlatformFilter, setTxPlatformFilter] = useState<'all' | 'YouTube' | 'Facebook' | 'Shared'>('all')
  const [showAllTx, setShowAllTx] = useState(false)
  const [selectedTxReceipt, setSelectedTxReceipt] = useState<PointTransaction | null>(null)
  const [checkoutPkg, setCheckoutPkg] = useState<PointPackage | null>(null)
  const [balanceSource, setBalanceSource] = useState<'active' | 'bonus'>('active')
  const [purchasingPkg, setPurchasingPkg] = useState(false)
  const purchasingLockRef = useRef(false)
  const purchaseAttemptRef = useRef<{ pkgId: string; source: 'active' | 'bonus'; txKey: string } | null>(null)

  // Settings Modals
  const [legalModal, setLegalModal] = useState<'privacy' | 'terms' | null>(null)
  const [compactMode, setCompactMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('hk_media_compact_mode') === '1'
    } catch {
      return false
    }
  })

  const showBanner = useCallback((text: string, isError = false) => {
    setNotice({ text, isError })
    window.setTimeout(() => {
      setNotice((prev) => (prev?.text === text ? null : prev))
    }, 4200)
  }, [])

  const loadHubData = useCallback(async () => {
    if (!supabase || !user) {
      setLoading(false)
      return
    }
    try {
      const [sumRes, catRes, setRes, ytVidRes, fbVidRes, sessRes, txRes, pkgRes, campRes] = await Promise.all([
        supabase.rpc('get_multi_platform_user_summary'),
        supabase
          .from('platform_categories')
          .select('*')
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        supabase.from('platform_settings').select('*'),
        supabase
          .from('platform_videos')
          .select('*')
          .eq('status', 'active')
          .eq('platform', 'YouTube')
          .order('is_featured', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('platform_videos')
          .select('*')
          .eq('status', 'active')
          .eq('platform', 'Facebook')
          .order('is_featured', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(100),
        supabase
          .from('video_watch_sessions')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(150),
        supabase
          .from('point_transactions')
          .select('*')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(60),
        supabase
          .from('point_packages')
          .select('*')
          .eq('is_active', true)
          .order('sort_order', { ascending: true }),
        supabase
          .from('creator_campaigns')
          .select('*, campaign_budgets(*)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false }),
      ])

      setHubLoadError(null)
      setWatchFeedError(null)
      if (sumRes.data && !sumRes.error) {
        setSummary(sumRes.data as MultiPlatformUserSummary)
      }
      if (catRes.data) setCategories(catRes.data as PlatformCategory[])
      if (setRes.data) {
        const mapped: Record<string, PlatformSettings> = {}
        for (const item of setRes.data as PlatformSettings[]) {
          mapped[item.platform] = item
        }
        setPlatformSettingsMap(mapped)
      }
      const combinedVideos: PlatformVideo[] = [
        ...((ytVidRes.data as PlatformVideo[] | null) || []),
        ...((fbVidRes.data as PlatformVideo[] | null) || []),
      ]
      setVideos(combinedVideos)
      if (sessRes.data) setWatchSessions(sessRes.data as VideoWatchSession[])
      if (txRes.data) setPointTransactions(txRes.data as PointTransaction[])
      if (pkgRes.data) setPointPackages(pkgRes.data as PointPackage[])
      if (campRes.data) setCampaigns(campRes.data as CreatorCampaign[])

      const watchErr = catRes.error || setRes.error || ytVidRes.error || fbVidRes.error || sessRes.error
      if (watchErr) {
        setWatchFeedError('ভিডিও তালিকা ও ক্যাটাগরি লোড করতে সমস্যা হয়েছে। পুনরায় চেষ্টা করুন।')
      }

      const firstErr = sumRes.error || ytVidRes.error || fbVidRes.error || txRes.error
      if (firstErr && combinedVideos.length === 0) {
        setHubLoadError('ডেটা লোড করতে সমস্যা হচ্ছে। ইন্টারনেট সংযোগ যাচাই করে পুনরায় চেষ্টা করুন।')
      }
    } catch (err) {
      console.error('MediaHub load error:', err)
      setHubLoadError('নেটওয়ার্ক সমস্যার কারণে লাইভ ডেটা লোড হয়নি।')
      setWatchFeedError('নেটওয়ার্ক সমস্যার কারণে ভিডিও তালিকা লোড হয়নি।')
    } finally {
      setLoading(false)
    }
  }, [user])

  useEffect(() => {
    void loadHubData()
    if (!supabase || !user) return

    const client = supabase
    const ch = client
      .channel(`media-hub-vb-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_videos' }, () => void loadHubData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings' }, () => void loadHubData())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'point_packages' }, () => void loadHubData())
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_point_wallets', filter: `user_id=eq.${user.id}` },
        () => void loadHubData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'point_transactions', filter: `user_id=eq.${user.id}` },
        () => void loadHubData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'video_watch_sessions', filter: `user_id=eq.${user.id}` },
        () => void loadHubData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'creator_campaigns', filter: `user_id=eq.${user.id}` },
        () => void loadHubData()
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallets', filter: `user_id=eq.${user.id}` },
        () => void loadHubData()
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` },
        () => void refreshProfile()
      )
      .subscribe()

    return () => {
      void client.removeChannel(ch)
    }
  }, [user, loadHubData, refreshProfile])

  // Auto-close activation popup & clear publish warning immediately when account becomes active
  useEffect(() => {
    if (isActivated) {
      setPublishActivationNotice(null)
      if (showActivationModal) {
        setShowActivationModal(false)
      }
    }
  }, [isActivated, showActivationModal])

  // Platform-isolated slices
  const activePlatform = selectedPlatform
  const activeSettings = platformSettingsMap[activePlatform]

  const platformCategories = useMemo(
    () => categories.filter((c) => c.platform === activePlatform),
    [categories, activePlatform]
  )

  const platformWatchableVideos = useMemo(
    () =>
      videos.filter(
        (v) =>
          v.platform === activePlatform &&
          v.status === 'active' &&
          (v.verification_method !== 'creator_campaign' || v.submitted_by !== user?.id)
      ),
    [videos, activePlatform, user?.id]
  )

  const watchCategoryCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const v of platformWatchableVideos) {
      if (v.category_id) {
        counts[v.category_id] = (counts[v.category_id] || 0) + 1
      }
    }
    return counts
  }, [platformWatchableVideos])

  const categoryNameById = useMemo(() => {
    const map: Record<string, string> = {}
    for (const c of platformCategories) {
      map[c.id] = c.name
    }
    return map
  }, [platformCategories])

  const categoryFilteredWatchVideos = useMemo(() => {
    if (selectedWatchCategoryId === 'all') return platformWatchableVideos
    return platformWatchableVideos.filter((v) => v.category_id === selectedWatchCategoryId)
  }, [platformWatchableVideos, selectedWatchCategoryId])

  const platformWatchSessions = useMemo(
    () => watchSessions.filter((s) => s.platform === activePlatform),
    [watchSessions, activePlatform]
  )

  const platformCampaigns = useMemo(
    () => campaigns.filter((c) => c.platform === activePlatform),
    [campaigns, activePlatform]
  )

  const sessionByVideoId = useMemo(() => {
    const map: Record<string, VideoWatchSession> = {}
    for (const s of platformWatchSessions) {
      map[s.video_id] = s
    }
    return map
  }, [platformWatchSessions])

  const sortedWatchQueue = useMemo(() => {
    const rankOf = (videoId: string): number => {
      const st = sessionByVideoId[videoId]?.status
      if (!st || st === 'started') return 0
      if (st === 'pending_review') return 1
      if (st === 'approved') return 2
      return 3
    }
    return [...categoryFilteredWatchVideos].sort((a, b) => rankOf(a.id) - rankOf(b.id))
  }, [categoryFilteredWatchVideos, sessionByVideoId])

  // Clear timers safely and invalidate any in-flight startWatchForVideo / interval callbacks
  const clearWatchTimers = useCallback(() => {
    watchRunTokenRef.current += 1
    activeTimerSessionIdRef.current = null
    activeTimerVideoIdRef.current = null
    if (watchIntervalRef.current !== null) {
      window.clearInterval(watchIntervalRef.current)
      watchIntervalRef.current = null
    }
    if (countdownIntervalRef.current !== null) {
      window.clearInterval(countdownIntervalRef.current)
      countdownIntervalRef.current = null
    }
    setIsWatchingTimer(false)
    setAutoPlayCountdown(null)
    setPlayEmbedVideoId(null)
    setIsImmersiveExpanded(false)
    nativeOverlayActiveRef.current = false
    setNativeOverlayActive(false)
    setExternalAppActive(false)
    externalAppActiveRef.current = false
    fbPlaybackConfirmedRef.current = false
    ytPlaybackRef.current = {
      apiReady: false,
      playerState: null,
      isPlaying: false,
      isBuffering: false,
      isEnded: false,
      hasError: false,
      isMuted: false,
    }
    externalLinkClickedAtRef.current = null
    externalHiddenAtRef.current = null
    activeWatchedMsRef.current = 0
    if (nativeOverlaySupported) {
      void stopNativeWatchOverlay()
    }
  }, [nativeOverlaySupported])

  useEffect(() => {
    return () => clearWatchTimers()
  }, [clearWatchTimers])

  // Stop active watch timer immediately if user navigates out of Watch & Earn section
  useEffect(() => {
    if (section !== 'watch') {
      clearWatchTimers()
    }
  }, [section, clearWatchTimers])

  const refreshOverlayPermission = useCallback(async () => {
    if (!nativeOverlaySupported) return false
    const granted = await hasNativeOverlayPermission()
    setNativeOverlayPermissionMissing(!granted)
    return granted
  }, [nativeOverlaySupported])

  const syncActiveWatchSessionFromServer = useCallback(async () => {
    if (!supabase || !user) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    try {
      const { data: sessRows, error } = await supabase
        .from('video_watch_sessions')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })
        .limit(150)

      if (error || !Array.isArray(sessRows)) return
      const freshSessions = sessRows as VideoWatchSession[]
      setWatchSessions(freshSessions)

      const curVidId = activeVideoIdRef.current
      if (!curVidId) return
      const latestForVid = freshSessions.find((s) => s.video_id === curVidId)
      if (!latestForVid) return

      setActiveSession((prev) => (prev && prev.video_id === curVidId ? latestForVid : prev))

      if (latestForVid.status !== 'started') {
        if (activeTimerSessionIdRef.current === latestForVid.id) {
          clearWatchTimers()
        }
        if (latestForVid.status === 'pending_review') {
          setEarnedBannerPoints(null)
          setCompletionOutcome('pending_review')
        } else if (latestForVid.status === 'approved') {
          setEarnedBannerPoints(null)
          setCompletionOutcome('already_completed')
        } else {
          setEarnedBannerPoints(null)
          setCompletionOutcome('rejected')
        }
      }
    } catch {
      // ignore transient network errors on background sync; next online/resume retries cleanly
    }
  }, [clearWatchTimers, user])

  // Check Android native overlay permission & sync server session across Settings return / focus / Capacitor resume
  useEffect(() => {
    if (nativeOverlaySupported) {
      void refreshOverlayPermission()
    }
    const onFocusOrResume = () => {
      if (nativeOverlaySupported) {
        void refreshOverlayPermission()
      }
      if (sectionRef.current === 'watch') {
        void syncActiveWatchSessionFromServer()
      }
    }
    const onOnline = () => {
      setIsOffline(false)
      if (sectionRef.current === 'watch') {
        void syncActiveWatchSessionFromServer()
        void loadHubData()
      }
    }
    const onOffline = () => {
      setIsOffline(true)
    }

    const onVisibilityResume = () => {
      if (document.visibilityState === 'visible') {
        onFocusOrResume()
      }
    }

    window.addEventListener('focus', onFocusOrResume)
    window.addEventListener(NATIVE_APP_RESUMED_EVENT, onFocusOrResume)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    document.addEventListener('visibilitychange', onVisibilityResume)

    let capHandle: { remove?: () => Promise<void> } | null = null
    const addCapListener = window.Capacitor?.Plugins?.App?.addListener
    if (typeof addCapListener === 'function') {
      void addCapListener('appStateChange', (state) => {
        if (state?.isActive) {
          onFocusOrResume()
        }
      })
        .then((handle) => {
          capHandle = handle || null
        })
        .catch(() => {
          // ignore if Capacitor App plugin unavailable
        })
    }

    return () => {
      window.removeEventListener('focus', onFocusOrResume)
      window.removeEventListener(NATIVE_APP_RESUMED_EVENT, onFocusOrResume)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
      document.removeEventListener('visibilitychange', onVisibilityResume)
      void capHandle?.remove?.()
    }
  }, [loadHubData, nativeOverlaySupported, refreshOverlayPermission, syncActiveWatchSessionFromServer])

  // Sync default category safely without clearing active campaign form inputs on realtime updates
  useEffect(() => {
    if (platformCategories.length > 0) {
      setCampCategoryId((prev) =>
        platformCategories.some((c) => c.id === prev) ? prev : platformCategories[0].id
      )
    } else {
      setCampCategoryId('')
    }
  }, [platformCategories])

  // Reset campaign link/meta and watch category filter when the user explicitly switches platform
  useEffect(() => {
    setVerifiedMeta(null)
    setCampUrl('')
    setCampTitle('')
    setCampDetails('')
    setSelectedWatchCategoryId('all')
  }, [activePlatform])

  useEffect(() => {
    if (
      selectedWatchCategoryId !== 'all' &&
      platformCategories.length > 0 &&
      !platformCategories.some((c) => c.id === selectedWatchCategoryId)
    ) {
      setSelectedWatchCategoryId('all')
    }
  }, [platformCategories, selectedWatchCategoryId])

  // Default active video in Watch feed (respecting active category filter)
  useEffect(() => {
    if (categoryFilteredWatchVideos.length === 0) {
      setActiveVideoId(null)
      return
    }
    if (!activeVideoId || !categoryFilteredWatchVideos.some((v) => v.id === activeVideoId)) {
      const nextUnwatched = categoryFilteredWatchVideos.find(
        (v) => !sessionByVideoId[v.id] || sessionByVideoId[v.id].status === 'started'
      )
      setActiveVideoId((nextUnwatched || categoryFilteredWatchVideos[0]).id)
    }
  }, [categoryFilteredWatchVideos, activeVideoId, sessionByVideoId])

  const currentVideo = useMemo(
    () => categoryFilteredWatchVideos.find((v) => v.id === activeVideoId) || categoryFilteredWatchVideos[0] || null,
    [categoryFilteredWatchVideos, activeVideoId]
  )

  useEffect(() => {
    if (!currentVideo || currentVideo.platform !== 'Facebook') return
    if (resolvedVideoOverrides[currentVideo.id]) return
    let cancelled = false
    void resolveFacebookVideoForDisplay(
      currentVideo.video_url,
      currentVideo.title,
      currentVideo.thumbnail_url
    ).then((meta) => {
      if (cancelled || !meta) return
      setResolvedVideoOverrides((prev) => ({
        ...prev,
        [currentVideo.id]: {
          video_url: meta.canonicalUrl || currentVideo.video_url,
          video_external_id: meta.externalId || currentVideo.video_external_id,
          title: meta.title || currentVideo.title,
          channel_or_page_name: meta.authorName || currentVideo.channel_or_page_name,
          thumbnail_url: meta.thumbnailUrl || currentVideo.thumbnail_url,
        },
      }))
    })
    return () => {
      cancelled = true
    }
  }, [currentVideo, resolvedVideoOverrides])

  const displayVideo = useMemo(() => {
    if (!currentVideo) return null
    const override = resolvedVideoOverrides[currentVideo.id]
    return override ? { ...currentVideo, ...override } : currentVideo
  }, [currentVideo, resolvedVideoOverrides])

  const currentVideoSession = currentVideo ? sessionByVideoId[currentVideo.id] : undefined

  const getNextVideo = useCallback(
    (fromId: string | undefined): PlatformVideo | null => {
      const pool = categoryFilteredWatchVideos.length > 0 ? categoryFilteredWatchVideos : platformWatchableVideos
      if (pool.length <= 1) return null
      const idx = Math.max(0, pool.findIndex((v) => v.id === fromId))
      for (let step = 1; step < pool.length; step++) {
        const candidate = pool[(idx + step) % pool.length]
        if (candidate.id === fromId) continue
        const sess = sessionByVideoId[candidate.id]
        if (!sess || sess.status === 'started') return candidate
      }
      return null
    },
    [categoryFilteredWatchVideos, platformWatchableVideos, sessionByVideoId]
  )

  const startWatchForVideo = useCallback(
    async (target: PlatformVideo | null, opts?: { launchedExternalApp?: boolean; playbackConfirmed?: boolean }) => {
      if (!supabase || !target || busy) return
      clearWatchTimers()
      const runToken = watchRunTokenRef.current
      setEarnedBannerPoints(null)
      setCompletionOutcome(null)
      setDailyLimitNotice(null)
      completionTriggeredRef.current = null
      const launchingExternal = Boolean(opts?.launchedExternalApp)
      if (target.platform === 'Facebook' && opts?.playbackConfirmed) {
        fbPlaybackConfirmedRef.current = true
      }
      if (launchingExternal) {
        externalLinkClickedAtRef.current = Date.now()
        externalAppActiveRef.current = true
        setExternalAppActive(true)
      } else {
        externalLinkClickedAtRef.current = null
        externalHiddenAtRef.current = null
        externalAppActiveRef.current = false
        setExternalAppActive(false)
      }
      // Prepare selected video; avoid mounting hidden iframe if native official app + overlay mode launches
      activeVideoIdRef.current = target.id
      setActiveVideoId(target.id)
      const preferNativeExternal = nativeOverlaySupported && !nativeOverlayPermissionMissing
      setPlayEmbedVideoId(preferNativeExternal ? null : target.id)
      setPlayEmbedNonce((n) => n + 1)
      setBusy(true)
      try {
        const { data, error } = await supabase.rpc('start_video_watch_session', {
          p_video_id: target.id,
        })
        if (error) {
          if (/daily_watch_limit_reached/i.test(String(error.message || ''))) {
            const msg = translateMultiPlatformError(error)
            setDailyLimitNotice(msg)
            showBanner(msg, true)
            return
          }
          throw error
        }
        // Abort if user switched video, exited Watch section, or cancelled while RPC was in flight
        if (
          runToken !== watchRunTokenRef.current ||
          sectionRef.current !== 'watch' ||
          activeVideoIdRef.current !== target.id
        ) {
          return
        }
        const sess = data as VideoWatchSession
        setActiveSession(sess)

        const requiredSec = Math.max(target.min_watch_seconds, sess.required_seconds || target.min_watch_seconds)
        let startedNative = false

        if (nativeOverlaySupported) {
          const safeLaunchUrl = getSafeMediaWebUrl(target.video_url, target.platform) || target.video_url
          const granted = await hasNativeOverlayPermission()
          if (
            runToken !== watchRunTokenRef.current ||
            sectionRef.current !== 'watch' ||
            activeVideoIdRef.current !== target.id
          ) {
            return
          }
          setNativeOverlayPermissionMissing(!granted)
          if (granted) {
            const overlayRes = await startNativeWatchOverlay({
              sessionId: sess.id,
              videoUrl: safeLaunchUrl,
              platform: target.platform,
              appName: settings.project_name || 'হাত খরচ',
              totalSeconds: requiredSec,
              rewardPoints: target.points_reward,
              title: target.title,
            })
            if (
              runToken !== watchRunTokenRef.current ||
              sectionRef.current !== 'watch' ||
              activeVideoIdRef.current !== target.id
            ) {
              void stopNativeWatchOverlay()
              return
            }
            startedNative = Boolean(overlayRes.started)
            if (startedNative) {
              setPlayEmbedVideoId(null)
              externalAppActiveRef.current = true
              setExternalAppActive(true)
            } else if (overlayRes.reason === 'overlay_permission_required') {
              setNativeOverlayPermissionMissing(true)
              setPlayEmbedVideoId(target.id)
            } else if (overlayRes.reason === 'target_app_launch_failed') {
              setPlayEmbedVideoId(target.id)
              showBanner(`${target.platform} অ্যাপ/লিংক চালু করা যায়নি।`, true)
            }
          } else {
            setPlayEmbedVideoId(target.id)
            if (launchingExternal) {
              const launched = openNativeMediaPlatformApp(safeLaunchUrl, target.platform)
              if (!launched) {
                showBanner(
                  `${target.platform} অ্যাপ বা নিরাপদ ব্রাউজার লিংক খোলা যায়নি। নিচের বাটন থেকে পুনরায় চেষ্টা করুন।`,
                  true
                )
              }
            }
          }
        }

        if (
          runToken !== watchRunTokenRef.current ||
          sectionRef.current !== 'watch' ||
          activeVideoIdRef.current !== target.id
        ) {
          if (startedNative) void stopNativeWatchOverlay()
          return
        }

        const initialSecs = Math.max(
          0,
          Math.min(Number(sess.watched_seconds) || 0, Math.max(0, target.min_watch_seconds - 1))
        )

        activeTimerSessionIdRef.current = sess.id
        activeTimerVideoIdRef.current = target.id
        nativeOverlayActiveRef.current = startedNative
        setNativeOverlayActive(startedNative)
        if (!launchingExternal && !startedNative) {
          externalAppActiveRef.current = false
          setExternalAppActive(false)
          externalLinkClickedAtRef.current = null
          externalHiddenAtRef.current = null
        }

        if (!startedNative) {
          setIsImmersiveExpanded(true)
        }

        if (watchIntervalRef.current !== null) {
          window.clearInterval(watchIntervalRef.current)
          watchIntervalRef.current = null
        }

        activeWatchedMsRef.current = initialSecs * 1000
        let lastTickAt = Date.now()
        setWatchedSeconds(initialSecs)
        setIsWatchingTimer(true)

        watchIntervalRef.current = window.setInterval(() => {
          if (
            runToken !== watchRunTokenRef.current ||
            activeTimerSessionIdRef.current !== sess.id ||
            activeTimerVideoIdRef.current !== target.id ||
            sectionRef.current !== 'watch' ||
            activeVideoIdRef.current !== target.id
          ) {
            return
          }

          const now = Date.now()
          const delta = Math.min(650, Math.max(0, now - lastTickAt))
          lastTickAt = now

          if (nativeOverlayActiveRef.current) {
            const rawBridge = window.HatKhorochWatchOverlay?.getWatchStatus?.()
            if (rawBridge) {
              try {
                const st = JSON.parse(rawBridge) as {
                  active?: boolean
                  sessionId?: string
                  elapsedSeconds?: number
                  completed?: boolean
                }
                if (st.sessionId && st.sessionId !== sess.id) {
                  return
                }
                if (!st.active && !st.completed) {
                  nativeOverlayActiveRef.current = false
                  setNativeOverlayActive(false)
                  return
                }
                if (typeof st.elapsedSeconds === 'number' && st.elapsedSeconds >= 0) {
                  activeWatchedMsRef.current = st.elapsedSeconds * 1000
                  setWatchedSeconds(st.elapsedSeconds)
                }
              } catch {
                // ignore malformed bridge JSON — never add JS delta while native overlay owns timer
              }
            }
            return
          }

          const tabVisible = typeof document === 'undefined' || document.visibilityState === 'visible'
          if (!tabVisible) return

          // Strictly verify in-app playback state; clicking an external link never counts as watched playback
          const isPlaybackConfirmed =
            target.platform === 'YouTube'
              ? Boolean(ytPlaybackRef.current.isPlaying && !ytPlaybackRef.current.hasError)
              : Boolean(fbPlaybackConfirmedRef.current)

          if (isPlaybackConfirmed) {
            activeWatchedMsRef.current += delta
            setWatchedSeconds(Math.floor(activeWatchedMsRef.current / 1000))
          }
        }, 500)
      } catch (err: any) {
        if (runToken !== watchRunTokenRef.current) return
        activeTimerSessionIdRef.current = null
        activeTimerVideoIdRef.current = null
        setPlayEmbedVideoId(null)
        setIsWatchingTimer(false)
        setIsImmersiveExpanded(false)
        nativeOverlayActiveRef.current = false
        setNativeOverlayActive(false)
        externalAppActiveRef.current = false
        setExternalAppActive(false)
        fbPlaybackConfirmedRef.current = false
        externalLinkClickedAtRef.current = null
        externalHiddenAtRef.current = null
        showBanner(translateMultiPlatformError(err), true)
      } finally {
        setBusy(false)
      }
    },
    [busy, clearWatchTimers, nativeOverlaySupported, settings.project_name, showBanner]
  )

  const handleSelectVideo = useCallback(
    (video: PlatformVideo, autoStart = false) => {
      clearWatchTimers()
      setEarnedBannerPoints(null)
      setCompletionOutcome(null)
      completionTriggeredRef.current = null
      activeVideoIdRef.current = video.id
      setActiveVideoId(video.id)
      const existing = sessionByVideoId[video.id] || null
      setActiveSession(existing)
      setWatchedSeconds(existing?.watched_seconds || 0)
      if (autoStart) {
        void startWatchForVideo(video)
      }
    },
    [clearWatchTimers, sessionByVideoId, startWatchForVideo]
  )

  const completeWatchSession = useCallback(
    async (sess: VideoWatchSession, secs: number, opts?: { allowNativeOverlay?: boolean }) => {
      if (!supabase || !sess?.id) return
      if (completingLockRef.current !== null || completingWatch) return

      if (sess.status !== 'started') {
        clearWatchTimers()
        setEarnedBannerPoints(null)
        if (sess.status === 'pending_review') {
          setCompletionOutcome('pending_review')
        } else if (sess.status === 'approved') {
          setCompletionOutcome('already_completed')
        } else {
          setCompletionOutcome('rejected')
        }
        return
      }

      if (
        activeTimerSessionIdRef.current !== sess.id ||
        activeTimerVideoIdRef.current !== sess.video_id ||
        activeVideoIdRef.current !== sess.video_id
      ) {
        return
      }

      if (nativeOverlayActiveRef.current && !opts?.allowNativeOverlay) {
        // Never trigger completion mid-interval while native overlay is active
        return
      }

      if (!opts?.allowNativeOverlay && currentVideo?.platform === 'YouTube' && ytPlaybackRef.current.hasError) {
        completionTriggeredRef.current = null
        showBanner('ভিডিও প্লেয়ারে ত্রুটি থাকায় Watch Completion পাঠানো যায়নি।', true)
        return
      }

      const requiredSecs = Math.max(
        currentVideo?.id === sess.video_id ? currentVideo.min_watch_seconds : 0,
        sess.required_seconds || 0,
        1
      )
      const verifiedSecs = Math.floor(activeWatchedMsRef.current / 1000)
      const safeWatchedSecs = Math.min(Math.max(0, Math.floor(secs)), verifiedSecs)
      if (safeWatchedSecs < requiredSecs) {
        completionTriggeredRef.current = null
        showBanner('ন্যূনতম নির্ধারিত সময় এখনো সম্পন্ন হয়নি।', true)
        return
      }

      completingLockRef.current = sess.id
      setCompletingWatch(true)
      try {
        const { data, error } = await supabase.rpc('complete_video_watch_session', {
          p_session_id: sess.id,
          p_watched_seconds: safeWatchedSecs,
        })
        if (error) {
          throw error
        }

        const result = (data || {}) as {
          status?: VideoWatchSession['status']
          points_awarded?: number
          already_completed?: boolean
          watched_seconds?: number
        }
        const resStatus = result.status || 'approved'
        const alreadyCompleted = Boolean(result.already_completed)
        const awarded =
          typeof result.points_awarded === 'number'
            ? result.points_awarded
            : resStatus === 'approved'
            ? Number(sess.points_awarded || 0)
            : 0
        const backendWatched =
          typeof result.watched_seconds === 'number' ? result.watched_seconds : safeWatchedSecs

        // Stop playback & clear watch timers immediately after backend accepts completion
        clearWatchTimers()

        if (resStatus === 'pending_review') {
          setEarnedBannerPoints(null)
          setCompletionOutcome('pending_review')
          setWatchSessions((prev) =>
            prev.map((item) =>
              item.id === sess.id ? { ...item, status: 'pending_review', watched_seconds: backendWatched } : item
            )
          )
          setActiveSession((prev) =>
            prev && prev.id === sess.id
              ? { ...prev, status: 'pending_review', watched_seconds: backendWatched }
              : prev
          )
          showBanner(`ওয়াচ সেশন জমা হয়েছে — অ্যাডমিন রিভিউ অনুমোদনের পর +${awarded} পয়েন্ট যোগ হবে।`)
          void loadHubData()
          return
        }

        if (resStatus !== 'approved') {
          setEarnedBannerPoints(null)
          setCompletionOutcome('rejected')
          setWatchSessions((prev) =>
            prev.map((item) =>
              item.id === sess.id ? { ...item, status: resStatus, watched_seconds: backendWatched } : item
            )
          )
          setActiveSession((prev) =>
            prev && prev.id === sess.id
              ? { ...prev, status: resStatus, watched_seconds: backendWatched }
              : prev
          )
          showBanner('এই ওয়াচ সেশনটি পয়েন্ট ক্রেডিটের জন্য অনুমোদিত হয়নি।', true)
          void loadHubData()
          return
        }

        if (alreadyCompleted) {
          setEarnedBannerPoints(null)
          setCompletionOutcome('already_completed')
          setWatchSessions((prev) =>
            prev.map((item) =>
              item.id === sess.id ? { ...item, status: 'approved', watched_seconds: backendWatched } : item
            )
          )
          setActiveSession((prev) =>
            prev && prev.id === sess.id
              ? { ...prev, status: 'approved', watched_seconds: backendWatched }
              : prev
          )
          showBanner('এই ভিডিওটি পূর্বেই সম্পন্ন ও পয়েন্ট ক্রেডিট হয়েছে।')
          void loadHubData()
        } else {
          setCompletionOutcome('approved')
          setEarnedBannerPoints(awarded)
          if (awarded > 0) {
            setSummary((prev) => ({
              ...prev,
              available_points: prev.available_points + awarded,
              lifetime_earned_points: prev.lifetime_earned_points + awarded,
              completed_watches: prev.completed_watches + 1,
              completed_tasks: prev.completed_tasks + 1,
            }))
          }
          setWatchSessions((prev) =>
            prev.map((item) =>
              item.id === sess.id ? { ...item, status: 'approved', watched_seconds: backendWatched } : item
            )
          )
          setActiveSession((prev) =>
            prev && prev.id === sess.id
              ? { ...prev, status: 'approved', watched_seconds: backendWatched }
              : prev
          )
          void loadHubData()
        }

        const nextVid = getNextVideo(sess.video_id || currentVideo?.id)
        if (autoPlayEnabled && nextVid && nextVid.id !== (sess.video_id || currentVideo?.id)) {
          const waitSecs = getEffectiveCountdownSeconds(activeSettings?.countdown_seconds)
          autoPlayWaitTotalRef.current = waitSecs
          setAutoPlayCountdown(waitSecs)
          countdownIntervalRef.current = window.setInterval(() => {
            setAutoPlayCountdown((prev) => {
              if (prev === null) return null
              if (prev <= 1) {
                if (countdownIntervalRef.current !== null) {
                  window.clearInterval(countdownIntervalRef.current)
                  countdownIntervalRef.current = null
                }
                handleSelectVideo(nextVid, true)
                return null
              }
              return prev - 1
            })
          }, 1000)
        }
      } catch (err: any) {
        const rawErr = String(err?.message || err || '')
        const translated = translateMultiPlatformError(err)
        if (/daily_watch_limit_reached/i.test(rawErr)) {
          clearWatchTimers()
          setEarnedBannerPoints(null)
          setDailyLimitNotice(translated)
          showBanner(translated, true)
        } else if (/video_already_watched/i.test(rawErr)) {
          clearWatchTimers()
          setEarnedBannerPoints(null)
          setCompletionOutcome('already_completed')
          void loadHubData()
          showBanner(translated, true)
        } else if (/session_blocked_by_admin/i.test(rawErr)) {
          clearWatchTimers()
          setEarnedBannerPoints(null)
          setCompletionOutcome('rejected')
          void loadHubData()
          showBanner(translated, true)
        } else {
          // Transient error or insufficient_watch_time: allow retry without falsely marking completed
          completionTriggeredRef.current = null
          showBanner(translated, true)
        }
      } finally {
        if (completingLockRef.current === sess.id) {
          completingLockRef.current = null
        }
        setCompletingWatch(false)
      }
    },
    [
      activeSettings?.countdown_seconds,
      autoPlayEnabled,
      clearWatchTimers,
      completingWatch,
      currentVideo?.id,
      currentVideo?.min_watch_seconds,
      currentVideo?.platform,
      getNextVideo,
      handleSelectVideo,
      loadHubData,
      showBanner,
    ]
  )

  // Auto-complete watch session when countdown reaches 0s for verified in-app sessions only
  useEffect(() => {
    if (!isWatchingTimer || !currentVideo || nativeOverlayActive) return
    const sess = activeSession || currentVideoSession
    if (!sess || sess.status !== 'started') return
    if (activeTimerSessionIdRef.current !== sess.id || sess.video_id !== currentVideo.id) return
    const requiredSecs = Math.max(currentVideo.min_watch_seconds, sess.required_seconds || currentVideo.min_watch_seconds)
    const verifiedSecs = Math.floor(activeWatchedMsRef.current / 1000)
    if (
      watchedSeconds >= requiredSecs &&
      verifiedSecs >= requiredSecs &&
      completionTriggeredRef.current !== sess.id &&
      completingLockRef.current !== sess.id
    ) {
      completionTriggeredRef.current = sess.id
      void completeWatchSession(sess, verifiedSecs)
    }
  }, [
    activeSession,
    completeWatchSession,
    currentVideo,
    currentVideoSession,
    isWatchingTimer,
    nativeOverlayActive,
    watchedSeconds,
  ])

  // Pause in-app verification when Hat Khoroch goes to background; never credit unverified background elapsed time
  useEffect(() => {
    const onVisibility = () => {
      if (nativeOverlayActiveRef.current) return
      if (document.visibilityState === 'hidden') {
        fbPlaybackConfirmedRef.current = false
        ytPlaybackRef.current = {
          ...ytPlaybackRef.current,
          isPlaying: false,
          isBuffering: false,
        }
        externalHiddenAtRef.current = null
        externalLinkClickedAtRef.current = null
        externalAppActiveRef.current = false
        setExternalAppActive(false)
      } else if (document.visibilityState === 'visible') {
        externalHiddenAtRef.current = null
        externalLinkClickedAtRef.current = null
        externalAppActiveRef.current = false
        setExternalAppActive(false)
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Listen for Native Android Overlay completion & resume events (server RPC validates wall-clock & daily limits)
  useEffect(() => {
    if (!nativeOverlaySupported) return
    const handleNativeComplete = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{ sessionId?: string; watchedSeconds?: number; playbackVerified?: boolean }>
      ).detail
      const sess = activeSession || currentVideoSession
      if (!sess || sess.status !== 'started') return
      if (detail?.sessionId && detail.sessionId !== sess.id) return
      if (activeTimerSessionIdRef.current && activeTimerSessionIdRef.current !== sess.id) return

      const req = Math.max(
        currentVideo?.min_watch_seconds || 30,
        sess.required_seconds || 30
      )
      const reportedSecs = Number(detail?.watchedSeconds || req)
      if (reportedSecs < req) return

      activeWatchedMsRef.current = req * 1000
      setWatchedSeconds(req)
      if (completionTriggeredRef.current !== sess.id && completingLockRef.current !== sess.id) {
        completionTriggeredRef.current = sess.id
        void completeWatchSession(sess, req, { allowNativeOverlay: true })
      }
    }

    const handleNativeExpand = () => {
      nativeOverlayActiveRef.current = false
      setNativeOverlayActive(false)
    }

    const handleNativeCancelled = (ev: Event) => {
      const detail = (ev as CustomEvent<{ sessionId?: string; reason?: string }>).detail
      const sess = activeSession || currentVideoSession
      if (detail?.sessionId && sess?.id && detail.sessionId !== sess.id) return
      clearWatchTimers()
      void syncActiveWatchSessionFromServer()
      if (detail?.reason === 'overlay_closed_by_user') {
        showBanner('ফ্লোটিং ওভারলে বন্ধ করা হয়েছে। সার্ভার-সাইড ওয়াচ সেশন নিরাপদ আছে — পুনরায় ভিডিও চালু করে সময় সম্পন্ন করুন।')
      } else if (detail?.reason === 'overlay_permission_required') {
        setNativeOverlayPermissionMissing(true)
        showBanner('Android Display over other apps সক্রিয় না থাকায় বাইরের অ্যাপের ওপর ফ্লোটিং ওভারলে দেখানো যায়নি। ইন-অ্যাপ প্লেয়ারে দেখুন।', true)
      } else {
        showBanner('ভিডিও দেখার নির্ধারিত সময় শেষ হওয়ার আগেই অ্যাপে ফিরে আসায় টাইমার থামানো হয়েছে।', true)
      }
    }

    const syncOnResume = async () => {
      if (!nativeOverlayActiveRef.current) return
      const st = await getNativeWatchStatus()
      const sess = activeSession || currentVideoSession
      if (!sess || sess.status !== 'started') return
      if (st.sessionId && st.sessionId !== sess.id) return
      if (activeTimerSessionIdRef.current && activeTimerSessionIdRef.current !== sess.id) return
      if (st.completed) {
        if (completionTriggeredRef.current !== sess.id && completingLockRef.current !== sess.id) {
          const req = Math.max(currentVideo?.min_watch_seconds || 30, sess.required_seconds || 30)
          activeWatchedMsRef.current = req * 1000
          setWatchedSeconds(req)
          completionTriggeredRef.current = sess.id
          void completeWatchSession(sess, req, { allowNativeOverlay: true })
        }
      } else if (!st.active && !st.completed) {
        clearWatchTimers()
      } else if (typeof st.elapsedSeconds === 'number' && st.elapsedSeconds > 0) {
        activeWatchedMsRef.current = st.elapsedSeconds * 1000
        setWatchedSeconds(st.elapsedSeconds)
      }
    }

    window.addEventListener(NATIVE_WATCH_COMPLETE_EVENT, handleNativeComplete)
    window.addEventListener(NATIVE_WATCH_EXPAND_EVENT, handleNativeExpand)
    window.addEventListener(NATIVE_WATCH_CANCELLED_EVENT, handleNativeCancelled)
    window.addEventListener(NATIVE_APP_RESUMED_EVENT, syncOnResume)
    window.addEventListener('focus', syncOnResume)
    return () => {
      window.removeEventListener(NATIVE_WATCH_COMPLETE_EVENT, handleNativeComplete)
      window.removeEventListener(NATIVE_WATCH_EXPAND_EVENT, handleNativeExpand)
      window.removeEventListener(NATIVE_WATCH_CANCELLED_EVENT, handleNativeCancelled)
      window.removeEventListener(NATIVE_APP_RESUMED_EVENT, syncOnResume)
      window.removeEventListener('focus', syncOnResume)
    }
  }, [
    activeSession,
    clearWatchTimers,
    completeWatchSession,
    currentVideo?.min_watch_seconds,
    currentVideoSession,
    nativeOverlayActive,
    nativeOverlaySupported,
    showBanner,
    syncActiveWatchSessionFromServer,
  ])

  const handleSkipVideo = () => {
    const next = getNextVideo(currentVideo?.id)
    if (!next) {
      showBanner(`এই মুহূর্তে ${activePlatform}-এ আর কোনো নতুন ভিডিও নেই।`, false)
      return
    }
    handleSelectVideo(next, autoPlayEnabled)
  }

  const handleReportVideo = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabase || !reportTargetVideo) return
    if (reportReason.trim().length < 4) {
      showBanner('অভিযোগের কারণ কমপক্ষে ৪ অক্ষরে লিখুন।', true)
      return
    }
    setBusy(true)
    try {
      const { error } = await supabase.rpc('report_platform_video', {
        p_video_id: reportTargetVideo.id,
        p_reason: reportReason.trim(),
      })
      if (error) throw error
      setReportTargetVideo(null)
      setReportReason('')
      showBanner('ভিডিও রিপোর্ট অ্যাডমিন প্যানেলে পাঠানো হয়েছে।')
      await loadHubData()
    } catch (err: any) {
      showBanner(translateMultiPlatformError(err), true)
    } finally {
      setBusy(false)
    }
  }

  // Campaign Studio Handlers
  const totalEscrowCost = targetViews * watchDurationSec
  const balanceAfterLaunch = summary.available_points - totalEscrowCost
  const minCampaignBudget = Math.max(10, Number(activeSettings?.min_campaign_points || 10))
  const maxCampaignBudget = Math.max(minCampaignBudget, Number(activeSettings?.max_campaign_points || 1000000))
  const isCampaignCreationAllowed = activeSettings
    ? activeSettings.is_enabled !== false && activeSettings.allow_campaign_creation !== false
    : true

  const handlePasteLink = async () => {
    try {
      const clip = await readClipboardReliably()
      if (clip) {
        const cleanClip = clip.trim()
        setCampUrl(cleanClip)
        setVerifiedMeta(null)
        setVerifyingLink(true)
        try {
          const res = await verifyMediaLinkByPlatform(activePlatform, cleanClip)
          setVerifiedMeta(res)
          if (res.ok) {
            if (res.canonicalUrl) setCampUrl(res.canonicalUrl)
            setCampTitle((res.title || `${activePlatform} Video`).slice(0, 120))
            showBanner(res.message)
          } else {
            showBanner('লিংক পেস্ট হয়েছে। সঠিক লিংক দিয়ে "Verify" চাপুন।', true)
          }
        } finally {
          setVerifyingLink(false)
        }
      } else {
        showBanner('ক্লিপবোর্ডে কোনো লিংক পাওয়া যায়নি। অনুগ্রহ করে লিংকটি সরাসরি পেস্ট করুন।', true)
      }
    } catch {
      showBanner('ক্লিপবোর্ড অনুমতি নেই। অনুগ্রহ করে লিংকটি সরাসরি পেস্ট করুন।', true)
    }
  }

  const handleVerifyLink = async () => {
    if (!campUrl.trim()) {
      showBanner(`${activePlatform} ভিডিও লিংক দিন।`, true)
      return
    }
    setVerifyingLink(true)
    try {
      const res = await verifyMediaLinkByPlatform(activePlatform, campUrl)
      setVerifiedMeta(res)
      if (res.ok) {
        if (res.canonicalUrl) setCampUrl(res.canonicalUrl)
        setCampTitle((res.title || `${activePlatform} Video`).slice(0, 120))
        showBanner(res.message)
      } else {
        showBanner(res.message, true)
      }
    } finally {
      setVerifyingLink(false)
    }
  }

  const handleLaunchCampaign = async () => {
    if (!supabase || launchingCampaignLockRef.current || busy) return
    if (!isActivated) {
      const activationMsg =
        'আপনার অ্যাকাউন্টটি এখনো Active নয়। ভিডিওটি পাবলিশ করতে অনুগ্রহ করে আপনার অ্যাকাউন্ট Active করুন।'
      setPublishActivationNotice(activationMsg)
      showBanner(activationMsg, true)
      setShowActivationModal(true)
      return
    }
    setPublishActivationNotice(null)
    if (!isCampaignCreationAllowed) {
      showBanner('এই মুহূর্তে এই প্ল্যাটফর্মে নতুন ক্যাম্পেইন তৈরি সাময়িকভাবে বন্ধ রয়েছে।', true)
      return
    }
    if (!verifiedMeta || !verifiedMeta.ok || verifiedMeta.platform !== activePlatform) {
      showBanner('প্রথমে "Verify" বাটনে ক্লিক করে সঠিক প্ল্যাটফর্মের ভিডিও লিংক যাচাই করুন।', true)
      return
    }

    const safeTargetUrl = sanitizePlatformLaunchUrl(verifiedMeta.canonicalUrl || campUrl.trim(), activePlatform)
    if (!safeTargetUrl) {
      showBanner(`অনুগ্রহ করে শুধুমাত্র বৈধ ${activePlatform} ভিডিও লিংক ব্যবহার করুন।`, true)
      return
    }

    const finalName = (campTitle.trim() || verifiedMeta.title || `${activePlatform} Campaign`).slice(0, 120)
    if (finalName.length < 2) {
      showBanner('ক্যাম্পেইনের নাম কমপক্ষে ২ অক্ষরের হতে হবে।', true)
      return
    }
    const finalDetails = (
      campDetails.trim() || `${targetViews} Views · ${watchDurationSec}s Watch Time`
    ).slice(0, 600)

    const policyCheck = checkMediaPolicyText(`${finalName} ${finalDetails} ${verifiedMeta.authorName}`)
    if (!policyCheck.ok) {
      showBanner(policyCheck.reason || 'নীতিমালা লঙ্ঘন।', true)
      return
    }

    if (totalEscrowCost < minCampaignBudget || totalEscrowCost > maxCampaignBudget) {
      showBanner(
        `ক্যাম্পেইন বাজেট ${minCampaignBudget.toLocaleString('en-US')} থেকে ${maxCampaignBudget.toLocaleString('en-US')} পয়েন্টের মধ্যে হতে হবে।`,
        true
      )
      return
    }

    if (totalEscrowCost > summary.available_points) {
      showBanner('ক্যাম্পেইনের জন্য পর্যাপ্ত পয়েন্ট নেই। VIP Point Store থেকে পয়েন্ট সংগ্রহ করুন।', true)
      setSection('store')
      return
    }

    launchingCampaignLockRef.current = true
    setBusy(true)
    try {
      const { error } = await supabase.rpc('launch_creator_campaign', {
        p_platform: activePlatform,
        p_category_id: campCategoryId || null,
        p_campaign_name: finalName,
        p_description: finalDetails,
        p_video_url: safeTargetUrl,
        p_video_external_id: verifiedMeta.externalId || '',
        p_verified_title: verifiedMeta.title || finalName,
        p_verified_thumbnail_url: verifiedMeta.thumbnailUrl || '',
        p_verified_channel_or_page: verifiedMeta.authorName || `${activePlatform} Creator`,
        p_duration_days: 30,
        p_placement: `${watchDurationSec}s • ${targetViews} Views`,
        p_target_audience: 'Verified Pocket Money Members',
        p_budget_points: totalEscrowCost,
        p_is_verified_link: true,
        p_target_views: targetViews,
        p_watch_duration_seconds: watchDurationSec,
      })
      if (error) {
        if (/activation_required/i.test(String(error.message || ''))) {
          const activationMsg =
            'আপনার অ্যাকাউন্টটি এখনো Active নয়। ভিডিওটি পাবলিশ করতে অনুগ্রহ করে আপনার অ্যাকাউন্ট Active করুন।'
          setPublishActivationNotice(activationMsg)
          showBanner(activationMsg, true)
          setShowActivationModal(true)
          return
        }
        throw error
      }

      setCampUrl('')
      setCampTitle('')
      setCampDetails('')
      setVerifiedMeta(null)
      showBanner(`অভিনন্দন! আপনার ${activePlatform} ক্যাম্পেইন সফলভাবে চালু হয়েছে (${totalEscrowCost.toLocaleString('en-US')} pts)!`)
      await loadHubData()
      setSection('campaigns')
    } catch (err: any) {
      showBanner(translateMultiPlatformError(err), true)
    } finally {
      launchingCampaignLockRef.current = false
      setBusy(false)
    }
  }

  // Campaign cancellation & refunds are strictly Admin-controlled from the Admin App.

  const createPurchaseAttemptKey = (pkgId: string, source: 'active' | 'bonus'): string => {
    const uidPart = user?.id?.slice(0, 8) || 'u'
    const rand =
      typeof crypto !== 'undefined' && crypto.randomUUID
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    return `${uidPart}-${pkgId.slice(0, 8)}-${source}-${rand}`
  }

  const getOrCreatePurchaseTxKey = (pkgId: string, source: 'active' | 'bonus'): string => {
    const cur = purchaseAttemptRef.current
    if (cur && cur.pkgId === pkgId && cur.source === source) {
      return cur.txKey
    }
    const nextKey = createPurchaseAttemptKey(pkgId, source)
    purchaseAttemptRef.current = { pkgId, source, txKey: nextKey }
    return nextKey
  }

  // Dual-Balance VIP Point Store Checkout
  const openCheckoutModal = (pkg: PointPackage) => {
    const initialSource: 'active' | 'bonus' =
      summary.active_balance_paisa >= pkg.price_paisa
        ? 'active'
        : summary.bonus_balance_paisa >= pkg.price_paisa
        ? 'bonus'
        : 'active'
    purchaseAttemptRef.current = {
      pkgId: pkg.id,
      source: initialSource,
      txKey: createPurchaseAttemptKey(pkg.id, initialSource),
    }
    setBalanceSource(initialSource)
    setCheckoutPkg(pkg)
  }

  const closeCheckoutModal = () => {
    if (purchasingLockRef.current || purchasingPkg) return
    purchaseAttemptRef.current = null
    setCheckoutPkg(null)
  }

  const handleConfirmPurchase = async () => {
    if (!supabase || !checkoutPkg || purchasingLockRef.current || purchasingPkg) return
    const selectedPoolPaisa =
      balanceSource === 'active' ? summary.active_balance_paisa : summary.bonus_balance_paisa

    if (selectedPoolPaisa < checkoutPkg.price_paisa) {
      showBanner(
        balanceSource === 'active'
          ? 'Active Balance-এ পর্যাপ্ত টাকা নেই। Bonus Balance সিলেক্ট করুন অথবা অ্যাড মানি করুন।'
          : 'Bonus Balance-এ পর্যাপ্ত টাকা নেই। Active Balance সিলেক্ট করুন অথবা অ্যাড মানি করুন।',
        true
      )
      return
    }

    const txKey = getOrCreatePurchaseTxKey(checkoutPkg.id, balanceSource)
    const prevAvailablePoints = summary.available_points
    purchasingLockRef.current = true
    setPurchasingPkg(true)
    try {
      const { data, error } = await supabase.rpc('purchase_point_package', {
        p_package_id: checkoutPkg.id,
        p_balance_source: balanceSource,
        p_client_tx_key: txKey,
      })
      if (error) throw error

      const nextSummary = (data as MultiPlatformUserSummary | null) || null
      if (nextSummary) {
        setSummary(nextSummary)
      }
      const gained =
        nextSummary && nextSummary.available_points > prevAvailablePoints
          ? nextSummary.available_points - prevAvailablePoints
          : checkoutPkg.points + checkoutPkg.bonus_points
      purchaseAttemptRef.current = null
      setCheckoutPkg(null)
      showBanner(`অভিনন্দন! ${gained.toLocaleString('en-US')} পয়েন্ট আপনার ওয়ালেটে যোগ হয়েছে।`)
      await loadHubData()
    } catch (err: any) {
      const rawErr = String(err?.message || err || '')
      // Terminal validation errors shouldn't lock future attempts after user tops up / changes balance
      if (
        /insufficient_|package_not_found|invalid_package|invalid_balance_source|account_banned/i.test(rawErr)
      ) {
        purchaseAttemptRef.current = null
      }
      showBanner(translateMultiPlatformError(err), true)
    } finally {
      purchasingLockRef.current = false
      setPurchasingPkg(false)
    }
  }

  // Helpers & Derived Counts
  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    'Creator'

  const getCampaignBudgetObj = (c: CreatorCampaign): CampaignBudget => {
    const raw = Array.isArray(c.campaign_budgets) ? c.campaign_budgets[0] : c.campaign_budgets
    return (
      raw || {
        campaign_id: c.id,
        total_points: c.total_budget_points,
        used_points: 0,
        remaining_points: c.total_budget_points,
        refunded_points: 0,
      }
    )
  }

  const runningCamps = platformCampaigns.filter((c) => c.status === 'running')
  const pendingCamps = platformCampaigns.filter((c) => c.status === 'pending_approval')
  const pausedCamps = platformCampaigns.filter((c) => c.status === 'paused')
  const completedCamps = platformCampaigns.filter((c) => c.status === 'completed')
  const rejectedCamps = platformCampaigns.filter((c) => c.status === 'rejected' || c.status === 'cancelled')

  const filteredCampaigns = useMemo(() => {
    if (campaignFilter === 'running') return runningCamps
    if (campaignFilter === 'pending_approval') return pendingCamps
    if (campaignFilter === 'paused') return pausedCamps
    if (campaignFilter === 'completed') return completedCamps
    if (campaignFilter === 'rejected') return rejectedCamps
    return platformCampaigns
  }, [campaignFilter, platformCampaigns, runningCamps, pendingCamps, pausedCamps, completedCamps, rejectedCamps])

  const latestActiveCampaign = runningCamps[0] || pendingCamps[0] || null
  const remainingWatchSec = currentVideo
    ? Math.max(0, currentVideo.min_watch_seconds - watchedSeconds)
    : 0
  const isCurrentEmbedPlaying = Boolean(currentVideo && playEmbedVideoId === currentVideo.id)

  const storePurchaseTxs = useMemo(
    () => pointTransactions.filter((tx) => tx.tx_type === 'package_purchase'),
    [pointTransactions]
  )

  const packagePurchaseCountMap = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const tx of storePurchaseTxs) {
      if (tx.reference_id) {
        counts[tx.reference_id] = (counts[tx.reference_id] || 0) + 1
      }
    }
    return counts
  }, [storePurchaseTxs])

  const platformPointsStats = useMemo(() => {
    let youtubeEarned = 0
    let youtubeSpent = 0
    let facebookEarned = 0
    let facebookSpent = 0
    let storePurchased = 0

    for (const tx of pointTransactions) {
      const delta = Number(tx.points_delta || 0)
      if (tx.platform === 'YouTube') {
        if (delta >= 0) youtubeEarned += delta
        else youtubeSpent += Math.abs(delta)
      } else if (tx.platform === 'Facebook') {
        if (delta >= 0) facebookEarned += delta
        else facebookSpent += Math.abs(delta)
      } else if (tx.tx_type === 'package_purchase' && delta > 0) {
        storePurchased += delta
      }
    }

    return {
      youtubeEarned,
      youtubeSpent,
      youtubeNet: Math.max(0, youtubeEarned - youtubeSpent),
      facebookEarned,
      facebookSpent,
      facebookNet: Math.max(0, facebookEarned - facebookSpent),
      storePurchased,
    }
  }, [pointTransactions])

  const filteredPlatformTxs = useMemo(() => {
    if (txPlatformFilter === 'all') return pointTransactions
    return pointTransactions.filter((tx) => tx.platform === txPlatformFilter)
  }, [pointTransactions, txPlatformFilter])

  const displayedTxs = showAllTx ? filteredPlatformTxs : filteredPlatformTxs.slice(0, 12)

  const handleCopyText = async (id: string) => {
    const ok = await copyTextReliably(id)
    if (ok) {
      setCopiedId(id)
      window.setTimeout(() => setCopiedId(null), 1800)
    }
  }

  if (loading) {
    return (
      <Layout hideHeader={true} hideBottomNav={true}>
        <div className="flex-1 flex flex-col items-center justify-center py-24 gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-cyan-300/20 border-t-cyan-300" />
          <p className="text-xs font-bold text-slate-300">View Booster লোড হচ্ছে…</p>
        </div>
      </Layout>
    )
  }

  return (
    <Layout hideHeader={true} hideBottomNav={true}>
      <div className={`flex-1 flex flex-col ${compactMode ? 'gap-2.5' : 'gap-3.5'} pb-24 select-none`}>
        {hubLoadError && (
          <div className="rounded-2xl border border-amber-400/50 bg-amber-950/75 px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-amber-100">
            <span className="font-semibold">{hubLoadError}</span>
            <button
              type="button"
              onClick={() => void loadHubData()}
              className="shrink-0 inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:brightness-110 transition"
            >
              <RefreshCw size={12} /> পুনরায় লোড
            </button>
          </div>
        )}
        {/* Global Toast */}
        {notice && (
          <div
            className={`fixed top-3 left-1/2 -translate-x-1/2 z-[60] rounded-2xl border px-4 py-2.5 text-xs font-bold shadow-2xl backdrop-blur-md flex items-center gap-2 max-w-[92%] ${
              notice.isError
                ? 'border-rose-400/60 bg-[#2d0915]/95 text-rose-100'
                : 'border-emerald-400/60 bg-[#06281e]/95 text-emerald-100'
            }`}
          >
            {notice.isError ? (
              <AlertCircle size={15} className="shrink-0 text-rose-400" />
            ) : (
              <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />
            )}
            <span>{notice.text}</span>
          </div>
        )}

        {/* ================================================================ */}
        {/* VIEW 1: HOME (Matches Reference Home Screen)                     */}
        {/* ================================================================ */}
        {section === 'home' && (
          <>
            {/* Top Creator Header + Gold Point Pill */}
            <header className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#121722] text-slate-200 hover:border-cyan-400/50 active:scale-95 transition"
                  aria-label="হোমপেজে ফিরে যান"
                >
                  <ArrowLeft size={18} />
                </button>
                <img
                  src={profile?.avatar_url || '/icons/user-avatar.png'}
                  alt={displayName}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    e.currentTarget.src = '/icons/user-avatar.png'
                  }}
                  className="h-10 w-10 rounded-full object-cover border-2 border-cyan-400/70 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold text-slate-400 leading-none">Hello Creator,</p>
                  <div className="mt-1 flex items-center gap-1">
                    <h1 className="text-sm sm:text-base font-black text-white truncate">{displayName}</h1>
                    <CheckCircle2 size={14} className="fill-emerald-400 text-slate-950 shrink-0" />
                  </div>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSection('wallet')}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-gradient-to-r from-[#2c1f07] to-[#1a1408] px-3 text-xs font-black text-amber-300 shadow-md hover:brightness-110 transition tabular-nums shrink-0"
              >
                <Coins size={15} className="text-amber-400" />
                <span>{summary.available_points.toLocaleString('en-US')}</span>
                <ChevronRight size={14} />
              </button>
            </header>

            {/* Strict YouTube | Facebook Switcher */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#0d121c] p-1">
              <button
                type="button"
                onClick={() => {
                  clearWatchTimers()
                  setSelectedPlatform('YouTube')
                }}
                className={`min-h-[42px] flex items-center justify-center gap-2 rounded-xl text-xs font-black transition ${
                  activePlatform === 'YouTube'
                    ? 'bg-gradient-to-r from-rose-500 to-red-600 text-white shadow-lg'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Tv size={15} />
                <span>YouTube</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  clearWatchTimers()
                  setSelectedPlatform('Facebook')
                }}
                className={`min-h-[42px] flex items-center justify-center gap-2 rounded-xl text-xs font-black transition ${
                  activePlatform === 'Facebook'
                    ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow-lg'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Video size={15} />
                <span>Facebook</span>
              </button>
            </div>

            {/* Dual Action Hero Cards (Watch & Earn | Boost Video) */}
            <section className="rounded-3xl border border-white/10 bg-[#111622] p-3.5 space-y-3 shadow-xl">
              <div className="grid grid-cols-2 gap-3">
                {/* Watch & Earn */}
                <div className="flex flex-col justify-between rounded-2xl border border-amber-500/35 bg-gradient-to-b from-[#231907] via-[#171412] to-[#111521] p-3.5">
                  <div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/20 border border-amber-400/40 text-amber-300">
                      <Play size={20} className="fill-amber-300" />
                    </div>
                    <h2 className="mt-3 text-base font-black text-white leading-tight">Watch &amp; Earn</h2>
                    <p className="mt-1 text-xs font-bold text-amber-300 tabular-nums">+1 Point / Sec</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openGuardedSection('watch')}
                    className="mt-4 min-h-[44px] w-full flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-2 text-xs font-black text-slate-950 shadow-md hover:brightness-110 active:scale-[0.98] transition"
                  >
                    <Play size={13} className="fill-slate-950" />
                    <span>Watch Video</span>
                  </button>
                </div>

                {/* Boost Video */}
                <div className="flex flex-col justify-between rounded-2xl border border-emerald-500/35 bg-gradient-to-b from-[#072b22] via-[#0a1d20] to-[#111521] p-3.5">
                  <div>
                    <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-400/40 text-emerald-300">
                      <Rocket size={20} />
                    </div>
                    <h2 className="mt-3 text-base font-black text-white leading-tight">Boost Video</h2>
                    <p className="mt-1 text-xs font-bold text-emerald-300 truncate">
                      Real {activePlatform} Views
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => openGuardedSection('create')}
                    className="mt-4 min-h-[44px] w-full flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-2 text-xs font-black text-slate-950 shadow-md hover:brightness-110 active:scale-[0.98] transition"
                  >
                    <Plus size={14} className="stroke-[2.5]" />
                    <span>Start Campaign</span>
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[11px] font-semibold text-emerald-300/90 pt-0.5">
                <ShieldCheck size={14} className="shrink-0" />
                <span>100% Organic Delivery · Platform Verified · Zero Bots</span>
              </div>
            </section>

            {/* ACTIVE CAMPAIGN Card */}
            <section className="rounded-2xl border border-white/10 bg-[#111622] p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black tracking-wider text-slate-400 uppercase">
                  ACTIVE {activePlatform.toUpperCase()} CAMPAIGN
                </span>
                <span className="rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  {latestActiveCampaign ? 'Live' : 'Ready'}
                </span>
              </div>

              {latestActiveCampaign ? (
                <div className="space-y-2.5">
                  <div className="flex items-center gap-3">
                    <img
                      src={latestActiveCampaign.verified_thumbnail_url || '/icons/referral-banner-hero.jpg'}
                      alt={latestActiveCampaign.campaign_name}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                      }}
                      className="h-12 w-12 rounded-xl object-cover shrink-0 bg-slate-900"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-black text-white truncate">{latestActiveCampaign.campaign_name}</p>
                      <p className="text-xs text-slate-300 tabular-nums">
                        {latestActiveCampaign.delivered_views || 0} / {latestActiveCampaign.target_views || 10} Views Delivered
                      </p>
                    </div>
                  </div>
                  <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-sky-400 to-cyan-300"
                      style={{
                        width: `${Math.min(
                          100,
                          Math.round(
                            ((latestActiveCampaign.delivered_views || 0) /
                              Math.max(1, latestActiveCampaign.target_views || 10)) *
                              100
                          )
                        )}%`,
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('campaigns')}
                    className="min-h-[42px] w-full rounded-xl border border-cyan-400/40 bg-cyan-500/10 text-xs font-black text-cyan-200 hover:bg-cyan-500/20 transition"
                  >
                    Track All Campaigns →
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-300 leading-relaxed">
                    আপনার {activePlatform} ভিডিওতে রিয়েল ভিউ ডেলিভারি শুরু করতে প্রথম ক্যাম্পেইন তৈরি করুন।
                  </p>
                  <button
                    type="button"
                    onClick={() => openGuardedSection('create')}
                    className="min-h-[44px] w-full flex items-center justify-center gap-1.5 rounded-xl bg-rose-600 text-xs font-black text-white hover:bg-rose-500 transition"
                  >
                    <Plus size={15} />
                    <span>Start 1st Campaign</span>
                  </button>
                </div>
              )}
            </section>

            {/* Lifetime Stats Grid */}
            <section className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => setSection('wallet')}
                className="rounded-2xl border border-white/10 bg-[#111622] p-3.5 text-left hover:border-amber-400/40 transition"
              >
                <p className="text-[10px] font-black tracking-wider text-slate-400 uppercase">LIFETIME WATCHED</p>
                <p className="mt-1.5 text-lg font-black text-white tabular-nums">
                  {summary.completed_watches} Videos
                </p>
                <p className="mt-0.5 text-xs font-bold text-amber-300 tabular-nums">
                  +{summary.lifetime_earned_points.toLocaleString('en-US')} Points Earned
                </p>
              </button>

              <button
                type="button"
                onClick={() => setSection('campaigns')}
                className="rounded-2xl border border-white/10 bg-[#111622] p-3.5 text-left hover:border-emerald-400/40 transition"
              >
                <p className="text-[10px] font-black tracking-wider text-slate-400 uppercase">LIFETIME VIEWS</p>
                <p className="mt-1.5 text-lg font-black text-white tabular-nums">
                  {campaigns
                    .filter((c) => c.platform === activePlatform)
                    .reduce((acc, c) => acc + (c.delivered_views || 0), 0)}{' '}
                  Views
                </p>
                <p className="mt-0.5 text-xs font-bold text-emerald-300 tabular-nums">
                  {runningCamps.length} Running · {platformCampaigns.length} Total
                </p>
              </button>
            </section>

            {/* VIP Point Store Quick Buy CTA */}
            <section className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/40 bg-gradient-to-r from-[#261b08] via-[#18161a] to-[#111622] p-3.5 shadow-lg">
              <div className="flex items-center gap-3 min-w-0">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/45 bg-amber-500/20 text-amber-300">
                  <Crown size={20} />
                </div>
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-black text-white truncate">পয়েন্ট কিনুন (VIP Point Store)</p>
                  <p className="text-[11px] text-amber-200/85 truncate">
                    Active বা Bonus ব্যালেন্স দিয়ে তাৎক্ষণিক পয়েন্ট কিনুন
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSection('store')}
                className="min-h-[42px] shrink-0 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 px-3.5 text-xs font-black text-slate-950 shadow-md hover:brightness-110 active:scale-95 transition"
              >
                পয়েন্ট কিনুন →
              </button>
            </section>
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 2: WATCH & EARN                                             */}
        {/* ================================================================ */}
        {section === 'watch' && (
          <>
            <header className="flex items-center justify-between gap-2 pt-1">
              <div>
                <h1 className="text-lg font-black text-white">Watch &amp; Earn</h1>
                <p className="text-xs text-slate-400">
                  Stream genuine {activePlatform} videos to earn points
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSection('wallet')}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-500/15 px-3 text-xs font-black text-amber-300 tabular-nums shrink-0"
              >
                <Coins size={15} className="text-amber-400" />
                <span>{summary.available_points.toLocaleString('en-US')}</span>
              </button>
            </header>

            {/* Platform Switcher */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#0d121c] p-1">
              {(['YouTube', 'Facebook'] as MediaPlatform[]).map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => {
                    clearWatchTimers()
                    setEarnedBannerPoints(null)
                    setCompletionOutcome(null)
                    setDailyLimitNotice(null)
                    setSelectedWatchCategoryId('all')
                    setSelectedPlatform(plat)
                  }}
                  className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-black transition ${
                    activePlatform === plat
                      ? plat === 'YouTube'
                        ? 'bg-rose-600 text-white'
                        : 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {plat === 'YouTube' ? <Tv size={14} /> : <Video size={14} />}
                  <span>{plat}</span>
                </button>
              ))}
            </div>

            {/* Platform-Specific Category Filter Strip */}
            {platformCategories.length > 0 && (
              <div
                aria-label={`${activePlatform} video categories`}
                className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar"
              >
                <button
                  type="button"
                  onClick={() => {
                    if (selectedWatchCategoryId !== 'all') {
                      clearWatchTimers()
                      setEarnedBannerPoints(null)
                      setSelectedWatchCategoryId('all')
                    }
                  }}
                  className={`min-h-[34px] shrink-0 rounded-xl border px-3 text-[11px] font-black transition tabular-nums backdrop-blur-md ${
                    selectedWatchCategoryId === 'all'
                      ? activePlatform === 'YouTube'
                        ? 'border-rose-400/70 bg-rose-500/20 text-white shadow-[0_0_16px_rgba(244,63,94,0.22)]'
                        : 'border-sky-400/70 bg-sky-500/20 text-white shadow-[0_0_16px_rgba(56,189,248,0.22)]'
                      : 'border-white/10 bg-[#0d121c]/85 text-slate-300 hover:border-white/25 hover:text-white'
                  }`}
                >
                  সব ({platformWatchableVideos.length})
                </button>
                {platformCategories.map((cat) => {
                  const count = watchCategoryCounts[cat.id] || 0
                  const isActiveCat = selectedWatchCategoryId === cat.id
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => {
                        if (selectedWatchCategoryId !== cat.id) {
                          clearWatchTimers()
                          setEarnedBannerPoints(null)
                          setSelectedWatchCategoryId(cat.id)
                        }
                      }}
                      className={`min-h-[34px] shrink-0 rounded-xl border px-3 text-[11px] font-bold transition tabular-nums backdrop-blur-md ${
                        isActiveCat
                          ? activePlatform === 'YouTube'
                            ? 'border-rose-400/70 bg-rose-500/20 text-white shadow-[0_0_16px_rgba(244,63,94,0.22)]'
                            : 'border-sky-400/70 bg-sky-500/20 text-white shadow-[0_0_16px_rgba(56,189,248,0.22)]'
                          : 'border-white/10 bg-[#0d121c]/85 text-slate-300 hover:border-white/25 hover:text-white'
                      }`}
                    >
                      {cat.name} ({count})
                    </button>
                  )
                })}
              </div>
            )}

            {activeSettings && !activeSettings.is_enabled ? (
              <div className="rounded-2xl border border-amber-400/40 bg-[#18130a]/90 p-7 text-center space-y-2.5 backdrop-blur-md">
                <AlertCircle size={30} className="mx-auto text-amber-300" />
                <p className="text-sm font-black text-white">
                  {activePlatform} Watch &amp; Earn সাময়িকভাবে বন্ধ আছে
                </p>
                <p className="text-xs text-slate-300">
                  অ্যাডমিন প্যানেল থেকে {activePlatform} ফিড আপাতত বিরতিতে রাখা হয়েছে। অন্য প্ল্যাটফর্ম ব্যবহার করে দেখুন।
                </p>
              </div>
            ) : watchFeedError && platformWatchableVideos.length === 0 ? (
              <div className="rounded-2xl border border-rose-400/40 bg-[#1c0d14]/90 p-7 text-center space-y-3 backdrop-blur-md">
                <AlertCircle size={30} className="mx-auto text-rose-300" />
                <p className="text-sm font-black text-white">{watchFeedError}</p>
                <button
                  type="button"
                  onClick={() => void loadHubData()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl bg-cyan-400 px-4 text-xs font-black text-slate-950 hover:brightness-110 transition"
                >
                  <RefreshCw size={14} />
                  <span>পুনরায় চেষ্টা করুন</span>
                </button>
              </div>
            ) : displayVideo && currentVideo ? (
              <div ref={watchPlayerTopRef} className="space-y-3">
                <WatchVideoPlayer
                  video={displayVideo}
                  videoSession={currentVideoSession}
                  isPlaying={isCurrentEmbedPlaying}
                  isTimerActive={isWatchingTimer}
                  busy={busy}
                  playRequestNonce={playEmbedNonce}
                  watchedSeconds={watchedSeconds}
                  requiredSeconds={Math.max(
                    displayVideo.min_watch_seconds,
                    activeSession?.required_seconds || currentVideoSession?.required_seconds || displayVideo.min_watch_seconds
                  )}
                  completedPoints={earnedBannerPoints}
                  completionOutcome={completionOutcome}
                  autoPlayCountdown={autoPlayCountdown}
                  autoPlayTotalSeconds={autoPlayWaitTotalRef.current}
                  isImmersiveExpanded={isImmersiveExpanded}
                  nativeOverlayActive={nativeOverlayActive}
                  nativeOverlaySupported={nativeOverlaySupported}
                  nativeOverlayPermissionMissing={nativeOverlayPermissionMissing}
                  externalAppActive={externalAppActive}
                  onExternalAppClick={() => {
                    externalLinkClickedAtRef.current = Date.now()
                    externalAppActiveRef.current = true
                    setExternalAppActive(true)
                  }}
                  onToggleImmersive={(expanded) => setIsImmersiveExpanded(expanded)}
                  onYouTubePlaybackChange={(info) => {
                    ytPlaybackRef.current = info
                  }}
                  onFacebookPlaybackChange={(playing) => {
                    fbPlaybackConfirmedRef.current = playing
                  }}
                  onPlay={(opts) => void startWatchForVideo(displayVideo, opts)}
                  onPlayNext={() => {
                    const nxt = getNextVideo(currentVideo.id)
                    if (nxt) {
                      handleSelectVideo(nxt, true)
                    } else {
                      showBanner('সব উপলব্ধ ভিডিও দেখা সম্পন্ন হয়েছে!', false)
                    }
                  }}
                  onCancelAutoPlay={() => clearWatchTimers()}
                />

                {/* Offline / Reconnect Integrity Alert Banner */}
                {isOffline && (
                  <div className="rounded-2xl border border-rose-400/50 bg-rose-500/10 p-3 flex items-start gap-2.5">
                    <WifiOff size={16} className="text-rose-300 shrink-0 mt-0.5" />
                    <p className="text-xs font-bold text-rose-100 leading-snug">
                      ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে — সংযোগ ফিরে এলে সার্ভার থেকে Watch Session অবস্থা স্বয়ংক্রিয়ভাবে পুনরায় যাচাই করা হবে।
                    </p>
                  </div>
                )}

                {/* Daily Watch Limit Alert Banner */}
                {dailyLimitNotice && (
                  <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-3 flex items-start gap-2.5">
                    <AlertCircle size={16} className="text-amber-300 shrink-0 mt-0.5" />
                    <p className="text-xs font-bold text-amber-100 leading-snug">{dailyLimitNotice}</p>
                  </div>
                )}

                {/* Manual Collect Retry if verified watch timer hit 0 while network blipped */}
                {isWatchingTimer &&
                  !nativeOverlayActive &&
                  !dailyLimitNotice &&
                  remainingWatchSec === 0 &&
                  !completingWatch &&
                  (activeSession || currentVideoSession)?.status === 'started' &&
                  activeTimerSessionIdRef.current === (activeSession || currentVideoSession)?.id && (
                    <button
                      type="button"
                      onClick={() => {
                        const sess = activeSession || currentVideoSession
                        const verifiedSecs = Math.floor(activeWatchedMsRef.current / 1000)
                        if (sess && completingLockRef.current !== sess.id) {
                          void completeWatchSession(sess, verifiedSecs)
                        }
                      }}
                      className="min-h-[46px] w-full flex items-center justify-center gap-2 rounded-2xl bg-emerald-500 text-sm font-black text-slate-950 shadow-lg"
                    >
                      <CheckCircle2 size={16} />
                      <span>Collect +{displayVideo.points_reward} Points</span>
                    </button>
                  )}

                {/* Video Title, Non-Clickable Profile/Page Name & Compact Video Link Card */}
                <div className="rounded-2xl border border-white/10 bg-[#111622] p-3.5 space-y-2">
                  <h2 className="text-sm font-black text-white leading-snug line-clamp-2">
                    {displayVideo.title}
                  </h2>
                  <div className="flex items-center gap-1.5 text-xs text-slate-300 select-none">
                    <span className="text-[11px] font-bold text-slate-400 shrink-0">
                      {displayVideo.platform === 'Facebook' ? 'প্রোফাইল / পেজ:' : 'চ্যানেল:'}
                    </span>
                    <span className="font-bold text-white truncate">
                      {displayVideo.channel_or_page_name}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#090d16] px-2.5 py-1.5 text-[11px] select-none">
                    <span className="font-bold text-slate-400 shrink-0">ভিডিও লিংক:</span>
                    <span className="font-mono text-sky-300/90 truncate">
                      {formatCompactVideoLink(displayVideo.video_url, displayVideo.platform)}
                    </span>
                  </div>
                </div>

                {/* TIME LEFT & REWARD Dual Cards */}
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-2xl border border-white/10 bg-[#111622] p-3.5">
                    <p className="text-[10px] font-black tracking-wider text-slate-400 uppercase">TIME LEFT</p>
                    <p className="mt-1 text-2xl font-black text-white tabular-nums">
                      {completionOutcome === 'rejected' ||
                      currentVideoSession?.status === 'rejected' ||
                      currentVideoSession?.status === 'fraud_flagged'
                        ? 'Blocked'
                        : completionOutcome === 'pending_review' || currentVideoSession?.status === 'pending_review'
                        ? 'Pending'
                        : earnedBannerPoints !== null ||
                          completionOutcome === 'already_completed' ||
                          currentVideoSession?.status === 'approved'
                        ? 'Done'
                        : `${remainingWatchSec}s`}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-amber-500/35 bg-[#19150d] p-3.5">
                    <p className="text-[10px] font-black tracking-wider text-amber-300/90 uppercase">REWARD</p>
                    <p className="mt-1 text-2xl font-black text-amber-300 tabular-nums">
                      +{currentVideo.points_reward}
                    </p>
                  </div>
                </div>

                {/* Auto-Play Next Switch & Skip Button */}
                <div className="flex items-center justify-between gap-2 rounded-2xl border border-white/10 bg-[#111622] p-3">
                  <button
                    type="button"
                    role="switch"
                    aria-checked={autoPlayEnabled}
                    onClick={() => setAutoPlayEnabled((v) => !v)}
                    className="flex items-center gap-2.5 text-left"
                  >
                    <span
                      className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition ${
                        autoPlayEnabled ? 'bg-emerald-500' : 'bg-slate-700'
                      }`}
                    >
                      <span
                        className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
                          autoPlayEnabled ? 'translate-x-6' : 'translate-x-1'
                        }`}
                      />
                    </span>
                    <div>
                      <p className="text-xs font-black text-white">Auto-Play Next</p>
                      <p className="text-[10px] text-slate-400">পরের ভিডিও অটো শুরু হবে</p>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={handleSkipVideo}
                    className="min-h-[40px] inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-[#1b2232] px-3.5 text-xs font-bold text-slate-200 hover:bg-[#232c40] transition"
                  >
                    <span>Skip</span>
                    <SkipForward size={14} />
                  </button>
                </div>

                {/* Video Queue List (Category-Filtered, Mobile-Friendly Crystal Glass Cards) */}
                <section className="rounded-2xl border border-sky-400/25 bg-[#0b1324]/90 p-3 space-y-2.5 backdrop-blur-md">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <ListChecks size={15} className="text-cyan-300 shrink-0" />
                      <h3 className="text-xs sm:text-sm font-black text-white truncate">
                        {selectedWatchCategoryId === 'all'
                          ? `${activePlatform} ভিডিও তালিকা`
                          : `${categoryNameById[selectedWatchCategoryId] || activePlatform} ভিডিও তালিকা`}
                      </h3>
                    </div>
                    <span className="rounded-lg border border-white/15 bg-white/5 px-2 py-0.5 text-[10px] font-black text-cyan-200 tabular-nums shrink-0">
                      {sortedWatchQueue.length}টি ভিডিও
                    </span>
                  </div>

                  <div className="space-y-2">
                    {sortedWatchQueue.map((vid) => {
                      const sess = sessionByVideoId[vid.id]
                      const isSelected = vid.id === currentVideo.id
                      const isApproved = sess?.status === 'approved'
                      const isPending = sess?.status === 'pending_review'
                      const isBlocked = sess?.status === 'fraud_flagged' || sess?.status === 'rejected'
                      const catLabel = vid.category_id ? categoryNameById[vid.category_id] : undefined

                      let statusLabel = 'Available'
                      let statusCls = 'border-sky-400/35 bg-sky-500/15 text-sky-200'
                      if (isApproved) {
                        statusLabel = 'Watched'
                        statusCls = 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                      } else if (isPending) {
                        statusLabel = 'Pending'
                        statusCls = 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                      } else if (isBlocked) {
                        statusLabel = 'Blocked'
                        statusCls = 'border-rose-400/40 bg-rose-500/15 text-rose-200'
                      } else if (isSelected) {
                        statusLabel = isWatchingTimer ? 'Playing' : 'Selected'
                        statusCls =
                          activePlatform === 'YouTube'
                            ? 'border-rose-400/60 bg-rose-500/20 text-rose-200'
                            : 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                      }

                      return (
                        <button
                          key={vid.id}
                          type="button"
                          disabled={busy || completingWatch}
                          onClick={() => {
                            if (isApproved || isPending || isBlocked) {
                              showBanner(
                                isPending
                                  ? 'এই ভিডিওটির রিভিউ এখনো অপেক্ষমাণ রয়েছে।'
                                  : isBlocked
                                  ? 'এই সেশনটি অ্যাডমিন কর্তৃক স্থগিত রয়েছে।'
                                  : 'আপনি এই ভিডিওটি ইতোমধ্যে দেখে পয়েন্ট অর্জন করেছেন।',
                                true
                              )
                              return
                            }
                            handleSelectVideo(vid, false)
                            watchPlayerTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                          }}
                          className={`w-full rounded-xl border p-2.5 text-left flex items-center gap-3 transition active:scale-[0.99] disabled:opacity-60 ${
                            isSelected
                              ? activePlatform === 'YouTube'
                                ? 'border-rose-400/70 bg-rose-500/10 shadow-[0_0_18px_rgba(244,63,94,0.16)]'
                                : 'border-cyan-400/70 bg-cyan-500/10 shadow-[0_0_18px_rgba(34,211,238,0.16)]'
                              : isApproved || isPending || isBlocked
                              ? 'border-white/5 bg-[#090f1d]/75 opacity-80'
                              : 'border-white/10 bg-[#10192e]/90 hover:border-sky-400/40'
                          }`}
                        >
                          <div className="relative h-14 w-24 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-slate-900">
                            <img
                              src={vid.thumbnail_url || '/icons/referral-banner-hero.jpg'}
                              alt={vid.title}
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                              }}
                              className="h-full w-full object-cover"
                            />
                            <span className="absolute bottom-1 right-1 rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-black text-white tabular-nums inline-flex items-center gap-0.5">
                              <Clock size={8} />
                              {vid.min_watch_seconds}s
                            </span>
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <p className="text-xs font-black text-white line-clamp-2 leading-snug">
                              {vid.title}
                            </p>
                            <p className="text-[10px] text-slate-400 truncate">
                              {vid.channel_or_page_name}
                              {catLabel ? ` · ${catLabel}` : ''}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <span className="inline-flex items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-black text-amber-300 tabular-nums">
                                <Coins size={10} />+{vid.points_reward} pts
                              </span>
                              <span
                                className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-black ${statusCls}`}
                              >
                                {statusLabel}
                              </span>
                            </div>
                          </div>
                        </button>
                      )
                    })}
                  </div>
                </section>

                {/* Need More Points CTA */}
                <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-500/35 bg-gradient-to-r from-[#261b08] to-[#131722] p-3.5">
                  <div>
                    <p className="text-xs font-black text-white">Need More Points?</p>
                    <p className="text-[11px] text-amber-200/80">VIP Point Store থেকে তাৎক্ষণিক পয়েন্ট কিনুন</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('store')}
                    className="min-h-[40px] rounded-xl bg-amber-400 px-3.5 text-xs font-black text-slate-950 hover:brightness-110 transition shrink-0"
                  >
                    Top Up →
                  </button>
                </div>

                {/* Report Broken Video */}
                <button
                  type="button"
                  onClick={() => setReportTargetVideo(currentVideo)}
                  className="mx-auto flex items-center justify-center gap-1.5 py-2 text-xs font-bold text-slate-400 hover:text-rose-300 transition"
                >
                  <Flag size={13} />
                  <span>Report broken video</span>
                </button>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-[#111622] p-8 text-center space-y-3">
                <Tv size={32} className="mx-auto text-slate-400" />
                <p className="text-sm font-black text-white">
                  {selectedWatchCategoryId !== 'all'
                    ? `"${categoryNameById[selectedWatchCategoryId] || 'নির্বাচিত'}" ক্যাটাগরিতে কোনো ভিডিও নেই`
                    : `এই মুহূর্তে ${activePlatform}-এ অন্য ক্রিয়েটরদের নতুন কোনো ভিডিও নেই`}
                </p>
                <p className="text-xs text-slate-400">
                  {selectedWatchCategoryId !== 'all'
                    ? 'অন্য ক্যাটাগরি বেছে নিন অথবা "সব" ফিল্টার চালু করুন।'
                    : `আপনি চাইলে নতুন ${activePlatform} ক্যাম্পেইন চালু করতে পারেন অথবা VIP Point Store থেকে পয়েন্ট কিনতে পারেন।`}
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                  {selectedWatchCategoryId !== 'all' && (
                    <button
                      type="button"
                      onClick={() => setSelectedWatchCategoryId('all')}
                      className="min-h-[42px] rounded-xl bg-cyan-400 px-4 text-xs font-black text-slate-950"
                    >
                      সব ক্যাটাগরি দেখুন
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => openGuardedSection('create')}
                    className={`min-h-[42px] rounded-xl px-4 text-xs font-black text-white ${
                      activePlatform === 'YouTube' ? 'bg-rose-600' : 'bg-sky-600'
                    }`}
                  >
                    + Create {activePlatform} Campaign
                  </button>
                  <button
                    type="button"
                    onClick={() => setSection('store')}
                    className="min-h-[42px] rounded-xl bg-amber-400 px-4 text-xs font-black text-slate-950"
                  >
                    Open VIP Point Store
                  </button>
                </div>
              </div>
            )}
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 3: CAMPAIGN STUDIO (Create View Campaign)                   */}
        {/* ================================================================ */}
        {section === 'create' && (
          <>
            <header className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSection('home')}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#121722] text-slate-200"
                  aria-label="Back"
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-black text-white truncate">Campaign Studio</h1>
                  <p className="text-[11px] text-slate-400 truncate">Create {activePlatform} Video Promotion</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSection('wallet')}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-500/15 px-3 text-xs font-black text-amber-300 tabular-nums shrink-0"
              >
                <Coins size={14} className="text-amber-400" />
                <span>{summary.available_points.toLocaleString('en-US')}</span>
              </button>
            </header>

            {/* Platform Selector */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#0d121c] p-1">
              {(['YouTube', 'Facebook'] as MediaPlatform[]).map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => setSelectedPlatform(plat)}
                  className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-black transition ${
                    activePlatform === plat
                      ? plat === 'YouTube'
                        ? 'bg-rose-600 text-white'
                        : 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {plat === 'YouTube' ? <Tv size={14} /> : <Video size={14} />}
                  <span>{plat}</span>
                </button>
              ))}
            </div>

            {!isCampaignCreationAllowed && (
              <div className="rounded-2xl border border-amber-400/50 bg-amber-500/10 p-3.5 text-xs text-amber-200 flex items-start gap-2">
                <AlertCircle size={15} className="shrink-0 mt-0.5 text-amber-300" />
                <span>
                  অ্যাডমিন প্যানেল থেকে {activePlatform} প্ল্যাটফর্মে নতুন ক্যাম্পেইন তৈরি সাময়িকভাবে বন্ধ রাখা হয়েছে।
                </span>
              </div>
            )}

            {/* 1. VIDEO LINK */}
            <section className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 backdrop-blur-md p-4 space-y-3 shadow-lg">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-black tracking-wider text-cyan-200 uppercase">
                  1. {activePlatform.toUpperCase()} VIDEO LINK
                </span>
                <button
                  type="button"
                  onClick={() => void handlePasteLink()}
                  className="inline-flex items-center gap-1 rounded-lg border border-cyan-400/25 bg-[#162036] px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-[#1e2c49]"
                >
                  <Clipboard size={12} />
                  <span>Paste Link</span>
                </button>
              </div>

              <div className="flex gap-2">
                <div className="relative flex-1">
                  <input
                    type="text"
                    inputMode="url"
                    value={campUrl}
                    onChange={(e) => {
                      setCampUrl(e.target.value)
                      setVerifiedMeta(null)
                    }}
                    placeholder={
                      activePlatform === 'YouTube'
                        ? 'https://youtu.be/... or youtube.com/watch?v=...'
                        : 'facebook.com/.../videos/..., reel/..., share/v/... or fb.watch/...'
                    }
                    className="w-full rounded-xl border border-white/15 bg-[#090d16] py-3 pl-3 pr-8 text-xs text-white placeholder:text-slate-500"
                  />
                  {campUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setCampUrl('')
                        setVerifiedMeta(null)
                      }}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                      aria-label="Clear URL"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  disabled={verifyingLink}
                  onClick={() => void handleVerifyLink()}
                  className="min-h-[44px] rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 text-xs font-black text-white hover:brightness-110 transition disabled:opacity-50 shrink-0"
                >
                  {verifyingLink ? 'Checking…' : 'Verify'}
                </button>
              </div>

              {verifiedMeta && (
                <div
                  className={`rounded-xl border p-3 ${
                    verifiedMeta.ok
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-rose-500/50 bg-rose-500/10'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span
                      className={`inline-flex items-center gap-1 text-[11px] font-black ${
                        verifiedMeta.ok ? 'text-emerald-300' : 'text-rose-300'
                      }`}
                    >
                      {verifiedMeta.ok ? <CheckCircle2 size={14} /> : <AlertCircle size={14} />}
                      <span>
                        {verifiedMeta.ok
                          ? verifiedMeta.platform === 'YouTube' || isFacebookDirectEmbeddable(verifiedMeta.canonicalUrl)
                            ? 'Video Verified & Embeddable'
                            : 'Video Verified (Facebook App Mode)'
                          : verifiedMeta.message}
                      </span>
                    </span>
                    {verifiedMeta.externalId && (
                      <span className="font-mono text-[10px] text-slate-400">
                        ID: {verifiedMeta.externalId.slice(0, 14)}
                      </span>
                    )}
                  </div>

                  {verifiedMeta.ok && (
                    <div className="flex items-center gap-3">
                      <img
                        src={verifiedMeta.thumbnailUrl || '/icons/referral-banner-hero.jpg'}
                        alt={verifiedMeta.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                        }}
                        className="h-14 w-20 rounded-lg object-cover shrink-0 bg-slate-900"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-black text-white truncate">{verifiedMeta.title}</p>
                        <p className="text-[11px] text-slate-300 truncate select-none">
                          {verifiedMeta.platform === 'Facebook' ? 'প্রোফাইল / পেজ: ' : 'চ্যানেল: '}
                          <span className="font-bold text-white">{verifiedMeta.authorName}</span>
                        </p>
                        <p className="text-[10px] font-mono text-sky-300/90 truncate select-none">
                          {formatCompactVideoLink(verifiedMeta.canonicalUrl, verifiedMeta.platform)}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </section>

            {/* 2. CAMPAIGN NAME, CATEGORY & DETAILS */}
            <section className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 backdrop-blur-md p-4 space-y-3 shadow-lg">
              <span className="block text-[11px] font-black tracking-wider text-cyan-200 uppercase">
                2. CAMPAIGN DETAILS &amp; CATEGORY
              </span>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-300">Campaign Name</label>
                <input
                  type="text"
                  maxLength={120}
                  value={campTitle}
                  onChange={(e) => setCampTitle(e.target.value)}
                  placeholder={`${activePlatform} ভিডিওর শিরোনাম লিখুন`}
                  className="w-full rounded-xl border border-white/15 bg-[#090d16] px-3 py-2.5 text-xs font-bold text-white placeholder:text-slate-500"
                />
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-300">
                  Category ({activePlatform})
                </label>
                {platformCategories.length > 0 ? (
                  <select
                    value={campCategoryId}
                    onChange={(e) => setCampCategoryId(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#090d16] px-3 py-2.5 text-xs font-bold text-white"
                  >
                    {platformCategories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <div className="rounded-xl border border-white/10 bg-[#090d16] px-3 py-2.5 text-[11px] text-slate-400">
                    {activePlatform}-এর জন্য অ্যাডমিন এখনো কোনো ক্যাটাগরি যোগ করেননি (ডিফল্ট ক্যাটাগরি ব্যবহৃত হবে)।
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-slate-300">
                  Campaign Details / Description (ঐচ্ছিক)
                </label>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={campDetails}
                  onChange={(e) => setCampDetails(e.target.value)}
                  placeholder="আপনার ভিডিওর বিষয়বস্তু সংক্ষেপে লিখুন (যেমন: শিক্ষামূলক, টেক রিভিউ বা টিউটোরিয়াল)..."
                  className="w-full rounded-xl border border-white/15 bg-[#090d16] px-3 py-2 text-xs text-white placeholder:text-slate-500 resize-none"
                />
              </div>
            </section>

            {/* 3. TARGET VIEWS */}
            <section className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 backdrop-blur-md p-4 space-y-3 shadow-lg">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black tracking-wider text-cyan-200 uppercase">
                  3. TARGET VIEWS
                </span>
                <span className="rounded-lg bg-rose-500/20 border border-rose-400/40 px-2.5 py-1 text-xs font-black text-rose-300 tabular-nums">
                  {targetViews} Views
                </span>
              </div>

              <input
                type="range"
                min={10}
                max={1000}
                step={5}
                value={targetViews}
                onChange={(e) => setTargetViews(Number(e.target.value))}
                className="w-full accent-rose-500 cursor-pointer"
              />

              <div className="grid grid-cols-5 gap-1.5">
                {VIEW_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setTargetViews(preset)}
                    className={`min-h-[34px] rounded-lg text-xs font-black tabular-nums transition ${
                      targetViews === preset
                        ? 'bg-rose-600 text-white'
                        : 'border border-white/10 bg-[#182030] text-slate-300 hover:text-white'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </section>

            {/* 4. WATCH DURATION */}
            <section className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 backdrop-blur-md p-4 space-y-3 shadow-lg">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-black tracking-wider text-cyan-200 uppercase">
                  4. WATCH DURATION
                </span>
                <span className="rounded-lg bg-sky-500/20 border border-sky-400/40 px-2.5 py-1 text-xs font-black text-sky-300 tabular-nums">
                  {watchDurationSec}s / View
                </span>
              </div>

              <input
                type="range"
                min={30}
                max={600}
                step={5}
                value={watchDurationSec}
                onChange={(e) => setWatchDurationSec(Number(e.target.value))}
                className="w-full accent-sky-400 cursor-pointer"
              />

              <div className="grid grid-cols-5 gap-1.5">
                {DURATION_PRESETS.map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => setWatchDurationSec(sec)}
                    className={`min-h-[34px] rounded-lg text-xs font-black tabular-nums transition ${
                      watchDurationSec === sec
                        ? 'bg-sky-600 text-white'
                        : 'border border-white/10 bg-[#182030] text-slate-300 hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </section>

            {/* ESCROW COST SUMMARY */}
            <section className="rounded-2xl border border-cyan-400/25 bg-[#0d1424]/90 backdrop-blur-md p-4 space-y-2.5 text-xs shadow-lg">
              <div className="flex items-center justify-between text-slate-300">
                <span>Total Views × Duration</span>
                <span className="font-bold text-white tabular-nums">
                  {targetViews} × {watchDurationSec}s
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span>Rate Formula</span>
                <span className="font-bold text-amber-300">1s = 1 Point</span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span>Allowed Budget Range</span>
                <span className="font-semibold text-cyan-300 tabular-nums">
                  {minCampaignBudget.toLocaleString('en-US')} – {maxCampaignBudget.toLocaleString('en-US')} pts
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-white/10 pt-2.5">
                <span className="font-black text-white">Total Escrow Cost</span>
                <span className="text-base font-black text-amber-300 tabular-nums">
                  {totalEscrowCost.toLocaleString('en-US')} Points
                </span>
              </div>
              <div className="flex items-center justify-between text-slate-300">
                <span>Balance After Launch</span>
                <span
                  className={`font-black tabular-nums ${
                    balanceAfterLaunch < 0 ? 'text-rose-400' : 'text-emerald-400'
                  }`}
                >
                  {balanceAfterLaunch.toLocaleString('en-US')} Points
                </span>
              </div>
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-200 flex items-center gap-2">
                <ShieldCheck size={14} className="shrink-0 text-emerald-400" />
                <span>ক্যাম্পেইন চালু করলেই নিজের ভিডিও নিজে দেখে পয়েন্ট অর্জন করা যাবে না। ক্যাম্পেইন শেষ না হওয়া পর্যন্ত ইউজার নিজে বাতিল করতে পারবেন না — শুধুমাত্র অ্যাডমিন প্যানেল থেকে নিয়ন্ত্রিত হবে।</span>
              </div>
            </section>

            {!isActivated && publishActivationNotice && (
              <div
                role="alert"
                className="rounded-2xl border border-rose-400/60 bg-rose-950/60 p-3.5 text-xs font-bold text-rose-100 flex items-start gap-2.5"
              >
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-300" />
                <span>{publishActivationNotice}</span>
              </div>
            )}

            {/* LAUNCH / TOP-UP CTA */}
            {!isCampaignCreationAllowed ? (
              <button
                type="button"
                disabled
                className="min-h-[48px] w-full rounded-2xl bg-slate-800 text-xs font-black text-slate-400 cursor-not-allowed"
              >
                Campaign Creation Paused by Admin
              </button>
            ) : !verifiedMeta?.ok ? (
              <button
                type="button"
                disabled
                className="min-h-[48px] w-full rounded-2xl bg-slate-800 text-xs font-black text-slate-400 cursor-not-allowed"
              >
                Verify Video to Launch
              </button>
            ) : totalEscrowCost < minCampaignBudget || totalEscrowCost > maxCampaignBudget ? (
              <button
                type="button"
                disabled
                className="min-h-[48px] w-full rounded-2xl bg-rose-950/60 border border-rose-500/40 text-xs font-black text-rose-200 cursor-not-allowed"
              >
                Budget Must Be {minCampaignBudget.toLocaleString('en-US')}–{maxCampaignBudget.toLocaleString('en-US')} Points
              </button>
            ) : totalEscrowCost > summary.available_points ? (
              <button
                type="button"
                onClick={() => setSection('store')}
                className="min-h-[48px] w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-xs sm:text-sm font-black text-slate-950 shadow-lg hover:brightness-110 transition"
              >
                <Zap size={16} className="fill-slate-950" />
                <span>
                  Get More Points (Need {(totalEscrowCost - summary.available_points).toLocaleString('en-US')} more)
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleLaunchCampaign()}
                className="min-h-[48px] w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-500 to-blue-600 text-sm font-black text-white shadow-[0_0_24px_rgba(6,182,212,0.3)] hover:brightness-110 transition disabled:opacity-50"
              >
                <Rocket size={16} />
                <span>
                  {busy
                    ? 'Launching Campaign…'
                    : `Launch Campaign (${totalEscrowCost.toLocaleString('en-US')} Points)`}
                </span>
              </button>
            )}
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 4: MY CAMPAIGNS (Matches Reference Campaigns Screen)        */}
        {/* ================================================================ */}
        {section === 'campaigns' && (
          <>
            <header className="flex items-center justify-between gap-2 pt-1">
              <div>
                <h1 className="text-lg font-black text-white">My Campaigns</h1>
                <p className="text-xs text-slate-400">Track Delivery, Budget &amp; Status ({activePlatform})</p>
              </div>
              <button
                type="button"
                onClick={() => openGuardedSection('create')}
                className="min-h-[40px] inline-flex items-center gap-1 rounded-full bg-gradient-to-r from-cyan-500 to-blue-600 px-4 text-xs font-black text-white shadow-md hover:brightness-110 transition"
              >
                <Plus size={14} className="stroke-[2.5]" />
                <span>New</span>
              </button>
            </header>

            {/* Platform Toggle */}
            <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-[#0d121c] p-1">
              {(['YouTube', 'Facebook'] as MediaPlatform[]).map((plat) => (
                <button
                  key={plat}
                  type="button"
                  onClick={() => setSelectedPlatform(plat)}
                  className={`min-h-[36px] flex items-center justify-center gap-1.5 rounded-lg text-xs font-black transition ${
                    activePlatform === plat
                      ? plat === 'YouTube'
                        ? 'bg-rose-600 text-white'
                        : 'bg-sky-600 text-white'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {plat === 'YouTube' ? <Tv size={13} /> : <Video size={13} />}
                  <span>{plat}</span>
                </button>
              ))}
            </div>

            {/* Backend-Supported Status Filter Tabs */}
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1.5 rounded-2xl border border-cyan-400/20 bg-[#0b1120] p-1.5">
              {(
                [
                  ['all', `All (${platformCampaigns.length})`],
                  ['running', `Active (${runningCamps.length})`],
                  ['pending_approval', `Pending (${pendingCamps.length})`],
                  ['paused', `Paused (${pausedCamps.length})`],
                  ['completed', `Done (${completedCamps.length})`],
                  ['rejected', `Rejected (${rejectedCamps.length})`],
                ] as [CampaignFilterTab, string][]
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setCampaignFilter(key)}
                  className={`min-h-[36px] rounded-xl px-1.5 text-[10.5px] font-black transition tabular-nums truncate ${
                    campaignFilter === key
                      ? 'bg-gradient-to-r from-cyan-500 to-blue-600 text-white shadow'
                      : 'text-slate-400 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {filteredCampaigns.length === 0 ? (
              <div className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 p-8 text-center space-y-2.5">
                <ListChecks size={30} className="mx-auto text-cyan-400/70" />
                <p className="text-sm font-black text-white">কোনো {activePlatform} ক্যাম্পেইন নেই</p>
                <p className="text-xs text-slate-400">
                  + New বাটনে ক্লিক করে আপনার প্রথম {activePlatform} ভিউ ক্যাম্পেইন শুরু করুন।
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {filteredCampaigns.map((camp) => {
                  const target = Math.max(1, camp.target_views || 10)
                  const delivered = Math.min(target, camp.delivered_views || 0)
                  const watchSec = camp.watch_duration_seconds || 30
                  const pct = Math.min(100, Math.round((delivered / target) * 100))
                  const statusMeta = getCampaignStatusMeta(camp.status)
                  const budget = getCampaignBudgetObj(camp)
                  const budgetTotal = Number(budget.total_points ?? camp.total_budget_points ?? 0)
                  const budgetUsed = Number(budget.used_points ?? 0)
                  const budgetRemaining = Number(
                    budget.remaining_points ?? Math.max(0, budgetTotal - budgetUsed)
                  )
                  const budgetRefunded = Number(budget.refunded_points ?? 0)

                  return (
                    <div
                      key={camp.id}
                      className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 backdrop-blur-md p-3.5 space-y-3 shadow-lg"
                    >
                      <div className="flex items-start gap-3">
                        <img
                          src={camp.verified_thumbnail_url || '/icons/referral-banner-hero.jpg'}
                          alt={camp.campaign_name}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                          }}
                          onClick={() => setDetailCampaign(camp)}
                          className="h-16 w-16 rounded-xl object-cover shrink-0 bg-slate-900 cursor-pointer border border-white/10"
                        />
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <h3
                              onClick={() => setDetailCampaign(camp)}
                              className="text-sm font-black text-white truncate cursor-pointer hover:text-cyan-300"
                            >
                              {camp.campaign_name}
                            </h3>
                            <span
                              className={`shrink-0 rounded-lg border px-2 py-0.5 text-[10px] font-black ${statusMeta.toneClass}`}
                            >
                              {statusMeta.label}
                            </span>
                          </div>
                          <p className="text-xs font-semibold text-slate-400 tabular-nums">
                            {watchSec}s • {delivered}/{target} Views
                          </p>
                          <div className="flex items-center gap-1.5 text-[11px] text-slate-400 font-mono">
                            <span className="truncate">ID: {camp.id}</span>
                            <button
                              type="button"
                              onClick={() => void handleCopyText(camp.id)}
                              className="text-slate-400 hover:text-white shrink-0"
                              aria-label="Copy Campaign ID"
                            >
                              {copiedId === camp.id ? (
                                <Check size={13} className="text-emerald-400" />
                              ) : (
                                <Copy size={13} />
                              )}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Budget / Used / Remaining Points Breakdown */}
                      <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/10 bg-[#080d18] p-2.5 text-center text-[11px] tabular-nums">
                        <div>
                          <p className="text-[10px] text-slate-400">Budget</p>
                          <p className="font-black text-white">{budgetTotal.toLocaleString('en-US')} pts</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400">Used</p>
                          <p className="font-black text-amber-300">{budgetUsed.toLocaleString('en-US')} pts</p>
                        </div>
                        <div>
                          <p className="text-[10px] text-slate-400">
                            {budgetRefunded > 0 ? 'Refunded' : 'Remaining'}
                          </p>
                          <p className="font-black text-cyan-300">
                            {(budgetRefunded > 0 ? budgetRefunded : budgetRemaining).toLocaleString('en-US')} pts
                          </p>
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs tabular-nums">
                          <span className="font-semibold text-slate-300">
                            {delivered} / {target} Views Delivered
                          </span>
                          <span className="font-black text-sky-400">{pct}%</span>
                        </div>
                        <div className="h-2.5 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-sky-500 to-cyan-400 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/10 text-xs">
                        <span className="text-slate-400">Created {formatRelativeTime(camp.created_at)}</span>

                        <button
                          type="button"
                          onClick={() => setDetailCampaign(camp)}
                          className="font-bold text-cyan-300 hover:underline"
                        >
                          Details →
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 5: SETTINGS (Matches Reference Settings Screen)             */}
        {/* ================================================================ */}
        {section === 'settings' && (
          <>
            <header className="pt-1">
              <h1 className="text-xl font-black text-white">Settings</h1>
              <p className="text-xs text-slate-400">Account, preferences &amp; security</p>
            </header>

            {/* Profile Summary Card */}
            <div className="flex items-center gap-3.5 rounded-2xl border border-white/10 bg-[#111622] p-4">
              <img
                src={profile?.avatar_url || '/icons/user-avatar.png'}
                alt={displayName}
                referrerPolicy="no-referrer"
                onError={(e) => {
                  e.currentTarget.src = '/icons/user-avatar.png'
                }}
                className="h-14 w-14 rounded-full object-cover border-2 border-rose-500/70 shrink-0"
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h2 className="text-base font-black text-white truncate">{displayName}</h2>
                  <CheckCircle2 size={15} className="fill-emerald-400 text-slate-950 shrink-0" />
                </div>
                <p className="text-xs text-slate-400 truncate">
                  {user?.email || profile?.phone || 'Verified Pocket Money Account'}
                </p>
              </div>
            </div>

            {/* WALLET & POINT BALANCE */}
            <div className="space-y-2">
              <p className="text-[11px] font-black tracking-wider text-slate-400 uppercase px-1">
                WALLET &amp; POINT BALANCE
              </p>
              <div className="rounded-2xl border border-white/10 bg-[#111622] divide-y divide-white/10">
                <button
                  type="button"
                  onClick={() => setSection('wallet')}
                  className="w-full flex items-center justify-between gap-3 p-3.5 text-left hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
                      <WalletIcon size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-white">Wallet &amp; Transactions</p>
                      <p className="text-[11px] text-slate-400 truncate">View double-entry ledger &amp; history</p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-500 shrink-0" />
                </button>

                <div className="flex items-center justify-between gap-3 p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-400">
                      <Crown size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-white">VIP Point Store</p>
                      <p className="text-[11px] text-slate-400 truncate">Buy points via Active or Bonus Balance</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSection('store')}
                    className="min-h-[34px] rounded-xl border border-indigo-400/50 bg-indigo-500/20 px-3 text-xs font-black text-indigo-200 hover:bg-indigo-500/30 transition shrink-0"
                  >
                    Top Up
                  </button>
                </div>
              </div>
            </div>

            {/* SUPPORT & SECURITY */}
            <div className="space-y-2">
              <p className="text-[11px] font-black tracking-wider text-slate-400 uppercase px-1">
                SUPPORT &amp; SECURITY
              </p>
              <div className="rounded-2xl border border-white/10 bg-[#111622] divide-y divide-white/10">
                <a
                  href={`mailto:${settings.support_email || 'support@hatkhoroch.app'}?subject=${encodeURIComponent(
                    'Pocket Money View Booster Support'
                  )}`}
                  className="w-full flex items-center justify-between gap-3 p-3.5 text-left hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-400">
                      <Mail size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-white">Email Support</p>
                      <p className="text-[11px] text-slate-400 truncate">
                        {settings.support_email || 'Send issue details to support team'}
                      </p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-500 shrink-0" />
                </a>

                <button
                  type="button"
                  onClick={() => {
                    const next = !compactMode
                    setCompactMode(next)
                    try {
                      window.localStorage.setItem('hk_media_compact_mode', next ? '1' : '0')
                    } catch {
                      // ignore
                    }
                    showBanner(next ? 'Compact Dark Mode enabled' : 'Standard Dark Mode enabled')
                  }}
                  className="w-full flex items-center justify-between gap-3 p-3.5 text-left hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-500/20 text-indigo-300">
                      <Moon size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-white">App Appearance</p>
                      <p className="text-[11px] text-slate-400">
                        {compactMode ? 'Compact Dark mode enabled' : 'Dark mode enabled'}
                      </p>
                    </div>
                  </div>
                  <div className="flex h-9 w-9 items-center justify-center rounded-full bg-indigo-500/25 text-indigo-300">
                    <Moon size={15} />
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setLegalModal('privacy')}
                  className="w-full flex items-center justify-between gap-3 p-3.5 text-left hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-slate-300">
                      <Shield size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-white">Privacy Policy</p>
                      <p className="text-[11px] text-slate-400">Data protection &amp; platform safety</p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-500 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setLegalModal('terms')}
                  className="w-full flex items-center justify-between gap-3 p-3.5 text-left hover:bg-white/[0.02] transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 text-slate-300">
                      <FileText size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-black text-white">Terms of Service</p>
                      <p className="text-[11px] text-slate-400">Usage rules &amp; platform conditions</p>
                    </div>
                  </div>
                  <ChevronRight size={16} className="text-slate-500 shrink-0" />
                </button>
              </div>
            </div>
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 6: WALLET & BALANCE (Matches Reference Wallet Screen)       */}
        {/* ================================================================ */}
        {section === 'wallet' && (
          <>
            <header className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSection('home')}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#121722] text-slate-200"
                  aria-label="Back"
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-black text-white truncate">Wallet &amp; Balance</h1>
                  <p className="text-[11px] text-slate-400 truncate">Double-Entry Real-time Ledger</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSection('store')}
                className="min-h-[38px] inline-flex items-center gap-1 rounded-full bg-amber-400 px-3.5 text-xs font-black text-slate-950 shadow-md hover:brightness-110 transition shrink-0"
              >
                <Plus size={14} className="stroke-[2.5]" />
                <span>Top Up</span>
              </button>
            </header>

            {/* Available Balance Hero Card */}
            <section className="rounded-2xl border border-white/10 bg-[#111622] p-4 space-y-4 shadow-xl">
              <div className="flex items-center justify-between">
                <span className="inline-flex items-center gap-1.5 text-[11px] font-black tracking-wider text-slate-300 uppercase">
                  <Coins size={15} className="text-amber-400" />
                  <span>AVAILABLE BALANCE</span>
                </span>
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  Live Sync
                </span>
              </div>

              <div className="flex items-baseline gap-2">
                <span className="text-4xl font-black text-white tabular-nums tracking-tight">
                  {summary.available_points.toLocaleString('en-US')}
                </span>
                <span className="text-xs font-black text-amber-400 uppercase">POINTS</span>
              </div>

              <div className="flex items-center justify-between border-t border-white/10 pt-3 text-xs tabular-nums">
                <div>
                  <p className="text-slate-400">Lifetime Earned</p>
                  <p className="mt-0.5 font-black text-emerald-400">
                    +{summary.lifetime_earned_points.toLocaleString('en-US')}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-slate-400">Lifetime Spent</p>
                  <p className="mt-0.5 font-black text-rose-400">
                    -{summary.used_points.toLocaleString('en-US')}
                  </p>
                </div>
              </div>

              {/* Platform-Isolated Points Summary (YouTube vs Facebook vs Store) */}
              <div className="grid grid-cols-3 gap-2 border-t border-white/10 pt-3 text-xs tabular-nums">
                <div className="rounded-xl border border-rose-500/25 bg-rose-950/20 px-2.5 py-2">
                  <p className="text-[10px] font-bold text-rose-300">YouTube Pts</p>
                  <p className="mt-0.5 font-black text-white">+{platformPointsStats.youtubeEarned.toLocaleString('en-US')}</p>
                  <p className="text-[9.5px] text-slate-400">Net: {platformPointsStats.youtubeNet.toLocaleString('en-US')}</p>
                </div>
                <div className="rounded-xl border border-sky-500/25 bg-sky-950/20 px-2.5 py-2">
                  <p className="text-[10px] font-bold text-sky-300">Facebook Pts</p>
                  <p className="mt-0.5 font-black text-white">+{platformPointsStats.facebookEarned.toLocaleString('en-US')}</p>
                  <p className="text-[9.5px] text-slate-400">Net: {platformPointsStats.facebookNet.toLocaleString('en-US')}</p>
                </div>
                <div className="rounded-xl border border-amber-500/25 bg-amber-950/20 px-2.5 py-2">
                  <p className="text-[10px] font-bold text-amber-300">VIP Store</p>
                  <p className="mt-0.5 font-black text-white">+{platformPointsStats.storePurchased.toLocaleString('en-US')}</p>
                  <p className="text-[9.5px] text-slate-400">Purchased</p>
                </div>
              </div>

              {/* Hat Khoroch Real Money Pools Summary */}
              <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-3 text-xs tabular-nums">
                <div className="rounded-xl bg-[#0b101b] px-3 py-2">
                  <p className="text-[10px] text-slate-400">Active Balance</p>
                  <p className="font-black text-white">{formatTakaFromPaisa(summary.active_balance_paisa)}</p>
                </div>
                <div className="rounded-xl bg-[#0b101b] px-3 py-2">
                  <p className="text-[10px] text-amber-300/90">Bonus Balance</p>
                  <p className="font-black text-amber-300">{formatTakaFromPaisa(summary.bonus_balance_paisa)}</p>
                </div>
              </div>
            </section>

            {/* Recent Transactions + Platform Filter Tabs */}
            <div className="space-y-2">
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xs font-black tracking-wider text-slate-400 uppercase">
                  POINTS HISTORY ({filteredPlatformTxs.length})
                </h2>
                {filteredPlatformTxs.length > 12 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTx((v) => !v)}
                    className="text-xs font-bold text-rose-400 hover:underline"
                  >
                    {showAllTx ? 'Show Less' : 'See All >'}
                  </button>
                )}
              </div>

              <div className="grid grid-cols-4 gap-1.5 rounded-2xl border border-white/10 bg-[#0d121c] p-1 text-[11px]">
                {(
                  [
                    ['all', 'সবগুলো'],
                    ['YouTube', 'YouTube'],
                    ['Facebook', 'Facebook'],
                    ['Shared', 'VIP Store'],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setTxPlatformFilter(id)}
                    className={`rounded-xl py-1.5 font-black transition ${
                      txPlatformFilter === id
                        ? id === 'YouTube'
                          ? 'bg-rose-500 text-white shadow'
                          : id === 'Facebook'
                            ? 'bg-sky-500 text-white shadow'
                            : id === 'Shared'
                              ? 'bg-amber-400 text-slate-950 shadow'
                              : 'bg-cyan-400 text-slate-950 shadow'
                        : 'text-slate-400 hover:text-white'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {displayedTxs.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-[#111622] p-6 text-center text-xs text-slate-400">
                {txPlatformFilter === 'all'
                  ? 'এখনো কোনো পয়েন্ট লেনদেন হয়নি। ভিডিও দেখে বা VIP Point Store থেকে পয়েন্ট সংগ্রহ করুন।'
                  : `${txPlatformFilter === 'Shared' ? 'VIP Store' : txPlatformFilter}-এ এখনো কোনো পয়েন্ট লেনদেন নেই।`}
              </div>
            ) : (
              <div className="space-y-2.5">
                {displayedTxs.map((tx) => {
                  const isPos = tx.points_delta >= 0
                  const tagLabel =
                    tx.tx_type === 'package_purchase'
                      ? 'TOP UP'
                      : isPos
                        ? 'REWARD'
                        : 'SPEND'
                  const tagCls =
                    tx.tx_type === 'package_purchase'
                      ? 'bg-indigo-500/20 text-indigo-300'
                      : isPos
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'

                  return (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setSelectedTxReceipt(tx)}
                      className="w-full flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#111622] p-3.5 text-left hover:border-white/25 transition"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
                            isPos ? 'bg-emerald-500/15 text-emerald-400' : 'bg-rose-500/15 text-rose-400'
                          }`}
                        >
                          <Coins size={18} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-black ${tagCls}`}>
                              {tagLabel}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              #{tx.id.slice(0, 7).toUpperCase()}
                            </span>
                          </div>
                          <p className="mt-1 text-xs font-black text-white truncate">{tx.description}</p>
                          <p className="mt-0.5 text-[10px] text-slate-400">
                            {formatRelativeTime(tx.created_at)} · {tx.platform}
                          </p>
                        </div>
                      </div>

                      <div className="text-right shrink-0">
                        <p
                          className={`text-sm font-black tabular-nums ${
                            isPos ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {isPos ? `+${tx.points_delta}` : tx.points_delta}
                        </p>
                        <p className="text-[10px] text-slate-400">Receipt &gt;</p>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </>
        )}

        {/* ================================================================ */}
        {/* VIEW 7: VIP POINT STORE (Matches Reference VIP Coin Store)       */}
        {/* ================================================================ */}
        {section === 'store' && (
          <>
            <header className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setSection('home')}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#121722] text-slate-200"
                  aria-label="Back"
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-black text-white truncate">VIP Point Store</h1>
                  <p className="text-[11px] text-slate-400 truncate">Active অথবা Bonus Balance দিয়ে কিনুন</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setSection('wallet')}
                className="min-h-[38px] inline-flex items-center gap-1.5 rounded-full border border-amber-400/60 bg-amber-500/15 px-3 text-xs font-black text-amber-300 tabular-nums shrink-0"
              >
                <Coins size={14} className="text-amber-400" />
                <span>{summary.available_points.toLocaleString('en-US')}</span>
              </button>
            </header>

            {/* Hero Promo Banner */}
            <section className="rounded-2xl border border-cyan-400/35 bg-gradient-to-r from-[#0d1d38] via-[#0e172c] to-[#0d1220] p-4 flex items-center justify-between gap-3 shadow-lg">
              <div className="space-y-1 min-w-0">
                <h2 className="text-base font-black text-white">Fast-Track Your Channel Views</h2>
                <p className="text-xs text-cyan-100/85 leading-relaxed">
                  Admin-নির্ধারিত প্যাকেজ · Active ({formatTakaFromPaisa(summary.active_balance_paisa)}) বা Bonus (
                  {formatTakaFromPaisa(summary.bonus_balance_paisa)})
                </p>
              </div>
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-amber-400/20 border border-amber-400/40 text-amber-300">
                <Crown size={22} />
              </div>
            </section>

            {/* Point Package Rows */}
            <div className="space-y-2.5">
              {pointPackages.length === 0 ? (
                <div className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 p-6 text-center space-y-2">
                  <Crown size={26} className="mx-auto text-amber-300/70" />
                  <p className="text-xs font-black text-white">এই মুহূর্তে কোনো সক্রিয় পয়েন্ট প্যাকেজ নেই</p>
                  <p className="text-[11px] text-slate-400">
                    অ্যাডমিন প্যানেল থেকে নতুন পয়েন্ট প্যাকেজ সক্রিয় করলে এখানে দেখা যাবে।
                  </p>
                </div>
              ) : (
                pointPackages.map((pkg, idx) => {
                  const TierIcon = getPackageTierIcon(idx)
                  const ribbon = getPackageRibbon(pkg, idx)
                  const totalPts = pkg.points + pkg.bonus_points
                  const estViews = Math.max(1, Math.floor(totalPts / 30))
                  const timesPurchased = packagePurchaseCountMap[pkg.id] || 0
                  const canAffordWithActive = summary.active_balance_paisa >= pkg.price_paisa
                  const canAffordWithBonus = summary.bonus_balance_paisa >= pkg.price_paisa
                  const canAffordPackage = canAffordWithActive || canAffordWithBonus

                  return (
                    <div
                      key={pkg.id}
                      className={`relative overflow-hidden rounded-2xl border p-3.5 flex items-center justify-between gap-3 backdrop-blur-md ${
                        ribbon
                          ? 'border-cyan-400/45 bg-gradient-to-r from-[#101c36] to-[#0c1322]'
                          : 'border-cyan-400/20 bg-[#0d1424]/90'
                      }`}
                    >
                      {ribbon && (
                        <span
                          className={`absolute top-0 right-0 rounded-bl-xl px-2.5 py-0.5 text-[9px] font-black tracking-wider ${ribbon.cls}`}
                        >
                          {ribbon.label}
                        </span>
                      )}

                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/10 border border-cyan-400/30 text-amber-300">
                          <TierIcon size={20} />
                        </div>
                        <div className="min-w-0 space-y-1">
                          <p className="text-xs font-bold text-slate-200 truncate">{pkg.name}</p>
                          <div className="flex items-baseline gap-1.5 flex-wrap">
                            <span className="text-base font-black text-white tabular-nums">
                              {pkg.points.toLocaleString('en-US')} pts
                            </span>
                            {pkg.bonus_points > 0 && (
                              <span className="text-xs font-black text-emerald-400 tabular-nums">
                                +{pkg.bonus_points.toLocaleString('en-US')} Bonus
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-slate-400 tabular-nums">
                            {pkg.tagline || `মোট ${totalPts.toLocaleString('en-US')} pts · ~${estViews.toLocaleString('en-US')} views`}
                          </p>
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <span
                              className={`rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${
                                canAffordPackage
                                  ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                                  : 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                              }`}
                            >
                              {canAffordPackage ? 'ক্রয়ের জন্য প্রস্তুত' : 'ব্যালেন্স কম'}
                            </span>
                            {timesPurchased > 0 && (
                              <span className="rounded-md border border-cyan-400/40 bg-cyan-500/15 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                                কেনা হয়েছে ({timesPurchased}x)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <button
                        type="button"
                        onClick={() => openCheckoutModal(pkg)}
                        className="min-h-[42px] shrink-0 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 px-4 text-xs font-black text-white shadow-md hover:brightness-110 active:scale-95 transition tabular-nums"
                      >
                        {formatTakaFromPaisa(pkg.price_paisa)}
                      </button>
                    </div>
                  )
                })
              )}
            </div>

            <button
              type="button"
              onClick={() => navigate('/wallet?tab=deposit')}
              className="min-h-[44px] w-full flex items-center justify-center gap-2 rounded-2xl border border-amber-400/40 bg-amber-500/10 text-xs font-black text-amber-300 hover:bg-amber-500/20 transition"
            >
              <WalletIcon size={15} />
              <span>অ্যাড মানি করুন (Add Money to Wallet)</span>
            </button>

            {/* Point Purchase History inside VIP Store */}
            <section className="rounded-2xl border border-cyan-400/20 bg-[#0d1424]/90 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black tracking-wider text-cyan-200 uppercase">
                  পয়েন্ট ক্রয়ের ইতিহাস ({storePurchaseTxs.length})
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setTxPlatformFilter('Shared')
                    setSection('wallet')
                  }}
                  className="text-[11px] font-bold text-cyan-300 hover:underline"
                >
                  সব লেনদেন দেখুন →
                </button>
              </div>
              {storePurchaseTxs.length === 0 ? (
                <p className="text-[11px] text-slate-400">এখনো VIP Point Store থেকে কোনো প্যাকেজ কেনা হয়নি।</p>
              ) : (
                <div className="space-y-2">
                  {storePurchaseTxs.slice(0, 5).map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setSelectedTxReceipt(tx)}
                      className="w-full flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#080d18] px-3 py-2 text-left hover:border-cyan-400/40 transition"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-white truncate">{tx.description}</p>
                        <p className="text-[10px] text-slate-400">{formatRelativeTime(tx.created_at)}</p>
                      </div>
                      <span className="shrink-0 text-xs font-black text-emerald-400 tabular-nums">
                        +{tx.points_delta.toLocaleString('en-US')} pts
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </div>

      {/* ==================================================================== */}
      {/* VIEW BOOSTER 5-TAB FIXED BOTTOM BAR                                  */}
      {/* ==================================================================== */}
      <nav
        aria-label="View Booster Navigation"
        className="fixed bottom-0 inset-x-0 z-40 border-t border-white/10 bg-[#0d111a]/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]"
      >
        <div className="mx-auto grid max-w-[520px] grid-cols-5 items-end px-2 py-1.5">
          <button
            type="button"
            onClick={() => setSection('home')}
            className={`min-h-[46px] flex flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold transition ${
              section === 'home' || section === 'wallet' || section === 'store'
                ? 'text-rose-400'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <HomeIcon size={18} />
            <span>Home</span>
          </button>

          <button
            type="button"
            onClick={() => openGuardedSection('watch')}
            className={`min-h-[46px] flex flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold transition ${
              section === 'watch' ? 'text-rose-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Play size={18} />
            <span>Watch</span>
          </button>

          <div className="flex flex-col items-center justify-end -mt-5">
            <button
              type="button"
              onClick={() => openGuardedSection('create')}
              aria-label="Create Campaign"
              className={`flex h-13 w-13 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500 to-red-600 text-white shadow-[0_6px_22px_rgba(244,63,94,0.45)] border-2 border-[#0d111a] active:scale-95 transition ${
                section === 'create' ? 'ring-2 ring-rose-300' : ''
              }`}
            >
              <Plus size={24} className="stroke-[2.5]" />
            </button>
            <span
              className={`mt-1 text-[11px] font-black ${
                section === 'create' ? 'text-rose-400' : 'text-white'
              }`}
            >
              Create
            </span>
          </div>

          <button
            type="button"
            onClick={() => setSection('campaigns')}
            className={`min-h-[46px] flex flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold transition ${
              section === 'campaigns' ? 'text-rose-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <ListChecks size={18} />
            <span>Campaigns</span>
          </button>

          <button
            type="button"
            onClick={() => setSection('settings')}
            className={`min-h-[46px] flex flex-col items-center justify-center gap-1 rounded-xl text-[11px] font-bold transition ${
              section === 'settings' ? 'text-rose-400' : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <SettingsIcon size={18} />
            <span>Settings</span>
          </button>
        </div>
      </nav>

      {/* ==================================================================== */}
      {/* DUAL-BALANCE CHECKOUT MODAL (VIP POINT STORE)                        */}
      {/* ==================================================================== */}
      {checkoutPkg && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border-2 border-cyan-400/60 bg-[#0c1220] p-4 space-y-3.5 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <div>
                <h3 className="text-sm font-black text-white">পয়েন্ট প্যাকেজ ক্রয় নিশ্চিত করুন</h3>
                <p className="text-[11px] text-cyan-300 tabular-nums">
                  {checkoutPkg.name} · {(checkoutPkg.points + checkoutPkg.bonus_points).toLocaleString('en-US')} পয়েন্ট ·{' '}
                  {formatTakaFromPaisa(checkoutPkg.price_paisa)}
                </p>
              </div>
              <button
                type="button"
                disabled={purchasingPkg}
                onClick={closeCheckoutModal}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200 disabled:opacity-40"
              >
                <X size={15} />
              </button>
            </div>

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-200">কোন ব্যালেন্স থেকে পেমেন্ট করবেন তা নির্বাচন করুন:</p>

              <button
                type="button"
                disabled={purchasingPkg}
                onClick={() => setBalanceSource('active')}
                className={`w-full rounded-xl border p-3 text-left transition flex items-center justify-between ${
                  balanceSource === 'active'
                    ? 'border-cyan-400 bg-cyan-500/15'
                    : 'border-white/15 bg-[#070b14]'
                }`}
              >
                <div>
                  <p className="text-xs font-black text-white">Active Balance (কারেন্ট ব্যালেন্স)</p>
                  <p className="text-[11px] text-slate-300 tabular-nums">
                    উপলব্ধ: {formatTakaFromPaisa(summary.active_balance_paisa)}
                  </p>
                </div>
                <span
                  className={`text-[11px] font-black ${
                    summary.active_balance_paisa >= checkoutPkg.price_paisa ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {summary.active_balance_paisa >= checkoutPkg.price_paisa ? 'পর্যাপ্ত আছে' : 'অপর্যাপ্ত'}
                </span>
              </button>

              <button
                type="button"
                disabled={purchasingPkg}
                onClick={() => setBalanceSource('bonus')}
                className={`w-full rounded-xl border p-3 text-left transition flex items-center justify-between ${
                  balanceSource === 'bonus'
                    ? 'border-amber-400 bg-amber-500/15'
                    : 'border-white/15 bg-[#070b14]'
                }`}
              >
                <div>
                  <p className="text-xs font-black text-amber-200">Bonus Balance (বোনাস / রেফার ব্যালেন্স)</p>
                  <p className="text-[11px] text-slate-300 tabular-nums">
                    উপলব্ধ: {formatTakaFromPaisa(summary.bonus_balance_paisa)}
                  </p>
                </div>
                <span
                  className={`text-[11px] font-black ${
                    summary.bonus_balance_paisa >= checkoutPkg.price_paisa ? 'text-emerald-300' : 'text-rose-300'
                  }`}
                >
                  {summary.bonus_balance_paisa >= checkoutPkg.price_paisa ? 'পর্যাপ্ত আছে' : 'অপর্যাপ্ত'}
                </span>
              </button>

              <p className="text-[10.5px] text-slate-400 leading-relaxed">
                বিজনেস নিয়ম: Active ও Bonus ব্যালেন্স একত্রিত করা হয় না; নির্বাচিত একটি ব্যালেন্স থেকেই পূর্ণ মূল্য পরিশোধ করতে হবে।
              </p>
            </div>

            {summary.active_balance_paisa < checkoutPkg.price_paisa &&
            summary.bonus_balance_paisa < checkoutPkg.price_paisa ? (
              <div className="rounded-xl border border-rose-400/50 bg-rose-500/15 p-3 space-y-2.5 text-center">
                <p className="text-xs font-bold text-rose-200">
                  আপনার Active Balance এবং Bonus Balance — কোনোটিতেই পর্যাপ্ত টাকা নেই। পয়েন্ট কিনতে অনুগ্রহ করে প্রথমে অ্যাড মানি করুন।
                </p>
                <button
                  type="button"
                  onClick={() => {
                    closeCheckoutModal()
                    navigate('/wallet?tab=deposit')
                  }}
                  className="min-h-[44px] w-full rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 text-xs font-black text-slate-950"
                >
                  অ্যাড মানি করুন (Add Money)
                </button>
              </div>
            ) : (
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={purchasingPkg}
                  onClick={closeCheckoutModal}
                  className="min-h-[44px] flex-1 rounded-xl border border-white/20 text-xs font-bold text-slate-300 disabled:opacity-40"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={
                    purchasingPkg ||
                    (balanceSource === 'active'
                      ? summary.active_balance_paisa < checkoutPkg.price_paisa
                      : summary.bonus_balance_paisa < checkoutPkg.price_paisa)
                  }
                  onClick={() => void handleConfirmPurchase()}
                  className="min-h-[44px] flex-1 rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 text-xs font-black text-slate-950 disabled:opacity-50"
                >
                  {purchasingPkg ? 'সম্পন্ন হচ্ছে…' : 'ক্রয় নিশ্চিত করুন'}
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* CAMPAIGN DETAILS MODAL                                               */}
      {/* ==================================================================== */}
      {detailCampaign && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border border-cyan-400/30 bg-[#0d1424] p-4 space-y-3 shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-black text-white">Campaign Details</h3>
                <span
                  className={`rounded-md border px-2 py-0.5 text-[10px] font-black ${
                    getCampaignStatusMeta(detailCampaign.status).toneClass
                  }`}
                >
                  {getCampaignStatusMeta(detailCampaign.status).label}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setDetailCampaign(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200"
              >
                <X size={15} />
              </button>
            </div>
            <img
              src={detailCampaign.verified_thumbnail_url || '/icons/referral-banner-hero.jpg'}
              alt={detailCampaign.campaign_name}
              referrerPolicy="no-referrer"
              className="w-full h-36 rounded-xl object-cover bg-slate-900"
            />
            <div className="space-y-1.5 text-xs">
              <p className="font-black text-white text-sm">{detailCampaign.campaign_name}</p>
              {detailCampaign.description && (
                <p className="text-[11px] text-slate-300 leading-relaxed">{detailCampaign.description}</p>
              )}
              <p className="text-slate-300 select-none">
                {detailCampaign.platform === 'Facebook' ? 'প্রোফাইল / পেজ: ' : 'চ্যানেল: '}
                <span className="font-bold text-white">{detailCampaign.verified_channel_or_page}</span>
              </p>
              <p className="text-cyan-300 font-bold">
                {detailCampaign.platform} · {detailCampaign.watch_duration_seconds || 30}s ×{' '}
                {detailCampaign.target_views || 10} Views
              </p>
              <p className="text-slate-300 tabular-nums">
                Delivered: {detailCampaign.delivered_views || 0} / {detailCampaign.target_views || 10} Views
              </p>
              {(() => {
                const b = getCampaignBudgetObj(detailCampaign)
                return (
                  <div className="grid grid-cols-3 gap-2 rounded-xl border border-white/10 bg-[#080d18] p-2.5 text-center text-[11px] tabular-nums">
                    <div>
                      <p className="text-[10px] text-slate-400">Budget</p>
                      <p className="font-black text-white">{b.total_points.toLocaleString('en-US')} pts</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400">Used</p>
                      <p className="font-black text-amber-300">{b.used_points.toLocaleString('en-US')} pts</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-400">
                        {b.refunded_points > 0 ? 'Refunded' : 'Remaining'}
                      </p>
                      <p className="font-black text-cyan-300">
                        {(b.refunded_points > 0 ? b.refunded_points : b.remaining_points).toLocaleString('en-US')} pts
                      </p>
                    </div>
                  </div>
                )
              })()}
            </div>
            <div className="rounded-xl border border-white/10 bg-[#090d16] px-3 py-2 text-[11px] text-slate-300">
              চলমান ক্যাম্পেইন শেষ না হওয়া পর্যন্ত ইউজার নিজে বাতিল বা পয়েন্ট রিফান্ড করতে পারবেন না (শুধুমাত্র অ্যাডমিন নিয়ন্ত্রিত)।
            </div>
            <div className="flex items-center gap-1.5 rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-3 py-2 text-[11px] select-none">
              <span className="font-bold text-slate-300 shrink-0">ভিডিও লিংক:</span>
              <span className="font-mono text-cyan-200 truncate">
                {formatCompactVideoLink(detailCampaign.video_url, detailCampaign.platform)}
              </span>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* TRANSACTION RECEIPT MODAL                                            */}
      {/* ==================================================================== */}
      {selectedTxReceipt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#111622] p-4 space-y-3 text-xs shadow-2xl">
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h3 className="text-sm font-black text-white">Transaction Receipt</h3>
              <button
                type="button"
                onClick={() => setSelectedTxReceipt(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200"
              >
                <X size={15} />
              </button>
            </div>
            <div className="space-y-1.5">
              <p className="text-slate-400">Receipt ID: #{selectedTxReceipt.id.toUpperCase()}</p>
              <p className="font-bold text-white">{selectedTxReceipt.description}</p>
              <p className="text-slate-300">Platform: {selectedTxReceipt.platform}</p>
              <p className="text-slate-300">
                Points:{' '}
                <span className="font-black text-amber-300 tabular-nums">
                  {selectedTxReceipt.points_delta >= 0
                    ? `+${selectedTxReceipt.points_delta}`
                    : selectedTxReceipt.points_delta}{' '}
                  pts
                </span>
              </p>
              <p className="text-slate-400">
                Date: {new Date(selectedTxReceipt.created_at).toLocaleString('en-US')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSelectedTxReceipt(null)}
              className="min-h-[42px] w-full rounded-xl bg-rose-600 text-xs font-black text-white"
            >
              Close
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* REPORT VIDEO MODAL                                                   */}
      {/* ==================================================================== */}
      {reportTargetVideo && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md">
          <form
            onSubmit={handleReportVideo}
            className="w-full max-w-md rounded-2xl border-2 border-rose-400/60 bg-[#111622] p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">Report Broken Video</h3>
              <button
                type="button"
                onClick={() => setReportTargetVideo(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200"
              >
                <X size={15} />
              </button>
            </div>
            <p className="text-xs text-slate-300">{reportTargetVideo.title}</p>
            <textarea
              rows={3}
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              placeholder="ভিডিওতে কী সমস্যা দেখেছেন তা লিখুন…"
              className="w-full rounded-xl border border-rose-400/40 bg-[#090d16] p-3 text-xs text-white"
              required
            />
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] w-full rounded-xl bg-rose-600 text-xs font-black text-white"
            >
              {busy ? 'Sending…' : 'Submit Report'}
            </button>
          </form>
        </div>
      )}

      {/* ==================================================================== */}
      {/* LEGAL / PRIVACY / TERMS MODAL                                        */}
      {/* ==================================================================== */}
      {legalModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md">
          <div className="w-full max-w-md rounded-2xl border border-white/15 bg-[#111622] p-4 space-y-3 text-xs text-slate-200">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-black text-white">
                {legalModal === 'privacy' ? 'Privacy Policy' : 'Terms of Service'}
              </h3>
              <button
                type="button"
                onClick={() => setLegalModal(null)}
                className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/10 text-slate-200"
              >
                <X size={15} />
              </button>
            </div>
            <div className="space-y-2 max-h-64 overflow-y-auto text-[11px] text-slate-300 leading-relaxed">
              <p>১. YouTube এবং Facebook দুটি আলাদা প্ল্যাটফর্ম হিসেবে পরিচালিত হয়।</p>
              <p>২. ভিডিও দেখে অর্জিত পয়েন্ট (১ সেকেন্ড = ১ পয়েন্ট) সরাসরি আপনার পয়েন্ট ওয়ালেটে যোগ হয়।</p>
              <p>
                ৩. VIP Point Store থেকে Active Balance বা Bonus Balance ব্যবহার করে পয়েন্ট কিনতে পারবেন। চলমান ক্যাম্পেইন শেষ না হওয়া পর্যন্ত ইউজার নিজে বাতিল করতে পারবেন না; শুধুমাত্র অ্যাডমিন কোনো ক্যাম্পেইন বাতিল বা রিজেক্ট করলে অব্যবহৃত পয়েন্ট ফেরত পাবেন।
              </p>
            </div>
            <button
              type="button"
              onClick={() => setLegalModal(null)}
              className="min-h-[42px] w-full rounded-xl bg-rose-600 text-xs font-black text-white"
            >
              Understood
            </button>
          </div>
        </div>
      )}
      <ActivationModal
        isOpen={showActivationModal}
        bonusBalancePaisa={summary.bonus_balance_paisa}
        onRequestAddMoney={() => {
          setShowActivationModal(false)
          navigate('/wallet?tab=deposit')
        }}
        onClose={() => setShowActivationModal(false)}
        onSuccess={() => {
          setShowActivationModal(false)
          void refreshProfile()
          void loadHubData()
        }}
      />
    </Layout>
  )
}
