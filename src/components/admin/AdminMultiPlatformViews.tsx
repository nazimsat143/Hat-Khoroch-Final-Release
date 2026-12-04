import { useEffect, useMemo, useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Check,
  CheckCircle2,
  Clipboard,
  Clock,
  Coins,
  Copy,
  Crown,
  Edit3,
  ExternalLink,
  Eye,
  FileText,
  Flag,
  Layers,
  Link2,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Rocket,
  Search,
  Settings,
  ShieldCheck,
  Sliders,
  Trash2,
  Tv,
  Users,
  Video,
  X,
  XCircle,
} from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  formatTakaFromPaisa,
  getCampaignStatusMeta,
  sanitizePlatformLaunchUrl,
  translateMultiPlatformError,
  verifyMediaLinkByPlatform,
} from '../../lib/multiPlatform'
import type {
  CreatorCampaign,
  MediaPlatform,
  PlatformCategory,
  PlatformSettings,
  PlatformVideo,
  PointPackage,
  PointRewardRule,
  PointTransaction,
  UserPointWallet,
  VideoWatchSession,
} from '../../types'

type Row = Record<string, any>

export interface AdminMultiPlatformProps {
  client: SupabaseClient
  users: Row[]
  walletsList: Row[]
  platformCategories: PlatformCategory[]
  platformSettings: PlatformSettings[]
  pointRewardRules: PointRewardRule[]
  platformVideos: PlatformVideo[]
  videoWatchSessions: VideoWatchSession[]
  userPointWallets: UserPointWallet[]
  pointTransactions: PointTransaction[]
  pointPackages: PointPackage[]
  creatorCampaigns: CreatorCampaign[]
  videoReports: Row[]
  auditLogs?: Row[]
  busy: boolean
  setBusy: (b: boolean) => void
  setNotice: (msg: string) => void
  loadData: () => Promise<void>
}

interface LocalFeedback {
  text: string
  tone: 'success' | 'error'
}

function isMissingRpcError(err: any): boolean {
  const msg = String(err?.message || err || '')
  return /could not find the function|does not exist|schema cache/i.test(msg)
}

function formatAdminDateTime(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('bn-BD', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function getReportStatusMeta(status: string): { label: string; toneClass: string } {
  switch (status) {
    case 'reviewed':
      return { label: 'সমাধানকৃত', toneClass: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300' }
    case 'dismissed':
      return { label: 'খারিজকৃত', toneClass: 'border-slate-400/40 bg-slate-500/15 text-slate-300' }
    default:
      return { label: 'অপেক্ষমান (Open)', toneClass: 'border-rose-400/40 bg-rose-500/20 text-rose-200' }
  }
}

// ============================================================================
// 1. PLATFORM-SCOPED ADMIN VIEW (YouTube Management OR Facebook Management)
// ============================================================================
export function PlatformAdminView({
  platform,
  props,
}: {
  platform: MediaPlatform
  props: AdminMultiPlatformProps
}) {
  const {
    client,
    users,
    platformCategories,
    platformSettings,
    pointRewardRules,
    platformVideos,
    videoWatchSessions,
    creatorCampaigns,
    videoReports,
    auditLogs = [],
    busy,
    setBusy,
    setNotice,
    loadData,
  } = props

  const [subTab, setSubTab] = useState<'campaigns' | 'videos' | 'watches' | 'reports' | 'settings'>('campaigns')
  const [activeActionKey, setActiveActionKey] = useState<string | null>(null)
  const [localFeedback, setLocalFeedback] = useState<LocalFeedback | null>(null)
  const [confirmRemoveCampaignId, setConfirmRemoveCampaignId] = useState<string | null>(null)
  const [confirmRemoveVideoId, setConfirmRemoveVideoId] = useState<string | null>(null)
  const [hiddenCampaignIds, setHiddenCampaignIds] = useState<Record<string, boolean>>({})
  const [hiddenVideoIds, setHiddenVideoIds] = useState<Record<string, boolean>>({})
  const [copiedLinkId, setCopiedLinkId] = useState<string | null>(null)

  // List filters
  const [campStatusFilter, setCampStatusFilter] = useState<string>('all')
  const [videoStatusFilter, setVideoStatusFilter] = useState<'all' | 'active' | 'paused' | 'removed'>('all')
  const [videoSearch, setVideoSearch] = useState('')
  const [watchStatusFilter, setWatchStatusFilter] = useState<string>('all')
  const [watchNotes, setWatchNotes] = useState<Record<string, string>>({})
  const [reportStatusFilter, setReportStatusFilter] = useState<'all' | 'open' | 'reviewed' | 'dismissed'>('all')
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({})

  // Admin Campaign Studio Form (Works identically for YouTube & Facebook)
  const [showCampStudio, setShowCampStudio] = useState(true)
  const [campUrl, setCampUrl] = useState('')
  const [campTitle, setCampTitle] = useState('')
  const [campChannel, setCampChannel] = useState('')
  const [campThumb, setCampThumb] = useState('')
  const [campExternalId, setCampExternalId] = useState('')
  const [campCategoryId, setCampCategoryId] = useState('')
  const [campDescription, setCampDescription] = useState('')
  const [campTargetViews, setCampTargetViews] = useState('100')
  const [campWatchSec, setCampWatchSec] = useState('30')
  const [campPointsPerView, setCampPointsPerView] = useState('30')
  const [campCustomPoints, setCampCustomPoints] = useState(false)
  const [campDurationDays, setCampDurationDays] = useState('30')
  const [campVerified, setCampVerified] = useState(false)
  const [campVerifying, setCampVerifying] = useState(false)

  // Add New Video Form
  const [vidUrl, setVidUrl] = useState('')
  const [vidTitle, setVidTitle] = useState('')
  const [vidChannel, setVidChannel] = useState('')
  const [vidThumb, setVidThumb] = useState('')
  const [vidExternalId, setVidExternalId] = useState('')
  const [vidCatId, setVidCatId] = useState('')
  const [vidDescription, setVidDescription] = useState('')
  const [vidMinWatch, setVidMinWatch] = useState('30')
  const [vidPoints, setVidPoints] = useState('30')
  const [vidStatus, setVidStatus] = useState<'active' | 'paused'>('active')
  const [vidCustomPoints, setVidCustomPoints] = useState(false)
  const [vidVerified, setVidVerified] = useState(false)
  const [vidMethod, setVidMethod] = useState('manual')
  const [verifying, setVerifying] = useState(false)

  // Edit Existing Video State
  const [editingVideoId, setEditingVideoId] = useState<string | null>(null)
  const [editVidUrl, setEditVidUrl] = useState('')
  const [editVidTitle, setEditVidTitle] = useState('')
  const [editVidChannel, setEditVidChannel] = useState('')
  const [editVidThumb, setEditVidThumb] = useState('')
  const [editVidExternalId, setEditVidExternalId] = useState('')
  const [editVidCatId, setEditVidCatId] = useState('')
  const [editVidDescription, setEditVidDescription] = useState('')
  const [editVidMinWatch, setEditVidMinWatch] = useState('30')
  const [editVidPoints, setEditVidPoints] = useState('30')
  const [editVidStatus, setEditVidStatus] = useState<'active' | 'paused' | 'removed'>('active')
  const [editVidFeatured, setEditVidFeatured] = useState(true)
  const [editVidVerified, setEditVidVerified] = useState(true)
  const [editVerifying, setEditVerifying] = useState(false)

  // New / Edit Category Form
  const [catName, setCatName] = useState('')
  const [catDesc, setCatDesc] = useState('')
  const [editingCatId, setEditingCatId] = useState<string | null>(null)
  const [editCatName, setEditCatName] = useState('')
  const [editCatDesc, setEditCatDesc] = useState('')

  // Inline Platform Reward Rule Quick Edit
  const [editingPlatformRuleId, setEditingPlatformRuleId] = useState<string | null>(null)
  const [editRulePoints, setEditRulePoints] = useState('20')
  const [editRuleMinWatch, setEditRuleMinWatch] = useState('30')
  const [editRuleDailyLimit, setEditRuleDailyLimit] = useState('20')
  const [editRuleActive, setEditRuleActive] = useState(true)

  const pushFeedback = (text: string, tone: 'success' | 'error' = 'success') => {
    setLocalFeedback({ text, tone })
    setNotice(text)
  }

  async function handleCopyVideoLink(copyKey: string, rawUrl: string) {
    const cleanUrl = (rawUrl || '').trim()
    if (!cleanUrl) {
      pushFeedback('কপি করার জন্য কোনো ভিডিও লিংক পাওয়া যায়নি।', 'error')
      return
    }
    let copied = false
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(cleanUrl)
        copied = true
      }
    } catch {
      copied = false
    }
    if (!copied) {
      try {
        const ta = document.createElement('textarea')
        ta.value = cleanUrl
        ta.setAttribute('readonly', '')
        ta.className = 'fixed opacity-0 pointer-events-none'
        document.body.appendChild(ta)
        ta.select()
        ta.setSelectionRange(0, cleanUrl.length)
        copied = document.execCommand('copy')
        document.body.removeChild(ta)
      } catch {
        copied = false
      }
    }
    if (copied) {
      setCopiedLinkId(copyKey)
      window.setTimeout(() => {
        setCopiedLinkId((prev) => (prev === copyKey ? null : prev))
      }, 2000)
      pushFeedback(`${platform} ভিডিও লিংক কপি হয়েছে!`, 'success')
    } else {
      pushFeedback('লিংক কপি করা যায়নি — লিংক চেপে ধরে কপি করুন।', 'error')
    }
  }

  // Platform Settings Editor State
  const currentPs = useMemo(
    () =>
      platformSettings.find((s) => s.platform === platform) || {
        platform,
        is_enabled: true,
        auto_play_default: true,
        countdown_seconds: 12,
        min_watch_seconds: 30,
        min_campaign_points: 100,
        max_campaign_points: 1000000,
        allow_campaign_creation: true,
        require_link_verification: true,
        placement_options: [`${platform} Watch Feed`, 'Recommended Next'],
        policy_notice: '',
      },
    [platformSettings, platform]
  )

  const [psEnabled, setPsEnabled] = useState(currentPs.is_enabled)
  const [psAutoPlay, setPsAutoPlay] = useState(currentPs.auto_play_default)
  const [psCountdown, setPsCountdown] = useState(String(currentPs.countdown_seconds))
  const [psMinWatch, setPsMinWatch] = useState(String(currentPs.min_watch_seconds))
  const [psMinCamp, setPsMinCamp] = useState(String(currentPs.min_campaign_points))
  const [psMaxCamp, setPsMaxCamp] = useState(String(currentPs.max_campaign_points))
  const [psAllowCreate, setPsAllowCreate] = useState(currentPs.allow_campaign_creation)
  const [psRequireVerify, setPsRequireVerify] = useState(currentPs.require_link_verification)
  const [psPolicy, setPsPolicy] = useState(currentPs.policy_notice)

  useEffect(() => {
    setPsEnabled(currentPs.is_enabled)
    setPsAutoPlay(currentPs.auto_play_default)
    setPsCountdown(String(currentPs.countdown_seconds))
    setPsMinWatch(String(currentPs.min_watch_seconds))
    setPsMinCamp(String(currentPs.min_campaign_points))
    setPsMaxCamp(String(currentPs.max_campaign_points))
    setPsAllowCreate(currentPs.allow_campaign_creation)
    setPsRequireVerify(currentPs.require_link_verification)
    setPsPolicy(currentPs.policy_notice || '')
  }, [currentPs])

  const scopedCategories = useMemo(
    () => platformCategories.filter((c) => c.platform === platform),
    [platformCategories, platform]
  )
  const categoryNameMap = useMemo(() => {
    const m: Record<string, string> = {}
    for (const c of scopedCategories) m[c.id] = c.name
    return m
  }, [scopedCategories])
  const scopedAllVideos = useMemo(
    () =>
      platformVideos.filter(
        (v) => v.platform === platform && !(hiddenVideoIds[v.id] && videoStatusFilter !== 'removed')
      ),
    [platformVideos, platform, hiddenVideoIds, videoStatusFilter]
  )
  const scopedVideos = useMemo(
    () =>
      scopedAllVideos.filter((v) => {
        if (videoStatusFilter === 'all' && v.status === 'removed') return false
        if (videoStatusFilter !== 'all' && v.status !== videoStatusFilter) return false
        const q = videoSearch.trim().toLowerCase()
        if (q) {
          const hay = `${v.title} ${v.channel_or_page_name} ${v.video_url}`.toLowerCase()
          if (!hay.includes(q)) return false
        }
        return true
      }),
    [scopedAllVideos, videoStatusFilter, videoSearch]
  )
  const scopedCampaigns = useMemo(
    () =>
      creatorCampaigns.filter(
        (c) =>
          c.platform === platform &&
          (c.status as string) !== 'removed' &&
          !hiddenCampaignIds[c.id]
      ),
    [creatorCampaigns, platform, hiddenCampaignIds]
  )
  const filteredCampaigns = useMemo(
    () =>
      campStatusFilter === 'all'
        ? scopedCampaigns
        : scopedCampaigns.filter((c) => c.status === campStatusFilter),
    [scopedCampaigns, campStatusFilter]
  )
  const scopedSessions = useMemo(
    () => videoWatchSessions.filter((s) => s.platform === platform),
    [videoWatchSessions, platform]
  )
  const filteredSessions = useMemo(
    () =>
      watchStatusFilter === 'all'
        ? scopedSessions
        : scopedSessions.filter((s) => s.status === watchStatusFilter),
    [scopedSessions, watchStatusFilter]
  )
  const scopedReports = useMemo(
    () => videoReports.filter((r) => r.platform === platform),
    [videoReports, platform]
  )
  const filteredReports = useMemo(
    () =>
      reportStatusFilter === 'all'
        ? scopedReports
        : scopedReports.filter((r) => (r.status || 'open') === reportStatusFilter),
    [scopedReports, reportStatusFilter]
  )
  const scopedRules = useMemo(
    () => pointRewardRules.filter((r) => r.platform === platform || r.platform === 'Shared'),
    [pointRewardRules, platform]
  )
  const scopedAuditLogs = useMemo(
    () =>
      auditLogs.filter((log) => {
        const action = String(log.action || '')
        const metaPlatform = String(log.metadata?.platform || '')
        const isMultiAction =
          action.startsWith('platform_video_') ||
          action.startsWith('video_report_') ||
          action.startsWith('creator_campaign_') ||
          action.startsWith('watch_session_') ||
          action.startsWith('platform_settings_') ||
          action.startsWith('platform_category_') ||
          action.startsWith('point_rule_')
        return isMultiAction && (!metaPlatform || metaPlatform === platform || metaPlatform === 'Shared')
      }),
    [auditLogs, platform]
  )

  const userMap = useMemo(() => {
    const m: Record<string, Row> = {}
    for (const u of users) m[u.id] = u
    return m
  }, [users])

  const videoMap = useMemo(() => {
    const m: Record<string, PlatformVideo> = {}
    for (const v of platformVideos) m[v.id] = v
    return m
  }, [platformVideos])

  const pendingCampCount = scopedCampaigns.filter((c) => c.status === 'pending_approval').length
  const runningCampCount = scopedCampaigns.filter((c) => c.status === 'running').length
  const pendingWatchCount = scopedSessions.filter((s) => s.status === 'pending_review').length
  const openReportCount = scopedReports.filter((r) => (r.status || 'open') === 'open').length
  const activeVideoCount = scopedAllVideos.filter((v) => v.status !== 'removed').length
  const isBusy = busy || activeActionKey !== null

  useEffect(() => {
    setCampUrl('')
    setCampTitle('')
    setCampChannel('')
    setCampThumb('')
    setCampExternalId('')
    setCampDescription('')
    setCampVerified(false)
    setCampCategoryId('')
    setVidUrl('')
    setVidTitle('')
    setVidChannel('')
    setVidThumb('')
    setVidExternalId('')
    setVidDescription('')
    setVidVerified(false)
    setVidCatId('')
    setEditingVideoId(null)
    setEditingCatId(null)
    setEditingPlatformRuleId(null)
    setLocalFeedback(null)
    setCopiedLinkId(null)
  }, [platform])

  useEffect(() => {
    if (!campCategoryId && scopedCategories[0]?.id) {
      setCampCategoryId(scopedCategories[0].id)
    }
    if (!vidCatId && scopedCategories[0]?.id) {
      setVidCatId(scopedCategories[0].id)
    }
  }, [scopedCategories, campCategoryId, vidCatId])

  const parsedCampViews = Math.max(1, Math.min(100000, Math.round(Number(campTargetViews) || 10)))
  const parsedCampWatchSec = Math.max(10, Math.min(600, Math.round(Number(campWatchSec) || 30)))
  const parsedCampPtsPerView = Math.max(
    1,
    Math.round(Number(campPointsPerView) || parsedCampWatchSec)
  )
  const parsedCampDurationDays = Math.max(1, Math.min(90, Math.round(Number(campDurationDays) || 30)))
  const totalCampCostPoints = parsedCampViews * parsedCampPtsPerView
  const totalCampHoursLabel = ((parsedCampViews * parsedCampWatchSec) / 3600).toFixed(1)

  async function handleRefresh() {
    setActiveActionKey('refresh')
    try {
      await loadData()
      pushFeedback(`${platform} ডেটা রিফ্রেশ হয়েছে।`, 'success')
    } catch (err: any) {
      pushFeedback('রিফ্রেশ ব্যর্থ: ' + (err?.message || ''), 'error')
    } finally {
      setActiveActionKey(null)
    }
  }

  async function handleVerifyCampaignLink(overrideUrl?: string) {
    const raw = (overrideUrl ?? campUrl).trim()
    if (!raw) {
      pushFeedback(`${platform} ভিডিও বা রিলস লিংক দিন।`, 'error')
      return null
    }
    setCampVerifying(true)
    setActiveActionKey('verify-camp')
    try {
      const res = await verifyMediaLinkByPlatform(platform, raw)
      if (res.ok) {
        setCampUrl(res.canonicalUrl)
        if (!campTitle.trim() || !campVerified) setCampTitle(res.title)
        if (!campChannel.trim() || !campVerified) setCampChannel(res.authorName)
        setCampThumb(res.thumbnailUrl)
        setCampExternalId(res.externalId)
        setCampVerified(true)
        pushFeedback(res.message, 'success')
        return res
      } else {
        setCampVerified(false)
        pushFeedback(res.message, 'error')
        return null
      }
    } finally {
      setCampVerifying(false)
      setActiveActionKey(null)
    }
  }

  async function handlePasteCampaignUrl() {
    try {
      const text = await navigator.clipboard.readText()
      if (text && text.trim()) {
        const cleaned = text.trim()
        setCampUrl(cleaned)
        setCampVerified(false)
        void handleVerifyCampaignLink(cleaned)
      } else {
        pushFeedback('ক্লিপবোর্ডে কোনো লিংক পাওয়া যায়নি।', 'error')
      }
    } catch {
      pushFeedback('ক্লিপবোর্ড অ্যাক্সেস নেই — ইনপুটে সরাসরি লিংক পেস্ট করুন।', 'error')
    }
  }

  async function handleCreateAdminCampaign(e: React.FormEvent) {
    e.preventDefault()
    if (!campUrl.trim()) {
      pushFeedback(`${platform} ভিডিও লিংক দিন।`, 'error')
      return
    }

    let finalUrl = campUrl.trim()
    let finalTitle = campTitle.trim()
    let finalChannel = campChannel.trim()
    let finalThumb = campThumb.trim()
    let finalExternalId = campExternalId.trim()
    let finalVerified = campVerified

    if (!finalVerified) {
      const verified = await handleVerifyCampaignLink(finalUrl)
      if (!verified) return
      finalUrl = verified.canonicalUrl
      finalTitle = finalTitle || verified.title
      finalChannel = finalChannel || verified.authorName
      finalThumb = verified.thumbnailUrl
      finalExternalId = verified.externalId
      finalVerified = true
    }

    if (!finalTitle) {
      finalTitle = `${platform} Promo Campaign`
    }

    setBusy(true)
    setActiveActionKey('create-camp')
    try {
      const { error } = await client.rpc('admin_create_creator_campaign', {
        p_platform: platform,
        p_category_id: campCategoryId || scopedCategories[0]?.id || null,
        p_campaign_name: finalTitle,
        p_description:
          campDescription.trim() ||
          `Official ${platform} Admin Campaign • ${parsedCampViews} Views × ${parsedCampWatchSec}s`,
        p_video_url: finalUrl,
        p_video_external_id: finalExternalId,
        p_verified_title: finalTitle,
        p_verified_thumbnail_url: finalThumb || '/icons/referral-banner-hero.jpg',
        p_verified_channel_or_page: finalChannel || `${platform} Creator`,
        p_target_views: parsedCampViews,
        p_watch_duration_seconds: parsedCampWatchSec,
        p_points_per_view: parsedCampPtsPerView,
        p_duration_days: parsedCampDurationDays,
        p_is_verified_link: finalVerified,
      })
      if (error) throw error

      setCampUrl('')
      setCampTitle('')
      setCampChannel('')
      setCampThumb('')
      setCampExternalId('')
      setCampDescription('')
      setCampVerified(false)
      pushFeedback(
        `${platform} ক্যাম্পেইন (${parsedCampViews} Views · ${parsedCampWatchSec}s · ${totalCampCostPoints.toLocaleString()} pts) সরাসরি Campaigns ও Watch ফিডে লাইভ হয়েছে!`,
        'success'
      )
      await loadData()
    } catch (err: any) {
      pushFeedback('অ্যাডমিন ক্যাম্পেইন তৈরি ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleVerifyAdminVideo(overrideUrl?: string) {
    const raw = (overrideUrl ?? vidUrl).trim()
    if (!raw) {
      pushFeedback(`${platform} ভিডিও লিংক দিন।`, 'error')
      return null
    }
    setVerifying(true)
    setActiveActionKey('verify-video')
    try {
      const res = await verifyMediaLinkByPlatform(platform, raw)
      if (res.ok) {
        setVidUrl(res.canonicalUrl)
        setVidTitle(res.title)
        setVidChannel(res.authorName)
        setVidThumb(res.thumbnailUrl)
        setVidExternalId(res.externalId)
        setVidVerified(true)
        setVidMethod(res.verificationMethod)
        pushFeedback(res.message, 'success')
        return res
      } else {
        setVidVerified(false)
        pushFeedback(res.message, 'error')
        return null
      }
    } finally {
      setVerifying(false)
      setActiveActionKey(null)
    }
  }

  async function handlePasteAdminVideoUrl() {
    try {
      const text = await navigator.clipboard.readText()
      if (text && text.trim()) {
        const cleaned = text.trim()
        setVidUrl(cleaned)
        setVidVerified(false)
        void handleVerifyAdminVideo(cleaned)
      } else {
        pushFeedback('ক্লিপবোর্ডে কোনো লিংক পাওয়া যায়নি।', 'error')
      }
    } catch {
      pushFeedback('ক্লিপবোর্ড অ্যাক্সেস নেই — ইনপুটে সরাসরি লিংক পেস্ট করুন।', 'error')
    }
  }

  async function handleAddVideo(e: React.FormEvent) {
    e.preventDefault()
    if (!vidUrl.trim()) {
      pushFeedback('ভিডিও লিংক আবশ্যক।', 'error')
      return
    }

    let finalUrl = vidUrl.trim()
    let finalTitle = vidTitle.trim()
    let finalChannel = vidChannel.trim()
    let finalThumb = vidThumb.trim()
    let finalExternalId = vidExternalId.trim()
    let finalVerified = vidVerified
    let finalMethod = vidMethod

    if (!finalVerified) {
      const res = await handleVerifyAdminVideo(finalUrl)
      if (!res) return
      finalUrl = res.canonicalUrl
      finalTitle = finalTitle || res.title
      finalChannel = finalChannel || res.authorName
      finalThumb = finalThumb || res.thumbnailUrl
      finalExternalId = res.externalId
      finalVerified = true
      finalMethod = res.verificationMethod
    }

    const safeUrl = sanitizePlatformLaunchUrl(finalUrl, platform)
    if (!safeUrl) {
      pushFeedback(`শুধুমাত্র বৈধ ${platform} HTTPS ভিডিও লিংক ব্যবহার করুন।`, 'error')
      return
    }
    finalUrl = safeUrl

    if (!finalTitle || finalTitle.length < 2) {
      finalTitle = `${platform} Watch Video`
    }

    const parsedMinWatch = Math.max(10, Math.min(600, Math.round(Number(vidMinWatch) || 30)))
    const parsedPoints = Math.max(1, Math.round(Number(vidPoints) || parsedMinWatch))

    setBusy(true)
    setActiveActionKey('add-video')
    try {
      const { error: rpcErr } = await client.rpc('admin_save_platform_video', {
        p_video_id: null,
        p_platform: platform,
        p_category_id: vidCatId || scopedCategories[0]?.id || null,
        p_title: finalTitle,
        p_description: vidDescription.trim() || `${platform} verified watch content`,
        p_video_url: finalUrl,
        p_video_external_id: finalExternalId,
        p_thumbnail_url: finalThumb || '/icons/referral-banner-hero.jpg',
        p_channel_or_page_name: finalChannel || `${platform} Creator`,
        p_duration_seconds: Math.max(30, parsedMinWatch * 2),
        p_min_watch_seconds: parsedMinWatch,
        p_points_reward: parsedPoints,
        p_is_verified: finalVerified,
        p_verification_method: finalMethod,
        p_status: vidStatus,
        p_is_featured: true,
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: insErr } = await client.from('platform_videos').insert({
            platform,
            category_id: vidCatId || scopedCategories[0]?.id || null,
            title: finalTitle,
            description: vidDescription.trim() || `${platform} verified watch content`,
            video_url: finalUrl,
            video_external_id: finalExternalId,
            thumbnail_url: finalThumb || '/icons/referral-banner-hero.jpg',
            channel_or_page_name: finalChannel || `${platform} Creator`,
            duration_seconds: Math.max(30, parsedMinWatch * 2),
            min_watch_seconds: parsedMinWatch,
            points_reward: parsedPoints,
            is_verified: finalVerified,
            verification_method: finalMethod,
            status: vidStatus,
            is_featured: true,
          })
          if (insErr) throw insErr
        } else {
          throw rpcErr
        }
      }

      setVidUrl('')
      setVidTitle('')
      setVidChannel('')
      setVidThumb('')
      setVidExternalId('')
      setVidDescription('')
      setVidVerified(false)
      pushFeedback(`${platform} ভিডিও সফলভাবে সংরক্ষণ ও যুক্ত হয়েছে!`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('ভিডিও যোগ ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  function startEditVideo(v: PlatformVideo) {
    setEditingVideoId(v.id)
    setEditVidUrl(v.video_url)
    setEditVidTitle(v.title)
    setEditVidChannel(v.channel_or_page_name || '')
    setEditVidThumb(v.thumbnail_url || '')
    setEditVidExternalId(v.video_external_id || '')
    setEditVidCatId(v.category_id || scopedCategories[0]?.id || '')
    setEditVidDescription(v.description || '')
    setEditVidMinWatch(String(v.min_watch_seconds || 30))
    setEditVidPoints(String(v.points_reward || 30))
    setEditVidStatus(v.status === 'paused' ? 'paused' : v.status === 'removed' ? 'removed' : 'active')
    setEditVidFeatured(Boolean(v.is_featured))
    setEditVidVerified(Boolean(v.is_verified))
  }

  async function handleVerifyEditVideo() {
    const raw = editVidUrl.trim()
    if (!raw) {
      pushFeedback(`${platform} ভিডিও লিংক দিন।`, 'error')
      return
    }
    setEditVerifying(true)
    setActiveActionKey(`verify-edit:${editingVideoId}`)
    try {
      const res = await verifyMediaLinkByPlatform(platform, raw)
      if (res.ok) {
        setEditVidUrl(res.canonicalUrl)
        if (!editVidTitle.trim()) setEditVidTitle(res.title)
        if (!editVidChannel.trim()) setEditVidChannel(res.authorName)
        if (res.thumbnailUrl) setEditVidThumb(res.thumbnailUrl)
        setEditVidExternalId(res.externalId)
        setEditVidVerified(true)
        pushFeedback(res.message, 'success')
      } else {
        setEditVidVerified(false)
        pushFeedback(res.message, 'error')
      }
    } finally {
      setEditVerifying(false)
      setActiveActionKey(null)
    }
  }

  async function handleSaveEditedVideo(e: React.FormEvent) {
    e.preventDefault()
    if (!editingVideoId) return
    const safeUrl = sanitizePlatformLaunchUrl(editVidUrl, platform)
    if (!safeUrl) {
      pushFeedback(`শুধুমাত্র বৈধ ${platform} HTTPS ভিডিও লিংক অনুমোদিত।`, 'error')
      return
    }
    if (editVidTitle.trim().length < 2) {
      pushFeedback('ভিডিওর শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'error')
      return
    }
    const parsedMinWatch = Math.max(10, Math.min(600, Math.round(Number(editVidMinWatch) || 30)))
    const parsedPoints = Math.max(1, Math.round(Number(editVidPoints) || parsedMinWatch))

    setBusy(true)
    setActiveActionKey(`edit-video:${editingVideoId}`)
    try {
      const { error: rpcErr } = await client.rpc('admin_save_platform_video', {
        p_video_id: editingVideoId,
        p_platform: platform,
        p_category_id: editVidCatId || null,
        p_title: editVidTitle.trim(),
        p_description: editVidDescription.trim(),
        p_video_url: safeUrl,
        p_video_external_id: editVidExternalId.trim(),
        p_thumbnail_url: editVidThumb.trim() || '/icons/referral-banner-hero.jpg',
        p_channel_or_page_name: editVidChannel.trim() || `${platform} Creator`,
        p_duration_seconds: Math.max(30, parsedMinWatch * 2),
        p_min_watch_seconds: parsedMinWatch,
        p_points_reward: parsedPoints,
        p_is_verified: editVidVerified,
        p_verification_method: 'admin_edited',
        p_status: editVidStatus,
        p_is_featured: editVidFeatured,
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('platform_videos')
            .update({
              category_id: editVidCatId || null,
              title: editVidTitle.trim(),
              description: editVidDescription.trim(),
              video_url: safeUrl,
              video_external_id: editVidExternalId.trim(),
              thumbnail_url: editVidThumb.trim() || '/icons/referral-banner-hero.jpg',
              channel_or_page_name: editVidChannel.trim() || `${platform} Creator`,
              duration_seconds: Math.max(30, parsedMinWatch * 2),
              min_watch_seconds: parsedMinWatch,
              points_reward: parsedPoints,
              is_verified: editVidVerified,
              status: editVidStatus,
              is_featured: editVidFeatured,
              updated_at: new Date().toISOString(),
            })
            .eq('id', editingVideoId)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }

      setEditingVideoId(null)
      pushFeedback(`"${editVidTitle.trim()}" ভিডিও সফলভাবে আপডেট হয়েছে!`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('ভিডিও এডিট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleToggleVideoStatus(video: PlatformVideo, nextStatus: PlatformVideo['status']) {
    const actionKey = `video:${video.id}:${nextStatus}`
    setBusy(true)
    setActiveActionKey(actionKey)
    try {
      const rpcAction = nextStatus === 'active' ? 'activate' : nextStatus === 'paused' ? 'pause' : 'remove'
      const { error: rpcErr } = await client.rpc('admin_manage_platform_video', {
        p_video_id: video.id,
        p_action: rpcAction,
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('platform_videos')
            .update({
              status: nextStatus,
              is_verified: nextStatus === 'active' ? true : video.is_verified,
              updated_at: new Date().toISOString(),
            })
            .eq('id', video.id)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }

      if (nextStatus === 'removed') {
        setHiddenVideoIds((prev) => ({ ...prev, [video.id]: true }))
        setConfirmRemoveVideoId(null)
        pushFeedback(`"${video.title}" ভিডিওটি সফলভাবে রিমুভ করা হয়েছে!`, 'success')
      } else if (nextStatus === 'paused') {
        pushFeedback(`"${video.title}" ভিডিওটি সাময়িক বিরতিতে (Paused) রাখা হয়েছে।`, 'success')
      } else {
        setHiddenVideoIds((prev) => {
          const next = { ...prev }
          delete next[video.id]
          return next
        })
        pushFeedback(`"${video.title}" ভিডিওটি পুনরায় Watch ফিডে সক্রিয় করা হয়েছে!`, 'success')
      }
      await loadData()
    } catch (err: any) {
      pushFeedback('ভিডিও আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleCampaignAction(
    campaignId: string,
    action: 'approve' | 'reject' | 'pause' | 'resume' | 'cancel' | 'complete',
    defaultNote: string
  ) {
    const actionKey = `camp:${campaignId}:${action}`
    setBusy(true)
    setActiveActionKey(actionKey)
    try {
      const { error } = await client.rpc('admin_review_creator_campaign', {
        p_campaign_id: campaignId,
        p_action: action,
        p_note: defaultNote,
      })
      if (error) throw error

      const labelMap: Record<typeof action, string> = {
        approve: 'ক্যাম্পেইন অনুমোদিত ও চালু হয়েছে!',
        reject: 'ক্যাম্পেইন রিজেক্ট ও পয়েন্ট ফেরত দেওয়া হয়েছে।',
        pause: 'ক্যাম্পেইন সাময়িক বিরতিতে (Paused) রাখা হয়েছে।',
        resume: 'ক্যাম্পেইন পুনরায় চালু (Running) হয়েছে!',
        cancel: 'ক্যাম্পেইন বাতিল ও অব্যবহৃত পয়েন্ট ফেরত দেওয়া হয়েছে।',
        complete: 'ক্যাম্পেইন সম্পন্ন হিসেবে চিহ্নিত হয়েছে।',
      }
      pushFeedback(`${platform}: ${labelMap[action]}`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('ক্যাম্পেইন আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleRemoveCampaign(camp: CreatorCampaign) {
    const actionKey = `camp:${camp.id}:remove`
    setBusy(true)
    setActiveActionKey(actionKey)
    try {
      const { data, error } = await client.rpc('admin_remove_creator_campaign', {
        p_campaign_id: camp.id,
      })

      if (error) {
        if (/could not find the function|does not exist/i.test(String(error.message || ''))) {
          if (['pending_approval', 'running', 'paused'].includes(camp.status)) {
            const { error: cancelErr } = await client.rpc('admin_review_creator_campaign', {
              p_campaign_id: camp.id,
              p_action: 'cancel',
              p_note: 'Removed by admin',
            })
            if (cancelErr) throw cancelErr
          }
          await client
            .from('platform_videos')
            .update({ status: 'removed', updated_at: new Date().toISOString() })
            .or(`campaign_id.eq.${camp.id},and(submitted_by.eq.${camp.user_id},platform.eq.${camp.platform},video_url.eq.${camp.video_url})`)
        } else {
          throw error
        }
      }

      const refunded = Number((data as any)?.refunded_points ?? 0)
      setHiddenCampaignIds((prev) => ({ ...prev, [camp.id]: true }))
      setConfirmRemoveCampaignId(null)
      pushFeedback(
        refunded > 0
          ? `"${camp.campaign_name}" ক্যাম্পেইন রিমুভ হয়েছে এবং ${refunded} অব্যবহৃত পয়েন্ট ক্রিয়েটরকে ফেরত দেওয়া হয়েছে।`
          : `"${camp.campaign_name}" ক্যাম্পেইন ও সংশ্লিষ্ট ভিডিও সফলভাবে রিমুভ করা হয়েছে!`,
        'success'
      )
      await loadData()
    } catch (err: any) {
      pushFeedback('ক্যাম্পেইন রিমুভ ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleWatchReview(sessionId: string, action: 'approve' | 'reject' | 'flag_fraud') {
    const actionKey = `watch:${sessionId}:${action}`
    const customNote = (watchNotes[sessionId] || '').trim()
    setBusy(true)
    setActiveActionKey(actionKey)
    try {
      const { error } = await client.rpc('admin_review_watch_session', {
        p_session_id: sessionId,
        p_action: action,
        p_note:
          customNote ||
          (action === 'approve'
            ? 'Verified watch completion'
            : action === 'flag_fraud'
            ? 'Flagged for suspicious watch activity'
            : 'Rejected by admin review'),
      })
      if (error) throw error
      setWatchNotes((prev) => {
        const next = { ...prev }
        delete next[sessionId]
        return next
      })
      pushFeedback(`ওয়াচ সেশন (${action}) সফলভাবে সম্পন্ন হয়েছে।`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('রিভিউ ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleModerateReport(
    report: Row,
    reportStatus: 'open' | 'reviewed' | 'dismissed',
    videoAction?: 'activate' | 'pause' | 'remove'
  ) {
    const actionKey = `report:${report.id}:${reportStatus}:${videoAction || 'only'}`
    const customNote = (reportNotes[report.id] || '').trim()
    setBusy(true)
    setActiveActionKey(actionKey)
    try {
      const { error: rpcErr } = await client.rpc('admin_moderate_video_report', {
        p_report_id: report.id,
        p_report_status: reportStatus,
        p_video_action: videoAction || null,
        p_note: customNote || null,
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: repErr } = await client
            .from('video_reports')
            .update({ status: reportStatus })
            .eq('id', report.id)
          if (repErr) throw repErr
          if (videoAction && report.video_id) {
            const { error: vidRpcErr } = await client.rpc('admin_manage_platform_video', {
              p_video_id: report.video_id,
              p_action: videoAction,
            })
            if (vidRpcErr) throw vidRpcErr
          }
        } else {
          throw rpcErr
        }
      }

      setReportNotes((prev) => {
        const next = { ...prev }
        delete next[report.id]
        return next
      })
      const actionMsg =
        videoAction === 'pause'
          ? 'ভিডিও বিরতিতে রাখা হয়েছে এবং রিপোর্ট সমাধানকৃত হিসেবে চিহ্নিত হয়েছে।'
          : videoAction === 'remove'
          ? 'ভিডিও রিমুভ করা হয়েছে এবং রিপোর্ট সমাধানকৃত হিসেবে চিহ্নিত হয়েছে।'
          : videoAction === 'activate'
          ? 'ভিডিও পুনরায় সক্রিয় করা হয়েছে এবং রিপোর্ট আপডেট হয়েছে।'
          : reportStatus === 'reviewed'
          ? 'রিপোর্ট সমাধানকৃত হিসেবে চিহ্নিত হয়েছে।'
          : reportStatus === 'dismissed'
          ? 'রিপোর্ট খারিজ করা হয়েছে।'
          : 'রিপোর্ট পুনরায় Open করা হয়েছে।'
      pushFeedback(actionMsg, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('রিপোর্ট মডারেশন ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault()
    if (catName.trim().length < 2) {
      pushFeedback('ক্যাটাগরির নাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'error')
      return
    }
    setBusy(true)
    setActiveActionKey('cat:add')
    try {
      const { error: rpcErr } = await client.rpc('admin_save_platform_category', {
        p_category_id: null,
        p_platform: platform,
        p_name: catName.trim(),
        p_description: catDesc.trim(),
        p_is_active: true,
        p_sort_order: scopedCategories.length + 1,
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const slug = `${platform.toLowerCase()}-${catName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now().toString().slice(-4)}`
          const { error: insErr } = await client.from('platform_categories').insert({
            platform,
            slug,
            name: catName.trim(),
            description: catDesc.trim(),
            sort_order: scopedCategories.length + 1,
            is_active: true,
          })
          if (insErr) throw insErr
        } else {
          throw rpcErr
        }
      }

      setCatName('')
      setCatDesc('')
      pushFeedback(`${platform} নতুন ক্যাটাগরি যোগ হয়েছে!`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('ক্যাটাগরি যোগ ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleSaveEditedCategory(cat: PlatformCategory) {
    if (editCatName.trim().length < 2) {
      pushFeedback('ক্যাটাগরির নাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'error')
      return
    }
    setBusy(true)
    setActiveActionKey(`cat:edit:${cat.id}`)
    try {
      const { error: rpcErr } = await client.rpc('admin_save_platform_category', {
        p_category_id: cat.id,
        p_platform: platform,
        p_name: editCatName.trim(),
        p_description: editCatDesc.trim(),
        p_is_active: cat.is_active,
        p_sort_order: cat.sort_order,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('platform_categories')
            .update({ name: editCatName.trim(), description: editCatDesc.trim(), updated_at: new Date().toISOString() })
            .eq('id', cat.id)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }
      setEditingCatId(null)
      pushFeedback(`"${editCatName.trim()}" ক্যাটাগরি আপডেট হয়েছে।`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('ক্যাটাগরি আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleToggleCategory(cat: PlatformCategory) {
    const actionKey = `cat:${cat.id}`
    setBusy(true)
    setActiveActionKey(actionKey)
    try {
      const { error: rpcErr } = await client.rpc('admin_save_platform_category', {
        p_category_id: cat.id,
        p_platform: platform,
        p_name: cat.name,
        p_description: cat.description || '',
        p_is_active: !cat.is_active,
        p_sort_order: cat.sort_order,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('platform_categories')
            .update({ is_active: !cat.is_active })
            .eq('id', cat.id)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }
      pushFeedback(`"${cat.name}" ক্যাটাগরি ${!cat.is_active ? 'সক্রিয়' : 'নিষ্ক্রিয়'} করা হয়েছে।`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('ক্যাটাগরি আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleSavePlatformSettings(e: React.FormEvent) {
    e.preventDefault()
    const cleanCountdown = Math.max(10, Math.min(15, Number(psCountdown) || 12))
    const cleanMinWatch = Math.max(10, Math.min(600, Number(psMinWatch) || 30))
    const cleanMinCamp = Math.max(10, Number(psMinCamp) || 100)
    const cleanMaxCamp = Math.max(cleanMinCamp, Number(psMaxCamp) || 1000000)
    setBusy(true)
    setActiveActionKey('settings:save')
    try {
      const { error: rpcErr } = await client.rpc('admin_save_platform_settings', {
        p_platform: platform,
        p_is_enabled: psEnabled,
        p_auto_play_default: psAutoPlay,
        p_countdown_seconds: cleanCountdown,
        p_min_watch_seconds: cleanMinWatch,
        p_min_campaign_points: cleanMinCamp,
        p_max_campaign_points: cleanMaxCamp,
        p_allow_campaign_creation: psAllowCreate,
        p_require_link_verification: psRequireVerify,
        p_policy_notice: psPolicy.trim(),
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: upErr } = await client.from('platform_settings').upsert({
            platform,
            is_enabled: psEnabled,
            auto_play_default: psAutoPlay,
            countdown_seconds: cleanCountdown,
            min_watch_seconds: cleanMinWatch,
            min_campaign_points: cleanMinCamp,
            max_campaign_points: cleanMaxCamp,
            allow_campaign_creation: psAllowCreate,
            require_link_verification: psRequireVerify,
            policy_notice: psPolicy.trim(),
            updated_at: new Date().toISOString(),
          })
          if (upErr) throw upErr
        } else {
          throw rpcErr
        }
      }

      pushFeedback(`${platform} সেটিংস সফলভাবে সংরক্ষণ হয়েছে!`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('সেটিংস সেভ ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleSaveScopedRule(rule: PointRewardRule) {
    setBusy(true)
    setActiveActionKey(`rule:save:${rule.id}`)
    try {
      const pts = Math.max(0, Math.round(Number(editRulePoints) || 0))
      const minW = Math.max(5, Math.min(600, Math.round(Number(editRuleMinWatch) || 30)))
      const daily = Math.max(1, Math.round(Number(editRuleDailyLimit) || 1))
      const { error: rpcErr } = await client.rpc('admin_save_point_reward_rule', {
        p_rule_id: rule.id,
        p_title: rule.title,
        p_description: rule.description || '',
        p_points_per_action: pts,
        p_min_watch_seconds: minW,
        p_daily_limit: daily,
        p_is_active: editRuleActive,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('point_reward_rules')
            .update({
              points_per_action: pts,
              min_watch_seconds: minW,
              daily_limit: daily,
              is_active: editRuleActive,
              updated_at: new Date().toISOString(),
            })
            .eq('id', rule.id)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }
      setEditingPlatformRuleId(null)
      pushFeedback(`"${rule.title}" দৈনিক সীমা ও পুরস্কার নিয়ম আপডেট হয়েছে!`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('রুল আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  const isYt = platform === 'YouTube'

  return (
    <div className="space-y-4">
      {/* Header Card */}
      <div
        className={`rounded-3xl border p-4 flex flex-wrap items-center justify-between gap-3 ${
          isYt ? 'border-rose-400/50 bg-gradient-to-r from-[#2e0b16] to-[#081530]' : 'border-sky-400/50 bg-gradient-to-r from-[#0b2754] to-[#081530]'
        }`}
      >
        <div className="flex items-center gap-3">
          <div className={`flex h-11 w-11 items-center justify-center rounded-2xl text-white ${isYt ? 'bg-rose-500' : 'bg-sky-500'}`}>
            {isYt ? <Tv size={22} /> : <Video size={22} />}
          </div>
          <div>
            <h2 className="text-lg font-black text-white flex items-center gap-2">
              <span>{platform} Management</span>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black border ${
                  currentPs.is_enabled
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                    : 'border-rose-400/50 bg-rose-500/20 text-rose-300'
                }`}
              >
                {currentPs.is_enabled ? 'Enabled' : 'Disabled'}
              </span>
            </h2>
            <p className="text-xs text-slate-300">
              {activeVideoCount} ভিডিও · {scopedCampaigns.length} ক্যাম্পেইন ({runningCampCount} চলমান
              {pendingCampCount > 0 ? `, ${pendingCampCount} অপেক্ষমান` : ''}) · {pendingWatchCount} ওয়াচ রিভিউ · {openReportCount} ওপেন রিপোর্ট
            </p>
          </div>
        </div>
        <button
          type="button"
          disabled={isBusy}
          onClick={() => void handleRefresh()}
          className="rounded-xl border border-cyan-400/40 bg-[#041028] px-3 py-2 text-xs font-bold text-cyan-200 flex items-center gap-1.5 hover:bg-cyan-500/15 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
        >
          <RefreshCw size={14} className={activeActionKey === 'refresh' ? 'animate-spin' : ''} />
          <span>{activeActionKey === 'refresh' ? 'লোড হচ্ছে…' : 'রিফ্রেশ'}</span>
        </button>
      </div>

      {/* Disabled Platform Alert Banner */}
      {!currentPs.is_enabled ? (
        <div className="rounded-2xl border border-rose-500/45 bg-rose-500/15 px-3.5 py-2.5 text-xs text-rose-200 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <AlertTriangle size={15} className="text-rose-400 shrink-0" />
            <span>
              <strong>{platform} প্ল্যাটফর্ম বর্তমানে বন্ধ (Disabled) আছে।</strong> ইউজাররা নতুন Watch Session বা Campaign শুরু করতে পারবেন না।
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSubTab('settings')}
            className="rounded-lg bg-rose-500/30 hover:bg-rose-500/40 px-2.5 py-1 text-[11px] font-black text-white cursor-pointer"
          >
            সেটিংস খুলুন
          </button>
        </div>
      ) : (
        <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/10 px-3.5 py-2.5 text-xs text-emerald-200 flex items-center gap-2">
          <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
          <span>
            ইউজাররা {platform} ক্যাম্পেইন চালু করলেই তা আলাদা অ্যাডমিন আপলোড ছাড়াই সরাসরি Watch ফিডে লাইভ হয়। প্রয়োজনে এখান থেকে এডিট, বিরতি বা রিমুভ করতে পারবেন।
          </span>
        </div>
      )}

      {/* Inline Instant Action Feedback Banner */}
      {localFeedback && (
        <div
          role="status"
          className={`rounded-2xl border px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 shadow-lg ${
            localFeedback.tone === 'success'
              ? 'border-emerald-400/60 bg-emerald-950/80 text-emerald-200'
              : 'border-rose-400/60 bg-rose-950/80 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {localFeedback.tone === 'success' ? (
              <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="text-rose-400 shrink-0" />
            )}
            <span className="break-words">{localFeedback.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setLocalFeedback(null)}
            className="p-1 rounded-lg hover:bg-white/10 shrink-0 cursor-pointer"
            aria-label="Close message"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Sub-navigation */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {[
          { id: 'campaigns', label: `Campaigns (${scopedCampaigns.length})` },
          { id: 'videos', label: `Videos (${activeVideoCount})` },
          { id: 'watches', label: `Watch Review (${pendingWatchCount})` },
          { id: 'reports', label: `Reports (${openReportCount})` },
          { id: 'settings', label: `Settings & Rules` },
        ].map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setSubTab(item.id as any)}
            className={`rounded-2xl py-2.5 px-3 text-xs font-black transition-all active:scale-95 cursor-pointer ${
              subTab === item.id
                ? isYt
                  ? 'bg-rose-500 text-white shadow'
                  : 'bg-sky-500 text-white shadow'
                : 'border border-blue-500/25 bg-[#0d1b3e] text-slate-300 hover:text-white hover:border-blue-400/50'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* SUB-TAB 1: CREATOR CAMPAIGNS + ADMIN CAMPAIGN STUDIO */}
      {subTab === 'campaigns' && (
        <div className="space-y-4">
          {/* Admin Video Campaign Studio */}
          <div
            className={`rounded-3xl border p-4 space-y-3 ${
              isYt
                ? 'border-rose-400/45 bg-gradient-to-br from-[#230914] via-[#0d1b3e] to-[#081530]'
                : 'border-sky-400/45 bg-gradient-to-br from-[#0a234a] via-[#0d1b3e] to-[#081530]'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div
                  className={`flex h-9 w-9 items-center justify-center rounded-xl text-white ${
                    isYt ? 'bg-rose-500' : 'bg-sky-500'
                  }`}
                >
                  <Rocket size={18} />
                </div>
                <div>
                  <h3 className="text-sm font-black text-white">
                    নতুন {platform} ভিডিও ক্যাম্পেইন চালু করুন (Admin Studio)
                  </h3>
                  <p className="text-[11px] text-slate-300">
                    লিংক দিন · ভিউ ও সময় সেট করুন · ক্যালকুলেশন দেখে সরাসরি ইউজার ফিডে লাইভ করুন
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowCampStudio((v) => !v)}
                className="rounded-xl border border-white/15 bg-white/5 hover:bg-white/10 px-3 py-1.5 text-[11px] font-bold text-cyan-200 cursor-pointer"
              >
                {showCampStudio ? 'ফর্ম লুকান' : '+ নতুন ক্যাম্পেইন'}
              </button>
            </div>

            {showCampStudio && (
              <form onSubmit={handleCreateAdminCampaign} className="space-y-3 pt-1">
                {/* URL Input + Paste + Verify */}
                <div>
                  <label className="block text-[11px] font-bold text-slate-300 mb-1">
                    {platform} ভিডিও / রিলস / শেয়ার লিংক
                  </label>
                  <div className="flex flex-wrap sm:flex-nowrap gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Link2
                        size={14}
                        className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"
                      />
                      <input
                        type="text"
                        inputMode="url"
                        value={campUrl}
                        onChange={(e) => {
                          setCampUrl(e.target.value)
                          setCampVerified(false)
                        }}
                        placeholder={
                          isYt
                            ? 'https://youtu.be/... অথবা youtube.com/watch?v=... / shorts/...'
                            : 'https://facebook.com/watch?v=... / share/v/... / reel/... / fb.watch/...'
                        }
                        className="w-full rounded-xl border border-blue-500/35 bg-[#061021] pl-9 pr-3 py-2.5 text-xs text-white"
                        required
                      />
                    </div>
                    <button
                      type="button"
                      disabled={campVerifying || isBusy}
                      onClick={() => void handlePasteCampaignUrl()}
                      className="rounded-xl border border-blue-400/40 bg-blue-500/15 hover:bg-blue-500/25 px-3 py-2 text-xs font-bold text-blue-200 flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                    >
                      <Clipboard size={13} />
                      <span>Paste</span>
                    </button>
                    <button
                      type="button"
                      disabled={campVerifying || isBusy}
                      onClick={() => void handleVerifyCampaignLink()}
                      className="rounded-xl bg-cyan-400 hover:bg-cyan-300 px-4 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                    >
                      {campVerifying && <Loader2 size={13} className="animate-spin" />}
                      <span>{campVerifying ? 'যাচাই হচ্ছে…' : 'Verify Link'}</span>
                    </button>
                  </div>
                </div>

                {/* Live Verified Preview */}
                {campVerified && (
                  <div className="rounded-2xl border border-emerald-400/45 bg-emerald-950/35 p-2.5 flex items-center gap-3">
                    <img
                      src={campThumb || '/icons/referral-banner-hero.jpg'}
                      alt={campTitle || 'Preview'}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                      }}
                      className="w-16 h-11 rounded-lg object-cover shrink-0 bg-slate-900"
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-black text-emerald-200 truncate">
                        ✓ {campTitle || 'Verified Link'}
                      </p>
                      <p className="text-[10px] text-slate-300 truncate">
                        {campChannel || `${platform} Creator`} · ID: {campExternalId || 'Direct'}
                      </p>
                    </div>
                    {campUrl.trim() && (
                      <button
                        type="button"
                        onClick={() => void handleCopyVideoLink('studio-preview', campUrl)}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 shrink-0 active:scale-95 transition-all cursor-pointer ${
                          copiedLinkId === 'studio-preview'
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                            : 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200 hover:bg-cyan-500/20'
                        }`}
                      >
                        {copiedLinkId === 'studio-preview' ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedLinkId === 'studio-preview' ? 'কপিড ✓' : 'লিংক কপি'}</span>
                      </button>
                    )}
                  </div>
                )}

                {/* Title, Channel, Category, Duration */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                  <input
                    type="text"
                    value={campTitle}
                    onChange={(e) => setCampTitle(e.target.value)}
                    placeholder="ক্যাম্পেইন / ভিডিও শিরোনাম"
                    className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white sm:col-span-2"
                    required
                  />
                  <input
                    type="text"
                    value={campChannel}
                    onChange={(e) => setCampChannel(e.target.value)}
                    placeholder="চ্যানেল / ফেসবুক পেজের নাম"
                    className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white"
                  />
                  <select
                    value={campCategoryId}
                    onChange={(e) => setCampCategoryId(e.target.value)}
                    className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white"
                  >
                    {scopedCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Target Views + Watch Time + Points/View Interactive Calculator */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
                  {/* Target Views */}
                  <div className="rounded-2xl border border-blue-500/25 bg-[#061021]/90 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-200 flex items-center gap-1.5">
                        <Eye size={13} className="text-cyan-400" />
                        টার্গেট ভিউ (Views)
                      </span>
                      <input
                        type="number"
                        min={1}
                        max={100000}
                        value={campTargetViews}
                        onChange={(e) => setCampTargetViews(e.target.value)}
                        className="w-24 rounded-lg border border-cyan-500/40 bg-[#0d1b3e] px-2 py-1 text-right text-xs font-black text-cyan-300 tabular-nums"
                      />
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={5000}
                      step={10}
                      value={Math.min(5000, Math.max(10, Number(campTargetViews) || 100))}
                      onChange={(e) => setCampTargetViews(e.target.value)}
                      className="w-full accent-cyan-400 cursor-pointer"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[10, 50, 100, 250, 500, 1000].map((v) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setCampTargetViews(String(v))}
                          className={`rounded-lg px-2 py-1 text-[10px] font-black cursor-pointer transition ${
                            Number(campTargetViews) === v
                              ? 'bg-cyan-400 text-slate-950'
                              : 'bg-white/5 text-slate-300 hover:bg-white/15'
                          }`}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Watch Time per View */}
                  <div className="rounded-2xl border border-blue-500/25 bg-[#061021]/90 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-200 flex items-center gap-1.5">
                        <Clock size={13} className="text-amber-400" />
                        ওয়াচ টাইম (সেকেন্ড)
                      </span>
                      <input
                        type="number"
                        min={10}
                        max={600}
                        value={campWatchSec}
                        onChange={(e) => {
                          const nextVal = e.target.value
                          setCampWatchSec(nextVal)
                          if (!campCustomPoints) {
                            setCampPointsPerView(nextVal)
                          }
                        }}
                        className="w-20 rounded-lg border border-amber-500/40 bg-[#0d1b3e] px-2 py-1 text-right text-xs font-black text-amber-300 tabular-nums"
                      />
                    </div>
                    <input
                      type="range"
                      min={10}
                      max={600}
                      step={5}
                      value={Math.min(600, Math.max(10, Number(campWatchSec) || 30))}
                      onChange={(e) => {
                        const nextVal = e.target.value
                        setCampWatchSec(nextVal)
                        if (!campCustomPoints) {
                          setCampPointsPerView(nextVal)
                        }
                      }}
                      className="w-full accent-amber-400 cursor-pointer"
                    />
                    <div className="flex flex-wrap gap-1.5">
                      {[30, 60, 120, 180, 300].map((sec) => (
                        <button
                          key={sec}
                          type="button"
                          onClick={() => {
                            setCampWatchSec(String(sec))
                            if (!campCustomPoints) setCampPointsPerView(String(sec))
                          }}
                          className={`rounded-lg px-2 py-1 text-[10px] font-black cursor-pointer transition ${
                            Number(campWatchSec) === sec
                              ? 'bg-amber-400 text-slate-950'
                              : 'bg-white/5 text-slate-300 hover:bg-white/15'
                          }`}
                        >
                          {sec}s
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Points Per View & Duration */}
                  <div className="rounded-2xl border border-blue-500/25 bg-[#061021]/90 p-3 space-y-2">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-bold text-slate-200 flex items-center gap-1.5">
                        <Sliders size={13} className="text-emerald-400" />
                        প্রতি ভিউ পয়েন্ট
                      </span>
                      <div className="flex items-center gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={campPointsPerView}
                          onChange={(e) => {
                            setCampCustomPoints(true)
                            setCampPointsPerView(e.target.value)
                          }}
                          className="w-20 rounded-lg border border-emerald-500/40 bg-[#0d1b3e] px-2 py-1 text-right text-xs font-black text-emerald-300 tabular-nums"
                        />
                        {campCustomPoints && (
                          <button
                            type="button"
                            onClick={() => {
                              setCampCustomPoints(false)
                              setCampPointsPerView(campWatchSec)
                            }}
                            className="rounded-md bg-white/10 px-1.5 py-1 text-[10px] font-bold text-slate-200 hover:bg-white/20 cursor-pointer"
                            title="1s = 1 Point হিসেবে সেট করুন"
                          >
                            1s=1pt
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center justify-between text-xs pt-1">
                      <span className="text-[11px] text-slate-400">মেয়াদ (দিন):</span>
                      <input
                        type="number"
                        min={1}
                        max={90}
                        value={campDurationDays}
                        onChange={(e) => setCampDurationDays(e.target.value)}
                        className="w-20 rounded-lg border border-blue-500/35 bg-[#0d1b3e] px-2 py-1 text-right text-xs font-bold text-white tabular-nums"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400">
                      {campCustomPoints
                        ? 'কাস্টম পয়েন্ট/ভিউ সক্রিয়'
                        : 'ডিফল্ট: প্রতি ১ সেকেন্ড = ১ পয়েন্ট'}
                    </p>
                  </div>
                </div>

                {/* Live Cost Calculation Summary */}
                <div className="rounded-2xl border border-amber-400/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1 text-xs tabular-nums">
                    <div>
                      <p className="text-[10px] text-slate-300">টার্গেট ভিউ</p>
                      <p className="font-black text-white">{parsedCampViews.toLocaleString()} Views</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-300">সময় / ভিউ</p>
                      <p className="font-black text-cyan-300">{parsedCampWatchSec} সেকেন্ড</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-slate-300">রিওয়ার্ড / ভিউ</p>
                      <p className="font-black text-emerald-300">+{parsedCampPtsPerView} Points</p>
                    </div>
                    <div>
                      <p className="text-[10px] text-amber-200 font-bold">মোট ক্যাম্পেইন কস্ট</p>
                      <p className="font-black text-amber-300 text-sm">
                        {totalCampCostPoints.toLocaleString()} Pts ({totalCampHoursLabel}h)
                      </p>
                    </div>
                  </div>
                  <button
                    type="submit"
                    disabled={isBusy || campVerifying}
                    className={`rounded-xl px-5 py-2.5 text-xs font-black text-white flex items-center gap-1.5 shadow-lg active:scale-95 transition-all disabled:opacity-60 cursor-pointer ${
                      isYt
                        ? 'bg-gradient-to-r from-rose-500 to-red-600 hover:brightness-110'
                        : 'bg-gradient-to-r from-sky-500 to-blue-600 hover:brightness-110'
                    }`}
                  >
                    {activeActionKey === 'create-camp' ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Rocket size={14} />
                    )}
                    <span>
                      {activeActionKey === 'create-camp'
                        ? 'পাবলিশ হচ্ছে…'
                        : `লাইভ ${platform} ক্যাম্পেইন চালু করুন`}
                    </span>
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Campaign Status Filter */}
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `সব (${scopedCampaigns.length})` },
              { id: 'pending_approval', label: `অপেক্ষমান (${scopedCampaigns.filter((c) => c.status === 'pending_approval').length})` },
              { id: 'running', label: `চলমান (${scopedCampaigns.filter((c) => c.status === 'running').length})` },
              { id: 'paused', label: `বিরতিতে (${scopedCampaigns.filter((c) => c.status === 'paused').length})` },
              { id: 'completed', label: `সম্পন্ন (${scopedCampaigns.filter((c) => c.status === 'completed').length})` },
              { id: 'cancelled', label: `বাতিল (${scopedCampaigns.filter((c) => c.status === 'cancelled' || c.status === 'rejected').length})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setCampStatusFilter(f.id)}
                className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                  campStatusFilter === f.id
                    ? 'bg-cyan-400 text-slate-950 font-black'
                    : 'border border-blue-500/25 bg-[#0d1b3e] text-slate-300 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredCampaigns.length === 0 ? (
            <div className="rounded-3xl border border-blue-500/25 bg-[#0d1b3e] p-6 text-center text-xs text-slate-300">
              নির্বাচিত ফিল্টারে {platform} প্ল্যাটফর্মে কোনো ক্যাম্পেইন পাওয়া যায়নি।
            </div>
          ) : (
            filteredCampaigns.map((camp) => {
              const owner = userMap[camp.user_id]
              const statusMeta = getCampaignStatusMeta(camp.status)
              const budgetRaw = Array.isArray(camp.campaign_budgets) ? camp.campaign_budgets[0] : camp.campaign_budgets
              const isConfirmingRemove = confirmRemoveCampaignId === camp.id
              const targetViews = Math.max(1, camp.target_views || 10)
              const deliveredViews =
                camp.status === 'completed'
                  ? Math.max(targetViews, camp.delivered_views || 0)
                  : Math.min(targetViews, camp.delivered_views || 0)
              const watchSec = camp.watch_duration_seconds || 30
              const viewPct = Math.min(100, Math.round((deliveredViews / targetViews) * 100))
              const ptsPerView = Math.max(
                1,
                Math.round((camp.total_budget_points || targetViews * watchSec) / targetViews)
              )
              const safeCampUrl = sanitizePlatformLaunchUrl(camp.video_url, platform)

              return (
                <div key={camp.id} className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-start gap-3 min-w-0">
                      <img
                        src={camp.verified_thumbnail_url || '/icons/referral-banner-hero.jpg'}
                        alt={camp.campaign_name}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                        }}
                        className="w-20 h-14 rounded-xl object-cover shrink-0 bg-slate-900"
                      />
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-black text-white">{camp.campaign_name}</h4>
                          <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${statusMeta.toneClass}`}>
                            {statusMeta.label}
                          </span>
                        </div>
                        <p className="text-xs text-cyan-300">
                          ক্রিয়েটর: {owner?.full_name || camp.user_id.slice(0, 8)} · {camp.verified_channel_or_page}
                        </p>
                        <p className="text-[11px] text-slate-300 tabular-nums">
                          ভিউ: <strong className="text-white">{deliveredViews}/{targetViews}</strong> ({viewPct}%) · {watchSec}s/ভিউ · +{ptsPerView} pts/ভিউ
                        </p>
                        <p className="text-[11px] text-slate-400 tabular-nums">
                          বাজেট: {camp.total_budget_points} pts · ব্যবহৃত: {camp.status === 'completed' ? camp.total_budget_points : (budgetRaw?.used_points || 0)} pts · অবশিষ্ট: {camp.status === 'completed' ? 0 : (budgetRaw?.remaining_points ?? camp.total_budget_points)} pts · রিফান্ড: {budgetRaw?.refunded_points || 0} pts · {camp.duration_days} দিন
                        </p>
                        <p className="text-[10px] text-cyan-200/80 font-mono truncate max-w-full sm:max-w-[420px]">
                          {camp.video_url}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleCopyVideoLink(`camp:${camp.id}`, camp.video_url)}
                        className={`rounded-xl border px-3 py-1.5 text-xs font-bold inline-flex items-center gap-1 active:scale-95 transition-all cursor-pointer ${
                          copiedLinkId === `camp:${camp.id}`
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                            : 'border-sky-400/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                        }`}
                      >
                        {copiedLinkId === `camp:${camp.id}` ? <Check size={13} /> : <Copy size={13} />}
                        <span>{copiedLinkId === `camp:${camp.id}` ? 'কপিড ✓' : 'লিংক কপি'}</span>
                      </button>
                      {safeCampUrl && (
                        <a
                          href={safeCampUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-200 inline-flex items-center gap-1 hover:bg-cyan-500/20 active:scale-95 transition-all"
                        >
                          <ExternalLink size={13} />
                          <span>লিংক দেখুন</span>
                        </a>
                      )}
                    </div>
                  </div>

                  {/* View Delivery Progress Bar */}
                  <div className="h-1.5 w-full rounded-full bg-slate-800/90 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        camp.status === 'completed'
                          ? 'bg-emerald-400'
                          : isYt
                          ? 'bg-rose-500'
                          : 'bg-sky-500'
                      }`}
                      style={{ width: `${viewPct}%` }}
                    />
                  </div>

                  {camp.description && <p className="text-xs text-slate-300">{camp.description}</p>}

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {camp.status === 'pending_approval' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCampaignAction(camp.id, 'approve', 'Approved & published')}
                          className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:approve` ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <CheckCircle2 size={14} />
                          )}
                          <span>{activeActionKey === `camp:${camp.id}:approve` ? 'চালু হচ্ছে…' : 'অনুমোদন ও চালু করুন'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCampaignAction(camp.id, 'reject', 'Rejected with full point refund')}
                          className="rounded-xl bg-rose-500 hover:bg-rose-400 px-3.5 py-2 text-xs font-black text-white flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:reject` ? (
                            <Loader2 size={14} className="animate-spin" />
                          ) : (
                            <XCircle size={14} />
                          )}
                          <span>{activeActionKey === `camp:${camp.id}:reject` ? 'রিজেক্ট হচ্ছে…' : 'রিজেক্ট ও পয়েন্ট ফেরত'}</span>
                        </button>
                      </>
                    )}
                    {camp.status === 'running' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCampaignAction(camp.id, 'pause', 'Paused by admin')}
                          className="rounded-xl bg-amber-400 hover:bg-amber-300 px-3 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:pause` ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Pause size={13} />
                          )}
                          <span>{activeActionKey === `camp:${camp.id}:pause` ? 'বিরতি হচ্ছে…' : 'বিরতি (Pause)'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCampaignAction(camp.id, 'complete', 'Completed by admin')}
                          className="rounded-xl bg-cyan-400 hover:bg-cyan-300 px-3 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:complete` && <Loader2 size={13} className="animate-spin" />}
                          <span>{activeActionKey === `camp:${camp.id}:complete` ? 'সম্পন্ন হচ্ছে…' : 'সম্পন্ন করুন'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCampaignAction(camp.id, 'cancel', 'Cancelled & unused points refunded')}
                          className="rounded-xl border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-2 text-xs font-bold text-amber-200 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:cancel` && <Loader2 size={13} className="animate-spin" />}
                          <span>{activeActionKey === `camp:${camp.id}:cancel` ? 'বাতিল হচ্ছে…' : 'বাতিল ও রিফান্ড'}</span>
                        </button>
                      </>
                    )}
                    {camp.status === 'paused' && (
                      <>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCampaignAction(camp.id, 'resume', 'Resumed by admin')}
                          className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3.5 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:resume` ? (
                            <Loader2 size={13} className="animate-spin" />
                          ) : (
                            <Play size={13} />
                          )}
                          <span>{activeActionKey === `camp:${camp.id}:resume` ? 'চালু হচ্ছে…' : 'পুনরায় চালু (Resume)'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleCampaignAction(camp.id, 'complete', 'Completed by admin')}
                          className="rounded-xl bg-cyan-400 hover:bg-cyan-300 px-3 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:complete` && <Loader2 size={13} className="animate-spin" />}
                          <span>{activeActionKey === `camp:${camp.id}:complete` ? 'সম্পন্ন হচ্ছে…' : 'সম্পন্ন করুন'}</span>
                        </button>
                      </>
                    )}

                    {/* Remove Campaign Action (Available on ALL campaign states) */}
                    {!isConfirmingRemove ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => setConfirmRemoveCampaignId(camp.id)}
                        className="rounded-xl border border-rose-400/60 bg-rose-500/15 hover:bg-rose-500/30 px-3 py-2 text-xs font-black text-rose-200 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer ml-auto"
                      >
                        <Trash2 size={13} />
                        <span>রিমুভ (Remove)</span>
                      </button>
                    ) : (
                      <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-rose-400/70 bg-rose-950/70 px-2.5 py-1.5 ml-auto">
                        <span className="text-[11px] font-bold text-rose-200">রিমুভ নিশ্চিত?</span>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleRemoveCampaign(camp)}
                          className="rounded-lg bg-rose-500 hover:bg-rose-400 px-2.5 py-1 text-[11px] font-black text-white flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `camp:${camp.id}:remove` && <Loader2 size={12} className="animate-spin" />}
                          <span>{activeActionKey === `camp:${camp.id}:remove` ? 'রিমুভ হচ্ছে…' : 'হ্যাঁ, রিমুভ'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmRemoveCampaignId(null)}
                          className="rounded-lg border border-white/20 bg-white/5 hover:bg-white/15 px-2 py-1 text-[11px] font-bold text-slate-200 active:scale-95 transition-all cursor-pointer"
                        >
                          বাতিল
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}

      {/* SUB-TAB 2: VIDEOS & LINK VERIFICATION */}
      {subTab === 'videos' && (
        <div className="space-y-4">
          <form onSubmit={handleAddVideo} className="rounded-3xl border border-cyan-500/30 bg-[#0d1b3e] p-4 space-y-3">
            <h3 className="text-sm font-black text-white">অফিশিয়াল {platform} ভিডিও যোগ ও লিংক যাচাই</h3>
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input
                type="text"
                inputMode="url"
                value={vidUrl}
                onChange={(e) => {
                  setVidUrl(e.target.value)
                  setVidVerified(false)
                }}
                placeholder={
                  isYt
                    ? 'YouTube Video / Shorts URL'
                    : 'Facebook Watch / Reel / Share URL (fb.watch, share/v/...)'
                }
                className="flex-1 rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2.5 text-xs text-white"
                required
              />
              <button
                type="button"
                disabled={verifying || isBusy}
                onClick={() => void handlePasteAdminVideoUrl()}
                className="rounded-xl border border-blue-400/40 bg-blue-500/15 hover:bg-blue-500/25 px-3 py-2 text-xs font-bold text-blue-200 flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
              >
                <Clipboard size={13} />
                <span>Paste</span>
              </button>
              <button
                type="button"
                disabled={verifying || isBusy}
                onClick={() => void handleVerifyAdminVideo()}
                className="rounded-xl bg-cyan-400 hover:bg-cyan-300 px-4 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
              >
                {verifying && <Loader2 size={13} className="animate-spin" />}
                <span>{verifying ? 'যাচাই হচ্ছে…' : 'Verify Link'}</span>
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              <input
                type="text"
                value={vidTitle}
                onChange={(e) => setVidTitle(e.target.value)}
                placeholder="ভিডিও শিরোনাম"
                className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white"
                required
              />
              <input
                type="text"
                value={vidChannel}
                onChange={(e) => setVidChannel(e.target.value)}
                placeholder="চ্যানেল / পেজের নাম"
                className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white"
              />
              <select
                value={vidCatId}
                onChange={(e) => setVidCatId(e.target.value)}
                className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white"
              >
                {scopedCategories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              <input
                type="text"
                value={vidThumb}
                onChange={(e) => setVidThumb(e.target.value)}
                placeholder="Thumbnail URL (ঐচ্ছিক)"
                className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white"
              />
              <input
                type="text"
                value={vidDescription}
                onChange={(e) => setVidDescription(e.target.value)}
                placeholder="ভিডিও বিবরণ (ঐচ্ছিক)"
                className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-xs text-white"
              />
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  type="number"
                  min={10}
                  max={600}
                  value={vidMinWatch}
                  onChange={(e) => {
                    const nextVal = e.target.value
                    setVidMinWatch(nextVal)
                    if (!vidCustomPoints) {
                      setVidPoints(nextVal)
                    }
                  }}
                  placeholder="Sec"
                  title="Required Watch Seconds"
                  className="rounded-xl border border-blue-500/35 bg-[#061021] px-2.5 py-2 text-xs text-white"
                />
                <input
                  type="number"
                  min={1}
                  value={vidPoints}
                  onChange={(e) => {
                    setVidCustomPoints(true)
                    setVidPoints(e.target.value)
                  }}
                  placeholder="Pts"
                  title="Reward Points"
                  className="rounded-xl border border-blue-500/35 bg-[#061021] px-2.5 py-2 text-xs text-white"
                />
                <select
                  value={vidStatus}
                  onChange={(e) => setVidStatus(e.target.value as 'active' | 'paused')}
                  className="rounded-xl border border-blue-500/35 bg-[#061021] px-2 py-2 text-xs text-white"
                >
                  <option value="active">Active</option>
                  <option value="paused">Paused</option>
                </select>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-amber-300 tabular-nums">
                ১ ভিউ = {Math.max(10, Number(vidMinWatch) || 30)}s · +{Math.max(1, Number(vidPoints) || Number(vidMinWatch) || 30)} Points · স্ট্যাটাস: {vidStatus === 'active' ? 'Live' : 'Paused'}
              </span>
              <button
                type="submit"
                disabled={isBusy}
                className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2.5 text-xs font-black text-slate-950 inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
              >
                {activeActionKey === 'add-video' && <Loader2 size={14} className="animate-spin" />}
                <span>{activeActionKey === 'add-video' ? 'পাবলিশ হচ্ছে…' : `${platform} ভিডিও পাবলিশ করুন`}</span>
              </button>
            </div>
          </form>

          {/* Edit Existing Video Modal / Inline Panel */}
          {editingVideoId && (
            <form onSubmit={handleSaveEditedVideo} className="rounded-3xl border-2 border-amber-400/60 bg-[#151e3b] p-4 space-y-3 shadow-xl">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-sm font-black text-amber-300 flex items-center gap-1.5">
                  <Edit3 size={15} />
                  <span>ভিডিও তথ্য এডিট করুন ({platform})</span>
                </h4>
                <button
                  type="button"
                  onClick={() => setEditingVideoId(null)}
                  className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:bg-white/10 cursor-pointer"
                >
                  বাতিল
                </button>
              </div>
              <div className="flex flex-wrap sm:flex-nowrap gap-2">
                <input
                  type="text"
                  inputMode="url"
                  value={editVidUrl}
                  onChange={(e) => {
                    setEditVidUrl(e.target.value)
                    setEditVidVerified(false)
                  }}
                  placeholder={`${platform} Video URL`}
                  className="flex-1 rounded-xl border border-amber-400/35 bg-[#061021] px-3 py-2 text-xs text-white"
                  required
                />
                <button
                  type="button"
                  disabled={editVerifying || isBusy}
                  onClick={() => void handleVerifyEditVideo()}
                  className="rounded-xl bg-cyan-400 hover:bg-cyan-300 px-3.5 py-2 text-xs font-black text-slate-950 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                >
                  {editVerifying && <Loader2 size={12} className="animate-spin" />}
                  <span>Verify URL</span>
                </button>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
                <div>
                  <label className="text-[10px] text-slate-300">শিরোনাম</label>
                  <input
                    type="text"
                    value={editVidTitle}
                    onChange={(e) => setEditVidTitle(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-white"
                    required
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-300">চ্যানেল / পেজ</label>
                  <input
                    type="text"
                    value={editVidChannel}
                    onChange={(e) => setEditVidChannel(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-300">ক্যাটাগরি</label>
                  <select
                    value={editVidCatId}
                    onChange={(e) => setEditVidCatId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-white"
                  >
                    <option value="">-- ক্যাটাগরি নির্বাচন --</option>
                    {scopedCategories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="text-[10px] text-slate-300">Thumbnail URL</label>
                  <input
                    type="text"
                    value={editVidThumb}
                    onChange={(e) => setEditVidThumb(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-white"
                  />
                </div>
                <div>
                  <label className="text-[10px] text-slate-300">Min Watch (সেকেন্ড) / Reward Pts</label>
                  <div className="mt-1 grid grid-cols-2 gap-2">
                    <input
                      type="number"
                      min={10}
                      max={600}
                      value={editVidMinWatch}
                      onChange={(e) => setEditVidMinWatch(e.target.value)}
                      className="rounded-xl border border-blue-500/35 bg-[#061021] px-2.5 py-2 text-white"
                    />
                    <input
                      type="number"
                      min={1}
                      value={editVidPoints}
                      onChange={(e) => setEditVidPoints(e.target.value)}
                      className="rounded-xl border border-blue-500/35 bg-[#061021] px-2.5 py-2 text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[10px] text-slate-300">ভিডিও স্ট্যাটাস</label>
                  <select
                    value={editVidStatus}
                    onChange={(e) => setEditVidStatus(e.target.value as any)}
                    className="mt-1 w-full rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-white"
                  >
                    <option value="active">Active (Live)</option>
                    <option value="paused">Paused (বিরতি)</option>
                    <option value="removed">Removed (অফ)</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs items-center">
                <input
                  type="text"
                  value={editVidDescription}
                  onChange={(e) => setEditVidDescription(e.target.value)}
                  placeholder="ভিডিও বিবরণ"
                  className="rounded-xl border border-blue-500/35 bg-[#061021] px-3 py-2 text-white"
                />
                <div className="flex items-center justify-between gap-3">
                  <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={editVidFeatured}
                      onChange={(e) => setEditVidFeatured(e.target.checked)}
                      className="h-4 w-4 accent-amber-400"
                    />
                    <span>Featured Video</span>
                  </label>
                  <button
                    type="submit"
                    disabled={isBusy}
                    className="rounded-xl bg-amber-400 hover:bg-amber-300 px-4 py-2 text-xs font-black text-slate-950 flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    {activeActionKey === `edit-video:${editingVideoId}` && <Loader2 size={13} className="animate-spin" />}
                    <span>পরিবর্তন সেভ করুন</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Video Filter & Search Bar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `সব (${scopedAllVideos.filter((v) => v.status !== 'removed').length})` },
                { id: 'active', label: `Live (${scopedAllVideos.filter((v) => v.status === 'active').length})` },
                { id: 'paused', label: `Paused (${scopedAllVideos.filter((v) => v.status === 'paused').length})` },
                { id: 'removed', label: `Removed (${scopedAllVideos.filter((v) => v.status === 'removed').length})` },
              ].map((st) => (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setVideoStatusFilter(st.id as any)}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                    videoStatusFilter === st.id
                      ? 'bg-cyan-400 text-slate-950 font-black'
                      : 'border border-blue-500/25 bg-[#0d1b3e] text-slate-300 hover:text-white'
                  }`}
                >
                  {st.label}
                </button>
              ))}
            </div>
            <div className="relative min-w-[200px]">
              <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={videoSearch}
                onChange={(e) => setVideoSearch(e.target.value)}
                placeholder="শিরোনাম বা চ্যানেল খুঁজুন…"
                className="w-full rounded-xl border border-blue-500/30 bg-[#061021] pl-8 pr-3 py-1.5 text-xs text-white"
              />
            </div>
          </div>

          <div className="space-y-2.5">
            {scopedVideos.length === 0 ? (
              <div className="rounded-2xl border border-blue-500/25 bg-[#0d1b3e] p-6 text-center text-xs text-slate-300">
                নির্বাচিত ফিল্টারে কোনো {platform} ভিডিও পাওয়া যায়নি।
              </div>
            ) : (
              scopedVideos.map((v) => {
                const isConfirmingRemove = confirmRemoveVideoId === v.id
                const safeVidUrl = sanitizePlatformLaunchUrl(v.video_url, platform)
                const catLabel = v.category_id ? categoryNameMap[v.category_id] : null
                return (
                  <div key={v.id} className="rounded-2xl border border-blue-500/25 bg-[#0d1b3e] p-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <img
                        src={v.thumbnail_url || '/icons/referral-banner-hero.jpg'}
                        alt={v.title}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                        }}
                        className="w-16 h-11 rounded-lg object-cover shrink-0 bg-slate-900"
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="text-xs font-black text-white truncate">{v.title}</p>
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[9px] font-black shrink-0 ${
                              v.status === 'active'
                                ? 'bg-emerald-500/20 text-emerald-300'
                                : v.status === 'removed'
                                ? 'bg-rose-500/20 text-rose-300'
                                : 'bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {v.status === 'active' ? 'Live' : v.status}
                          </span>
                          {catLabel && (
                            <span className="rounded-md bg-blue-500/20 border border-blue-400/30 px-1.5 py-0.5 text-[9px] font-bold text-cyan-200 shrink-0">
                              {catLabel}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-300 truncate tabular-nums">
                          {v.channel_or_page_name} · +{v.points_reward} pts · {v.min_watch_seconds}s · রিপোর্ট: {v.report_count}
                        </p>
                        <p className="text-[10px] text-cyan-200/80 font-mono truncate max-w-[260px] sm:max-w-[380px]">
                          {v.video_url}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => startEditVideo(v)}
                        className="rounded-xl border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 px-2.5 py-1.5 text-[11px] font-bold text-amber-200 flex items-center gap-1 active:scale-95 transition-all cursor-pointer"
                      >
                        <Edit3 size={12} />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleCopyVideoLink(`vid:${v.id}`, v.video_url)}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 active:scale-95 transition-all cursor-pointer ${
                          copiedLinkId === `vid:${v.id}`
                            ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-200'
                            : 'border-sky-400/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
                        }`}
                      >
                        {copiedLinkId === `vid:${v.id}` ? <Check size={12} /> : <Copy size={12} />}
                        <span>{copiedLinkId === `vid:${v.id}` ? 'কপিড ✓' : 'কপি'}</span>
                      </button>
                      {safeVidUrl && (
                        <a
                          href={safeVidUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold text-cyan-200 flex items-center gap-1 hover:bg-cyan-500/20 active:scale-95 transition-all"
                        >
                          <ExternalLink size={12} />
                          <span>দেখুন</span>
                        </a>
                      )}
                      {v.status !== 'active' ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleVideoStatus(v, 'active')}
                          className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-[11px] font-black text-slate-950 flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `video:${v.id}:active` && <Loader2 size={12} className="animate-spin" />}
                          <span>{activeActionKey === `video:${v.id}:active` ? 'চালু হচ্ছে…' : 'সক্রিয় করুন'}</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleToggleVideoStatus(v, 'paused')}
                          className="rounded-xl bg-amber-400 hover:bg-amber-300 px-3 py-1.5 text-[11px] font-black text-slate-950 flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `video:${v.id}:paused` && <Loader2 size={12} className="animate-spin" />}
                          <span>{activeActionKey === `video:${v.id}:paused` ? 'বিরতি হচ্ছে…' : 'Pause'}</span>
                        </button>
                      )}

                      {v.status !== 'removed' && (
                        !isConfirmingRemove ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setConfirmRemoveVideoId(v.id)}
                            className="rounded-xl border border-rose-400/60 bg-rose-500/15 hover:bg-rose-500/30 px-3 py-1.5 text-[11px] font-bold text-rose-200 flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                          >
                            <Trash2 size={12} />
                            <span>Remove</span>
                          </button>
                        ) : (
                          <div className="flex items-center gap-1 rounded-xl border border-rose-400/70 bg-rose-950/70 px-2 py-1">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void handleToggleVideoStatus(v, 'removed')}
                              className="rounded-lg bg-rose-500 hover:bg-rose-400 px-2.5 py-1 text-[10px] font-black text-white flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                            >
                              {activeActionKey === `video:${v.id}:removed` && <Loader2 size={11} className="animate-spin" />}
                              <span>{activeActionKey === `video:${v.id}:removed` ? 'রিমুভ হচ্ছে…' : 'হ্যাঁ, রিমুভ'}</span>
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => setConfirmRemoveVideoId(null)}
                              className="rounded-lg border border-white/20 px-2 py-1 text-[10px] font-bold text-slate-200 hover:bg-white/10 cursor-pointer"
                            >
                              না
                            </button>
                          </div>
                        )
                      )}
                    </div>
                  </div>
                )
              })
            )}
          </div>

          {openReportCount > 0 && (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-950/35 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs text-rose-200">
              <div className="flex items-center gap-2">
                <Flag size={14} className="text-rose-400 shrink-0" />
                <span>এই প্ল্যাটফর্মে {openReportCount}টি ইউজার রিপোর্ট মডারেশনের অপেক্ষায় আছে।</span>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('reports')}
                className="rounded-xl bg-rose-500 hover:bg-rose-400 px-3 py-1 text-[11px] font-black text-white cursor-pointer"
              >
                রিপোর্ট মডারেশন খুলুন
              </button>
            </div>
          )}
        </div>
      )}

      {/* SUB-TAB 3: WATCH SESSIONS & ANTI-FRAUD REVIEW */}
      {subTab === 'watches' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {[
              { id: 'all', label: `সব (${scopedSessions.length})` },
              { id: 'pending_review', label: `Pending Review (${scopedSessions.filter((s) => s.status === 'pending_review').length})` },
              { id: 'approved', label: `Approved (${scopedSessions.filter((s) => s.status === 'approved').length})` },
              { id: 'rejected', label: `Rejected (${scopedSessions.filter((s) => s.status === 'rejected').length})` },
              { id: 'fraud_flagged', label: `Fraud (${scopedSessions.filter((s) => s.status === 'fraud_flagged').length})` },
            ].map((f) => (
              <button
                key={f.id}
                type="button"
                onClick={() => setWatchStatusFilter(f.id)}
                className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                  watchStatusFilter === f.id
                    ? 'bg-cyan-400 text-slate-950 font-black'
                    : 'border border-blue-500/25 bg-[#0d1b3e] text-slate-300 hover:text-white'
                }`}
              >
                {f.label}
              </button>
            ))}
          </div>

          {filteredSessions.length === 0 ? (
            <div className="rounded-3xl border border-blue-500/25 bg-[#0d1b3e] p-6 text-center text-xs text-slate-300">
              নির্বাচিত ফিল্টারে কোনো {platform} ওয়াচ সেশন পাওয়া যায়নি।
            </div>
          ) : (
            filteredSessions.slice(0, 80).map((s) => {
              const u = userMap[s.user_id]
              const vid = videoMap[s.video_id]
              return (
                <div key={s.id} className="rounded-2xl border border-blue-500/25 bg-[#0d1b3e] p-3.5 space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <p className="text-xs font-black text-white">
                        {u?.full_name || s.user_id.slice(0, 8)} {u?.phone ? `(${u.phone})` : ''} · {vid?.title || 'Video'}
                      </p>
                      <p className="text-[11px] text-slate-300 tabular-nums">
                        Watched: {s.watched_seconds}s / {s.required_seconds}s · +{s.points_awarded} pts · Status:{' '}
                        <span
                          className={`font-bold ${
                            s.status === 'approved'
                              ? 'text-emerald-300'
                              : s.status === 'pending_review'
                              ? 'text-amber-300'
                              : s.status === 'rejected' || s.status === 'fraud_flagged'
                              ? 'text-rose-300'
                              : 'text-cyan-300'
                          }`}
                        >
                          {s.status}
                        </span>
                      </p>
                      <p className="text-[10px] text-slate-400 tabular-nums">
                        সময়: {formatAdminDateTime(s.completed_at || s.created_at)}
                        {s.reviewed_at ? ` · রিভিউ: ${formatAdminDateTime(s.reviewed_at)}` : ''}
                        {s.review_note ? ` · নোট: ${s.review_note}` : ''}
                      </p>
                    </div>
                    {s.status === 'pending_review' && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <input
                          type="text"
                          value={watchNotes[s.id] || ''}
                          onChange={(e) => setWatchNotes((prev) => ({ ...prev, [s.id]: e.target.value }))}
                          placeholder="রিভিউ নোট (ঐচ্ছিক)"
                          className="rounded-xl border border-blue-500/30 bg-[#061021] px-2.5 py-1.5 text-[11px] text-white w-40"
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleWatchReview(s.id, 'approve')}
                          className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-xs font-black text-slate-950 flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `watch:${s.id}:approve` && <Loader2 size={12} className="animate-spin" />}
                          <span>{activeActionKey === `watch:${s.id}:approve` ? 'অনুমোদন হচ্ছে…' : 'Approve Pts'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleWatchReview(s.id, 'reject')}
                          className="rounded-xl bg-rose-500 hover:bg-rose-400 px-3 py-1.5 text-xs font-black text-white flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `watch:${s.id}:reject` && <Loader2 size={12} className="animate-spin" />}
                          <span>Reject</span>
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleWatchReview(s.id, 'flag_fraud')}
                          className="rounded-xl border border-amber-400/50 bg-amber-500/15 hover:bg-amber-500/25 px-3 py-1.5 text-xs font-bold text-amber-200 flex items-center gap-1 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                        >
                          {activeActionKey === `watch:${s.id}:flag_fraud` && <Loader2 size={12} className="animate-spin" />}
                          <span>Fraud</span>
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      )}

      {/* SUB-TAB 4: VIDEO REPORTS, MODERATION & AUDIT HISTORY */}
      {subTab === 'reports' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'all', label: `সব রিপোর্ট (${scopedReports.length})` },
                { id: 'open', label: `অপেক্ষমান (${scopedReports.filter((r) => (r.status || 'open') === 'open').length})` },
                { id: 'reviewed', label: `সমাধানকৃত (${scopedReports.filter((r) => r.status === 'reviewed').length})` },
                { id: 'dismissed', label: `খারিজকৃত (${scopedReports.filter((r) => r.status === 'dismissed').length})` },
              ].map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReportStatusFilter(f.id as any)}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-bold transition cursor-pointer ${
                    reportStatusFilter === f.id
                      ? 'bg-rose-500 text-white font-black'
                      : 'border border-blue-500/25 bg-[#0d1b3e] text-slate-300 hover:text-white'
                  }`}
                >
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {filteredReports.length === 0 ? (
            <div className="rounded-3xl border border-blue-500/25 bg-[#0d1b3e] p-6 text-center text-xs text-slate-300">
              নির্বাচিত ফিল্টারে {platform} প্ল্যাটফর্মের কোনো ভিডিও রিপোর্ট নেই।
            </div>
          ) : (
            <div className="space-y-3">
              {filteredReports.map((r) => {
                const vid = videoMap[r.video_id]
                const reporter = userMap[r.user_id]
                const repStatus = (r.status || 'open') as 'open' | 'reviewed' | 'dismissed'
                const repMeta = getReportStatusMeta(repStatus)
                const safeRepVidUrl = vid ? sanitizePlatformLaunchUrl(vid.video_url, platform) : null
                return (
                  <div key={r.id} className="rounded-3xl border border-rose-500/35 bg-[#1b0b16] p-4 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="flex items-start gap-3 min-w-0 flex-1">
                        <img
                          src={vid?.thumbnail_url || '/icons/referral-banner-hero.jpg'}
                          alt={vid?.title || 'Reported Video'}
                          referrerPolicy="no-referrer"
                          onError={(e) => {
                            e.currentTarget.src = '/icons/referral-banner-hero.jpg'
                          }}
                          className="w-16 h-12 rounded-xl object-cover shrink-0 bg-slate-900"
                        />
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="text-xs font-black text-white truncate">
                              {vid?.title || `Video #${String(r.video_id).slice(0, 8)}`}
                            </p>
                            <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-bold ${repMeta.toneClass}`}>
                              {repMeta.label}
                            </span>
                            {vid && (
                              <span
                                className={`rounded-md px-1.5 py-0.5 text-[9px] font-black ${
                                  vid.status === 'active'
                                    ? 'bg-emerald-500/20 text-emerald-300'
                                    : vid.status === 'removed'
                                    ? 'bg-rose-500/25 text-rose-200'
                                    : 'bg-amber-500/20 text-amber-300'
                                }`}
                              >
                                Video: {vid.status}
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-rose-200">
                            <strong className="text-rose-300">রিপোর্টের কারণ:</strong> {r.reason}
                          </p>
                          <p className="text-[11px] text-slate-300">
                            রিপোর্টকারী: {reporter?.full_name || String(r.user_id).slice(0, 8)} {reporter?.phone ? `(${reporter.phone})` : ''} · সময়: {formatAdminDateTime(r.created_at)}
                          </p>
                        </div>
                      </div>
                      {safeRepVidUrl && (
                        <a
                          href={safeRepVidUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-200 inline-flex items-center gap-1 hover:bg-cyan-500/20 shrink-0"
                        >
                          <ExternalLink size={12} />
                          <span>ভিডিও দেখুন</span>
                        </a>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      <input
                        type="text"
                        value={reportNotes[r.id] || ''}
                        onChange={(e) => setReportNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                        placeholder="মডারেশন নোট (Audit Log-এ সংরক্ষিত হবে)"
                        className="flex-1 min-w-[180px] rounded-xl border border-white/15 bg-black/40 px-3 py-1.5 text-xs text-white"
                      />
                      {vid && vid.status === 'active' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleModerateReport(r, 'reviewed', 'pause')}
                            className="rounded-xl bg-amber-400 hover:bg-amber-300 px-3 py-1.5 text-[11px] font-black text-slate-950 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            {activeActionKey === `report:${r.id}:reviewed:pause` && <Loader2 size={12} className="animate-spin" />}
                            <span>ভিডিও Hide/Pause ও সমাধান</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleModerateReport(r, 'reviewed', 'remove')}
                            className="rounded-xl bg-rose-500 hover:bg-rose-400 px-3 py-1.5 text-[11px] font-black text-white flex items-center gap-1 cursor-pointer disabled:opacity-60"
                          >
                            {activeActionKey === `report:${r.id}:reviewed:remove` && <Loader2 size={12} className="animate-spin" />}
                            <span>ভিডিও Remove ও সমাধান</span>
                          </button>
                        </>
                      )}
                      {vid && vid.status !== 'active' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleModerateReport(r, 'reviewed', 'activate')}
                          className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-3 py-1.5 text-[11px] font-black text-slate-950 flex items-center gap-1 cursor-pointer disabled:opacity-60"
                        >
                          {activeActionKey === `report:${r.id}:reviewed:activate` && <Loader2 size={12} className="animate-spin" />}
                          <span>ভিডিও পুনরায় সক্রিয়</span>
                        </button>
                      )}
                      {repStatus !== 'reviewed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleModerateReport(r, 'reviewed')}
                          className="rounded-xl border border-emerald-400/50 bg-emerald-500/15 hover:bg-emerald-500/25 px-3 py-1.5 text-[11px] font-bold text-emerald-200 cursor-pointer disabled:opacity-60"
                        >
                          সমাধানকৃত (Resolve)
                        </button>
                      )}
                      {repStatus !== 'dismissed' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleModerateReport(r, 'dismissed')}
                          className="rounded-xl border border-slate-400/40 bg-slate-500/15 hover:bg-slate-500/25 px-3 py-1.5 text-[11px] font-bold text-slate-200 cursor-pointer disabled:opacity-60"
                        >
                          খারিজ (Dismiss)
                        </button>
                      )}
                      {repStatus !== 'open' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleModerateReport(r, 'open')}
                          className="rounded-xl border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 px-3 py-1.5 text-[11px] font-bold text-amber-200 cursor-pointer disabled:opacity-60"
                        >
                          Reopen
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {/* Moderation & Platform Audit History */}
          <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-2.5">
            <h4 className="text-xs font-black text-cyan-300 flex items-center gap-1.5">
              <FileText size={14} />
              <span>{platform} মডারেশন ও সেটিংস Audit History ({scopedAuditLogs.length})</span>
            </h4>
            {scopedAuditLogs.length === 0 ? (
              <p className="text-[11px] text-slate-400">সাম্প্রতিক কোনো মডারেশন বা সেটিংস অডিট লগ পাওয়া যায়নি।</p>
            ) : (
              <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
                {scopedAuditLogs.slice(0, 40).map((log) => (
                  <div key={log.id} className="rounded-xl border border-white/10 bg-[#061021] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="min-w-0">
                      <span className="font-black text-cyan-300">{log.action}</span>
                      <span className="text-slate-300"> · {log.target_type}</span>
                      {log.metadata?.note && <span className="text-slate-400"> · {String(log.metadata.note)}</span>}
                      {log.metadata?.title && <span className="text-slate-200"> · {String(log.metadata.title)}</span>}
                    </div>
                    <span className="text-[10px] text-slate-400 tabular-nums shrink-0">
                      {formatAdminDateTime(log.created_at)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-TAB 5: PLATFORM CATEGORIES, SETTINGS & REWARD RULES */}
      {subTab === 'settings' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <form onSubmit={handleSavePlatformSettings} className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-3">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Settings size={16} className="text-cyan-400" />
                <span>{platform} প্ল্যাটফর্ম সেটিংস</span>
              </h3>
              <div className="space-y-2 text-xs">
                <label className="flex items-center justify-between rounded-xl bg-[#061021] p-2.5 cursor-pointer">
                  <span>প্ল্যাটফর্ম সক্রিয় (Enabled)</span>
                  <input type="checkbox" checked={psEnabled} onChange={(e) => setPsEnabled(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
                </label>
                <label className="flex items-center justify-between rounded-xl bg-[#061021] p-2.5 cursor-pointer">
                  <span>ডিফল্ট Auto-Play Next</span>
                  <input type="checkbox" checked={psAutoPlay} onChange={(e) => setPsAutoPlay(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
                </label>
                <label className="flex items-center justify-between rounded-xl bg-[#061021] p-2.5 cursor-pointer">
                  <span>নতুন ক্যাম্পেইন তৈরি অনুমোদিত</span>
                  <input type="checkbox" checked={psAllowCreate} onChange={(e) => setPsAllowCreate(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
                </label>
                <label className="flex items-center justify-between rounded-xl bg-[#061021] p-2.5 cursor-pointer">
                  <span>লিংক Verify বাধ্যতামূলক</span>
                  <input type="checkbox" checked={psRequireVerify} onChange={(e) => setPsRequireVerify(e.target.checked)} className="h-4 w-4 accent-cyan-400" />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5 text-xs">
                <div>
                  <label className="text-[11px] text-slate-300">Auto-Play Countdown (10–15s)</label>
                  <input type="number" min={10} max={15} value={psCountdown} onChange={(e) => setPsCountdown(e.target.value)} className="mt-1 w-full rounded-xl bg-[#061021] px-3 py-2 text-white border border-blue-500/30" />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300">Min Watch Time (10–600s)</label>
                  <input type="number" min={10} max={600} value={psMinWatch} onChange={(e) => setPsMinWatch(e.target.value)} className="mt-1 w-full rounded-xl bg-[#061021] px-3 py-2 text-white border border-blue-500/30" />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300">Min Campaign Pts</label>
                  <input type="number" min={10} value={psMinCamp} onChange={(e) => setPsMinCamp(e.target.value)} className="mt-1 w-full rounded-xl bg-[#061021] px-3 py-2 text-white border border-blue-500/30" />
                </div>
                <div>
                  <label className="text-[11px] text-slate-300">Max Campaign Pts</label>
                  <input type="number" min={100} value={psMaxCamp} onChange={(e) => setPsMaxCamp(e.target.value)} className="mt-1 w-full rounded-xl bg-[#061021] px-3 py-2 text-white border border-blue-500/30" />
                </div>
              </div>
              <textarea
                rows={2}
                value={psPolicy}
                onChange={(e) => setPsPolicy(e.target.value)}
                placeholder="প্ল্যাটফর্ম নীতিমালা বার্তা"
                className="w-full rounded-xl bg-[#061021] p-2.5 text-xs text-white border border-blue-500/30"
              />
              <button
                type="submit"
                disabled={isBusy}
                className="w-full rounded-xl bg-cyan-400 hover:bg-cyan-300 py-2.5 text-xs font-black text-slate-950 flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
              >
                {activeActionKey === 'settings:save' && <Loader2 size={14} className="animate-spin" />}
                <span>{activeActionKey === 'settings:save' ? 'সেভ হচ্ছে…' : `${platform} সেটিংস সেভ করুন`}</span>
              </button>
            </form>

            <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-3">
              <h3 className="text-sm font-black text-white flex items-center gap-2">
                <Layers size={16} className="text-cyan-400" />
                <span>{platform} ক্যাটাগরি ({scopedCategories.length})</span>
              </h3>
              <form onSubmit={handleAddCategory} className="space-y-2">
                <input
                  type="text"
                  value={catName}
                  onChange={(e) => setCatName(e.target.value)}
                  placeholder={`নতুন ${platform} ক্যাটাগরি নাম`}
                  className="w-full rounded-xl bg-[#061021] px-3 py-2 text-xs text-white border border-blue-500/30"
                  required
                />
                <input
                  type="text"
                  value={catDesc}
                  onChange={(e) => setCatDesc(e.target.value)}
                  placeholder="সংক্ষিপ্ত বিবরণ"
                  className="w-full rounded-xl bg-[#061021] px-3 py-2 text-xs text-white border border-blue-500/30"
                />
                <button
                  type="submit"
                  disabled={isBusy}
                  className="rounded-xl bg-emerald-500 hover:bg-emerald-400 px-4 py-2 text-xs font-black text-slate-950 inline-flex items-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                >
                  {activeActionKey === 'cat:add' ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
                  <span>{activeActionKey === 'cat:add' ? 'যোগ হচ্ছে…' : 'ক্যাটাগরি যোগ'}</span>
                </button>
              </form>
              <div className="space-y-1.5">
                {scopedCategories.map((c) => (
                  <div key={c.id} className="rounded-xl border border-white/10 bg-[#061021] px-3 py-2 space-y-2 text-xs">
                    {editingCatId === c.id ? (
                      <div className="space-y-2">
                        <input
                          type="text"
                          value={editCatName}
                          onChange={(e) => setEditCatName(e.target.value)}
                          className="w-full rounded-lg bg-[#0d1b3e] px-2.5 py-1.5 text-xs text-white border border-cyan-400/40"
                        />
                        <input
                          type="text"
                          value={editCatDesc}
                          onChange={(e) => setEditCatDesc(e.target.value)}
                          placeholder="বিবরণ"
                          className="w-full rounded-lg bg-[#0d1b3e] px-2.5 py-1.5 text-xs text-white border border-blue-500/30"
                        />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleSaveEditedCategory(c)}
                            className="rounded-lg bg-cyan-400 px-3 py-1 text-[11px] font-black text-slate-950 cursor-pointer"
                          >
                            সেভ
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingCatId(null)}
                            className="rounded-lg border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-300 cursor-pointer"
                          >
                            বাতিল
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">{c.name}</p>
                          <p className="text-[10px] text-slate-400 truncate">{c.description}</p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setEditingCatId(c.id)
                              setEditCatName(c.name)
                              setEditCatDesc(c.description || '')
                            }}
                            className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleCategory(c)}
                            className={`rounded-lg px-2.5 py-1 text-[10px] font-black flex items-center gap-1 active:scale-95 transition-all cursor-pointer ${
                              c.is_active ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30' : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                            }`}
                          >
                            {activeActionKey === `cat:${c.id}` && <Loader2 size={11} className="animate-spin" />}
                            <span>{c.is_active ? 'সক্রিয়' : 'নিষ্ক্রিয়'}</span>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Per-Platform Daily Watch Limit & Reward Rules Control */}
          <div className="rounded-3xl border border-amber-400/35 bg-[#0d1b3e] p-4 space-y-2.5">
            <h3 className="text-sm font-black text-white flex items-center gap-2">
              <Sliders size={16} className="text-amber-400" />
              <span>{platform} ওয়াচ লিমিট ও রিওয়ার্ড রুল ({scopedRules.length})</span>
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
              {scopedRules.map((rule) => (
                <div key={rule.id} className="rounded-2xl border border-white/10 bg-[#061021] p-3 space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-white truncate">{rule.title}</p>
                      <p className="text-[10px] text-cyan-300 tabular-nums">
                        +{rule.points_per_action} pts · {rule.min_watch_seconds}s · দৈনিক লিমিট: {rule.daily_limit}/দিন · {rule.is_active ? 'Active' : 'Paused'}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (editingPlatformRuleId === rule.id) {
                          setEditingPlatformRuleId(null)
                        } else {
                          setEditingPlatformRuleId(rule.id)
                          setEditRulePoints(String(rule.points_per_action))
                          setEditRuleMinWatch(String(rule.min_watch_seconds))
                          setEditRuleDailyLimit(String(rule.daily_limit))
                          setEditRuleActive(Boolean(rule.is_active))
                        }
                      }}
                      className="rounded-lg border border-amber-400/45 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-200 cursor-pointer shrink-0"
                    >
                      {editingPlatformRuleId === rule.id ? 'বন্ধ' : 'Edit Rule'}
                    </button>
                  </div>
                  {editingPlatformRuleId === rule.id && (
                    <div className="grid grid-cols-3 gap-2 pt-1 border-t border-white/10">
                      <div>
                        <label className="text-[10px] text-slate-400">Points</label>
                        <input type="number" min={0} value={editRulePoints} onChange={(e) => setEditRulePoints(e.target.value)} className="mt-0.5 w-full rounded-lg bg-[#0d1b3e] px-2 py-1 text-white border border-blue-500/30" />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400">Watch (s)</label>
                        <input type="number" min={5} max={600} value={editRuleMinWatch} onChange={(e) => setEditRuleMinWatch(e.target.value)} className="mt-0.5 w-full rounded-lg bg-[#0d1b3e] px-2 py-1 text-white border border-blue-500/30" />
                      </div>
                      <div>
                        <label className="text-[10px] text-slate-400">Daily Limit</label>
                        <input type="number" min={1} value={editRuleDailyLimit} onChange={(e) => setEditRuleDailyLimit(e.target.value)} className="mt-0.5 w-full rounded-lg bg-[#0d1b3e] px-2 py-1 text-white border border-blue-500/30" />
                      </div>
                      <label className="col-span-2 flex items-center gap-2 text-[11px] text-slate-200 cursor-pointer">
                        <input type="checkbox" checked={editRuleActive} onChange={(e) => setEditRuleActive(e.target.checked)} className="h-3.5 w-3.5 accent-emerald-400" />
                        <span>রুল সক্রিয় (Active)</span>
                      </label>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleSaveScopedRule(rule)}
                        className="rounded-lg bg-amber-400 hover:bg-amber-300 px-2.5 py-1.5 text-[11px] font-black text-slate-950 cursor-pointer"
                      >
                        সেভ করুন
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ============================================================================
// 2. SHARED POINT MANAGEMENT VIEW
// ============================================================================
export function SharedPointManagementView({ props }: { props: AdminMultiPlatformProps }) {
  const {
    client,
    users,
    pointPackages,
    pointRewardRules,
    pointTransactions,
    userPointWallets,
    auditLogs = [],
    busy,
    setBusy,
    setNotice,
    loadData,
  } = props

  const [pkgName, setPkgName] = useState('')
  const [pkgTagline, setPkgTagline] = useState('')
  const [pkgPoints, setPkgPoints] = useState('250')
  const [pkgBonus, setPkgBonus] = useState('25')
  const [pkgPriceTaka, setPkgPriceTaka] = useState('50')
  const [pkgPopular, setPkgPopular] = useState(false)

  // Edit Existing Package State
  const [editingPkgId, setEditingPkgId] = useState<string | null>(null)
  const [editPkgName, setEditPkgName] = useState('')
  const [editPkgTagline, setEditPkgTagline] = useState('')
  const [editPkgPoints, setEditPkgPoints] = useState('100')
  const [editPkgBonus, setEditPkgBonus] = useState('0')
  const [editPkgPriceTaka, setEditPkgPriceTaka] = useState('25')
  const [editPkgSortOrder, setEditPkgSortOrder] = useState('1')
  const [editPkgPopular, setEditPkgPopular] = useState(false)
  const [editPkgActive, setEditPkgActive] = useState(true)

  // Edit Existing Reward Rule State
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null)
  const [editRuleTitle, setEditRuleTitle] = useState('')
  const [editRuleDesc, setEditRuleDesc] = useState('')
  const [editRulePoints, setEditRulePoints] = useState('20')
  const [editRuleMinWatch, setEditRuleMinWatch] = useState('30')
  const [editRuleDailyLimit, setEditRuleDailyLimit] = useState('20')
  const [editRuleActive, setEditRuleActive] = useState(true)

  const [adjUserId, setAdjUserId] = useState('')
  const [adjDelta, setAdjDelta] = useState('100')
  const [adjNote, setAdjNote] = useState('Admin promotional point grant')

  const [activeActionKey, setActiveActionKey] = useState<string | null>(null)
  const [localFeedback, setLocalFeedback] = useState<LocalFeedback | null>(null)
  const isBusy = busy || activeActionKey !== null

  const pushFeedback = (text: string, tone: 'success' | 'error' = 'success') => {
    setLocalFeedback({ text, tone })
    setNotice(text)
  }

  async function handleCreatePackage(e: React.FormEvent) {
    e.preventDefault()
    if (pkgName.trim().length < 2) {
      pushFeedback('প্যাকেজের নাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'error')
      return
    }
    const pts = Math.max(10, Math.round(Number(pkgPoints) || 100))
    const bonus = Math.max(0, Math.round(Number(pkgBonus) || 0))
    const pricePaisa = Math.max(100, Math.round((Number(pkgPriceTaka) || 10) * 100))
    setBusy(true)
    setActiveActionKey('pkg:create')
    try {
      const { error: rpcErr } = await client.rpc('admin_save_point_package', {
        p_package_id: null,
        p_name: pkgName.trim(),
        p_tagline: pkgTagline.trim() || 'VIP Point Store Package',
        p_points: pts,
        p_bonus_points: bonus,
        p_price_paisa: pricePaisa,
        p_sort_order: pointPackages.length + 1,
        p_is_popular: pkgPopular,
        p_is_active: true,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: insErr } = await client.from('point_packages').insert({
            name: pkgName.trim(),
            tagline: pkgTagline.trim() || 'VIP Point Store Package',
            points: pts,
            bonus_points: bonus,
            price_paisa: pricePaisa,
            sort_order: pointPackages.length + 1,
            is_popular: pkgPopular,
            is_active: true,
          })
          if (insErr) throw insErr
        } else {
          throw rpcErr
        }
      }
      setPkgName('')
      setPkgTagline('')
      setPkgPopular(false)
      pushFeedback('নতুন VIP পয়েন্ট প্যাকেজ সফলভাবে যোগ করা হয়েছে!', 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('প্যাকেজ যোগ ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  function startEditPackage(pkg: PointPackage) {
    setEditingPkgId(pkg.id)
    setEditPkgName(pkg.name)
    setEditPkgTagline(pkg.tagline || '')
    setEditPkgPoints(String(pkg.points))
    setEditPkgBonus(String(pkg.bonus_points))
    setEditPkgPriceTaka(String((Number(pkg.price_paisa || 0) / 100).toFixed(pkg.price_paisa % 100 === 0 ? 0 : 2)))
    setEditPkgSortOrder(String(pkg.sort_order || 1))
    setEditPkgPopular(Boolean(pkg.is_popular))
    setEditPkgActive(Boolean(pkg.is_active))
  }

  async function handleSaveEditedPackage(e: React.FormEvent) {
    e.preventDefault()
    if (!editingPkgId) return
    if (editPkgName.trim().length < 2) {
      pushFeedback('প্যাকেজের নাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'error')
      return
    }
    const pts = Math.max(1, Math.round(Number(editPkgPoints) || 100))
    const bonus = Math.max(0, Math.round(Number(editPkgBonus) || 0))
    const pricePaisa = Math.max(100, Math.round((Number(editPkgPriceTaka) || 10) * 100))
    const sortOrd = Math.max(0, Math.round(Number(editPkgSortOrder) || 1))

    setBusy(true)
    setActiveActionKey(`pkg:edit:${editingPkgId}`)
    try {
      const { error: rpcErr } = await client.rpc('admin_save_point_package', {
        p_package_id: editingPkgId,
        p_name: editPkgName.trim(),
        p_tagline: editPkgTagline.trim() || 'VIP Point Store Package',
        p_points: pts,
        p_bonus_points: bonus,
        p_price_paisa: pricePaisa,
        p_sort_order: sortOrd,
        p_is_popular: editPkgPopular,
        p_is_active: editPkgActive,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('point_packages')
            .update({
              name: editPkgName.trim(),
              tagline: editPkgTagline.trim() || 'VIP Point Store Package',
              points: pts,
              bonus_points: bonus,
              price_paisa: pricePaisa,
              sort_order: sortOrd,
              is_popular: editPkgPopular,
              is_active: editPkgActive,
              updated_at: new Date().toISOString(),
            })
            .eq('id', editingPkgId)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }
      setEditingPkgId(null)
      pushFeedback(`"${editPkgName.trim()}" প্যাকেজ সফলভাবে আপডেট হয়েছে!`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('প্যাকেজ এডিট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleTogglePackage(pkg: PointPackage) {
    setBusy(true)
    setActiveActionKey(`pkg:${pkg.id}`)
    try {
      const { error: rpcErr } = await client.rpc('admin_save_point_package', {
        p_package_id: pkg.id,
        p_name: pkg.name,
        p_tagline: pkg.tagline || 'VIP Point Store Package',
        p_points: pkg.points,
        p_bonus_points: pkg.bonus_points,
        p_price_paisa: pkg.price_paisa,
        p_sort_order: pkg.sort_order,
        p_is_popular: pkg.is_popular,
        p_is_active: !pkg.is_active,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('point_packages')
            .update({ is_active: !pkg.is_active })
            .eq('id', pkg.id)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }
      pushFeedback(`"${pkg.name}" প্যাকেজ ${!pkg.is_active ? 'সক্রিয়' : 'লুকানো'} করা হয়েছে।`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('প্যাকেজ আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleAdjustPoints(e: React.FormEvent) {
    e.preventDefault()
    if (!adjUserId) {
      pushFeedback('ইউজার নির্বাচন করুন।', 'error')
      return
    }
    setBusy(true)
    setActiveActionKey('points:adjust')
    try {
      const { error } = await client.rpc('admin_manage_user_points', {
        p_user_id: adjUserId,
        p_delta: Number(adjDelta) || 0,
        p_note: adjNote.trim(),
      })
      if (error) throw error
      pushFeedback('ইউজারের পয়েন্ট সফলভাবে সমন্বয় করা হয়েছে!', 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('পয়েন্ট সমন্বয় ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  function startEditRule(rule: PointRewardRule) {
    setEditingRuleId(rule.id)
    setEditRuleTitle(rule.title)
    setEditRuleDesc(rule.description || '')
    setEditRulePoints(String(rule.points_per_action))
    setEditRuleMinWatch(String(rule.min_watch_seconds))
    setEditRuleDailyLimit(String(rule.daily_limit))
    setEditRuleActive(Boolean(rule.is_active))
  }

  async function handleSaveEditedRule(e: React.FormEvent) {
    e.preventDefault()
    if (!editingRuleId) return
    if (editRuleTitle.trim().length < 2) {
      pushFeedback('রুলের শিরোনাম কমপক্ষে ২ অক্ষরের হতে হবে।', 'error')
      return
    }
    const pts = Math.max(0, Math.round(Number(editRulePoints) || 0))
    const minW = Math.max(5, Math.min(600, Math.round(Number(editRuleMinWatch) || 30)))
    const daily = Math.max(1, Math.round(Number(editRuleDailyLimit) || 1))
    setBusy(true)
    setActiveActionKey(`rule:edit:${editingRuleId}`)
    try {
      const { error: rpcErr } = await client.rpc('admin_save_point_reward_rule', {
        p_rule_id: editingRuleId,
        p_title: editRuleTitle.trim(),
        p_description: editRuleDesc.trim(),
        p_points_per_action: pts,
        p_min_watch_seconds: minW,
        p_daily_limit: daily,
        p_is_active: editRuleActive,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('point_reward_rules')
            .update({
              title: editRuleTitle.trim(),
              description: editRuleDesc.trim(),
              points_per_action: pts,
              min_watch_seconds: minW,
              daily_limit: daily,
              is_active: editRuleActive,
              updated_at: new Date().toISOString(),
            })
            .eq('id', editingRuleId)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }
      setEditingRuleId(null)
      pushFeedback(`"${editRuleTitle.trim()}" রুল সফলভাবে আপডেট হয়েছে!`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('রুল আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  async function handleToggleRule(rule: PointRewardRule) {
    setBusy(true)
    setActiveActionKey(`rule:${rule.id}`)
    try {
      const { error: rpcErr } = await client.rpc('admin_save_point_reward_rule', {
        p_rule_id: rule.id,
        p_title: rule.title,
        p_description: rule.description || '',
        p_points_per_action: rule.points_per_action,
        p_min_watch_seconds: rule.min_watch_seconds,
        p_daily_limit: rule.daily_limit,
        p_is_active: !rule.is_active,
      })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: updErr } = await client
            .from('point_reward_rules')
            .update({ is_active: !rule.is_active })
            .eq('id', rule.id)
          if (updErr) throw updErr
        } else {
          throw rpcErr
        }
      }
      pushFeedback(`"${rule.title}" রুল ${!rule.is_active ? 'সক্রিয়' : 'বিরতিতে'} করা হয়েছে।`, 'success')
      await loadData()
    } catch (err: any) {
      pushFeedback('রুল আপডেট ব্যর্থ: ' + translateMultiPlatformError(err), 'error')
    } finally {
      setBusy(false)
      setActiveActionKey(null)
    }
  }

  const pointAdminAuditLogs = useMemo(
    () =>
      auditLogs.filter((l) => {
        const a = String(l.action || '')
        return (
          a.startsWith('point_package_') ||
          a.startsWith('point_rule_') ||
          a === 'admin_adjust_points' ||
          a.startsWith('platform_settings_')
        )
      }),
    [auditLogs]
  )

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-amber-400/45 bg-gradient-to-r from-[#241805] to-[#081530] p-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-400 text-slate-950">
            <Crown size={22} />
          </div>
          <div>
            <h2 className="text-lg font-black text-white">Shared Point Management</h2>
            <p className="text-xs text-slate-300">
              VIP Point Packages, Reward Rules, Point Ledger Audit এবং Manual Point Adjustment
            </p>
          </div>
        </div>
      </div>

      {localFeedback && (
        <div
          role="status"
          className={`rounded-2xl border px-3.5 py-2.5 text-xs font-bold flex items-center justify-between gap-2 shadow-lg ${
            localFeedback.tone === 'success'
              ? 'border-emerald-400/60 bg-emerald-950/80 text-emerald-200'
              : 'border-rose-400/60 bg-rose-950/80 text-rose-200'
          }`}
        >
          <div className="flex items-center gap-2 min-w-0">
            {localFeedback.tone === 'success' ? (
              <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="text-rose-400 shrink-0" />
            )}
            <span className="break-words">{localFeedback.text}</span>
          </div>
          <button type="button" onClick={() => setLocalFeedback(null)} className="p-1 rounded-lg hover:bg-white/10 shrink-0 cursor-pointer">
            <X size={14} />
          </button>
        </div>
      )}

      {/* Packages + Manual Point Adjustment */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-3">
          <form onSubmit={handleCreatePackage} className="space-y-2.5">
            <h3 className="text-sm font-black text-white flex items-center gap-1.5">
              <Coins size={16} className="text-amber-400" />
              <span>VIP Point Package যোগ ও ব্যবস্থাপনা</span>
            </h3>
            <input
              type="text"
              value={pkgName}
              onChange={(e) => setPkgName(e.target.value)}
              placeholder="প্যাকেজের নাম (যেমন: Silver Creator)"
              className="w-full rounded-xl bg-[#061021] px-3 py-2 text-xs text-white border border-blue-500/30"
              required
            />
            <input
              type="text"
              value={pkgTagline}
              onChange={(e) => setPkgTagline(e.target.value)}
              placeholder="ট্যাগলাইন"
              className="w-full rounded-xl bg-[#061021] px-3 py-2 text-xs text-white border border-blue-500/30"
            />
            <div className="grid grid-cols-3 gap-2 text-xs">
              <input type="number" min={10} value={pkgPoints} onChange={(e) => setPkgPoints(e.target.value)} placeholder="Points" className="rounded-xl bg-[#061021] px-3 py-2 text-white border border-blue-500/30" />
              <input type="number" min={0} value={pkgBonus} onChange={(e) => setPkgBonus(e.target.value)} placeholder="Bonus Pts" className="rounded-xl bg-[#061021] px-3 py-2 text-white border border-blue-500/30" />
              <input type="number" min={1} value={pkgPriceTaka} onChange={(e) => setPkgPriceTaka(e.target.value)} placeholder="Price ৳" className="rounded-xl bg-[#061021] px-3 py-2 text-white border border-blue-500/30" />
            </div>
            <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
              <input type="checkbox" checked={pkgPopular} onChange={(e) => setPkgPopular(e.target.checked)} className="h-4 w-4 accent-amber-400" />
              <span>Popular Badge দেখান</span>
            </label>
            <button
              type="submit"
              disabled={isBusy}
              className="w-full rounded-xl bg-amber-400 hover:bg-amber-300 py-2.5 text-xs font-black text-slate-950 flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
            >
              {activeActionKey === 'pkg:create' && <Loader2 size={14} className="animate-spin" />}
              <span>{activeActionKey === 'pkg:create' ? 'যোগ হচ্ছে…' : 'প্যাকেজ যোগ করুন'}</span>
            </button>
          </form>

          {editingPkgId && (
            <form onSubmit={handleSaveEditedPackage} className="rounded-2xl border-2 border-amber-400/60 bg-[#151e3b] p-3 space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-black text-amber-300">প্যাকেজ এডিট করুন</span>
                <button type="button" onClick={() => setEditingPkgId(null)} className="text-[11px] font-bold text-slate-300 hover:text-white cursor-pointer">
                  বাতিল
                </button>
              </div>
              <input type="text" value={editPkgName} onChange={(e) => setEditPkgName(e.target.value)} placeholder="Name" className="w-full rounded-lg bg-[#061021] px-2.5 py-1.5 text-white border border-blue-500/30" required />
              <input type="text" value={editPkgTagline} onChange={(e) => setEditPkgTagline(e.target.value)} placeholder="Tagline" className="w-full rounded-lg bg-[#061021] px-2.5 py-1.5 text-white border border-blue-500/30" />
              <div className="grid grid-cols-4 gap-1.5">
                <div>
                  <label className="text-[10px] text-slate-400">Points</label>
                  <input type="number" min={1} value={editPkgPoints} onChange={(e) => setEditPkgPoints(e.target.value)} className="w-full rounded-lg bg-[#061021] px-2 py-1 text-white border border-blue-500/30" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Bonus</label>
                  <input type="number" min={0} value={editPkgBonus} onChange={(e) => setEditPkgBonus(e.target.value)} className="w-full rounded-lg bg-[#061021] px-2 py-1 text-white border border-blue-500/30" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Price ৳</label>
                  <input type="number" min={1} step="0.01" value={editPkgPriceTaka} onChange={(e) => setEditPkgPriceTaka(e.target.value)} className="w-full rounded-lg bg-[#061021] px-2 py-1 text-white border border-blue-500/30" />
                </div>
                <div>
                  <label className="text-[10px] text-slate-400">Order</label>
                  <input type="number" min={0} value={editPkgSortOrder} onChange={(e) => setEditPkgSortOrder(e.target.value)} className="w-full rounded-lg bg-[#061021] px-2 py-1 text-white border border-blue-500/30" />
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-3">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={editPkgPopular} onChange={(e) => setEditPkgPopular(e.target.checked)} className="accent-amber-400" />
                    <span>Popular</span>
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={editPkgActive} onChange={(e) => setEditPkgActive(e.target.checked)} className="accent-emerald-400" />
                    <span>Active</span>
                  </label>
                </div>
                <button type="submit" disabled={isBusy} className="rounded-lg bg-amber-400 px-3 py-1.5 font-black text-slate-950 cursor-pointer">
                  আপডেট সেভ
                </button>
              </div>
            </form>
          )}

          <div className="space-y-1.5 pt-1">
            {pointPackages.map((pkg) => (
              <div key={pkg.id} className="rounded-xl border border-white/10 bg-[#061021] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">
                    {pkg.name} ({pkg.points} + {pkg.bonus_points} pts){pkg.is_popular ? ' ★' : ''}
                  </p>
                  <p className="text-[10px] text-amber-300 tabular-nums">
                    {formatTakaFromPaisa(pkg.price_paisa)} · {pkg.tagline}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => startEditPackage(pkg)}
                    className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleTogglePackage(pkg)}
                    className={`rounded-lg px-2.5 py-1 text-[10px] font-black flex items-center gap-1 active:scale-95 transition-all cursor-pointer ${
                      pkg.is_active ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30' : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                    }`}
                  >
                    {activeActionKey === `pkg:${pkg.id}` && <Loader2 size={11} className="animate-spin" />}
                    <span>{pkg.is_active ? 'Active' : 'Hidden'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="space-y-4">
          <form onSubmit={handleAdjustPoints} className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-2.5">
            <h3 className="text-sm font-black text-white">ইউজার পয়েন্ট সমন্বয় (+ / -)</h3>
            <select
              value={adjUserId}
              onChange={(e) => setAdjUserId(e.target.value)}
              className="w-full rounded-xl bg-[#061021] px-3 py-2 text-xs text-white border border-blue-500/30"
              required
            >
              <option value="">-- ইউজার নির্বাচন করুন --</option>
              {users.map((u) => {
                const pw = userPointWallets.find((w) => w.user_id === u.id)
                return (
                  <option key={u.id} value={u.id}>
                    {u.full_name} ({u.phone || u.id.slice(0, 6)}) · {pw?.available_points || 0} pts
                  </option>
                )
              })}
            </select>
            <input
              type="number"
              value={adjDelta}
              onChange={(e) => setAdjDelta(e.target.value)}
              placeholder="পয়েন্ট সংখ্যা (+100 বা -50)"
              className="w-full rounded-xl bg-[#061021] px-3 py-2 text-xs text-white border border-blue-500/30"
              required
            />
            <input
              type="text"
              value={adjNote}
              onChange={(e) => setAdjNote(e.target.value)}
              placeholder="কারণ / নোট"
              className="w-full rounded-xl bg-[#061021] px-3 py-2 text-xs text-white border border-blue-500/30"
            />
            <button
              type="submit"
              disabled={isBusy}
              className="w-full rounded-xl bg-cyan-400 hover:bg-cyan-300 py-2.5 text-xs font-black text-slate-950 flex items-center justify-center gap-1.5 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
            >
              {activeActionKey === 'points:adjust' && <Loader2 size={14} className="animate-spin" />}
              <span>{activeActionKey === 'points:adjust' ? 'আপডেট হচ্ছে…' : 'পয়েন্ট আপডেট করুন'}</span>
            </button>
          </form>

          {/* Reward Rules (Editable!) */}
          <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-2.5">
            <h3 className="text-sm font-black text-white">Point Reward Rules (এডিটযোগ্য ও নীতিমালা-সম্মত)</h3>
            {editingRuleId && (
              <form onSubmit={handleSaveEditedRule} className="rounded-2xl border-2 border-cyan-400/60 bg-[#122042] p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-black text-cyan-300">রিওয়ার্ড রুল এডিট করুন</span>
                  <button type="button" onClick={() => setEditingRuleId(null)} className="text-[11px] font-bold text-slate-300 cursor-pointer">
                    বাতিল
                  </button>
                </div>
                <input type="text" value={editRuleTitle} onChange={(e) => setEditRuleTitle(e.target.value)} placeholder="শিরোনাম" className="w-full rounded-lg bg-[#061021] px-2.5 py-1.5 text-white border border-blue-500/30" required />
                <input type="text" value={editRuleDesc} onChange={(e) => setEditRuleDesc(e.target.value)} placeholder="বিবরণ" className="w-full rounded-lg bg-[#061021] px-2.5 py-1.5 text-white border border-blue-500/30" />
                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="text-[10px] text-slate-400">Points/Action</label>
                    <input type="number" min={0} value={editRulePoints} onChange={(e) => setEditRulePoints(e.target.value)} className="w-full rounded-lg bg-[#061021] px-2 py-1 text-white border border-blue-500/30" />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400">Min Watch (s)</label>
                    <input type="number" min={5} max={600} value={editRuleMinWatch} onChange={(e) => setEditRuleMinWatch(e.target.value)} className="w-full rounded-lg bg-[#061021] px-2 py-1 text-white border border-blue-500/30" />
                  </div>
                  <div>
                    <label className="text-[10px] text-slate-400">Daily Limit</label>
                    <input type="number" min={1} value={editRuleDailyLimit} onChange={(e) => setEditRuleDailyLimit(e.target.value)} className="w-full rounded-lg bg-[#061021] px-2 py-1 text-white border border-blue-500/30" />
                  </div>
                </div>
                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={editRuleActive} onChange={(e) => setEditRuleActive(e.target.checked)} className="accent-emerald-400" />
                    <span>সক্রিয় (Active)</span>
                  </label>
                  <button type="submit" disabled={isBusy} className="rounded-lg bg-cyan-400 px-3 py-1.5 font-black text-slate-950 cursor-pointer">
                    রুল সেভ করুন
                  </button>
                </div>
              </form>
            )}
            {pointRewardRules.map((rule) => (
              <div key={rule.id} className="rounded-xl border border-white/10 bg-[#061021] px-3 py-2 flex items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{rule.platform} · {rule.title}</p>
                  <p className="text-[10px] text-slate-300 tabular-nums">+{rule.points_per_action} pts · {rule.min_watch_seconds}s · লিমিট {rule.daily_limit}/দিন</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => startEditRule(rule)}
                    className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-1 text-[10px] font-bold text-amber-200 cursor-pointer"
                  >
                    Edit
                  </button>
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleToggleRule(rule)}
                    className={`rounded-lg px-2.5 py-1 text-[10px] font-black flex items-center gap-1 active:scale-95 transition-all cursor-pointer ${
                      rule.is_active ? 'bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30' : 'bg-rose-500/20 text-rose-300 hover:bg-rose-500/30'
                    }`}
                  >
                    {activeActionKey === `rule:${rule.id}` && <Loader2 size={11} className="animate-spin" />}
                    <span>{rule.is_active ? 'Active' : 'Paused'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Recent Point Transactions Audit */}
      <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-2">
        <h3 className="text-sm font-black text-white flex items-center gap-1.5">
          <Activity size={15} className="text-cyan-400" />
          <span>Point Transactions Audit ({pointTransactions.length})</span>
        </h3>
        <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
          {pointTransactions.slice(0, 60).map((tx) => {
            const u = users.find((x) => x.id === tx.user_id)
            return (
              <div key={tx.id} className="rounded-xl border border-white/10 bg-[#061021] px-3 py-2 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{u?.full_name || tx.user_id.slice(0, 8)} · {tx.description}</p>
                  <p className="text-[10px] text-slate-400">{tx.platform} · {tx.tx_type} · {formatAdminDateTime(tx.created_at)}</p>
                </div>
                <span className={`font-black tabular-nums shrink-0 ${tx.points_delta >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {tx.points_delta >= 0 ? `+${tx.points_delta}` : tx.points_delta} pts
                </span>
              </div>
            )
          })}
        </div>
      </div>

      {/* Admin Package/Rule Audit History */}
      {pointAdminAuditLogs.length > 0 && (
        <div className="rounded-3xl border border-cyan-500/30 bg-[#0d1b3e] p-4 space-y-2">
          <h3 className="text-sm font-black text-cyan-300 flex items-center gap-1.5">
            <FileText size={15} />
            <span>Admin Package &amp; Rule Audit History ({pointAdminAuditLogs.length})</span>
          </h3>
          <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
            {pointAdminAuditLogs.slice(0, 30).map((log) => (
              <div key={log.id} className="rounded-xl border border-white/10 bg-[#061021] px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                <div className="min-w-0 truncate">
                  <span className="font-black text-amber-300">{log.action}</span>
                  <span className="text-slate-300"> · {log.metadata?.name || log.metadata?.rule_slug || log.target_type}</span>
                </div>
                <span className="text-[10px] text-slate-400 shrink-0 tabular-nums">{formatAdminDateTime(log.created_at)}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

// ============================================================================
// 3. USER ACTIVITY MANAGEMENT VIEW
// ============================================================================
export function UserActivityManagementView({ props }: { props: AdminMultiPlatformProps }) {
  const { users, walletsList, userPointWallets, videoWatchSessions, creatorCampaigns, videoReports } = props
  const [search, setSearch] = useState('')
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return users
      .filter((u) => !q || String(u.full_name || '').toLowerCase().includes(q) || String(u.phone || '').includes(q))
      .slice(0, 40)
  }, [users, search])

  const selectedUser = users.find((u) => u.id === selectedUserId)
  const selWallet = walletsList.find((w) => w.user_id === selectedUserId)
  const selPoints = userPointWallets.find((p) => p.user_id === selectedUserId)
  const selWatches = videoWatchSessions.filter((s) => s.user_id === selectedUserId)
  const selCamps = creatorCampaigns.filter((c) => c.user_id === selectedUserId)
  const selReports = videoReports.filter((r) => r.user_id === selectedUserId)

  return (
    <div className="space-y-4">
      <div className="rounded-3xl border border-cyan-500/35 bg-[#0d1b3e] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-cyan-400 text-slate-950">
            <Users size={22} />
          </div>
          <div>
            <h2 className="text-lg font-black text-white">User Activity Management</h2>
            <p className="text-xs text-slate-300">ওয়াচ হিস্ট্রি, ক্রিয়েটর ক্যাম্পেইন, পয়েন্ট ও ফ্রড রিপোর্ট পর্যবেক্ষণ</p>
          </div>
        </div>
        <div className="relative min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="নাম বা ফোন দিয়ে খুঁজুন…"
            className="w-full rounded-xl border border-blue-500/35 bg-[#061021] pl-9 pr-3 py-2 text-xs text-white"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="space-y-2 max-h-[520px] overflow-y-auto pr-1">
          {filteredUsers.map((u) => {
            const pw = userPointWallets.find((p) => p.user_id === u.id)
            const watchCnt = videoWatchSessions.filter((s) => s.user_id === u.id).length
            const campCnt = creatorCampaigns.filter((c) => c.user_id === u.id).length
            const active = selectedUserId === u.id
            return (
              <button
                key={u.id}
                type="button"
                onClick={() => setSelectedUserId(u.id)}
                className={`w-full rounded-2xl border p-3 text-left flex items-center justify-between gap-2 transition active:scale-[0.99] cursor-pointer ${
                  active ? 'border-cyan-400 bg-cyan-500/15' : 'border-blue-500/25 bg-[#0d1b3e]'
                }`}
              >
                <div className="min-w-0">
                  <p className="text-xs font-black text-white truncate">{u.full_name}</p>
                  <p className="text-[10px] text-slate-300 tabular-nums">
                    {u.phone || 'N/A'} · ওয়াচ: {watchCnt} · ক্যাম্পেইন: {campCnt}
                  </p>
                </div>
                <span className="text-xs font-black text-amber-300 tabular-nums shrink-0">
                  {pw?.available_points || 0} pts
                </span>
              </button>
            )
          })}
        </div>

        <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e] p-4 space-y-3">
          {!selectedUser ? (
            <div className="py-16 text-center text-xs text-slate-400">
              বিস্তারিত অ্যাক্টিভিটি দেখতে বাম তালিকা থেকে একজন ইউজার নির্বাচন করুন।
            </div>
          ) : (
            <>
              <div>
                <h3 className="text-sm font-black text-white">{selectedUser.full_name}</h3>
                <p className="text-xs text-cyan-300 tabular-nums">
                  {selectedUser.phone || selectedUser.id} · {selectedUser.is_banned ? 'Banned' : 'Active'}
                </p>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-center text-xs tabular-nums">
                <div className="rounded-xl bg-[#061021] p-2">
                  <p className="text-[10px] text-slate-400">Active ৳</p>
                  <p className="font-black text-white">{formatTakaFromPaisa(selWallet?.active_balance || 0)}</p>
                </div>
                <div className="rounded-xl bg-[#061021] p-2">
                  <p className="text-[10px] text-slate-400">Bonus ৳</p>
                  <p className="font-black text-amber-300">{formatTakaFromPaisa(selWallet?.refer_balance || 0)}</p>
                </div>
                <div className="rounded-xl bg-[#061021] p-2">
                  <p className="text-[10px] text-slate-400">Available Pts</p>
                  <p className="font-black text-cyan-300">{selPoints?.available_points || 0}</p>
                </div>
                <div className="rounded-xl bg-[#061021] p-2">
                  <p className="text-[10px] text-slate-400">Pending Pts</p>
                  <p className="font-black text-amber-300">{selPoints?.pending_points || 0}</p>
                </div>
                <div className="rounded-xl bg-[#061021] p-2">
                  <p className="text-[10px] text-slate-400">Used Pts</p>
                  <p className="font-black text-rose-300">{selPoints?.used_points || 0}</p>
                </div>
                <div className="rounded-xl bg-[#061021] p-2">
                  <p className="text-[10px] text-slate-400">Purchased Pts</p>
                  <p className="font-black text-emerald-300">{selPoints?.purchased_points || 0}</p>
                </div>
              </div>

              <div className="space-y-1.5 text-xs">
                <p className="font-black text-cyan-300">সাম্প্রতিক ওয়াচ ও ক্যাম্পেইন ({selWatches.length} watch / {selCamps.length} camps / {selReports.length} reports)</p>
                {selCamps.map((c) => (
                  <div key={c.id} className="rounded-xl bg-[#061021] px-3 py-2 flex items-center justify-between">
                    <span className="truncate text-white">{c.platform} · {c.campaign_name}</span>
                    <span className="text-amber-300 font-bold shrink-0">{c.total_budget_points} pts ({c.status})</span>
                  </div>
                ))}
                {selWatches.slice(0, 6).map((w) => (
                  <div key={w.id} className="rounded-xl bg-[#061021] px-3 py-2 flex items-center justify-between">
                    <span className="truncate text-slate-200">{w.platform} Watch ({w.watched_seconds}s)</span>
                    <span className="text-cyan-300 font-bold shrink-0">{w.points_awarded} pts · {w.status}</span>
                  </div>
                ))}
                {selReports.length > 0 && (
                  <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 p-2 text-rose-200 flex items-center gap-1.5">
                    <AlertTriangle size={14} />
                    <span>এই ইউজার {selReports.length}টি ভিডিও রিপোর্ট করেছেন।</span>
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}

export { ShieldCheck }
