import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Coins,
  Copy,
  Crown,
  Flame,
  Gift,
  Home as HomeIcon,
  Layers,
  Link2,
  Lock,
  Share2,
  ShieldCheck,
  Sparkles,
  Target,
  Trophy,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import Layout from '../components/common/Layout'
import NotificationBellButton from '../components/common/NotificationBellButton'
import { useAuth } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { supabase } from '../lib/supabase'
import { buildReferralDeepLink } from '../lib/referralAttribution'
import { buildReferralShareMessage, resolveReferralShareNote } from '../lib/referralShare'
import {
  copyTextReliably,
  nativeShareReliably,
  shareToSocialAppReliably,
} from '../lib/nativeBridge'
import {
  buildFallbackLevelCampaignState,
  claimReferralLevelBonus,
  fetchReferralDashboardSummary,
  fetchReferralLevelCampaignState,
  type ReferralDashboardSummary,
  type ReferralMemberItem,
} from '../lib/referralDashboard'
import type { ReferralLeaderboardItem, ReferralLevelCampaignState } from '../types'

type ReferralView = 'home' | 'campaign_details' | 'leaderboard' | 'roadmap'
type LeaderboardMode = 'top' | 'mine'

const formatBnDate = (iso?: string | null) => {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleDateString('bn-BD', { day: 'numeric', month: 'short', year: 'numeric' })
}

export default function Referral() {
  const { user, profile, refreshProfile } = useAuth()
  const { settings, businessSettings } = useAppSettings()
  const navigate = useNavigate()

  const dynamicBonusPaisa = Math.max(0, Number(businessSettings.referral_commission_paisa ?? 7500))

  const [activeView, setActiveView] = useState<ReferralView>('home')
  const [leaderboardMode, setLeaderboardMode] = useState<LeaderboardMode>('top')
  const [showMemberSheet, setShowMemberSheet] = useState<'all' | 'active' | 'inactive' | null>(null)
  const myRowRef = useRef<HTMLDivElement | null>(null)

  const [summary, setSummary] = useState<ReferralDashboardSummary>({
    registeredCount: 0,
    activeCount: 0,
    totalCount: 0,
    ranking: 0,
    bonusPaisa: dynamicBonusPaisa,
    totalEarnedPaisa: 0,
    registeredUsers: [],
    activeUsers: [],
  })
  const [levelCampaignState, setLevelCampaignState] = useState<ReferralLevelCampaignState>(() =>
    buildFallbackLevelCampaignState({
      registeredCount: 0,
      activeCount: 0,
      totalCount: 0,
      ranking: 0,
      bonusPaisa: dynamicBonusPaisa,
      totalEarnedPaisa: 0,
      registeredUsers: [],
      activeUsers: [],
    })
  )
  const [leaderboard, setLeaderboard] = useState<ReferralLeaderboardItem[]>([])

  const [privacyUpdating, setPrivacyUpdating] = useState(false)
  const [claimingLevelBonus, setClaimingLevelBonus] = useState<number | null>(null)
  const [copiedLink, setCopiedLink] = useState(false)
  const [copiedId, setCopiedId] = useState(false)
  const [showToast, setShowToast] = useState(false)
  const [toastMessage, setToastMessage] = useState('')

  const triggerToast = useCallback((msg: string, duration = 3000) => {
    setToastMessage(msg)
    setShowToast(true)
    window.setTimeout(() => setShowToast(false), duration)
  }, [])

  const referralBonusTaka = Math.round((summary.bonusPaisa || dynamicBonusPaisa) / 100)
  const registeredUsers = summary.registeredUsers
  const activeUsers = summary.activeUsers
  const pendingReferralCount = summary.registeredCount
  const activatedReferralCount = summary.activeCount
  const referralCount = summary.totalCount
  const userRanking = summary.ranking
  const totalEarnedTaka = Math.round((summary.totalEarnedPaisa || 0) / 100)

  const referralCode = profile?.referral_code || ''
  const shareIdentityAllowed = profile?.share_referral_identity ?? true
  const realAppUrl = buildReferralDeepLink(
    referralCode,
    settings.developer_website_url || window.location.origin
  )

  const referralShareNote = resolveReferralShareNote(settings.referral_share_note)
  const promoMessage = buildReferralShareMessage(referralShareNote, realAppUrl)

  const loadReferralData = useCallback(async () => {
    if (!supabase || !user) return
    try {
      const [dashSummary, lbRes] = await Promise.all([
        fetchReferralDashboardSummary(user.id, dynamicBonusPaisa),
        supabase.rpc('get_referral_leaderboard', { p_limit: 100 }),
      ])

      let resolvedRanking = dashSummary.ranking
      if (lbRes.data && Array.isArray(lbRes.data)) {
        const lbRows = lbRes.data as ReferralLeaderboardItem[]
        setLeaderboard(lbRows)
        const me = lbRows.find((row) => row.is_current_user)
        if (me?.rank) {
          resolvedRanking = Number(me.rank)
        }
      }

      const syncedSummary = { ...dashSummary, ranking: resolvedRanking }
      setSummary(syncedSummary)

      const lvlState = await fetchReferralLevelCampaignState(user.id, syncedSummary)
      setLevelCampaignState(lvlState)
    } catch (err) {
      console.error('Failed to load referral data:', err)
    }
  }, [user, dynamicBonusPaisa])

  useEffect(() => {
    void loadReferralData()
    if (!supabase || !user) return

    const client = supabase
    const ch = client
      .channel(`referral-hub-live-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_business_settings' }, () => {
        void loadReferralData()
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'referral_relationships', filter: `referrer_id=eq.${user.id}` },
        () => {
          void loadReferralData()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'referral_commissions', filter: `referrer_id=eq.${user.id}` },
        () => {
          void loadReferralData()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'wallets', filter: `user_id=eq.${user.id}` },
        () => {
          void loadReferralData()
        }
      )
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_level_configs' }, () => {
        void loadReferralData()
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_live_campaign_config' }, () => {
        void loadReferralData()
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_referral_level_states', filter: `user_id=eq.${user.id}` },
        () => {
          void loadReferralData()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'user_level_target_progress', filter: `user_id=eq.${user.id}` },
        () => {
          void loadReferralData()
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'referral_level_bonus_claims', filter: `user_id=eq.${user.id}` },
        () => {
          void loadReferralData()
        }
      )
      .subscribe()

    const handleFocus = () => {
      void loadReferralData()
    }
    window.addEventListener('focus', handleFocus)

    return () => {
      window.removeEventListener('focus', handleFocus)
      void client.removeChannel(ch)
    }
  }, [loadReferralData, user])

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [activeView])

  const handleClaimLevelBonus = async (levelNumber: number) => {
    if (claimingLevelBonus !== null) return
    setClaimingLevelBonus(levelNumber)
    try {
      const res = await claimReferralLevelBonus(levelNumber)
      const bonusTk = Math.round((res.bonus_paisa || 0) / 100)
      triggerToast(`অভিনন্দন! লেভেল ${res.level_number} বোনাস ৳${bonusTk} আপনার Bonus Wallet-এ যোগ হয়েছে!`, 3800)
      await Promise.all([loadReferralData(), refreshProfile()])
    } catch (err: any) {
      triggerToast(err?.message || 'বোনাস ক্লেইম করা যায়নি।', 3400)
    } finally {
      setClaimingLevelBonus(null)
    }
  }

  const copyToClipboard = async () => {
    const ok = await copyTextReliably(promoMessage)
    if (ok) {
      setCopiedLink(true)
      triggerToast('নোটিশসহ রেফারেল লিংক কপি হয়েছে! এখন বন্ধুদের পাঠান।', 2600)
      window.setTimeout(() => setCopiedLink(false), 2400)
    } else {
      triggerToast('কপি করা যায়নি, ম্যানুয়ালি কপি করুন।', 2400)
    }
  }

  const copyReferralId = async () => {
    if (!referralCode) return
    const ok = await copyTextReliably(referralCode)
    if (ok) {
      setCopiedId(true)
      triggerToast(`আপনার Referral ID (${referralCode}) কপি হয়েছে!`, 2400)
      window.setTimeout(() => setCopiedId(false), 2200)
    } else {
      triggerToast('ID কপি করা যায়নি।', 2200)
    }
  }

  const handleToggleInvitePrivacy = async () => {
    if (!supabase || !user || privacyUpdating) return
    const nextAllow = !shareIdentityAllowed
    setPrivacyUpdating(true)
    try {
      const { error } = await supabase.rpc('update_referral_invite_privacy', { p_allow: nextAllow })
      if (error) throw error
      await refreshProfile()
      triggerToast(
        nextAllow
          ? 'এখন আপনার রেফারেল Welcome Page-এ আপনার নাম প্রদর্শিত হবে।'
          : 'গোপনীয়তা চালু: আপনার রেফারেল Welcome Page-এ নাম গোপন রাখা হবে।',
        2600
      )
    } catch {
      triggerToast('প্রাইভেসি সেটিং পরিবর্তন করা যায়নি।', 2400)
    } finally {
      setPrivacyUpdating(false)
    }
  }

  const shareTitle = `${settings.project_name || 'হাত খরচ'} (Pocket Money) — প্রতি রেফারে ৳${referralBonusTaka}`

  const handleNativeShare = async () => {
    const res = await nativeShareReliably({
      title: shareTitle,
      text: promoMessage,
      url: realAppUrl,
    })
    if (res.status === 'copied') {
      setCopiedLink(true)
      triggerToast('নোটিশসহ রেফারেল লিংক কপি হয়েছে! এখন যেকোনো অ্যাপে পেস্ট করে শেয়ার করুন।', 2800)
      window.setTimeout(() => setCopiedLink(false), 2400)
    } else if (res.status === 'failed') {
      triggerToast('শেয়ার করা যায়নি, অনুগ্রহ করে লিংক কপি করে পাঠান।', 2400)
    }
  }

  const shareWhatsApp = async () => {
    const res = await shareToSocialAppReliably('whatsapp', {
      title: shareTitle,
      text: promoMessage,
      url: realAppUrl,
      note: referralShareNote,
    })
    if (res.status === 'copied') {
      triggerToast('রেফারেল মেসেজ কপি হয়েছে! WhatsApp-এ পেস্ট করে পাঠান।', 2600)
    }
  }

  const shareTelegram = async () => {
    const res = await shareToSocialAppReliably('telegram', {
      title: shareTitle,
      text: promoMessage,
      url: realAppUrl,
      note: referralShareNote,
    })
    if (res.status === 'copied') {
      triggerToast('রেফারেল মেসেজ কপি হয়েছে! Telegram-এ পেস্ট করে পাঠান।', 2600)
    }
  }

  const shareFacebook = async () => {
    triggerToast('নোটিশসহ রেফারেল লিংক কপি হয়েছে — Facebook-এ পেস্ট করে শেয়ার করুন!', 2800)
    await shareToSocialAppReliably('facebook', {
      title: shareTitle,
      text: promoMessage,
      url: realAppUrl,
      note: referralShareNote,
    })
  }

  const shareMessenger = async () => {
    const res = await shareToSocialAppReliably('messenger', {
      title: shareTitle,
      text: promoMessage,
      url: realAppUrl,
      note: referralShareNote,
    })
    if (res.status === 'copied') {
      triggerToast('নোটিশসহ রেফারেল লিংক কপি হয়েছে! Messenger-এ পেস্ট করে শেয়ার করুন।', 2800)
    }
  }

  const shareImo = async () => {
    const res = await shareToSocialAppReliably('imo', {
      title: shareTitle,
      text: promoMessage,
      url: realAppUrl,
      note: referralShareNote,
    })
    if (res.status === 'copied') {
      triggerToast('নোটিশসহ রেফারেল লিংক কপি হয়েছে! imo-তে পেস্ট করে শেয়ার করুন।', 2800)
    }
  }

  const ov = levelCampaignState.overview
  const liveCfg = levelCampaignState.live_campaign
  const activeTarget = levelCampaignState.active_target

  const roadmapDesc = useMemo(
    () => [...levelCampaignState.roadmap].sort((a, b) => b.level_number - a.level_number),
    [levelCampaignState.roadmap]
  )

  const roadmapPreview = useMemo(() => {
    if (roadmapDesc.length <= 4) return roadmapDesc
    const currIdx = roadmapDesc.findIndex((n) => n.level_number === ov.current_level)
    if (currIdx < 0) return roadmapDesc.slice(-4)
    const start = Math.max(0, currIdx - 2)
    return roadmapDesc.slice(start, start + 4)
  }, [roadmapDesc, ov.current_level])

  const unclaimedCompletedNodes = useMemo(
    () =>
      levelCampaignState.roadmap.filter(
        (n) => n.can_claim && n.level_number !== activeTarget?.level_number
      ),
    [levelCampaignState.roadmap, activeTarget?.level_number]
  )

  const sortedLeaderboard = useMemo(
    () =>
      [...leaderboard].sort((a, b) => {
        const diff = Number(b.verified_count || 0) - Number(a.verified_count || 0)
        if (diff !== 0) return diff
        return Number(a.rank || 9999) - Number(b.rank || 9999)
      }),
    [leaderboard]
  )

  const myLeaderboardEntry = useMemo(
    () => sortedLeaderboard.find((r) => r.is_current_user) || null,
    [sortedLeaderboard]
  )

  const myLeaderboardRank = myLeaderboardEntry?.rank || userRanking || 0
  const myLeaderboardCount = Math.max(
    Number(ov.lifetime_active_referrals || 0),
    Number(myLeaderboardEntry?.verified_count || 0)
  )

  const allHistoryItems: Array<ReferralMemberItem & { isActivated: boolean }> = useMemo(() => {
    return [
      ...activeUsers.map((u) => ({ ...u, isActivated: true })),
      ...registeredUsers.map((u) => ({ ...u, isActivated: false })),
    ].sort((a, b) => {
      const ta = new Date(a.activated_at || a.created_at || 0).getTime()
      const tb = new Date(b.activated_at || b.created_at || 0).getTime()
      return tb - ta
    })
  }, [activeUsers, registeredUsers])

  const memberSheetItems: Array<ReferralMemberItem & { isActivated: boolean }> = useMemo(() => {
    if (showMemberSheet === 'active') return activeUsers.map((u) => ({ ...u, isActivated: true }))
    if (showMemberSheet === 'inactive') return registeredUsers.map((u) => ({ ...u, isActivated: false }))
    return allHistoryItems
  }, [showMemberSheet, activeUsers, registeredUsers, allHistoryItems])

  const targetRequired = Math.max(1, Number(activeTarget?.target_required || 1))
  const targetCompleted = Math.max(0, Number(activeTarget?.completed_referrals || 0))
  const targetRemaining = Math.max(0, targetRequired - targetCompleted)
  const targetPct = Math.min(100, Math.round((targetCompleted / targetRequired) * 100))
  const targetBonusTk = Math.round(Number(activeTarget?.bonus_paisa || 0) / 100)
  const isTargetCompleted = Boolean(
    activeTarget && (activeTarget.status === 'completed' || activeTarget.status === 'claimed')
  )
  const isTargetClaimable = Boolean(activeTarget?.can_claim && liveCfg.is_live)
  const isTargetClaimed = activeTarget?.status === 'claimed'

  const parsedRules = useMemo(() => {
    const raw = (liveCfg.rules_text || '').trim()
    if (!raw) {
      return [
        `এই লেভেলে ${targetRequired} জন ডাইরেক্ট অ্যাক্টিভ রেফার লাগবে`,
        `টার্গেট পূরণ হলে অতিরিক্ত ৳${targetBonusTk} বোনাস পাবেন`,
        `টার্গেট পূরণ না হলেও প্রতি যোগ্য রেফারে ৳${referralBonusTaka} পাবেন`,
      ]
    }
    return raw
      .split(/\r?\n/)
      .map((line) => line.replace(/^[০-৯0-9]+[.)]\s*/, '').trim())
      .filter(Boolean)
  }, [liveCfg.rules_text, targetRequired, targetBonusTk, referralBonusTaka])

  return (
    <Layout hideHeader={true}>
      {/* Floating Toast */}
      {showToast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 rounded-2xl border border-cyan-400/50 bg-[#071329]/95 px-4 py-2.5 text-xs font-semibold text-cyan-100 shadow-[0_0_24px_rgba(0,229,255,0.4)] backdrop-blur-md animate-fade-in flex items-center gap-2 max-w-[92%]">
          <Sparkles size={15} className="text-amber-300 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      <div className="flex flex-col gap-3.5 pb-6 select-none">
        {/* ============================================================ */}
        {/* SCREEN 1: USER REFERRAL HOMEPAGE                             */}
        {/* ============================================================ */}
        {activeView === 'home' && (
          <>
            {/* 1A. Top Header Bar */}
            <header className="flex items-center justify-between gap-2 py-0.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/dashboard', { replace: true }))}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cyan-400/45 bg-[#06183a]/90 text-cyan-100 shadow-[0_0_12px_rgba(0,180,255,0.25)] hover:border-cyan-300 active:scale-95 transition"
                  aria-label="ফিরে যান"
                >
                  <ArrowLeft size={18} />
                </button>
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-2 border-amber-300/90 bg-[#020a24] p-0.5 shadow-[0_0_14px_rgba(251,191,36,0.45)] overflow-hidden">
                  <img
                    src={settings.app_logo_url || '/icons/hat-khoroch-approved-logo.png'}
                    alt={settings.project_name || 'হাত খরচ'}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      const img = e.currentTarget
                      if (img.dataset.fallbackStep !== '1') {
                        img.dataset.fallbackStep = '1'
                        img.src = '/icons/hat-khoroch-approved-logo.png'
                      } else if (img.dataset.fallbackStep !== '2') {
                        img.dataset.fallbackStep = '2'
                        img.src = '/icons/header-logo.png'
                      }
                    }}
                    className="h-full w-full rounded-lg object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <h1 className="text-base sm:text-lg font-black text-white leading-tight truncate">
                    রেফার সেকশন
                  </h1>
                  <p className="text-[11px] font-bold text-cyan-300 leading-tight truncate">
                    বেশি রেফার, বেশি আয়
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveView('leaderboard')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full border border-cyan-400/50 bg-[#08224c]/90 px-3 text-xs font-black text-white shadow-[0_0_14px_rgba(0,180,255,0.28)] hover:border-cyan-300 active:scale-95 transition"
                >
                  <Trophy size={14} className="text-amber-300" />
                  <span>লিডারবোর্ড</span>
                </button>
                <NotificationBellButton
                  className="relative flex h-10 w-10 items-center justify-center rounded-full border border-cyan-400/45 bg-[#06183a]/90 text-cyan-100 hover:border-cyan-300 active:scale-95 transition"
                  iconSize={17}
                  badgeClassName="-top-0.5 -right-0.5 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => navigate('/dashboard')}
                  aria-label="হোম"
                  className="flex h-10 w-10 items-center justify-center rounded-full border border-cyan-400/45 bg-[#06183a]/90 text-cyan-100 hover:border-cyan-300 active:scale-95 transition"
                >
                  <HomeIcon size={17} />
                </button>
              </div>
            </header>

            {!user && (
              <section className="rounded-2xl border border-cyan-400/60 bg-gradient-to-br from-[#082454]/95 to-[#04112d]/95 p-4 text-center space-y-2.5 shadow-[0_0_20px_rgba(0,180,255,0.2)]">
                <p className="text-sm font-black text-white">
                  আপনার নিজস্ব Referral ID ও রেফারেল আয় দেখতে লগইন করুন
                </p>
                <p className="text-xs text-cyan-200/90">
                  প্রতি সফল রেফারে সরাসরি ৳{referralBonusTaka} বোনাস এবং ধাপে ধাপে লেভেল রিওয়ার্ড পাবেন।
                </p>
                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => navigate('/login')}
                    className="rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2 text-xs font-black text-slate-950"
                  >
                    লগইন করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/register')}
                    className="rounded-xl border border-cyan-400/50 bg-[#06183a] px-4 py-2 text-xs font-bold text-cyan-200"
                  >
                    নতুন অ্যাকাউন্ট খুলুন
                  </button>
                </div>
              </section>
            )}

            {/* 1B. PART 1: Referral Overview (4 Core Live Metrics + Permanent Level Strip) */}
            <section aria-label="রেফারেল ওভারভিউ" className="space-y-2.5">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <button
                  type="button"
                  onClick={() => setShowMemberSheet('all')}
                  className="flex items-center gap-2.5 rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#0a2b61]/95 via-[#05183c]/95 to-[#030e24]/98 px-3 py-2.5 text-left shadow-[0_0_18px_rgba(0,180,255,0.2)] hover:brightness-110 active:scale-[0.98] transition"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/20 text-cyan-300">
                    <Users size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold text-slate-200 leading-tight truncate">মোট রেজিস্টার্ড</p>
                    <p className="mt-0.5 text-xl font-black text-white tabular-nums leading-none">
                      {referralCount}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMemberSheet('inactive')}
                  className="flex items-center gap-2.5 rounded-2xl border border-amber-400/55 bg-gradient-to-b from-[#0a2b61]/95 via-[#05183c]/95 to-[#030e24]/98 px-3 py-2.5 text-left shadow-[0_0_18px_rgba(251,191,36,0.16)] hover:brightness-110 active:scale-[0.98] transition"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                    <Clock size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold text-slate-200 leading-tight truncate">পেন্ডিং রেফার</p>
                    <p className="mt-0.5 text-xl font-black text-amber-300 tabular-nums leading-none">
                      {pendingReferralCount}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => setShowMemberSheet('active')}
                  className="flex items-center gap-2.5 rounded-2xl border border-emerald-400/60 bg-gradient-to-b from-[#0a2b61]/95 via-[#05183c]/95 to-[#030e24]/98 px-3 py-2.5 text-left shadow-[0_0_18px_rgba(16,185,129,0.18)] hover:brightness-110 active:scale-[0.98] transition"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                    <CheckCircle2 size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold text-slate-200 leading-tight truncate">অ্যাক্টিভ রেফার</p>
                    <p className="mt-0.5 text-xl font-black text-emerald-300 tabular-nums leading-none">
                      {activatedReferralCount}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/wallet')}
                  className="flex items-center gap-2.5 rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#0a2b61]/95 via-[#05183c]/95 to-[#030e24]/98 px-3 py-2.5 text-left shadow-[0_0_18px_rgba(251,191,36,0.2)] hover:brightness-110 active:scale-[0.98] transition"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                    <Coins size={18} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[10.5px] font-bold text-slate-200 leading-tight truncate">মোট রেফার বোনাস</p>
                    <p className="mt-0.5 text-xl font-black text-amber-300 tabular-nums leading-none">
                      ৳{totalEarnedTaka}
                    </p>
                  </div>
                </button>
              </div>

              {/* Compact Secondary Overview: Permanent Level + Lifetime Counter + Next Level Bar */}
              <div className="rounded-2xl border border-cyan-400/45 bg-gradient-to-br from-[#071f47]/95 to-[#030d22]/98 p-3 shadow-[0_4px_18px_rgba(0,140,255,0.16)] space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setActiveView('roadmap')}
                    className="flex items-center gap-2 min-w-0 hover:text-cyan-200 transition"
                  >
                    <Crown size={16} className="text-amber-300 shrink-0" />
                    <span className="font-black text-white truncate">{ov.current_level_name}</span>
                  </button>
                  <div className="flex items-center gap-2 text-[11px] tabular-nums">
                    <span className="font-bold text-emerald-300">
                      লাইফটাইম: {ov.lifetime_active_referrals} জন
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveView('roadmap')}
                      className="rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-black text-cyan-200"
                    >
                      Lv.{ov.current_level} রোডম্যাপ →
                    </button>
                  </div>
                </div>

                {ov.next_level ? (
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10.5px] tabular-nums">
                      <span className="text-slate-300 font-semibold truncate">
                        পরবর্তী স্থায়ী লেভেল: <strong className="text-cyan-200">{ov.next_level.level_name}</strong>
                      </span>
                      <span className="text-amber-300 font-black shrink-0">
                        {ov.lifetime_active_referrals} / {ov.next_level.lifetime_threshold} (আর {ov.next_level.remaining_referrals} জন)
                      </span>
                    </div>
                    <div className="h-2 w-full overflow-hidden rounded-full bg-[#020919] border border-cyan-400/25">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-sky-400 to-amber-400 transition-all duration-500"
                        style={{ width: `${Math.max(4, ov.next_level.progress_percent)}%` }}
                      />
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] font-bold text-amber-300">
                    আপনি সর্বোচ্চ প্রকাশিত আইডি লেভেলে আছেন · মোট রেফার বোনাস আয়: ৳{totalEarnedTaka}
                  </p>
                )}
              </div>
            </section>

            {/* 1C. PART 2: Personal Referral ID & Referral Link Section */}
            <section
              aria-label="আপনার রেফারেল লিংক ও আইডি"
              className="rounded-2xl border border-cyan-400/75 bg-gradient-to-b from-[#082454]/95 via-[#051638]/95 to-[#030d22]/98 p-3.5 shadow-[0_0_22px_rgba(0,180,255,0.22)] space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <div className="flex items-center gap-2 min-w-0">
                  <Link2 size={17} className="text-cyan-300 shrink-0" />
                  <h2 className="text-xs sm:text-sm font-black text-white truncate">
                    আপনার রেফারেল লিংক ও আইডি
                  </h2>
                </div>
                <span className="shrink-0 rounded-full bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-2.5 sm:px-3 py-1 text-[10.5px] sm:text-[11px] font-black text-slate-950 shadow-[0_0_12px_rgba(251,191,36,0.45)] tabular-nums">
                  প্রতি অ্যাক্টিভ রেফারে ৳{referralBonusTaka.toLocaleString('bn-BD')}
                </span>
              </div>

              {/* Referral ID Row */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/40 bg-[#04122d]/90 px-3 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-[11px] font-bold text-slate-300">Referral ID:</span>
                  <span className="font-mono text-xs sm:text-sm font-black tracking-wider text-amber-300 truncate">
                    {referralCode || 'লগইন প্রয়োজন'}
                  </span>
                </div>
                {referralCode && (
                  <button
                    type="button"
                    onClick={() => void copyReferralId()}
                    className="shrink-0 inline-flex items-center gap-1 rounded-lg border border-amber-400/45 bg-amber-400/15 px-2.5 py-1 text-[10.5px] font-black text-amber-200 hover:bg-amber-400/25 transition"
                  >
                    {copiedId ? <Check size={12} /> : <Copy size={12} />}
                    <span>{copiedId ? 'কপিড' : 'ID কপি'}</span>
                  </button>
                )}
              </div>

              {/* Dynamic Referral Link Row */}
              <div className="flex items-center gap-2">
                <div className="flex-1 min-w-0 rounded-xl border border-cyan-400/45 bg-[#020b1d] px-3 py-2.5 font-mono text-[11px] sm:text-xs font-bold text-cyan-100 truncate">
                  {realAppUrl}
                </div>
                <button
                  type="button"
                  onClick={copyToClipboard}
                  className="shrink-0 min-h-[42px] inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-3.5 text-xs font-black text-slate-950 shadow-[0_0_14px_rgba(0,229,255,0.35)] hover:brightness-110 active:scale-95 transition"
                >
                  {copiedLink ? <Check size={14} className="stroke-[2.5]" /> : <Copy size={14} className="stroke-[2.5]" />}
                  <span>{copiedLink ? 'কপিড' : 'কপি'}</span>
                </button>
              </div>

              <p className="text-[10.5px] font-semibold text-emerald-300/95 leading-snug">
                ✓ প্রতিটি যোগ্য ডাইরেক্ট অ্যাক্টিভ রেফারে তাৎক্ষণিক ৳{referralBonusTaka} পাবেন (ক্যাম্পেইন টার্গেট পূরণ না হলেও!)
              </p>

              {/* Share (WhatsApp, Messenger, IMO, Telegram, Facebook, Native) + Privacy Bar */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1.5 border-t border-cyan-400/20">
                <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
                  <button
                    type="button"
                    onClick={() => void handleNativeShare()}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/45 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-black text-cyan-100 hover:bg-cyan-500/25 active:scale-95 transition"
                  >
                    <Share2 size={12} />
                    <span>শেয়ার</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareWhatsApp()}
                    aria-label="WhatsApp-এ শেয়ার করুন"
                    title="WhatsApp"
                    className="h-8 w-8 rounded-full bg-[#25d366] text-white flex items-center justify-center shadow hover:scale-105 active:scale-95 transition"
                  >
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                      <path d="M12.031 6.172c-3.181 0-5.767 2.586-5.768 5.766-.001 1.298.38 2.27 1.019 3.287l-.711 2.598 2.669-.699c.969.54 1.772.84 2.788.84 3.184 0 5.77-2.587 5.77-5.766.001-3.187-2.583-5.772-5.767-5.772zm3.393 8.245c-.144.405-.837.774-1.17.824-.312.045-.694.06-2.12-.533-1.428-.593-2.348-2.033-2.42-2.128-.071-.095-.572-.76-.572-1.448 0-.687.36-1.026.488-1.168.128-.142.279-.178.372-.178.093 0 .186.002.268.006.086.005.201-.033.315.241.117.283.402.979.437 1.05.035.071.059.155.012.249-.047.094-.071.153-.142.236-.071.083-.15.185-.214.249-.071.071-.145.148-.063.289.083.141.368.607.789.982.544.484 1.002.634 1.144.705.142.071.226.059.31-.036.084-.095.36-.417.456-.559.096-.142.19-.119.321-.071.131.047.834.393.977.464.143.071.238.107.273.166.036.06.036.345-.108.75z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareMessenger()}
                    aria-label="Messenger-এ শেয়ার করুন"
                    title="Messenger"
                    className="h-8 w-8 rounded-full bg-gradient-to-tr from-[#006aff] to-[#a033ff] text-white flex items-center justify-center shadow hover:scale-105 active:scale-95 transition"
                  >
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                      <path d="M12 2C6.477 2 2 6.145 2 11.258c0 2.912 1.456 5.511 3.733 7.211V22l3.414-1.874c.91.252 1.875.389 2.853.389 5.523 0 10-4.145 10-9.257C22 6.145 17.523 2 12 2zm1.002 12.463l-2.548-2.717-4.97 2.717 5.468-5.804 2.613 2.717 4.906-2.717-5.469 5.804z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareImo()}
                    aria-label="IMO-তে শেয়ার করুন"
                    title="IMO"
                    className="h-8 w-8 rounded-full bg-gradient-to-b from-sky-400 to-blue-600 text-white flex items-center justify-center shadow hover:scale-105 active:scale-95 transition"
                  >
                    <svg viewBox="0 0 24 24" className="w-4 h-4" aria-hidden="true">
                      <path
                        d="M12 3.2C6.8 3.2 2.6 6.8 2.6 11.3c0 2.1.9 4 2.5 5.4l-.8 3.5 3.6-1.6c1.2.4 2.6.7 4.1.7 5.2 0 9.4-3.6 9.4-8.1S17.2 3.2 12 3.2Z"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.9"
                        strokeLinejoin="round"
                      />
                      <text
                        x="12"
                        y="13.8"
                        textAnchor="middle"
                        fontSize="7.5"
                        fontWeight="900"
                        fill="currentColor"
                      >
                        imo
                      </text>
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareTelegram()}
                    aria-label="Telegram-এ শেয়ার করুন"
                    title="Telegram"
                    className="h-8 w-8 rounded-full bg-[#229ed9] text-white flex items-center justify-center shadow hover:scale-105 active:scale-95 transition"
                  >
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                      <path d="M12 0c-6.627 0-12 5.373-12 12s5.373 12 12 12 12-5.373 12-12-5.373-12-12-12zm5.894 8.221l-1.97 9.28c-.145.658-.537.818-1.084.508l-3-2.21-1.446 1.394c-.14.18-.357.295-.6.295-.002 0-.003 0-.005 0l.213-3.054 5.56-5.022c.24-.213-.054-.334-.373-.121l-6.869 4.326-2.96-.924c-.64-.203-.658-.64.135-.954l11.566-4.458c.538-.196 1.006.128.832.941z" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    onClick={() => void shareFacebook()}
                    aria-label="Facebook-এ শেয়ার করুন"
                    title="Facebook"
                    className="h-8 w-8 rounded-full bg-[#1877f2] text-white flex items-center justify-center shadow hover:scale-105 active:scale-95 transition"
                  >
                    <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                      <path d="M22.675 0h-21.35c-.732 0-1.325.593-1.325 1.325v21.351c0 .731.593 1.324 1.325 1.324h11.495v-9.294h-3.128v-3.622h3.128v-2.671c0-3.1 1.893-4.788 4.659-4.788 1.325 0 2.463.099 2.795.143v3.24l-1.918.001c-1.504 0-1.795.715-1.795 1.763v2.313h3.587l-.467 3.622h-3.12v9.293h6.116c.73 0 1.323-.593 1.323-1.325v-21.35c0-.732-.593-1.325-1.325-1.325z" />
                    </svg>
                  </button>
                </div>

                {user && (
                  <button
                    type="button"
                    onClick={() => void handleToggleInvitePrivacy()}
                    disabled={privacyUpdating}
                    className={`rounded-full border px-2.5 py-1 text-[10px] font-bold transition ${
                      shareIdentityAllowed
                        ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-300'
                        : 'border-amber-400/50 bg-amber-500/15 text-amber-300'
                    }`}
                  >
                    {shareIdentityAllowed ? '✓ নাম প্রদর্শন চালু' : '🔒 নাম গোপন'}
                  </button>
                )}
              </div>
            </section>

            {/* 1C-2. Inline Referral History Card (Always Visible on Page) */}
            <section
              aria-label="রেফারেল হিস্ট্রি"
              className="rounded-2xl border border-cyan-400/55 bg-gradient-to-b from-[#07214e]/95 to-[#030d22]/98 p-3.5 shadow-[0_4px_20px_rgba(0,140,255,0.18)] space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <UserCheck size={17} className="text-emerald-300" />
                  <h2 className="text-sm font-black text-white">রেফারেল হিস্ট্রি</h2>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMemberSheet('all')}
                  className="inline-flex items-center gap-1 rounded-full border border-cyan-400/50 bg-cyan-500/15 px-3 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
                >
                  <span>সব দেখুন ({referralCount})</span>
                  <ChevronRight size={13} />
                </button>
              </div>

              {allHistoryItems.length === 0 ? (
                <p className="py-3 text-center text-xs text-slate-300">
                  এখনো কোনো রেফারেল সদস্য যুক্ত হননি। উপরের লিংক শেয়ার করে প্রথম রেফারেল শুরু করুন!
                </p>
              ) : (
                <div className="space-y-1.5">
                  {allHistoryItems.slice(0, 5).map((it, idx) => {
                    const bonusTk = Math.round((it.bonus_paisa ?? summary.bonusPaisa ?? dynamicBonusPaisa) / 100)
                    return (
                      <div
                        key={it.id || idx}
                        className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/25 bg-[#04122d]/90 px-3 py-2"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div
                            className={`h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-xs font-black border ${
                              it.isActivated
                                ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                                : 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                            }`}
                          >
                            {(it.full_name || 'স').charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-white truncate">{it.full_name}</p>
                            <p className="text-[10px] text-slate-400">
                              {formatBnDate(it.activated_at || it.created_at)}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-black tabular-nums ${
                            it.isActivated
                              ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                              : 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                          }`}
                        >
                          {it.isActivated ? `অ্যাক্টিভ (+৳${bonusTk})` : 'পেন্ডিং'}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </section>

            {/* 1D. PART 3: LIVE BONUS CAMPAIGN CARD (Controlled by Admin) */}
            {liveCfg.show_in_user_app !== false && (
              <section aria-label="লাইভ বোনাস ক্যাম্পেইন">
                {!liveCfg.is_live ? (
                  <div className="rounded-2xl border border-slate-600/40 bg-[#071836]/85 p-3.5 text-center space-y-1">
                    <p className="text-xs font-black text-amber-300">
                      লাইভ বোনাস ক্যাম্পেইন বর্তমানে বিরতিতে রয়েছে
                    </p>
                    <p className="text-[11px] text-slate-300">
                      সাধারণ ডাইরেক্ট রেফার বোনাস (৳{referralBonusTaka}) ও স্থায়ী আইডি লেভেল গণনা যথারীতি চালু আছে।
                    </p>
                  </div>
                ) : (
                  <div className="relative overflow-hidden rounded-2xl border-2 border-amber-400/80 bg-gradient-to-b from-[#17254e]/95 via-[#07193f]/95 to-[#030d24]/98 shadow-[0_6px_28px_rgba(251,191,36,0.22)]">
                    {/* Vibrant Top Campaign Banner */}
                    <div className="relative h-32 sm:h-36 w-full overflow-hidden bg-[#06122c]">
                      <img
                        src={liveCfg.banner_url || '/icons/referral-banner-hero.jpg'}
                        alt={liveCfg.title || 'Live Bonus Campaign'}
                        referrerPolicy="no-referrer"
                        onError={(e) => {
                          const img = e.currentTarget
                          if (!img.dataset.fallbackApplied) {
                            img.dataset.fallbackApplied = '1'
                            img.src = '/icons/referral-banner-hero.jpg'
                          }
                        }}
                        className="h-full w-full object-cover opacity-80"
                      />
                      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07193f] via-[#07193f]/45 to-transparent" />
                      <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
                        <span className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-rose-600 via-red-600 to-rose-700 px-3.5 py-1 text-xs sm:text-sm font-black tracking-wide text-white shadow-[0_4px_16px_rgba(225,29,72,0.55)] border border-amber-300/60">
                          <Flame size={14} className="text-amber-300 fill-amber-300" />
                          <span>LIVE BONUS CAMPAIGN</span>
                        </span>
                        <h3 className="mt-1.5 text-sm sm:text-base font-black text-amber-300 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                          {liveCfg.title || 'লাইভ বোনাস ক্যাম্পেইন চলছে!'}
                        </h3>
                      </div>
                    </div>

                    {/* 5-Column Stat Row + Progress Bar + Detail CTA */}
                    <div className="p-3 space-y-3">
                      {ov.current_level === 0 || !activeTarget ? (
                        <div className="rounded-xl border border-cyan-400/40 bg-[#04122d] p-3 text-center space-y-2">
                          <p className="text-xs font-black text-white">
                            লেভেল ১ আনলক করলেই আপনার প্রথম লাইভ বোনাস ক্যাম্পেইন টার্গেট শুরু হবে!
                          </p>
                          <p className="text-[11px] text-cyan-200">
                            প্রয়োজন: {ov.next_level?.lifetime_threshold || 5} জন ডাইরেক্ট অ্যাক্টিভ রেফার · বর্তমান: {ov.lifetime_active_referrals} জন
                          </p>
                          <div className="flex justify-center">
                            <button
                              type="button"
                              onClick={() => setActiveView('roadmap')}
                              className="inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-amber-300 to-amber-500 px-4 py-2 text-xs font-black text-slate-950 shadow"
                            >
                              <span>লেভেল রোডম্যাপ দেখুন</span>
                              <ChevronRight size={14} />
                            </button>
                          </div>
                        </div>
                      ) : (
                        <>
                          <div className="grid grid-cols-5 gap-1.5 text-center">
                            <div className="rounded-xl border border-cyan-400/30 bg-[#04122d]/90 py-2 px-1">
                              <p className="text-[9.5px] font-bold text-slate-300 truncate">বর্তমান লেভেল</p>
                              <p className="mt-1 text-lg sm:text-xl font-black text-amber-300 tabular-nums leading-none">
                                {ov.current_level}
                              </p>
                            </div>
                            <div className="rounded-xl border border-cyan-400/30 bg-[#04122d]/90 py-2 px-1">
                              <p className="text-[9.5px] font-bold text-slate-300 truncate">টার্গেট</p>
                              <p className="mt-1 text-lg sm:text-xl font-black text-white tabular-nums leading-none">
                                {targetRequired}
                              </p>
                            </div>
                            <div className="rounded-xl border border-cyan-400/30 bg-[#04122d]/90 py-2 px-1">
                              <p className="text-[9.5px] font-bold text-slate-300 truncate">সম্পন্ন</p>
                              <p className="mt-1 text-lg sm:text-xl font-black text-emerald-300 tabular-nums leading-none">
                                {targetCompleted}
                              </p>
                            </div>
                            <div className="rounded-xl border border-cyan-400/30 bg-[#04122d]/90 py-2 px-1">
                              <p className="text-[9.5px] font-bold text-slate-300 truncate">বাকি</p>
                              <p className="mt-1 text-lg sm:text-xl font-black text-cyan-200 tabular-nums leading-none">
                                {targetRemaining}
                              </p>
                            </div>
                            <div className="rounded-xl border border-amber-400/45 bg-[#1b1506]/90 py-2 px-1">
                              <p className="text-[9.5px] font-bold text-amber-200 truncate">বোনাস পাবেন</p>
                              <p className="mt-1 text-base sm:text-lg font-black text-amber-300 tabular-nums leading-none">
                                ৳{targetBonusTk}
                              </p>
                            </div>
                          </div>

                          {/* Progress Bar + Details Button */}
                          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                            <div className="relative flex-1 h-8 overflow-hidden rounded-full border border-cyan-400/50 bg-[#030d20] flex items-center justify-center">
                              <div
                                className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-500 via-green-400 to-lime-400 transition-all duration-500"
                                style={{ width: `${Math.max(8, targetPct)}%` }}
                              />
                              <span className="relative z-10 text-xs font-black text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)] tabular-nums">
                                {targetCompleted} / {targetRequired}
                              </span>
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {isTargetClaimable && (
                                <button
                                  type="button"
                                  disabled={claimingLevelBonus === activeTarget.level_number}
                                  onClick={() => void handleClaimLevelBonus(activeTarget.level_number)}
                                  className="min-h-[36px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 rounded-full bg-gradient-to-r from-emerald-400 to-green-500 px-3.5 py-1.5 text-xs font-black text-slate-950 shadow-[0_0_16px_rgba(16,185,129,0.5)] hover:brightness-110 active:scale-95 transition disabled:opacity-60"
                                >
                                  <Gift size={14} />
                                  <span>
                                    {claimingLevelBonus === activeTarget.level_number
                                      ? 'ক্লেইম হচ্ছে…'
                                      : `Claim ৳${targetBonusTk}`}
                                  </span>
                                </button>
                              )}
                              {isTargetClaimed && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/60 bg-emerald-500/20 px-3 py-1.5 text-[11px] font-black text-emerald-300">
                                  <CheckCircle2 size={13} /> ক্লেইমড
                                </span>
                              )}
                              <button
                                type="button"
                                onClick={() => setActiveView('campaign_details')}
                                className="min-h-[36px] flex-1 sm:flex-initial inline-flex items-center justify-center gap-1 rounded-full bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-4 py-1.5 text-xs font-black text-slate-950 shadow-[0_0_14px_rgba(251,191,36,0.4)] hover:brightness-110 active:scale-95 transition"
                              >
                                <span>বিস্তারিত দেখুন</span>
                                <ChevronRight size={14} className="stroke-[3]" />
                              </button>
                            </div>
                          </div>
                        </>
                      )}

                      {/* Unclaimed completed prior-level bonus alert */}
                      {unclaimedCompletedNodes.length > 0 && (
                        <div className="rounded-xl border border-emerald-400/60 bg-emerald-950/35 p-2.5 flex flex-wrap items-center justify-between gap-2">
                          <p className="text-[11px] font-bold text-emerald-200">
                            পূর্বের লেভেল {unclaimedCompletedNodes.map((n) => `L${n.level_number}`).join(', ')}-এর সম্পন্ন বোনাস ক্লেইম বাকি আছে!
                          </p>
                          <button
                            type="button"
                            onClick={() => void handleClaimLevelBonus(unclaimedCompletedNodes[0].level_number)}
                            className="rounded-full bg-emerald-400 px-3 py-1 text-[11px] font-black text-slate-950"
                          >
                            ক্লেইম করুন
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}

            {/* 1E. PART 4 & 5: Two-Column Responsive Preview (Leaderboard Preview + Level Roadmap Preview) */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-3.5">
              {/* Leaderboard Preview Card (Lifetime Only) */}
              <section
                aria-label="লিডারবোর্ড প্রিভিউ"
                className="rounded-2xl border border-cyan-400/60 bg-gradient-to-b from-[#07214e]/95 to-[#030d22]/98 p-3.5 shadow-[0_4px_20px_rgba(0,140,255,0.2)] space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Trophy size={17} className="text-amber-300" />
                    <h2 className="text-sm font-black text-white">লিডারবোর্ড</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveView('leaderboard')}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/50 bg-cyan-500/15 px-3 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
                  >
                    <span>সম্পূর্ণ তালিকা</span>
                    <ChevronRight size={13} />
                  </button>
                </div>

                {sortedLeaderboard.length === 0 ? (
                  <p className="py-4 text-center text-xs text-slate-300">
                    ১ম অ্যাক্টিভ রেফার সম্পন্ন হলেই লাইভ লিডারবোর্ডে যুক্ত হবেন।
                  </p>
                ) : (
                  <div className="grid grid-cols-3 items-end gap-2 pt-2">
                    {[1, 0, 2].map((idx) => {
                      const row = sortedLeaderboard[idx]
                      if (!row) return <div key={idx} />
                      const rankNum = idx + 1
                      const isFirst = rankNum === 1
                      return (
                        <div key={row.user_id || rankNum} className="flex flex-col items-center text-center min-w-0">
                          <div className="relative">
                            {isFirst && (
                              <Crown
                                size={18}
                                className="text-amber-300 fill-amber-300 absolute -top-4 left-1/2 -translate-x-1/2"
                              />
                            )}
                            <div
                              className={`${
                                isFirst
                                  ? 'h-12 w-12 border-amber-300'
                                  : rankNum === 2
                                    ? 'h-10 w-10 border-sky-300'
                                    : 'h-10 w-10 border-amber-600'
                              } rounded-full border-2 overflow-hidden bg-[#06183a] flex items-center justify-center font-black text-white`}
                            >
                              {row.avatar_url ? (
                                <img
                                  src={row.avatar_url}
                                  alt={row.full_name}
                                  referrerPolicy="no-referrer"
                                  className="h-full w-full object-cover"
                                />
                              ) : (
                                (row.full_name || 'স').charAt(0).toUpperCase()
                              )}
                            </div>
                          </div>
                          <div
                            className={`mt-1.5 w-full rounded-t-xl border px-1.5 py-2 ${
                              isFirst
                                ? 'border-amber-300/70 bg-gradient-to-b from-amber-400/35 to-amber-700/35'
                                : rankNum === 2
                                  ? 'border-sky-400/50 bg-gradient-to-b from-sky-500/25 to-blue-900/40'
                                  : 'border-amber-600/50 bg-gradient-to-b from-amber-700/25 to-amber-950/40'
                            }`}
                          >
                            <p className="text-[10.5px] font-black text-white truncate">{row.full_name}</p>
                            <p className="text-[10px] font-bold text-amber-200 tabular-nums">
                              {row.verified_count} রেফার
                            </p>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="rounded-xl border border-amber-400/45 bg-[#04122d] px-3 py-2 flex items-center justify-center gap-2 text-xs font-bold text-white tabular-nums">
                  <Trophy size={14} className="text-amber-300 shrink-0" />
                  <span>
                    আপনার অবস্থান: <strong className="text-amber-300">{myLeaderboardRank > 0 ? myLeaderboardRank : '—'}</strong>
                    <span className="mx-2 text-slate-500">|</span>
                    আপনার রেফার: <strong className="text-cyan-300">{myLeaderboardCount}</strong>
                  </span>
                </div>
              </section>

              {/* Level Roadmap Preview Card (Bottom-to-Top) */}
              <section
                aria-label="লেভেল রোডম্যাপ প্রিভিউ"
                className="rounded-2xl border border-cyan-400/60 bg-gradient-to-b from-[#07214e]/95 to-[#030d22]/98 p-3.5 shadow-[0_4px_20px_rgba(0,140,255,0.2)] space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers size={17} className="text-cyan-300" />
                    <h2 className="text-sm font-black text-white">লেভেল রোডম্যাপ</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveView('roadmap')}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/50 bg-cyan-500/15 px-3 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
                  >
                    <span>সকল লেভেল দেখুন</span>
                    <ChevronRight size={13} />
                  </button>
                </div>

                <div className="relative pl-6 space-y-2">
                  <div className="absolute left-2.5 top-3 bottom-3 w-0.5 bg-gradient-to-b from-emerald-400/70 via-amber-400/70 to-slate-600/50" />
                  {roadmapPreview.map((node) => {
                    const nodeBonusTk = Math.round(Number(node.bonus_paisa || 0) / 100)
                    const isCurrent = node.roadmap_state === 'current'
                    const isClaimed = node.roadmap_state === 'claimed'
                    const isCompletedUnclaimed = node.roadmap_state === 'completed_unclaimed'
                    return (
                      <div key={node.level_number} className="relative flex items-center gap-2">
                        <span
                          className={`absolute -left-6 flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-black ${
                            isClaimed || isCompletedUnclaimed || node.roadmap_state === 'unlocked'
                              ? 'border-emerald-300 bg-emerald-500 text-slate-950'
                              : isCurrent
                                ? 'border-amber-300 bg-amber-400 text-slate-950 shadow-[0_0_10px_rgba(251,191,36,0.7)]'
                                : 'border-slate-500 bg-[#0b1630] text-slate-400'
                          }`}
                        >
                          {isClaimed || isCompletedUnclaimed || node.roadmap_state === 'unlocked' ? (
                            <Check size={11} className="stroke-[3]" />
                          ) : (
                            <Lock size={10} />
                          )}
                        </span>

                        <div
                          className={`flex-1 rounded-xl border px-2.5 py-2 flex items-center justify-between gap-2 text-xs ${
                            isCurrent
                              ? 'border-amber-400/80 bg-[#1a1a2e]/90'
                              : isClaimed || isCompletedUnclaimed
                                ? 'border-emerald-400/45 bg-[#041d2e]/90'
                                : 'border-white/10 bg-[#041028]/90'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`shrink-0 rounded-lg px-2 py-0.5 text-[11px] font-black tabular-nums ${
                                isCurrent
                                  ? 'bg-sky-500 text-white'
                                  : isClaimed || isCompletedUnclaimed
                                    ? 'bg-purple-500 text-white'
                                    : 'bg-slate-700 text-slate-200'
                              }`}
                            >
                              Lv.{node.level_number}
                            </span>
                            <div className="min-w-0">
                              <p className="font-black text-white truncate tabular-nums">
                                {node.lifetime_threshold} রেফার
                              </p>
                              <p className="text-[10.5px] font-bold text-amber-300 tabular-nums">
                                + ৳{nodeBonusTk}
                              </p>
                            </div>
                          </div>

                          <span
                            className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black ${
                              isCompletedUnclaimed
                                ? 'bg-emerald-400 text-slate-950'
                                : isClaimed
                                  ? 'bg-emerald-500/25 text-emerald-300 border border-emerald-400/50'
                                  : isCurrent
                                    ? 'bg-amber-400 text-slate-950'
                                    : node.roadmap_state === 'expired'
                                      ? 'bg-slate-700 text-slate-300'
                                      : 'bg-slate-800 text-slate-400'
                            }`}
                          >
                            {isCompletedUnclaimed
                              ? 'ক্লেইম রেডি'
                              : isClaimed
                                ? 'ক্লেইমড'
                                : isCurrent
                                  ? 'বর্তমান'
                                  : node.roadmap_state === 'expired'
                                    ? 'সমাপ্ত'
                                    : 'লকড'}
                          </span>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            </div>
          </>
        )}

        {/* ============================================================ */}
        {/* SCREEN 2: LIVE BONUS CAMPAIGN DETAILS (ক্যাম্পেইন বিস্তারিত) */}
        {/* ============================================================ */}
        {activeView === 'campaign_details' && (
          <div className="space-y-3.5 animate-fade-in">
            {/* Top Bar */}
            <header className="flex items-center justify-between gap-2 py-0.5">
              <button
                type="button"
                onClick={() => setActiveView('home')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cyan-400/45 bg-[#06183a]/90 text-cyan-100 hover:border-cyan-300 active:scale-95 transition"
                aria-label="ব্যাক"
              >
                <ArrowLeft size={18} />
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <Layers size={18} className="text-cyan-300 shrink-0" />
                <h1 className="text-base sm:text-lg font-black text-white truncate">
                  ক্যাম্পেইন বিস্তারিত
                </h1>
              </div>
              <div className="w-10" />
            </header>

            {/* Top Campaign Hero Banner */}
            <div className="relative overflow-hidden rounded-2xl border-2 border-amber-400/80 bg-[#081a3e] shadow-[0_6px_26px_rgba(251,191,36,0.22)]">
              <div className="relative h-32 sm:h-40 w-full overflow-hidden">
                <img
                  src={liveCfg.banner_url || '/icons/referral-banner-hero.jpg'}
                  alt={liveCfg.title}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    const img = e.currentTarget
                    if (!img.dataset.fallbackApplied) {
                      img.dataset.fallbackApplied = '1'
                      img.src = '/icons/referral-banner-hero.jpg'
                    }
                  }}
                  className="h-full w-full object-cover opacity-80"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#061533] via-[#061533]/40 to-transparent" />
                <div className="absolute inset-0 flex flex-col items-center justify-center px-4 text-center">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-gradient-to-r from-rose-600 to-red-700 px-3.5 py-1 text-xs font-black text-white border border-amber-300/60 shadow">
                    <Flame size={14} className="text-amber-300 fill-amber-300" />
                    <span>LIVE BONUS CAMPAIGN</span>
                  </span>
                  <p className="mt-1.5 text-sm sm:text-base font-black text-amber-300 drop-shadow-[0_2px_6px_rgba(0,0,0,0.95)]">
                    {liveCfg.subtitle || 'অতিরিক্ত আয়-এর সুযোগ!'}
                  </p>
                </div>
              </div>
            </div>

            {ov.current_level === 0 || !activeTarget ? (
              <div className="rounded-2xl border border-cyan-400/50 bg-[#06183a] p-5 text-center space-y-2.5">
                <ShieldCheck size={34} className="mx-auto text-amber-300" />
                <h2 className="text-sm font-black text-white">
                  লেভেল ১ আনলক করলে আপনার এক্সট্রা বোনাস ক্যাম্পেইন শুরু হবে
                </h2>
                <p className="text-xs text-slate-300">
                  বর্তমান লাইফটাইম অ্যাক্টিভ রেফার: {ov.lifetime_active_referrals} / {ov.next_level?.lifetime_threshold || 5} জন।
                  প্রতিটি অ্যাক্টিভ রেফারে ৳{referralBonusTaka} সাধারণ বোনাস ইতিমধ্যেই চালু আছে।
                </p>
              </div>
            ) : (
              <>
                {/* 4 Stat Cards (2x2 Neon Blue Grid matching Screen 2) */}
                <div className="grid grid-cols-2 gap-2.5">
                  <div className="flex items-center gap-3 rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#0a2b61]/95 to-[#041434]/98 p-3.5 shadow-[0_0_16px_rgba(0,180,255,0.18)]">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                      <Crown size={20} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-300">বর্তমান লেভেল</p>
                      <p className="text-xl font-black text-amber-300 tabular-nums leading-tight">
                        {ov.current_level}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#0a2b61]/95 to-[#041434]/98 p-3.5 shadow-[0_0_16px_rgba(0,180,255,0.18)]">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300">
                      <Target size={20} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-300">টার্গেট</p>
                      <p className="text-xl font-black text-white tabular-nums leading-tight">
                        {targetRequired} <span className="text-xs font-bold text-slate-300">জন</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#0a2b61]/95 to-[#041434]/98 p-3.5 shadow-[0_0_16px_rgba(16,185,129,0.18)]">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-300">
                      <CheckCircle2 size={20} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-300">সম্পন্ন রেফার</p>
                      <p className="text-xl font-black text-emerald-300 tabular-nums leading-tight">
                        {targetCompleted} <span className="text-xs font-bold text-slate-300">জন</span>
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#0a2b61]/95 to-[#041434]/98 p-3.5 shadow-[0_0_16px_rgba(0,180,255,0.18)]">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-400/20 text-sky-300">
                      <Clock size={20} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[11px] font-bold text-slate-300">বাকি রেফার</p>
                      <p className="text-xl font-black text-cyan-200 tabular-nums leading-tight">
                        {targetRemaining} <span className="text-xs font-bold text-slate-300">জন</span>
                      </p>
                    </div>
                  </div>
                </div>

                {/* Circular Progress Ring + Total Bonus Card */}
                <div className="grid grid-cols-12 items-center gap-3">
                  <div className="col-span-5 flex items-center justify-center">
                    <div className="relative flex h-28 w-28 items-center justify-center">
                      <svg className="h-28 w-28 -rotate-90" viewBox="0 0 100 100">
                        <defs>
                          <linearGradient id="campRingGrad" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#38bdf8" />
                            <stop offset="100%" stopColor="#22c55e" />
                          </linearGradient>
                        </defs>
                        <circle
                          cx="50"
                          cy="50"
                          r="40"
                          fill="none"
                          stroke="rgba(56,189,248,0.16)"
                          strokeWidth="10"
                        />
                        <circle
                          cx="50"
                          cy="50"
                          r="40"
                          fill="none"
                          stroke="url(#campRingGrad)"
                          strokeWidth="10"
                          strokeLinecap="round"
                          strokeDasharray={2 * Math.PI * 40}
                          strokeDashoffset={2 * Math.PI * 40 * (1 - targetPct / 100)}
                        />
                      </svg>
                      <div className="absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-xl font-black text-white tabular-nums">{targetPct}%</span>
                      </div>
                    </div>
                  </div>

                  <div className="col-span-7 rounded-2xl border border-amber-400/60 bg-gradient-to-br from-[#0d2754] to-[#05122b] p-4 flex items-center gap-3 shadow-[0_0_20px_rgba(251,191,36,0.18)]">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-amber-400/20 text-amber-300 border border-amber-400/40">
                      <Coins size={24} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-slate-200">মোট বোনাস</p>
                      <p className="text-2xl sm:text-3xl font-black text-amber-300 tabular-nums leading-tight">
                        ৳{targetBonusTk}
                      </p>
                      {isTargetClaimed && (
                        <p className="text-[10.5px] font-bold text-emerald-300 mt-0.5">✓ ক্লেইম সম্পন্ন</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-bold text-slate-200 tabular-nums">
                    <span>অগ্রগতি ({ov.current_level_name})</span>
                    <span className="text-emerald-300">
                      {targetCompleted} / {targetRequired} জন
                    </span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full border border-cyan-400/40 bg-[#030d20]">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-cyan-400 via-emerald-400 to-lime-400 transition-all duration-500"
                      style={{ width: `${Math.max(4, targetPct)}%` }}
                    />
                  </div>
                </div>

                {/* STRICT CLAIM REWARD RULE: Active Claim CTA ONLY when target completed & unclaimed */}
                {isTargetClaimable && (
                  <button
                    type="button"
                    disabled={claimingLevelBonus === activeTarget.level_number}
                    onClick={() => void handleClaimLevelBonus(activeTarget.level_number)}
                    className="w-full min-h-[48px] flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-400 via-green-400 to-lime-400 px-4 py-3 text-sm font-black text-slate-950 shadow-[0_0_24px_rgba(34,197,94,0.45)] hover:brightness-110 active:scale-[0.98] transition disabled:opacity-60"
                  >
                    <Gift size={18} />
                    <span>
                      {claimingLevelBonus === activeTarget.level_number
                        ? 'বোনাস ক্লেইম হচ্ছে…'
                        : `Claim Reward — ৳${targetBonusTk} Bonus Wallet-এ নিন`}
                    </span>
                  </button>
                )}

                {isTargetClaimed && (
                  <div className="rounded-2xl border border-emerald-400/60 bg-emerald-500/15 p-3 text-center text-xs font-black text-emerald-200">
                    ✓ এই লেভেলের ৳{targetBonusTk} এক্সট্রা বোনাস ইতিমধ্যেই আপনার Bonus Wallet-এ ক্লেইম করা হয়েছে!
                  </div>
                )}

                {!isTargetCompleted && (
                  <div className="rounded-xl border border-cyan-400/25 bg-[#04122d] px-3 py-2 text-[11px] font-semibold text-cyan-200 text-center">
                    এই লেভেলের টার্গেট ১০০% সম্পন্ন হলেই Claim Reward বাটন চালু হবে।
                  </div>
                )}
              </>
            )}

            {/* Any previously completed unclaimed level bonus */}
            {unclaimedCompletedNodes.length > 0 && (
              <div className="space-y-2 rounded-2xl border border-emerald-400/50 bg-emerald-950/30 p-3.5">
                <p className="text-xs font-black text-emerald-300">অবশিষ্ট সম্পন্ন বোনাস ক্লেইম করুন:</p>
                {unclaimedCompletedNodes.map((n) => (
                  <div key={n.level_number} className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-white">
                      {n.level_name} — ৳{Math.round(Number(n.bonus_paisa || 0) / 100)}
                    </span>
                    <button
                      type="button"
                      disabled={claimingLevelBonus === n.level_number}
                      onClick={() => void handleClaimLevelBonus(n.level_number)}
                      className="rounded-full bg-emerald-400 px-3.5 py-1.5 text-xs font-black text-slate-950"
                    >
                      Claim Reward
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Campaign Rules Box */}
            <div className="rounded-2xl border border-cyan-400/55 bg-[#06183a]/95 p-4 space-y-2.5">
              <h3 className="text-xs sm:text-sm font-black text-white">ক্যাম্পেইন নিয়মাবলি:</h3>
              {liveCfg.description && (
                <p className="text-[11px] text-slate-300 leading-relaxed">{liveCfg.description}</p>
              )}
              <div className="space-y-2">
                {parsedRules.map((rule, idx) => (
                  <div key={idx} className="flex items-start gap-2 text-xs text-slate-100">
                    <CheckCircle2 size={15} className="text-emerald-400 shrink-0 mt-0.5" />
                    <span className="leading-snug">{rule}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Bottom Back Button */}
            <button
              type="button"
              onClick={() => setActiveView('home')}
              className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500 py-3 text-sm font-black text-slate-950 shadow-[0_0_20px_rgba(0,229,255,0.35)] hover:brightness-110 active:scale-[0.98] transition"
            >
              <ArrowLeft size={17} />
              <span>ব্যাক করুন</span>
            </button>
          </div>
        )}

        {/* ============================================================ */}
        {/* SCREEN 3: LIFETIME DIRECT REFERRAL LEADERBOARD               */}
        {/* ============================================================ */}
        {activeView === 'leaderboard' && (
          <div className="space-y-3.5 animate-fade-in">
            {/* Top Bar */}
            <header className="flex items-center justify-between gap-2 py-0.5">
              <button
                type="button"
                onClick={() => setActiveView('home')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cyan-400/45 bg-[#06183a]/90 text-cyan-100 hover:border-cyan-300 active:scale-95 transition"
                aria-label="ব্যাক"
              >
                <ArrowLeft size={18} />
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <Trophy size={19} className="text-amber-300 shrink-0" />
                <h1 className="text-base sm:text-lg font-black text-white truncate">লিডারবোর্ড</h1>
              </div>
              <div className="w-10" />
            </header>

            {/* Filter Controls: Strictly Lifetime Top Referrers & My Position (NO Monthly Leaderboard) */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setLeaderboardMode('top')}
                className={`min-h-[40px] rounded-full px-4 py-2 text-xs font-black transition ${
                  leaderboardMode === 'top'
                    ? 'bg-gradient-to-r from-amber-300 to-amber-500 text-slate-950 shadow-[0_0_16px_rgba(251,191,36,0.4)]'
                    : 'border border-cyan-400/40 bg-[#06183a] text-slate-200 hover:text-white'
                }`}
              >
                সর্বোচ্চ রেফার
              </button>
              <button
                type="button"
                onClick={() => {
                  setLeaderboardMode('mine')
                  window.setTimeout(() => {
                    myRowRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                  }, 100)
                }}
                className={`min-h-[40px] rounded-full px-4 py-2 text-xs font-black transition ${
                  leaderboardMode === 'mine'
                    ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 shadow-[0_0_16px_rgba(0,229,255,0.4)]'
                    : 'border border-cyan-400/40 bg-[#06183a] text-slate-200 hover:text-white'
                }`}
              >
                আমার অবস্থান
              </button>
            </div>

            {/* Top 3 Podium */}
            {sortedLeaderboard.length > 0 ? (
              <div className="rounded-2xl border border-cyan-400/50 bg-gradient-to-b from-[#07214e]/95 to-[#030d22]/98 p-4 pt-6">
                <div className="grid grid-cols-3 items-end gap-2.5">
                  {[1, 0, 2].map((idx) => {
                    const entry = sortedLeaderboard[idx]
                    if (!entry) return <div key={idx} />
                    const rankNum = idx + 1
                    const isFirst = rankNum === 1
                    return (
                      <div key={entry.user_id || rankNum} className="flex flex-col items-center text-center min-w-0">
                        <div className="relative">
                          {isFirst && (
                            <Crown
                              size={24}
                              className="text-amber-300 fill-amber-300 absolute -top-6 left-1/2 -translate-x-1/2 drop-shadow-[0_0_10px_rgba(251,191,36,0.85)]"
                            />
                          )}
                          <span
                            className={`mb-1 block text-xs font-black ${
                              isFirst ? 'text-amber-300' : rankNum === 2 ? 'text-sky-200' : 'text-amber-500'
                            }`}
                          >
                            {rankNum}
                          </span>
                          <div
                            className={`${
                              isFirst
                                ? 'h-16 w-16 border-amber-300 shadow-[0_0_18px_rgba(251,191,36,0.45)]'
                                : 'h-13 w-13 border-cyan-300'
                            } rounded-full border-2 overflow-hidden bg-[#06183a] flex items-center justify-center text-base font-black text-white`}
                          >
                            {entry.avatar_url ? (
                              <img
                                src={entry.avatar_url}
                                alt={entry.full_name}
                                referrerPolicy="no-referrer"
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              (entry.full_name || 'স').charAt(0).toUpperCase()
                            )}
                          </div>
                        </div>

                        <div
                          className={`mt-2 w-full rounded-t-2xl border px-2 py-3 ${
                            isFirst
                              ? 'border-amber-300/80 bg-gradient-to-b from-amber-400/80 to-amber-700/75 text-slate-950'
                              : rankNum === 2
                                ? 'border-sky-400/60 bg-gradient-to-b from-sky-500/45 to-blue-900/75 text-white'
                                : 'border-amber-600/60 bg-gradient-to-b from-amber-700/50 to-amber-950/75 text-white'
                          }`}
                        >
                          <p className="text-xs font-black truncate">{entry.full_name}</p>
                          <p className="mt-0.5 text-[11px] font-extrabold tabular-nums">
                            {entry.verified_count} রেফার
                          </p>
                          {typeof entry.current_level === 'number' && entry.current_level > 0 && (
                            <p className="text-[10px] font-bold opacity-85">Lv.{entry.current_level}</p>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-cyan-400/40 bg-[#06183a] p-6 text-center text-xs text-slate-300">
                এখনো কোনো লিডারবোর্ড এন্ট্রি তৈরি হয়নি। ১ম অ্যাক্টিভ রেফার করলেই র‍্যাংক শুরু হবে!
              </div>
            )}

            {/* Current User Rank Highlight Strip */}
            <div className="rounded-2xl border border-amber-400/65 bg-gradient-to-r from-[#071f47] via-[#0c2654] to-[#071f47] px-4 py-3 flex items-center justify-center gap-2.5 text-xs sm:text-sm font-black text-white shadow-[0_0_16px_rgba(251,191,36,0.2)] tabular-nums">
              <Trophy size={16} className="text-amber-300 shrink-0" />
              <span>
                আপনার অবস্থান:{' '}
                <strong className="text-amber-300">{myLeaderboardRank > 0 ? `#${myLeaderboardRank}` : '—'}</strong>
                <span className="mx-2 text-slate-500">|</span>
                আপনার রেফার: <strong className="text-emerald-300">{myLeaderboardCount}</strong>
              </span>
            </div>

            {/* Full Ranked List (Ordered strictly by Lifetime Direct Active Referral Count, ZERO phones) */}
            <div className="space-y-2">
              {sortedLeaderboard.map((entry, idx) => {
                const rnk = Number(entry.rank || idx + 1)
                const isMe = Boolean(entry.is_current_user)
                return (
                  <div
                    key={entry.user_id || idx}
                    ref={isMe ? myRowRef : undefined}
                    className={`flex items-center justify-between gap-2.5 rounded-2xl border px-3.5 py-2.5 transition ${
                      isMe
                        ? 'border-cyan-400 bg-cyan-500/20 shadow-[0_0_16px_rgba(0,229,255,0.25)]'
                        : 'border-cyan-400/25 bg-[#06183a]/90'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-black tabular-nums ${
                          rnk === 1
                            ? 'bg-amber-400 text-slate-950'
                            : rnk === 2
                              ? 'bg-sky-300 text-slate-950'
                              : rnk === 3
                                ? 'bg-amber-600 text-white'
                                : 'bg-[#0b234d] text-cyan-200 border border-cyan-400/30'
                        }`}
                      >
                        {rnk}
                      </span>
                      <div className="h-9 w-9 shrink-0 overflow-hidden rounded-full border border-cyan-400/40 bg-[#041028] flex items-center justify-center text-xs font-black text-cyan-200">
                        {entry.avatar_url ? (
                          <img
                            src={entry.avatar_url}
                            alt={entry.full_name}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          (entry.full_name || 'স').charAt(0).toUpperCase()
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs sm:text-sm font-bold text-white truncate">
                          {entry.full_name || 'সদস্য'}{' '}
                          {isMe && <span className="text-cyan-300 font-black">(আপনি)</span>}
                        </p>
                        <p className="text-[10.5px] text-slate-300">
                          {typeof entry.current_level === 'number' && entry.current_level > 0
                            ? `পার্মানেন্ট লেভেল ${entry.current_level}`
                            : 'নতুন সদস্য'}
                        </p>
                      </div>
                    </div>

                    <span className="shrink-0 text-xs sm:text-sm font-black text-emerald-300 tabular-nums">
                      {entry.verified_count} রেফার
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* SCREEN 4: LEVEL ROADMAP (Bottom-to-Top Lv.1 -> Lv.10+)       */}
        {/* ============================================================ */}
        {activeView === 'roadmap' && (
          <div className="space-y-3.5 animate-fade-in">
            {/* Top Bar */}
            <header className="flex items-center justify-between gap-2 py-0.5">
              <button
                type="button"
                onClick={() => setActiveView('home')}
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-cyan-400/45 bg-[#06183a]/90 text-cyan-100 hover:border-cyan-300 active:scale-95 transition"
                aria-label="ব্যাক"
              >
                <ArrowLeft size={18} />
              </button>
              <div className="flex items-center gap-2 min-w-0">
                <Layers size={18} className="text-cyan-300 shrink-0" />
                <h1 className="text-base sm:text-lg font-black text-white truncate">লেভেল রোডম্যাপ</h1>
              </div>
              <div className="w-10" />
            </header>

            {/* User Permanent Level Summary Strip */}
            <div className="rounded-2xl border border-cyan-400/50 bg-[#071f47]/95 p-3 flex flex-wrap items-center justify-between gap-2 text-xs tabular-nums">
              <div>
                <p className="text-[10.5px] font-bold text-cyan-300">আপনার বর্তমান স্থায়ী আইডি লেভেল</p>
                <p className="text-sm font-black text-white">{ov.current_level_name}</p>
              </div>
              <div className="text-right">
                <p className="text-[10.5px] font-bold text-slate-300">লাইফটাইম অ্যাক্টিভ রেফার</p>
                <p className="text-base font-black text-emerald-300">{ov.lifetime_active_referrals} জন</p>
              </div>
            </div>

            {/* Bottom-to-Top Vertical Timeline (Level 1 at bottom, highest Admin level at top) */}
            <div className="relative pl-8 space-y-2.5">
              <div className="absolute left-3.5 top-4 bottom-4 w-0.5 bg-gradient-to-b from-emerald-400/75 via-amber-400/75 to-slate-600/50" />

              {roadmapDesc.map((node) => {
                const nodeBonusTk = Math.round(Number(node.bonus_paisa || 0) / 100)
                const nodeCompleted = Math.max(0, Number(node.completed_referrals || 0))
                const nodeTarget = Math.max(1, Number(node.extra_target || 1))
                const nodePct = Math.min(100, Math.round((nodeCompleted / nodeTarget) * 100))
                const isCurrent = node.roadmap_state === 'current'
                const isClaimed = node.roadmap_state === 'claimed'
                const isCompletedUnclaimed = node.roadmap_state === 'completed_unclaimed'
                const isExpired = node.roadmap_state === 'expired'
                const isUnlocked = node.roadmap_state === 'unlocked'
                const isDoneStyle = isClaimed || isCompletedUnclaimed || isUnlocked

                return (
                  <div key={node.level_number} className="relative">
                    {/* Vertical Rail Indicator */}
                    <span
                      className={`absolute -left-8 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full border-2 ${
                        isDoneStyle
                          ? 'border-emerald-300 bg-emerald-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.5)]'
                          : isCurrent
                            ? 'border-amber-300 bg-amber-400 text-slate-950 shadow-[0_0_14px_rgba(251,191,36,0.75)]'
                            : 'border-slate-500 bg-[#0b1630] text-slate-400'
                      }`}
                    >
                      {isDoneStyle ? <Check size={14} className="stroke-[3]" /> : <Lock size={13} />}
                    </span>

                    <div
                      className={`rounded-2xl border-2 p-3 transition ${
                        isCurrent
                          ? 'border-amber-400 bg-gradient-to-r from-[#231d0c]/95 via-[#0b234d]/95 to-[#061533]/98 shadow-[0_0_20px_rgba(251,191,36,0.22)]'
                          : isDoneStyle
                            ? 'border-emerald-400/50 bg-[#061c3d]/95'
                            : 'border-white/10 bg-[#041028]/90 opacity-90'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`shrink-0 rounded-xl px-3 py-1.5 text-sm font-black tabular-nums ${
                              isCurrent
                                ? 'bg-gradient-to-b from-sky-400 to-blue-600 text-white'
                                : isDoneStyle
                                  ? 'bg-gradient-to-b from-purple-400 to-indigo-600 text-white'
                                  : 'bg-slate-700 text-slate-200'
                            }`}
                          >
                            Lv.{node.level_number}
                          </span>

                          <div className="min-w-0">
                            <p className="text-xs sm:text-sm font-black text-white truncate tabular-nums">
                              {node.lifetime_threshold} রেফার ·{' '}
                              <span className="text-slate-300 font-bold">{node.level_name}</span>
                            </p>
                            <p className="text-xs font-black text-amber-300 tabular-nums">
                              + ৳{nodeBonusTk} (এক্সট্রা টার্গেট: {nodeTarget} জন)
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isCompletedUnclaimed && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                              <CheckCircle2 size={11} /> সম্পন্ন
                            </span>
                          )}
                          {isClaimed && (
                            <>
                              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                <CheckCircle2 size={11} /> সম্পন্ন
                              </span>
                              <span className="rounded-full bg-emerald-400 px-2.5 py-0.5 text-[10px] font-black text-slate-950">
                                ক্লেইমড
                              </span>
                            </>
                          )}
                          {isCurrent && (
                            <>
                              <span className="rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-black text-slate-950">
                                বর্তমান লেভেল
                              </span>
                              <span className="rounded-full border border-amber-400/50 bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-200">
                                চলমান
                              </span>
                            </>
                          )}
                          {isExpired && (
                            <span className="rounded-full bg-slate-700 px-2.5 py-0.5 text-[10px] font-bold text-slate-300">
                              অসম্পূর্ণ/সমাপ্ত
                            </span>
                          )}
                          {node.roadmap_state === 'locked' && (
                            <span className="rounded-full bg-slate-800 px-2.5 py-0.5 text-[10px] font-bold text-slate-400">
                              লকড
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Progress Bar inside Current or Completed/Expired node */}
                      {(isCurrent || isCompletedUnclaimed || isClaimed || isExpired) && (
                        <div className="mt-2.5 flex items-center gap-2">
                          <div className="relative flex-1 h-5 overflow-hidden rounded-full border border-cyan-400/35 bg-[#020a1c] flex items-center justify-center">
                            <div
                              className="absolute inset-y-0 left-0 rounded-full bg-gradient-to-r from-emerald-500 to-lime-400 transition-all"
                              style={{ width: `${Math.max(4, nodePct)}%` }}
                            />
                            <span className="relative z-10 text-[10.5px] font-black text-white tabular-nums">
                              {nodeCompleted} / {nodeTarget}
                            </span>
                          </div>

                          {node.can_claim && (
                            <button
                              type="button"
                              disabled={claimingLevelBonus === node.level_number}
                              onClick={() => void handleClaimLevelBonus(node.level_number)}
                              className="shrink-0 rounded-full bg-gradient-to-r from-emerald-400 to-green-500 px-3 py-1 text-[11px] font-black text-slate-950 shadow hover:brightness-110 active:scale-95 transition disabled:opacity-60"
                            >
                              {claimingLevelBonus === node.level_number
                                ? 'ক্লেইম হচ্ছে…'
                                : 'Claim Reward'}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>

            <button
              type="button"
              onClick={() => setActiveView('home')}
              className="w-full min-h-[44px] flex items-center justify-center gap-2 rounded-2xl border border-cyan-400/50 bg-[#06183a] py-2.5 text-xs font-black text-cyan-200 hover:bg-[#0a2452] transition"
            >
              <ArrowLeft size={16} />
              <span>রেফার সেকশনে ফিরুন</span>
            </button>
          </div>
        )}
      </div>

      {/* ============================================================ */}
      {/* SLIDE-UP SHEET: DIRECT 1-LEVEL REFERRALS LIST (NO PHONES)    */}
      {/* ============================================================ */}
      {showMemberSheet && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/80 p-0 sm:p-4 backdrop-blur-sm">
          <div className="w-full max-w-md max-h-[82vh] flex flex-col rounded-t-3xl sm:rounded-3xl border-t-2 sm:border-2 border-cyan-400/70 bg-[#041028] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-cyan-400/25 px-4 py-3 bg-[#071a3f]">
              <div>
                <h3 className="text-sm font-black text-white">১-লেভেল ডাইরেক্ট রেফারেল তালিকা</h3>
                <p className="text-[10.5px] text-cyan-300 tabular-nums">
                  অ্যাক্টিভ: {activatedReferralCount} · নিষ্ক্রিয়: {pendingReferralCount} · মোট আয়: ৳{totalEarnedTaka}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMemberSheet(null)}
                className="h-8 w-8 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={16} />
              </button>
            </div>

            <div className="px-4 pt-2.5 flex gap-1.5">
              {(
                [
                  { id: 'all', label: `সব (${referralCount})` },
                  { id: 'active', label: `অ্যাক্টিভ (${activatedReferralCount})` },
                  { id: 'inactive', label: `নিষ্ক্রিয় (${pendingReferralCount})` },
                ] as const
              ).map((tabItem) => (
                <button
                  key={tabItem.id}
                  type="button"
                  onClick={() => setShowMemberSheet(tabItem.id)}
                  className={`flex-1 rounded-xl py-1.5 text-[11px] font-bold transition ${
                    showMemberSheet === tabItem.id
                      ? 'bg-cyan-400 text-slate-950 font-black'
                      : 'bg-[#081d45] text-slate-300'
                  }`}
                >
                  {tabItem.label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2">
              {memberSheetItems.length === 0 ? (
                <p className="py-8 text-center text-xs text-slate-400">
                  এই ক্যাটাগরিতে এখনো কোনো সদস্য নেই।
                </p>
              ) : (
                memberSheetItems.map((it, idx) => {
                  const bonusTk = Math.round((it.bonus_paisa ?? summary.bonusPaisa ?? dynamicBonusPaisa) / 100)
                  return (
                    <div
                      key={it.id || idx}
                      className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/30 bg-[#06183a] px-3 py-2.5"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div
                          className={`h-8 w-8 shrink-0 rounded-full flex items-center justify-center text-xs font-black border ${
                            it.isActivated
                              ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-300'
                              : 'border-amber-400/50 bg-amber-500/20 text-amber-300'
                          }`}
                        >
                          {(it.full_name || 'স').charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-white truncate">{it.full_name}</p>
                          <p className="text-[10px] text-slate-400">
                            যোগদান: {formatBnDate(it.activated_at || it.created_at)}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 rounded-full px-2.5 py-0.5 text-[10px] font-black tabular-nums ${
                          it.isActivated
                            ? 'bg-emerald-500/20 border border-emerald-400/40 text-emerald-300'
                            : 'bg-amber-500/20 border border-amber-400/40 text-amber-300'
                        }`}
                      >
                        {it.isActivated ? `অ্যাক্টিভ (+৳${bonusTk})` : 'অ্যাক্টিভেশন বাকি'}
                      </span>
                    </div>
                  )
                })
              )}
            </div>
          </div>
        </div>
      )}
    </Layout>
  )
}
