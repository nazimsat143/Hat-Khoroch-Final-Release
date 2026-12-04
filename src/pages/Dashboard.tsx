import { useEffect, useState, useCallback } from 'react'
import {
  CheckCircle2,
  ChevronRight,
  Coins,
  Menu,
  Play,
  Plus,
  Rocket,
  Settings,
  Share2,
  Tv,
  Video,
  X,
} from 'lucide-react'
import { Link, useNavigate } from 'react-router-dom'
import Layout from '../components/common/Layout'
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
import { fetchReferralDashboardSummary } from '../lib/referralDashboard'
import { getUserWalletSyncChannel } from '../lib/walletSync'
import { SOFT_DATA_REFRESH_EVENT } from '../lib/globalRefresh'
import ActivationModal from '../components/common/ActivationModal'
import NotificationBellButton from '../components/common/NotificationBellButton'
import type { CreatorCampaign, MediaPlatform, MultiPlatformUserSummary, Wallet } from '../types'

const formatMoney = (paisa: number) => {
  const taka = Math.round(paisa / 100)
  return `৳ ${taka.toLocaleString('en-US')}`
}

export default function Dashboard() {
  const navigate = useNavigate()
  const { user, profile, refreshProfile, signOut } = useAuth()
  const { settings, businessSettings } = useAppSettings()
  const [, setWallet] = useState<Wallet>({
    user_id: user?.id || '',
    available_balance: 0,
    pending_balance: 0,
    lifetime_earnings: 0,
  })
  const [activeBalancePaisa, setActiveBalancePaisa] = useState(0)
  const [referBalancePaisa, setReferBalancePaisa] = useState(0)
  const [referrals, setReferrals] = useState(0)
  const [activatedReferrals, setActivatedReferrals] = useState(0)
  const [totalReferrals, setTotalReferrals] = useState(0)
  const [referralRanking, setReferralRanking] = useState(0)
  const [syncedReferralBonusPaisa, setSyncedReferralBonusPaisa] = useState(0)
  const [copiedNotice, setCopiedNotice] = useState<string | null>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [showActivationModal, setShowActivationModal] = useState(false)
  const [activatingBusy, setActivatingBusy] = useState(false)
  const [homePlatform, setHomePlatform] = useState<MediaPlatform>('YouTube')
  const [pointSummary, setPointSummary] = useState<MultiPlatformUserSummary | null>(null)
  const [activeCampaigns, setActiveCampaigns] = useState<CreatorCampaign[]>([])

  // Real display data from logged in user or clean guest defaults
  const displayUserName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    (user ? 'ব্যবহারকারী' : 'অতিথি ব্যবহারকারী')
  const isActivated = Boolean(profile?.is_activated)
  const activationFeePaisa = businessSettings.activation_fee_paisa || 10000
  const activationFeeTaka = Math.round(activationFeePaisa / 100)
  const displayUserId = profile?.referral_code
    ? `HK-${profile.referral_code.toUpperCase()}`
    : user
      ? `HK-${user.id.slice(0, 6).toUpperCase()}`
      : 'HK-GUEST'

  const referralBonusTaka = Math.round(
    (syncedReferralBonusPaisa || businessSettings.referral_commission_paisa || 7500) / 100
  )

  const showQuickNotice = (msg: string) => {
    setCopiedNotice(msg)
    setTimeout(() => setCopiedNotice(null), 3000)
  }

  // Load real financial and account data from Supabase
  const loadDashboardData = useCallback(async () => {
    if (!supabase || !user) {
      setActiveBalancePaisa(0)
      setReferBalancePaisa(0)
      setReferrals(0)
      setActivatedReferrals(0)
      setTotalReferrals(0)
      setReferralRanking(0)
      return
    }

    try {
      const [walletRes, refSummary, depRes, commRes, withRes, mediaSumRes, campRes] = await Promise.all([
        supabase.from('wallets').select('*').eq('user_id', user.id).maybeSingle(),
        fetchReferralDashboardSummary(user.id, Number(businessSettings.referral_commission_paisa ?? 7500)),
        supabase.from('deposit_requests').select('amount_paisa, status').eq('user_id', user.id).eq('status', 'approved'),
        supabase.from('referral_commissions').select('amount, status').eq('referrer_id', user.id),
        supabase
          .from('withdrawal_requests')
          .select('amount, requested_amount, tax_deduction, status')
          .eq('user_id', user.id)
          .in('status', ['requested', 'under_review', 'approved', 'processing', 'paid', 'completed']),
        supabase.rpc('get_multi_platform_user_summary'),
        supabase
          .from('creator_campaigns')
          .select('*, campaign_budgets(*)')
          .eq('user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(10),
      ])

      const w = walletRes.data as Wallet | null
      if (w) setWallet(w)
      setReferrals(refSummary.registeredCount)
      setActivatedReferrals(refSummary.activeCount)
      setTotalReferrals(refSummary.totalCount)
      setReferralRanking(refSummary.ranking)
      setSyncedReferralBonusPaisa(refSummary.bonusPaisa)
      if (mediaSumRes.data && !mediaSumRes.error) {
        setPointSummary(mediaSumRes.data as MultiPlatformUserSummary)
      }
      if (campRes.data && Array.isArray(campRes.data)) {
        setActiveCampaigns(campRes.data as CreatorCampaign[])
      }

      // Calculate Current / Active Balance
      const approvedDepositsTotal = (depRes.data || []).reduce((sum: number, d: any) => sum + Number(d.amount_paisa || 0), 0)
      let finalActivePaisa = 0
      if (w && typeof w.active_balance === 'number' && w.active_balance >= 0) {
        finalActivePaisa = w.active_balance
      } else if (approvedDepositsTotal > 0) {
        finalActivePaisa = approvedDepositsTotal
      } else {
        finalActivePaisa = 0
      }
      setActiveBalancePaisa(finalActivePaisa)

      // Calculate Refer / Bonus Balance
      const totalReferralCommissions = (commRes.data || [])
        .filter((c: any) => ['credited', 'paid', 'approved', 'completed'].includes(c.status))
        .reduce((sum: number, c: any) => sum + Number(c.amount || 0), 0)
      const totalWithdrawn = (withRes.data || []).reduce(
        (sum: number, wr: any) => sum + Number(wr.requested_amount ?? Number(wr.amount || 0) + Number(wr.tax_deduction || 0)),
        0
      )

      let finalReferPaisa = 0
      if (w && typeof w.refer_balance === 'number' && w.refer_balance >= 0) {
        finalReferPaisa = w.refer_balance
      } else {
        if (w && w.available_balance > 0) {
          const remainingFromPool = Math.max(0, w.available_balance - finalActivePaisa)
          finalReferPaisa = remainingFromPool > 0 ? remainingFromPool : Math.max(0, totalReferralCommissions - totalWithdrawn)
        } else if (totalReferralCommissions > 0) {
          finalReferPaisa = Math.max(0, totalReferralCommissions - totalWithdrawn)
        } else {
          finalReferPaisa = 0
        }
      }
      setReferBalancePaisa(finalReferPaisa)
    } catch (err) {
      console.error('Failed to load dashboard data:', err)
    }
  }, [user, businessSettings.referral_commission_paisa])

  useEffect(() => {
    let active = true
    if (!supabase || !user) return
    const client = supabase
    let syncTimer: number | null = null
    let followUpTimer: number | null = null

    const runSync = () => {
      if (!active) return
      void loadDashboardData()
      void refreshProfile()
    }

    const scheduleSync = (withFollowUp = false) => {
      if (!active) return
      if (syncTimer !== null) window.clearTimeout(syncTimer)
      syncTimer = window.setTimeout(() => {
        syncTimer = null
        runSync()
      }, 120)
      if (withFollowUp) {
        if (followUpTimer !== null) window.clearTimeout(followUpTimer)
        followUpTimer = window.setTimeout(() => {
          followUpTimer = null
          runSync()
        }, 750)
      }
    }

    void loadDashboardData()

    const channel = client
      .channel(`dashboard-live-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deposit_requests', filter: `user_id=eq.${user.id}` }, () => scheduleSync(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets', filter: `user_id=eq.${user.id}` }, () => scheduleSync(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transaction_ledger', filter: `user_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawal_requests', filter: `user_id=eq.${user.id}` }, () => scheduleSync(true))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_point_wallets', filter: `user_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'creator_campaigns', filter: `user_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_relationships', filter: `referrer_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_commissions', filter: `referrer_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'app_business_settings' }, () => scheduleSync(false))
      .subscribe()

    const broadcastChannel = client
      .channel(getUserWalletSyncChannel(user.id))
      .on('broadcast', { event: 'wallet-refresh' }, () => scheduleSync(true))
      .subscribe()

    const handleFocus = () => scheduleSync(false)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') scheduleSync(false)
    }
    const handleSoftRefresh = () => scheduleSync(false)
    window.addEventListener('focus', handleFocus)
    window.addEventListener(SOFT_DATA_REFRESH_EVENT, handleSoftRefresh)
    document.addEventListener('visibilitychange', handleVisibility)

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') runSync()
    }, 20000)

    return () => {
      active = false
      if (syncTimer !== null) window.clearTimeout(syncTimer)
      if (followUpTimer !== null) window.clearTimeout(followUpTimer)
      window.clearInterval(pollInterval)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener(SOFT_DATA_REFRESH_EVENT, handleSoftRefresh)
      document.removeEventListener('visibilitychange', handleVisibility)
      void client.removeChannel(channel)
      void client.removeChannel(broadcastChannel)
    }
  }, [user, loadDashboardData, refreshProfile])

  useEffect(() => {
    if (isActivated && showActivationModal) {
      setShowActivationModal(false)
    }
  }, [isActivated, showActivationModal])

  const referralUrl = buildReferralDeepLink(
    profile?.referral_code,
    settings.developer_website_url || window.location.origin
  )

  const referralShareNote = resolveReferralShareNote(settings.referral_share_note)
  const promoMessage = buildReferralShareMessage(referralShareNote, referralUrl)

  const copyReferralLink = async (customMessage?: string) => {
    const ok = await copyTextReliably(promoMessage)
    if (ok) {
      showQuickNotice(customMessage || 'নোটিশসহ রেফারেল লিংক কপি হয়েছে! বন্ধুদের সাথে শেয়ার করুন।')
    } else {
      showQuickNotice('রেফারেল পেজ থেকে লিংক কপি করুন।')
    }
  }

  const shareTitle = `${settings.project_name || 'হাত খরচ'} (Pocket Money) — প্রতি রেফারে ৳${referralBonusTaka} বোনাস`

  const handleShare = async () => {
    const res = await nativeShareReliably({
      title: shareTitle,
      text: promoMessage,
      url: referralUrl,
    })
    if (res.status === 'copied') {
      showQuickNotice('নোটিশসহ রেফারেল লিংক কপি হয়েছে! বন্ধুদের সাথে শেয়ার করুন।')
    }
  }

  const handleShareWhatsApp = async () => {
    const res = await shareToSocialAppReliably('whatsapp', {
      title: shareTitle,
      text: promoMessage,
      url: referralUrl,
      note: referralShareNote,
    })
    if (res.status === 'copied') {
      showQuickNotice('রেফারেল মেসেজ কপি হয়েছে! WhatsApp-এ পেস্ট করে শেয়ার করুন।')
    }
  }

  const handleShareImo = async () => {
    const res = await shareToSocialAppReliably('imo', {
      title: shareTitle,
      text: promoMessage,
      url: referralUrl,
      note: referralShareNote,
    })
    if (res.status === 'copied') {
      showQuickNotice('নোটিশসহ রেফারেল লিংক কপি হয়েছে! imo-তে পেস্ট করে শেয়ার করুন।')
    }
  }

  const handleShareMessenger = async () => {
    const res = await shareToSocialAppReliably('messenger', {
      title: shareTitle,
      text: promoMessage,
      url: referralUrl,
      note: referralShareNote,
    })
    if (res.status === 'copied') {
      showQuickNotice('নোটিশসহ রেফারেল লিংক কপি হয়েছে! Messenger-এ পেস্ট করে শেয়ার করুন।')
    }
  }

  const navLinks = [
    ['/dashboard', 'হোম'],
    ['/youtube', 'YouTube View Booster'],
    ['/facebook', 'Facebook View Booster'],
    ['/point-store', 'VIP পয়েন্ট স্টোর'],
    ['/wallet', 'ওয়ালেট'],
    ['/referral', 'রেফারেল'],
    ['/support', 'সাপোর্ট সেন্টার'],
    ['/developer', 'ডেভেলপার পরিচিতি'],
    ['/profile', 'প্রোফাইল'],
  ]

  const platformPath = homePlatform === 'YouTube' ? '/youtube' : '/facebook'
  const scopedRunningCamp = activeCampaigns.find(
    (c) => c.platform === homePlatform && c.status === 'running'
  )
  const scopedCampViewsDelivered = scopedRunningCamp?.delivered_views || 0
  const scopedCampViewsTarget = scopedRunningCamp?.target_views || 10
  const scopedCampPct = scopedRunningCamp
    ? Math.min(100, Math.round((scopedCampViewsDelivered / Math.max(1, scopedCampViewsTarget)) * 100))
    : 0

  const handleCreatorNavigate = (tab: 'watch' | 'create') => {
    navigate(`${platformPath}?tab=${tab}`)
  }

  const handleManualProfileActivate = async () => {
    if (!user || isActivated || activatingBusy) return
    if (activeBalancePaisa >= activationFeePaisa && supabase) {
      setActivatingBusy(true)
      try {
        const { error } = await supabase.rpc('activate_account_with_main_balance')
        if (error) {
          if (error.message?.toLowerCase().includes('already_activated')) {
            await refreshProfile()
            return
          }
          setShowActivationModal(true)
          return
        }
        await Promise.all([refreshProfile(), loadDashboardData()])
        showQuickNotice(`অভিনন্দন! কারেন্ট ব্যালেন্স থেকে ৳${activationFeeTaka} কেটে আপনার অ্যাকাউন্টটি অ্যাক্টিভ হয়েছে।`)
      } catch {
        setShowActivationModal(true)
      } finally {
        setActivatingBusy(false)
      }
      return
    }
    setShowActivationModal(true)
  }

  return (
    <Layout hideHeader={true}>
      {/* Toast Notice */}
      {copiedNotice && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-50 rounded-2xl border border-cyan-400/40 bg-slate-900/95 px-4 py-2 text-xs font-semibold text-cyan-200 shadow-[0_0_20px_rgba(0,229,255,0.4)] backdrop-blur-md animate-fade-in flex items-center gap-2 max-w-[92%]">
          <CheckCircle2 size={15} className="text-emerald-400 shrink-0" />
          <span className="truncate">{copiedNotice}</span>
        </div>
      )}

      {/* Main Viewport-Balanced Container */}
      <div className="flex-1 flex flex-col gap-2.5 sm:gap-3.5 pb-1">
        {/* ============================================================ */}
        {/* 1. TOP BAR: MENU · BRAND · SETTINGS & NOTIFICATIONS          */}
        {/* ============================================================ */}
        <header className="flex items-center justify-between gap-2 select-none shrink-0 py-0.5">
          {/* Left: Menu Button */}
          <button
            type="button"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-cyan-400/45 bg-[#06193e]/95 text-cyan-200 shadow-[0_0_12px_rgba(0,229,255,0.2)] hover:border-cyan-300 transition active:scale-95"
            aria-label="মেনু"
            onClick={() => setMenuOpen((v) => !v)}
          >
            {menuOpen ? <X size={19} /> : <Menu size={19} />}
          </button>

          {/* Center: App Logo & Brand Name */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-cyan-400 bg-[#020a24] p-0.5 shadow-[0_0_14px_rgba(0,229,255,0.45)]">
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
            <h1 className="text-base sm:text-lg font-black text-white tracking-wide truncate">
              {settings.project_name || 'হাত খরচ'}
            </h1>
          </div>

          {/* Right: Grouped Settings & Notification Pill */}
          <div className="flex items-center rounded-xl border border-cyan-400/45 bg-[#06193e]/95 shadow-[0_0_12px_rgba(0,229,255,0.2)] shrink-0 overflow-hidden divide-x divide-cyan-400/25">
            <button
              type="button"
              onClick={() => navigate('/profile')}
              aria-label="অ্যাকাউন্ট ও সেটিংস"
              className="flex h-10 w-10 items-center justify-center text-cyan-200 hover:bg-cyan-500/15 hover:text-white transition active:scale-95"
            >
              <Settings size={17} />
            </button>

            <NotificationBellButton
              className="relative flex h-10 w-10 items-center justify-center text-cyan-200 hover:bg-cyan-500/15 hover:text-white transition active:scale-95"
              iconSize={17}
              badgeClassName="top-1 right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-black text-white shadow ring-1 ring-[#02091f] tabular-nums"
            />
          </div>
        </header>

        {/* Slide-out Menu Drawer */}
        {menuOpen && (
          <div className="rounded-2xl border border-cyan-400/40 bg-[#040f26]/98 p-2.5 shadow-2xl backdrop-blur-xl animate-fade-in shrink-0">
            {navLinks.map(([to, label]) => (
              <Link
                key={to}
                onClick={() => setMenuOpen(false)}
                className="flex items-center justify-between rounded-xl px-3 py-2 text-xs font-bold text-slate-200 hover:bg-cyan-500/15 hover:text-cyan-300 transition"
                to={to}
              >
                <span>{label}</span>
                <ChevronRight size={14} className="text-slate-400" />
              </Link>
            ))}
            {user ? (
              <button
                type="button"
                className="w-full rounded-xl px-3 py-2 text-left text-xs font-bold text-rose-300 hover:bg-rose-500/10 transition mt-1"
                onClick={async () => {
                  setMenuOpen(false)
                  await signOut()
                  navigate('/login', { replace: true })
                }}
              >
                লগআউট
              </button>
            ) : (
              <button
                type="button"
                className="w-full rounded-xl px-3 py-2 text-left text-xs font-bold text-emerald-300 hover:bg-emerald-500/10 transition mt-1"
                onClick={() => {
                  setMenuOpen(false)
                  navigate('/login')
                }}
              >
                লগইন / অ্যাকাউন্ট খুলুন
              </button>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* 2. PROFILE & DUAL BALANCE HERO CARD                          */}
        {/* ============================================================ */}
        <section className="relative overflow-hidden rounded-2xl border border-cyan-400/55 bg-gradient-to-br from-[#082657] via-[#06183d] to-[#040f28] p-3 sm:p-4 shadow-[0_6px_26px_rgba(0,140,255,0.22)] select-none shrink-0">
          {/* Subtle ambient radial light */}
          <div className="pointer-events-none absolute -right-10 -top-10 h-32 w-32 rounded-full bg-cyan-400/15 blur-2xl" />
          <div className="pointer-events-none absolute -left-8 -bottom-10 h-28 w-28 rounded-full bg-amber-400/10 blur-2xl" />

          <div className="relative grid grid-cols-12 items-center gap-2.5 sm:gap-4">
            {/* Left Zone: Profile Identity + Dual Balances */}
            <div className="col-span-12 min-[380px]:col-span-8 md:col-span-9 flex flex-col gap-2.5">
              {/* Profile Header Row */}
              <div className="flex items-center gap-2.5 sm:gap-3.5">
                <button
                  type="button"
                  onClick={() => navigate('/profile')}
                  className="w-14 h-14 sm:w-16 sm:h-16 shrink-0 rounded-2xl border-2 border-cyan-400/90 p-0.5 bg-[#041430] shadow-[0_0_16px_rgba(0,229,255,0.3)] overflow-hidden hover:brightness-110 transition"
                  aria-label="প্রোফাইল দেখুন"
                >
                  <img
                    src={profile?.avatar_url || '/icons/user-avatar.png'}
                    alt={displayUserName}
                    referrerPolicy="no-referrer"
                    onError={(e) => {
                      e.currentTarget.src = '/icons/user-avatar.png'
                    }}
                    className="h-full w-full rounded-xl object-cover object-top"
                  />
                </button>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <h2 className="truncate text-sm sm:text-lg font-black text-white tracking-wide leading-tight">
                      {displayUserName}
                    </h2>
                    {isActivated && (
                      <CheckCircle2 size={15} className="fill-cyan-400 text-slate-950 shrink-0 stroke-[2.5]" />
                    )}
                  </div>

                  <p className="mt-0.5 font-mono text-[11px] sm:text-xs font-semibold text-cyan-200/85 tabular-nums truncate">
                    ID: {displayUserId}
                  </p>

                  <div className="mt-1 text-[11px] sm:text-xs font-bold">
                    {!user ? (
                      <Link to="/login" className="text-cyan-300 hover:underline">
                        গেস্ট মোড · লগইন করুন
                      </Link>
                    ) : isActivated ? (
                      <span className="text-emerald-400">আপনার অ্যাকাউন্টটি অ্যাক্টিভ আছে</span>
                    ) : (
                      <button
                        type="button"
                        disabled={activatingBusy}
                        onClick={() => void handleManualProfileActivate()}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/55 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-black text-amber-300 hover:bg-amber-500/25 active:scale-95 transition disabled:opacity-60"
                      >
                        <span>{activatingBusy ? 'অ্যাক্টিভ হচ্ছে…' : 'অ্যাকাউন্ট অ্যাক্টিভ করুন'}</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* Dual Balances Grid: Current / Active Balance & Refer Balance */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => navigate('/wallet')}
                  className="flex items-center gap-2 rounded-xl border border-cyan-400/40 bg-[#041432]/85 px-2.5 py-2 text-left hover:border-cyan-300/80 active:scale-[0.98] transition min-w-0"
                >
                  <img
                    src="/icons/wallet-cyan-3d.png"
                    alt="কারেন্ট ব্যালেন্স"
                    className="h-8 w-8 sm:h-9 sm:w-9 shrink-0 rounded-lg object-contain"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] sm:text-[11px] font-bold text-slate-300 truncate leading-tight">
                      কারেন্ট ব্যালেন্স
                    </p>
                    <p className="mt-0.5 text-sm sm:text-lg font-black text-white tracking-tight tabular-nums leading-none truncate">
                      {formatMoney(activeBalancePaisa)}
                    </p>
                  </div>
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/wallet')}
                  className="flex items-center gap-2 rounded-xl border border-amber-400/40 bg-[#1a150a]/80 px-2.5 py-2 text-left hover:border-amber-300/80 active:scale-[0.98] transition min-w-0"
                >
                  <img
                    src="/icons/wallet-gold-gift-3d.png"
                    alt="রেফার ব্যালেন্স"
                    className="h-8 w-8 sm:h-9 sm:w-9 shrink-0 rounded-lg object-contain"
                  />
                  <div className="min-w-0 flex-1">
                    <p className="text-[10px] sm:text-[11px] font-bold text-amber-200 truncate leading-tight">
                      রেফার ব্যালেন্স
                    </p>
                    <p className="mt-0.5 text-sm sm:text-lg font-black text-amber-400 tracking-tight tabular-nums leading-none truncate">
                      {formatMoney(referBalancePaisa)}
                    </p>
                  </div>
                </button>
              </div>
            </div>

            {/* Right Zone: Growth & Earnings Emblem (Matches Reference Hero Right Graphic) */}
            <div className="hidden min-[380px]:flex col-span-4 md:col-span-3 flex-col items-center justify-center rounded-xl border border-cyan-400/25 bg-gradient-to-b from-[#0a2f6a]/70 to-[#041434]/80 p-2 self-stretch">
              <svg
                viewBox="0 0 120 110"
                className="w-full max-w-[104px] h-auto drop-shadow-[0_4px_12px_rgba(251,191,36,0.28)]"
                aria-hidden="true"
              >
                <defs>
                  <linearGradient id="hkBarGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.9" />
                    <stop offset="100%" stopColor="#0284c7" stopOpacity="0.25" />
                  </linearGradient>
                  <linearGradient id="hkGoldGrad" x1="0" y1="0" x2="1" y2="1">
                    <stop offset="0%" stopColor="#fde047" />
                    <stop offset="100%" stopColor="#d97706" />
                  </linearGradient>
                </defs>
                {/* Growth chart bars */}
                <rect x="14" y="62" width="14" height="30" rx="4" fill="url(#hkBarGrad)" />
                <rect x="34" y="48" width="14" height="44" rx="4" fill="url(#hkBarGrad)" />
                <rect x="54" y="34" width="14" height="58" rx="4" fill="url(#hkBarGrad)" />
                <rect x="74" y="20" width="14" height="72" rx="4" fill="url(#hkBarGrad)" />
                {/* Rising golden arrow */}
                <path
                  d="M16 54 L46 38 L66 44 L96 14"
                  fill="none"
                  stroke="#facc15"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <path
                  d="M84 12 L98 12 L97 26"
                  fill="none"
                  stroke="#facc15"
                  strokeWidth="4.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {/* Gold Taka Bag & Coin Stack */}
                <circle cx="90" cy="78" r="18" fill="url(#hkGoldGrad)" stroke="#fef08a" strokeWidth="2" />
                <text
                  x="90"
                  y="85"
                  textAnchor="middle"
                  fontSize="20"
                  fontWeight="900"
                  fill="#0f172a"
                >
                  ৳
                </text>
                <ellipse cx="44" cy="95" rx="16" ry="5" fill="#eab308" />
                <ellipse cx="44" cy="90" rx="16" ry="5" fill="#fde047" />
              </svg>
              <span className="mt-1 text-[10px] font-black text-cyan-200 tracking-tight text-center leading-tight">
                {user ? 'নিরাপদ ওয়ালেট' : 'হাত খরচ আয়'}
              </span>
            </div>
          </div>
        </section>

        {/* Responsive 2-Column Split on Larger Screens (Single Vertical Stack on Mobile) */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5 sm:gap-3.5 items-stretch">
          {/* ============================================================ */}
          {/* 3. REFERRAL SPOTLIGHT & DIRECT SOCIAL SHARE SECTION          */}
          {/* ============================================================ */}
          <section className="relative overflow-hidden rounded-2xl border border-cyan-400/55 bg-gradient-to-br from-[#082860] via-[#071f4a] to-[#041230] p-3 sm:p-4 shadow-[0_6px_24px_rgba(0,140,255,0.22)] select-none flex flex-col justify-between gap-2.5">
            {/* Ambient Highlight */}
            <div className="pointer-events-none absolute -top-10 right-4 h-36 w-36 rounded-full bg-amber-400/15 blur-2xl" />

            {/* Top Spotlight: Artwork + ৳75 Bonus Highlight */}
            <div className="relative grid grid-cols-12 items-center gap-2.5 sm:gap-3">
              {/* Left: Joyful Referral Artwork */}
              <div className="col-span-5 relative overflow-hidden rounded-xl border border-cyan-400/35 bg-[#04122b] aspect-[4/3]">
                <img
                  src="/icons/referral-banner-hero.jpg"
                  alt="বন্ধুদের রেফার করে আয়"
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover object-top"
                />
                <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#041230]/80 via-transparent to-transparent" />
              </div>

              {/* Right: Crimson Ribbon + ৳75 Bonus Callout */}
              <div className="col-span-7 flex flex-col items-center text-center">
                <div className="inline-flex items-center rounded-md bg-gradient-to-r from-rose-600 via-red-500 to-rose-600 px-3 py-0.5 text-[11px] sm:text-xs font-black text-white shadow-[0_3px_12px_rgba(244,63,94,0.45)]">
                  প্রতি রেফারে
                </div>

                <div className="mt-1 flex items-baseline justify-center gap-1 leading-none">
                  <span className="text-3xl sm:text-4xl font-black text-amber-300 drop-shadow-[0_2px_10px_rgba(251,191,36,0.45)] tabular-nums">
                    ৳{referralBonusTaka.toLocaleString('en-US')}
                  </span>
                </div>

                <span className="mt-0.5 inline-flex items-center rounded-lg bg-gradient-to-r from-blue-600 to-cyan-500 px-3 py-0.5 text-xs sm:text-sm font-black text-white shadow">
                  বোনাস!
                </span>

                <p className="mt-1.5 text-[10px] sm:text-[11px] font-semibold text-cyan-100/90 leading-snug">
                  বন্ধুরা অ্যাকাউন্ট সক্রিয় করলেই সরাসরি বোনাস!
                </p>
              </div>
            </div>

            {/* Primary CTA Button: রেফার করুন */}
            <button
              type="button"
              onClick={() => void handleShare()}
              className="min-h-[44px] w-full flex items-center justify-center gap-2 rounded-full bg-gradient-to-r from-amber-300 via-yellow-400 to-amber-500 px-4 py-2 text-sm sm:text-base font-black text-slate-950 shadow-[0_4px_18px_rgba(251,191,36,0.45)] hover:brightness-105 active:scale-[0.98] transition"
            >
              <Share2 size={17} className="stroke-[2.5]" />
              <span>রেফার করুন</span>
              <ChevronRight size={17} className="stroke-[2.75]" />
            </button>

            {/* Quick Social Share Icons Row: WhatsApp · imo · Messenger · Link Share */}
            <div className="flex items-center justify-center gap-3.5 sm:gap-4">
              {/* WhatsApp */}
              <button
                type="button"
                onClick={handleShareWhatsApp}
                aria-label="WhatsApp-এ শেয়ার করুন"
                title="WhatsApp"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-[#25D366] text-white border-2 border-white/80 shadow-[0_4px_14px_rgba(37,211,102,0.4)] hover:scale-105 active:scale-95 transition"
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden="true">
                  <path d="M12.04 2a9.93 9.93 0 0 0-8.46 15.16L2.5 22l4.98-1.31A9.93 9.93 0 1 0 12.04 2Zm5.78 14.07c-.24.68-1.41 1.3-1.95 1.38-.52.08-1.18.11-1.91-.12-.44-.14-1-.33-1.72-.64-3.02-1.31-4.99-4.35-5.14-4.55-.15-.2-1.23-1.64-1.23-3.13 0-1.49.78-2.22 1.06-2.52.28-.3.61-.38.81-.38.2 0 .41 0 .59.01.19.01.44-.07.69.53.26.62.87 2.13.95 2.29.08.15.13.34.02.54-.1.2-.15.34-.3.51-.15.18-.32.4-.45.54-.15.15-.31.32-.13.63.18.3.79 1.3 1.7 2.11 1.17 1.04 2.16 1.36 2.47 1.52.3.15.48.13.66-.08.18-.2.76-.88.96-1.18.2-.3.4-.25.68-.15.28.1 1.77.83 2.07.98.3.15.51.23.58.36.08.12.08.73-.16 1.41Z" />
                </svg>
              </button>

              {/* imo */}
              <button
                type="button"
                onClick={() => void handleShareImo()}
                aria-label="imo-তে শেয়ার করুন"
                title="imo"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-b from-sky-400 to-blue-600 text-white border-2 border-white/80 shadow-[0_4px_14px_rgba(14,165,233,0.45)] hover:scale-105 active:scale-95 transition"
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6" aria-hidden="true">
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

              {/* Messenger */}
              <button
                type="button"
                onClick={handleShareMessenger}
                aria-label="Messenger-এ শেয়ার করুন"
                title="Messenger"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-tr from-[#0099FF] via-[#A033FF] to-[#FF5280] text-white border-2 border-white/80 shadow-[0_4px_14px_rgba(160,51,255,0.42)] hover:scale-105 active:scale-95 transition"
              >
                <svg viewBox="0 0 24 24" className="h-6 w-6 fill-current" aria-hidden="true">
                  <path d="M12 2C6.48 2 2 6.14 2 11.25c0 2.9 1.45 5.49 3.72 7.18V22l3.4-1.87c.9.25 1.87.39 2.88.39 5.52 0 10-4.14 10-9.25S17.52 2 12 2Zm1.02 12.45-2.55-2.72-4.98 2.72 5.47-5.81 2.61 2.72 4.92-2.72-5.47 5.81Z" />
                </svg>
              </button>

              {/* Native / Copy Share */}
              <button
                type="button"
                onClick={() => void handleShare()}
                aria-label="অন্যান্য মাধ্যমে শেয়ার বা কপি করুন"
                title="লিংক শেয়ার করুন"
                className="flex h-11 w-11 items-center justify-center rounded-full bg-gradient-to-b from-cyan-400 to-blue-600 text-white border-2 border-white/80 shadow-[0_4px_14px_rgba(0,229,255,0.4)] hover:scale-105 active:scale-95 transition"
              >
                <Share2 size={20} />
              </button>
            </div>

            {/* Compact Live Referral Summary Strip (Links to Full /referral Hub) */}
            <button
              type="button"
              onClick={() => navigate('/referral')}
              className="flex items-center justify-between gap-2 rounded-xl border border-cyan-400/25 bg-[#04112b]/85 px-3 py-1.5 text-[11px] hover:border-cyan-300/60 transition"
            >
              <div className="flex items-center gap-2 text-slate-200 font-semibold tabular-nums truncate">
                <span>অ্যাক্টিভ: <strong className="text-emerald-300">{activatedReferrals}</strong></span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span>রেজিস্টার্ড: <strong className="text-cyan-200">{referrals}</strong></span>
                <span aria-hidden="true" className="text-slate-500">·</span>
                <span>র‍্যাংক: <strong className="text-amber-300">{user && referralRanking > 0 ? `#${referralRanking}` : '#—'}</strong></span>
              </div>
              <span className="font-black text-cyan-300 shrink-0 whitespace-nowrap">বিস্তারিত →</span>
            </button>
          </section>

          {/* ============================================================ */}
          {/* 4. CONTENT CREATOR & VIEW BOOSTER SECTION                    */}
          {/* ============================================================ */}
          <section className="relative overflow-hidden rounded-2xl border border-cyan-400/55 bg-gradient-to-br from-[#082454] via-[#06183d] to-[#040e24] p-3 sm:p-4 shadow-[0_6px_24px_rgba(0,140,255,0.2)] select-none flex flex-col justify-between gap-2.5">
            {/* Top Bar inside Creator Card: Platform Toggle & Point Store Link */}
            <div className="flex items-center justify-between gap-2">
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#030b1c]/90 p-0.5">
                <button
                  type="button"
                  onClick={() => setHomePlatform('YouTube')}
                  className={`min-h-[32px] flex items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-black transition ${
                    homePlatform === 'YouTube'
                      ? 'bg-gradient-to-r from-rose-500 to-red-600 text-white shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Tv size={13} />
                  <span>YouTube</span>
                </button>
                <button
                  type="button"
                  onClick={() => setHomePlatform('Facebook')}
                  className={`min-h-[32px] flex items-center justify-center gap-1 rounded-lg px-2.5 text-[11px] font-black transition ${
                    homePlatform === 'Facebook'
                      ? 'bg-gradient-to-r from-sky-500 to-blue-600 text-white shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  <Video size={13} />
                  <span>Facebook</span>
                </button>
              </div>

              <button
                type="button"
                onClick={() => navigate('/point-store')}
                className="min-h-[32px] inline-flex items-center gap-1 rounded-full border border-amber-400/60 bg-amber-500/15 px-2.5 text-[11px] font-black text-amber-300 hover:bg-amber-500/25 transition tabular-nums shrink-0"
              >
                <Coins size={13} className="text-amber-400" />
                <span>{(pointSummary?.available_points || 0).toLocaleString('en-US')} পয়েন্ট</span>
                <ChevronRight size={12} />
              </button>
            </div>

            {/* Center Content Creator Spotlight (Matches Reference Image Bottom Card) */}
            <div className="grid grid-cols-12 items-center gap-2.5 sm:gap-3">
              {/* Left: Bespoke 3D Clapperboard + Play + Social Graphic */}
              <div className="col-span-4 flex items-center justify-center">
                <svg
                  viewBox="0 0 130 110"
                  className="w-full max-w-[116px] h-auto drop-shadow-[0_8px_16px_rgba(0,180,255,0.3)]"
                  aria-hidden="true"
                >
                  <defs>
                    <linearGradient id="hkBoardBg" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#1d4ed8" />
                      <stop offset="100%" stopColor="#0f172a" />
                    </linearGradient>
                    <linearGradient id="hkPlayGrad" x1="0" y1="0" x2="1" y2="1">
                      <stop offset="0%" stopColor="#fde047" />
                      <stop offset="100%" stopColor="#f59e0b" />
                    </linearGradient>
                  </defs>
                  {/* Glowing Pedestal */}
                  <ellipse cx="64" cy="96" rx="48" ry="8" fill="#0ea5e9" fillOpacity="0.28" />
                  <ellipse cx="64" cy="93" rx="38" ry="5.5" fill="#1e3a8a" stroke="#38bdf8" strokeWidth="1.5" />
                  {/* Clapperboard Top */}
                  <g transform="rotate(-10 24 32)">
                    <rect x="20" y="18" width="76" height="14" rx="4" fill="#1e293b" stroke="#60a5fa" strokeWidth="1.5" />
                    <path d="M28 18 L36 32 M44 18 L52 32 M60 18 L68 32 M76 18 L84 32" stroke="#e2e8f0" strokeWidth="4" />
                  </g>
                  {/* Clapperboard Body */}
                  <rect x="22" y="34" width="76" height="54" rx="9" fill="url(#hkBoardBg)" stroke="#38bdf8" strokeWidth="2" />
                  {/* Center Golden Play Button */}
                  <polygon points="52,48 52,74 74,61" fill="url(#hkPlayGrad)" stroke="#fef08a" strokeWidth="1.5" strokeLinejoin="round" />
                  {/* Platform Mini Badges */}
                  <rect x="86" y="48" width="26" height="26" rx="7" fill="#2563eb" stroke="#93c5fd" strokeWidth="1.5" />
                  <text x="99" y="67" textAnchor="middle" fontSize="18" fontWeight="900" fill="#ffffff">f</text>
                  <rect x="10" y="65" width="22" height="17" rx="5" fill="#ef4444" stroke="#fca5a5" strokeWidth="1.3" />
                  <polygon points="18,69 18,78 26,73.5" fill="#ffffff" />
                </svg>
              </div>

              {/* Right: Copy + Vibrant Green CTA */}
              <div className="col-span-8 flex flex-col items-center text-center">
                <h3 className="text-sm sm:text-base font-black text-amber-300 leading-tight">
                  কনটেন্ট ক্রিয়েটর সেকশন
                </h3>
                <p className="mt-1 text-[11px] sm:text-xs font-semibold text-slate-100 leading-snug">
                  নিজের ভিডিও পোস্ট করুন এবং অন্যের ভিডিও দেখে{' '}
                  <span className="font-black text-amber-300">পয়েন্ট অর্জন করুন!</span>
                </p>

                <button
                  type="button"
                  onClick={() => handleCreatorNavigate('watch')}
                  className="mt-2 min-h-[42px] w-full flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-emerald-400 via-green-500 to-emerald-500 px-4 py-2 text-xs sm:text-sm font-black text-slate-950 shadow-[0_4px_16px_rgba(34,197,94,0.42)] hover:brightness-105 active:scale-[0.98] transition"
                >
                  <Play size={14} className="fill-slate-950 shrink-0" />
                  <span>এখনই শুরু করুন</span>
                </button>
              </div>
            </div>

            {/* Quick Watch & Earn / Boost Video Dual Action Strip */}
            <div className="grid grid-cols-2 gap-2 pt-1 border-t border-cyan-400/20">
              <button
                type="button"
                onClick={() => handleCreatorNavigate('watch')}
                className="min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/45 bg-amber-500/10 px-2 py-1.5 text-[11px] font-black text-amber-200 hover:bg-amber-500/20 active:scale-[0.98] transition"
              >
                <Play size={12} className="fill-amber-300 text-amber-300 shrink-0" />
                <span className="truncate">Watch &amp; Earn</span>
              </button>

              <button
                type="button"
                onClick={() => handleCreatorNavigate('create')}
                className="min-h-[38px] flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/10 px-2 py-1.5 text-[11px] font-black text-emerald-200 hover:bg-emerald-500/20 active:scale-[0.98] transition"
              >
                <Rocket size={12} className="text-emerald-300 shrink-0" />
                <span className="truncate">Boost Video</span>
              </button>
            </div>

            {/* Optional Live Progress / Quick Stats Line */}
            {scopedRunningCamp ? (
              <button
                type="button"
                onClick={() => navigate(`${platformPath}?tab=campaigns`)}
                className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#040d20]/85 px-2.5 py-1.5 text-[11px] hover:border-cyan-400/40 transition"
              >
                <span className="font-bold text-white truncate">{scopedRunningCamp.campaign_name}</span>
                <span className="font-black text-emerald-300 tabular-nums shrink-0">
                  {scopedCampViewsDelivered}/{scopedCampViewsTarget} ({scopedCampPct}%)
                </span>
              </button>
            ) : (
              <div className="flex items-center justify-between gap-2 px-1 text-[10px] font-semibold text-slate-300">
                <span className="truncate">
                  দেখা হয়েছে: <strong className="text-white tabular-nums">{pointSummary?.completed_watches || 0}</strong>টি ভিডিও
                </span>
                <button
                  type="button"
                  onClick={() => navigate(`${platformPath}?tab=campaigns`)}
                  className="inline-flex items-center gap-0.5 font-black text-cyan-300 hover:underline shrink-0"
                >
                  <Plus size={11} />
                  <span>ক্যাম্পেইন ({pointSummary?.total_campaigns || 0})</span>
                </button>
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Account Activation Modal */}
      <ActivationModal
        isOpen={showActivationModal}
        bonusBalancePaisa={referBalancePaisa}
        onRequestAddMoney={() => {
          setShowActivationModal(false)
          navigate('/wallet?tab=deposit')
        }}
        onClose={() => setShowActivationModal(false)}
        onSuccess={() => {
          setShowActivationModal(false)
          void loadDashboardData()
        }}
      />
    </Layout>
  )
}
