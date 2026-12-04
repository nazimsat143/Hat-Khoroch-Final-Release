import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import {
  Activity,
  Award,
  Crown,
  Edit,
  Eye,
  EyeOff,
  Flame,
  History,
  Layers,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Share2,
  ShieldCheck,
  Target,
  Trophy,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type {
  AdminReferralManagementDashboard,
  AdminUserReferralDetail,
  ReferralLevelConfig,
  ReferralLiveCampaignConfig,
} from '../../types'
import {
  DEFAULT_LIVE_BONUS_CAMPAIGN,
  DEFAULT_REFERRAL_LEVELS,
} from '../../lib/referralDashboard'
import { DEFAULT_REFERRAL_SHARE_NOTE } from '../../lib/referralShare'

interface AdminReferralManagementHubProps {
  supabaseClient: SupabaseClient | null
  onNotice: (msg: string) => void
  referralCommission: string
  setReferralCommission: (val: string) => void
  onSaveDirectCommission: () => Promise<void>
  referralShareNote: string
  setReferralShareNote: (val: string) => void
  onSaveReferralShareNote: () => Promise<void>
  processAndUploadImage: (
    file: File,
    folder?: string,
    maxDim?: number
  ) => Promise<{ url: string; storageUploaded: boolean }>
  busy: boolean
  refreshTrigger: number
  initialSubTab?: SubTab
  fallbackStats: {
    totalUsers: number
    totalReferrals: number
    activeReferrals: number
    inactiveReferrals: number
    normalBonusPaidPaisa: number
  }
  leaderboardChildren: ReactNode
}

type SubTab = 'overview' | 'levels' | 'live_campaign' | 'users' | 'leaderboard'

const moneyTk = (paisa: number) =>
  `৳${(Number(paisa || 0) / 100).toLocaleString('bn-BD', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  })}`

const allocationLabel = (alloc?: string | null) => {
  switch (alloc) {
    case 'extra_target':
      return { label: 'এক্সট্রা টার্গেট (+১)', cls: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-200' }
    case 'levelup_extra_20pct':
      return { label: '২০% লেভেল-আপ কোটা', cls: 'border-amber-400/40 bg-amber-500/15 text-amber-200' }
    case 'threshold_unlock':
      return { label: 'লেভেল আনলক ট্রিগার', cls: 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200' }
    case 'normal_only':
      return { label: 'সাধারণ বোনাস', cls: 'border-slate-500/40 bg-slate-500/15 text-slate-300' }
    default:
      return { label: 'অপেক্ষমাণ', cls: 'border-white/15 bg-white/5 text-slate-400' }
  }
}

export default function AdminReferralManagementHub({
  supabaseClient,
  onNotice,
  referralCommission,
  setReferralCommission,
  onSaveDirectCommission,
  referralShareNote,
  setReferralShareNote,
  onSaveReferralShareNote,
  processAndUploadImage,
  busy,
  refreshTrigger,
  initialSubTab = 'overview',
  fallbackStats,
  leaderboardChildren,
}: AdminReferralManagementHubProps) {
  const [subTab, setSubTab] = useState<SubTab>(initialSubTab)
  useEffect(() => {
    setSubTab(initialSubTab)
  }, [initialSubTab])
  const [loading, setLoading] = useState(false)
  const [schemaMissingNotice, setSchemaMissingNotice] = useState(false)

  const [dashboardData, setDashboardData] = useState<AdminReferralManagementDashboard>(() => ({
    metrics: {
      total_registered_users: fallbackStats.totalUsers,
      total_referrals: fallbackStats.totalReferrals,
      total_active_referrals: fallbackStats.activeReferrals,
      total_inactive_referrals: fallbackStats.inactiveReferrals,
      total_referral_bonus_paid_paisa: fallbackStats.normalBonusPaidPaisa,
      total_extra_campaign_bonus_paid_paisa: 0,
      total_campaign_claims: 0,
    },
    levels: DEFAULT_REFERRAL_LEVELS,
    live_campaign: DEFAULT_LIVE_BONUS_CAMPAIGN,
    level_distribution: [],
    top_referrers: [],
    user_summaries: [],
    recent_claims: [],
    recent_activities: [],
    audit_logs: [],
  }))

  // Live Bonus Campaign Editor State
  const [lcEnabled, setLcEnabled] = useState(true)
  const [lcActive, setLcActive] = useState(true)
  const [lcShowInApp, setLcShowInApp] = useState(true)
  const [lcTitle, setLcTitle] = useState(DEFAULT_LIVE_BONUS_CAMPAIGN.title)
  const [lcSubtitle, setLcSubtitle] = useState(DEFAULT_LIVE_BONUS_CAMPAIGN.subtitle)
  const [lcBannerUrl, setLcBannerUrl] = useState(DEFAULT_LIVE_BONUS_CAMPAIGN.banner_url)
  const [lcDescription, setLcDescription] = useState(DEFAULT_LIVE_BONUS_CAMPAIGN.description)
  const [lcRulesText, setLcRulesText] = useState(DEFAULT_LIVE_BONUS_CAMPAIGN.rules_text)
  const [lcSaving, setLcSaving] = useState(false)
  const [lcBannerUploading, setLcBannerUploading] = useState(false)

  // Unlimited Level Add/Edit Modal State
  const [editingLevel, setEditingLevel] = useState<ReferralLevelConfig | null>(null)
  const [showLevelForm, setShowLevelForm] = useState(false)
  const [lvlNumber, setLvlNumber] = useState('11')
  const [lvlName, setLvlName] = useState('')
  const [lvlThreshold, setLvlThreshold] = useState('600')
  const [lvlExtraTarget, setLvlExtraTarget] = useState('75')
  const [lvlBonusTaka, setLvlBonusTaka] = useState('375')
  const [lvlExtraEnabled, setLvlExtraEnabled] = useState(true)
  const [lvlExtraPercent, setLvlExtraPercent] = useState('20')
  const [lvlActive, setLvlActive] = useState(true)
  const [lvlVisible, setLvlVisible] = useState(true)
  const [lvlSaving, setLvlSaving] = useState(false)

  // User-Level Management & Detail Inspector State
  const [userSearch, setUserSearch] = useState('')
  const [userLevelFilter, setUserLevelFilter] = useState<string>('all')
  const [inspectingUser, setInspectingUser] = useState<AdminUserReferralDetail | null>(null)
  const [inspectLoading, setInspectLoading] = useState(false)
  const [syncingAll, setSyncingAll] = useState(false)

  const syncCampaignForm = (cfg: ReferralLiveCampaignConfig) => {
    setLcEnabled(Boolean(cfg.is_enabled))
    setLcActive(Boolean(cfg.is_active))
    setLcShowInApp(Boolean(cfg.show_in_user_app))
    setLcTitle(cfg.title || DEFAULT_LIVE_BONUS_CAMPAIGN.title)
    setLcSubtitle(cfg.subtitle || '')
    setLcBannerUrl(cfg.banner_url || '/icons/referral-banner-hero.jpg')
    setLcDescription(cfg.description || '')
    setLcRulesText(cfg.rules_text || '')
  }

  const loadHubDashboard = useCallback(async () => {
    if (!supabaseClient) return
    setLoading(true)
    try {
      const { data, error } = await supabaseClient.rpc('admin_get_referral_management_dashboard')
      if (error) {
        const msg = String(error.message || '')
        if (/could not find the function|does not exist/i.test(msg)) {
          setSchemaMissingNotice(true)
          setDashboardData((prev) => ({
            ...prev,
            metrics: {
              ...prev.metrics,
              total_registered_users: fallbackStats.totalUsers,
              total_referrals: fallbackStats.totalReferrals,
              total_active_referrals: fallbackStats.activeReferrals,
              total_inactive_referrals: fallbackStats.inactiveReferrals,
              total_referral_bonus_paid_paisa: fallbackStats.normalBonusPaidPaisa,
            },
          }))
          return
        }
        throw error
      }

      if (data && typeof data === 'object') {
        setSchemaMissingNotice(false)
        const d = data as AdminReferralManagementDashboard
        setDashboardData({
          metrics: d.metrics || dashboardData.metrics,
          levels: Array.isArray(d.levels) ? d.levels : DEFAULT_REFERRAL_LEVELS,
          live_campaign: d.live_campaign || DEFAULT_LIVE_BONUS_CAMPAIGN,
          level_distribution: Array.isArray(d.level_distribution) ? d.level_distribution : [],
          top_referrers: Array.isArray(d.top_referrers) ? d.top_referrers : [],
          user_summaries: Array.isArray(d.user_summaries) ? d.user_summaries : [],
          recent_claims: Array.isArray(d.recent_claims) ? d.recent_claims : [],
          recent_activities: Array.isArray(d.recent_activities) ? d.recent_activities : [],
          audit_logs: Array.isArray(d.audit_logs) ? d.audit_logs : [],
        })
        if (d.live_campaign) {
          syncCampaignForm(d.live_campaign)
        }
      }
    } catch (err: any) {
      onNotice('রেফারেল ড্যাশবোর্ড লোড ত্রুটি: ' + (err?.message || 'অজানা ত্রুটি'))
    } finally {
      setLoading(false)
    }
  }, [supabaseClient, fallbackStats, refreshTrigger])

  useEffect(() => {
    void loadHubDashboard()
  }, [loadHubDashboard])

  const openAddLevelModal = () => {
    const maxLvl = dashboardData.levels.reduce((m, l) => Math.max(m, l.level_number), 0)
    const nextLvl = maxLvl + 1
    const lastCfg = dashboardData.levels.find((l) => l.level_number === maxLvl)
    setEditingLevel(null)
    setLvlNumber(String(nextLvl))
    setLvlName(`লেভেল ${nextLvl}`)
    setLvlThreshold(String((lastCfg?.lifetime_threshold || 500) + 100))
    setLvlExtraTarget(String((lastCfg?.extra_target || 65) + 15))
    setLvlBonusTaka(String(Math.round(((lastCfg?.bonus_paisa || 32500) + 7500) / 100)))
    setLvlExtraEnabled(true)
    setLvlExtraPercent('20')
    setLvlActive(true)
    setLvlVisible(true)
    setShowLevelForm(true)
  }

  const openEditLevelModal = (lvl: ReferralLevelConfig) => {
    setEditingLevel(lvl)
    setLvlNumber(String(lvl.level_number))
    setLvlName(lvl.level_name)
    setLvlThreshold(String(lvl.lifetime_threshold))
    setLvlExtraTarget(String(lvl.extra_target))
    setLvlBonusTaka(String(Math.round(Number(lvl.bonus_paisa || 0) / 100)))
    setLvlExtraEnabled(Boolean(lvl.levelup_extra_enabled))
    setLvlExtraPercent(String(lvl.levelup_extra_percent ?? 20))
    setLvlActive(Boolean(lvl.is_active))
    setLvlVisible(Boolean(lvl.is_visible))
    setShowLevelForm(true)
  }

  const handleSaveLevel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabaseClient) return
    const num = Math.max(1, Math.round(Number(lvlNumber) || 1))
    const thresh = Math.max(1, Math.round(Number(lvlThreshold) || 1))
    const target = Math.max(1, Math.round(Number(lvlExtraTarget) || 1))
    const bonusPaisa = Math.max(0, Math.round((Number(lvlBonusTaka) || 0) * 100))
    const extraPct = Math.max(0, Math.min(100, Number(lvlExtraPercent) || 0))

    setLvlSaving(true)
    try {
      const { error } = await supabaseClient.rpc('admin_upsert_referral_level', {
        p_id: editingLevel?.id || null,
        p_level_number: num,
        p_level_name: lvlName.trim() || `লেভেল ${num}`,
        p_lifetime_threshold: thresh,
        p_extra_target: target,
        p_bonus_paisa: bonusPaisa,
        p_levelup_extra_enabled: lvlExtraEnabled,
        p_levelup_extra_percent: extraPct,
        p_is_active: lvlActive,
        p_is_visible: lvlVisible,
      })
      if (error) throw error
      setShowLevelForm(false)
      setEditingLevel(null)
      onNotice(`লেভেল ${num} সফলভাবে সেভ ও প্রকাশিত হয়েছে!`)
      await loadHubDashboard()
    } catch (err: any) {
      onNotice('লেভেল সেভ ব্যর্থ: ' + (err?.message || 'SQL মাইগ্রেশন রান করুন'))
    } finally {
      setLvlSaving(false)
    }
  }

  const handleToggleLevelFlag = async (lvl: ReferralLevelConfig, field: 'is_active' | 'is_visible') => {
    if (!supabaseClient) return
    try {
      const { error } = await supabaseClient.rpc('admin_toggle_referral_level_flags', {
        p_level_id: lvl.id,
        p_is_active: field === 'is_active' ? !lvl.is_active : null,
        p_is_visible: field === 'is_visible' ? !lvl.is_visible : null,
      })
      if (error) throw error
      onNotice(`লেভেল ${lvl.level_number} আপডেট হয়েছে।`)
      await loadHubDashboard()
    } catch (err: any) {
      onNotice('আপডেট ব্যর্থ: ' + (err?.message || 'ত্রুটি'))
    }
  }

  const handleSaveLiveCampaign = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabaseClient) return
    setLcSaving(true)
    try {
      const { error } = await supabaseClient.rpc('admin_save_live_bonus_campaign', {
        p_is_enabled: lcEnabled,
        p_is_active: lcActive,
        p_show_in_user_app: lcShowInApp,
        p_title: lcTitle.trim(),
        p_subtitle: lcSubtitle.trim(),
        p_banner_url: lcBannerUrl.trim() || '/icons/referral-banner-hero.jpg',
        p_description: lcDescription.trim(),
        p_rules_text: lcRulesText.trim(),
      })
      if (error) throw error
      onNotice('লাইভ বোনাস ক্যাম্পেইন সেটিংস সফলভাবে সেভ ও ইউজার অ্যাপে সিঙ্ক হয়েছে!')
      await loadHubDashboard()
    } catch (err: any) {
      onNotice('লাইভ ক্যাম্পেইন সেভ ব্যর্থ: ' + (err?.message || 'ত্রুটি'))
    } finally {
      setLcSaving(false)
    }
  }

  const handleSyncAllUsers = async () => {
    if (!supabaseClient || syncingAll) return
    setSyncingAll(true)
    try {
      const { data, error } = await supabaseClient.rpc('admin_sync_all_referral_levels', {
        p_note: 'Admin Hub manual full level reconciliation',
      })
      if (error) throw error
      const syncedCount = Number((data as any)?.users_synced || 0)
      onNotice(`সকল ইউজারের (${syncedCount} জন) লেভেল ও টার্গেট প্রোগ্রেস সফলভাবে সিঙ্ক হয়েছে!`)
      await loadHubDashboard()
    } catch (err: any) {
      onNotice('সিঙ্ক ব্যর্থ: ' + (err?.message || 'ত্রুটি'))
    } finally {
      setSyncingAll(false)
    }
  }

  const openUserDetailInspector = async (userId: string) => {
    if (!supabaseClient || !userId) return
    setInspectLoading(true)
    try {
      const { data, error } = await supabaseClient.rpc('admin_get_user_referral_detail', {
        p_user_id: userId,
      })
      if (error) throw error
      setInspectingUser(data as AdminUserReferralDetail)
    } catch (err: any) {
      onNotice('ইউজারের বিস্তারিত লোড ব্যর্থ: ' + (err?.message || 'ত্রুটি'))
    } finally {
      setInspectLoading(false)
    }
  }

  const filteredUsers = useMemo(() => {
    const q = userSearch.trim().toLowerCase()
    return dashboardData.user_summaries.filter((u) => {
      if (userLevelFilter !== 'all' && String(u.current_level) !== userLevelFilter) return false
      if (!q) return true
      return (
        u.full_name.toLowerCase().includes(q) ||
        String(u.phone || '').toLowerCase().includes(q) ||
        String(u.referral_code || '').toLowerCase().includes(q) ||
        u.user_id.toLowerCase().includes(q)
      )
    })
  }, [dashboardData.user_summaries, userSearch, userLevelFilter])

  const maxDistCount = useMemo(
    () => Math.max(1, ...dashboardData.level_distribution.map((d) => Number(d.user_count || 0))),
    [dashboardData.level_distribution]
  )

  return (
    <div className="space-y-4">
      {/* Centralized Hub Header */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-black text-white flex items-center gap-2">
            <Trophy size={20} className="text-amber-300" />
            <span>Centralized Referral Management</span>
          </h2>
          <p className="text-[11px] text-slate-400">
            ১-লেভেল রেফারেল, স্থায়ী আইডি লেভেল (L1–L{Math.max(10, dashboardData.levels.length)}+), লাইভ বোনাস ক্যাম্পেইন, ইউজার ইনস্পেক্টর ও লিডারবোর্ড কন্ট্রোল
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void loadHubDashboard()}
            className="flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
          >
            <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
            <span>রিফ্রেশ</span>
          </button>
          <button
            type="button"
            disabled={syncingAll}
            onClick={() => void handleSyncAllUsers()}
            className="flex items-center gap-1.5 rounded-xl bg-emerald-400 px-3 py-1.5 text-xs font-black text-slate-950 hover:bg-emerald-300 transition disabled:opacity-60"
          >
            <ShieldCheck size={14} />
            <span>{syncingAll ? 'সিঙ্ক হচ্ছে…' : 'Sync All Levels'}</span>
          </button>
        </div>
      </div>

      {schemaMissingNotice && (
        <div className="rounded-2xl border border-amber-400/50 bg-amber-500/15 p-3 text-xs text-amber-200">
          Supabase ডাটাবেজে নতুন রেফারেল লেভেল ও লাইভ বোনাস ক্যাম্পেইন সক্রিয় করতে SQL Editor-এ{' '}
          <span className="font-mono font-bold text-white">supabase/migrations/20261128_referral_levels_live_campaign.sql</span> রান করুন।
        </div>
      )}

      {/* Sub-Tabs Navigation */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1">
        {(
          [
            { id: 'overview', label: 'ড্যাশবোর্ড ও রেফারেল রেট', icon: Activity },
            { id: 'levels', label: `লেভেল ম্যানেজমেন্ট (${dashboardData.levels.length})`, icon: Layers },
            { id: 'live_campaign', label: 'লাইভ বোনাস ক্যাম্পেইন', icon: Flame },
            { id: 'users', label: `ইউজার রেফারেল (${dashboardData.user_summaries.length})`, icon: Users },
            { id: 'leaderboard', label: 'লিডারবোর্ড ও ট্র্যাকিং', icon: Crown },
          ] as const
        ).map((st) => {
          const Icon = st.icon
          const active = subTab === st.id
          return (
            <button
              key={st.id}
              type="button"
              onClick={() => setSubTab(st.id)}
              className={`shrink-0 flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold border transition ${
                active
                  ? 'border-cyan-400 bg-cyan-400 text-slate-950 font-black shadow'
                  : 'border-white/10 bg-[#0d1b3e] text-slate-300 hover:text-white'
              }`}
            >
              <Icon size={14} />
              <span>{st.label}</span>
            </button>
          )
        })}
      </div>

      {/* ========================================================= */}
      {/* SUB-TAB 1: DASHBOARD METRICS & COMMISSION RATE            */}
      {/* ========================================================= */}
      {subTab === 'overview' && (
        <div className="space-y-4">
          {/* Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2.5">
            {[
              { label: 'মোট রেজিস্টার্ড ইউজার', value: dashboardData.metrics.total_registered_users, color: 'text-white', border: 'border-cyan-400/35' },
              { label: 'মোট ১-লেভেল রেফার', value: dashboardData.metrics.total_referrals, color: 'text-cyan-300', border: 'border-sky-400/35' },
              { label: 'অ্যাক্টিভ রেফারেল', value: dashboardData.metrics.total_active_referrals, color: 'text-emerald-300', border: 'border-emerald-400/40' },
              { label: 'নিষ্ক্রিয় রেফারেল', value: dashboardData.metrics.total_inactive_referrals, color: 'text-amber-300', border: 'border-amber-400/35' },
              { label: 'সাধারণ রেফার বোনাস প্রদান', value: moneyTk(dashboardData.metrics.total_referral_bonus_paid_paisa), color: 'text-emerald-300', border: 'border-emerald-400/35' },
              { label: 'এক্সট্রা ক্যাম্পেইন বোনাস প্রদান', value: moneyTk(dashboardData.metrics.total_extra_campaign_bonus_paid_paisa), color: 'text-amber-300', border: 'border-amber-400/40' },
              { label: 'মোট ক্যাম্পেইন ক্লেইম', value: dashboardData.metrics.total_campaign_claims, color: 'text-cyan-200', border: 'border-indigo-400/35' },
              { label: 'চলমান আইডি লেভেল সংখ্যা', value: dashboardData.levels.filter((l) => l.is_active).length, color: 'text-white', border: 'border-blue-400/35' },
            ].map((kpi) => (
              <div key={kpi.label} className={`rounded-2xl border ${kpi.border} bg-[#0d1b3e]/90 p-3`}>
                <p className="text-[10px] font-bold text-slate-400">{kpi.label}</p>
                <p className={`mt-1 text-xl font-black tabular-nums ${kpi.color}`}>{kpi.value}</p>
              </div>
            ))}
          </div>

          {/* Centralized Normal Direct Referral Bonus Control */}
          <div className="rounded-2xl border border-cyan-400/35 bg-[#0d1b3e]/90 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-black text-white flex items-center gap-1.5">
                <UserCheck size={16} className="text-emerald-400" />
                <span>প্রতি সফল ১-লেভেল অ্যাক্টিভ রেফারে সাধারণ বোনাস</span>
              </h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                অ্যাক্টিভেশন অনুমোদনের সাথে সাথে রেফারারের Bonus Wallet-এ স্বয়ংক্রিয়ভাবে যোগ হবে (লাইভ ক্যাম্পেইনের এক্সট্রা বোনাসের বাইরে)।
              </p>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1 rounded-xl border border-cyan-400/40 bg-[#071225] px-2.5 py-1.5">
                <span className="text-xs font-black text-amber-300">৳</span>
                <input
                  type="number"
                  min={0}
                  step="any"
                  value={referralCommission}
                  onChange={(e) => setReferralCommission(e.target.value)}
                  className="w-20 bg-transparent text-sm font-black text-white text-right focus:outline-none tabular-nums"
                />
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveDirectCommission()}
                className="flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-cyan-300 transition disabled:opacity-60"
              >
                <Save size={14} />
                <span>সেভ করুন</span>
              </button>
            </div>
          </div>

          {/* Admin-Only Referral Share Notice Control */}
          <div className="rounded-2xl border border-amber-400/35 bg-[#0d1b3e]/90 p-4 space-y-3">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-black text-white flex items-center gap-1.5">
                  <Share2 size={16} className="text-amber-300" />
                  <span>রেফার শেয়ার নোটিশ এডিটর (শুধুমাত্র অ্যাডমিন নিয়ন্ত্রিত)</span>
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5 leading-relaxed">
                  ইউজার যখনই তার রেফারেল লিংক কপি বা শেয়ার করবে, এই নোটিশের নিচে তার নিজস্ব রেফারেল লিংক স্বয়ংক্রিয়ভাবে যুক্ত হবে।
                  রেফারেল লিংকের মূল ফরম্যাট এখান থেকে পরিবর্তন করা যাবে না এবং ইউজার অ্যাপে এই নোটিশ এডিট বা আলাদা করে দেখা যাবে না।
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReferralShareNote(DEFAULT_REFERRAL_SHARE_NOTE)}
                className="shrink-0 inline-flex items-center gap-1 rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/20 transition"
              >
                <RotateCcw size={12} />
                <span>ডিফল্ট নোটিশ ফিরিয়ে আনুন</span>
              </button>
            </div>

            <textarea
              rows={9}
              value={referralShareNote}
              onChange={(e) => setReferralShareNote(e.target.value)}
              placeholder="এখানে রেফারেল শেয়ার নোটিশ লিখুন..."
              className="w-full rounded-xl border border-white/15 bg-[#071225] p-3 text-xs text-white leading-relaxed focus:border-cyan-400 focus:outline-none"
            />

            <div className="rounded-xl border border-emerald-400/25 bg-[#071225]/90 px-3 py-2 text-[11px] text-slate-300">
              <span className="font-bold text-emerald-300">শেয়ার করার সময় নিচে স্বয়ংক্রিয়ভাবে যুক্ত হবে:</span>{' '}
              <span className="font-mono text-cyan-200">https://pocket-money-pro.netlify.app/invite/USER_CODE</span>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onSaveReferralShareNote()}
                className="flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-cyan-400 px-4 py-2 text-xs font-black text-slate-950 hover:brightness-110 transition disabled:opacity-60"
              >
                <Save size={14} />
                <span>{busy ? 'সংরক্ষণ হচ্ছে…' : 'শেয়ার নোটিশ সেভ ও সিঙ্ক করুন'}</span>
              </button>
            </div>
          </div>

          {/* Level Distribution & Top Referrers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3">
              <h3 className="text-sm font-black text-white">লেভেল অনুযায়ী ইউজার সংখ্যা</h3>
              {dashboardData.level_distribution.length === 0 ? (
                <p className="text-xs text-slate-400">এখনো লেভেল ডিস্ট্রিবিউশন ডাটা নেই।</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {dashboardData.level_distribution.map((row) => {
                    const pct = Math.min(100, Math.round((Number(row.user_count || 0) / maxDistCount) * 100))
                    return (
                      <div key={row.level_number} className="space-y-1 text-xs">
                        <div className="flex justify-between font-bold">
                          <span className="text-slate-200">
                            {row.level_number === 0 ? 'লেভেল ০ (নতুন)' : `লেভেল ${row.level_number}`}
                          </span>
                          <span className="text-cyan-300 tabular-nums">{row.user_count} জন</span>
                        </div>
                        <div className="h-2 rounded-full bg-[#071225] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-emerald-400"
                            style={{ width: `${Math.max(4, pct)}%` }}
                          />
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-amber-400/30 bg-[#0d1b3e]/90 p-4 space-y-3">
              <h3 className="text-sm font-black text-amber-300">শীর্ষ রেফারার (লাইফটাইম অ্যাক্টিভ রেফার)</h3>
              {dashboardData.top_referrers.length === 0 ? (
                <p className="text-xs text-slate-400">এখনো কোনো রেফারার নেই।</p>
              ) : (
                <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                  {dashboardData.top_referrers.slice(0, 12).map((u, idx) => (
                    <button
                      key={u.user_id}
                      type="button"
                      onClick={() => void openUserDetailInspector(u.user_id)}
                      className="w-full flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#071225] px-3 py-2 text-left text-xs hover:border-cyan-400/50 transition"
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-400/20 font-black text-amber-300 text-[10px]">
                          #{idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">{u.full_name}</p>
                          <p className="text-[10px] text-cyan-300">
                            লেভেল {u.current_level} · টার্গেট {u.current_target_completed}/{u.current_target_required}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 font-black text-emerald-300 tabular-nums">
                        {u.lifetime_active_referrals} অ্যাক্টিভ
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Recent Referral Activities & Recent Claims */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="rounded-2xl border border-cyan-400/25 bg-[#0d1b3e]/90 p-4 space-y-2.5">
              <h3 className="text-sm font-black text-cyan-300">সাম্প্রতিক রেফারেল অ্যাক্টিভিটি</h3>
              {(!dashboardData.recent_activities || dashboardData.recent_activities.length === 0) ? (
                <p className="text-xs text-slate-400">এখনো কোনো রেফারেল অ্যাক্টিভিটি রেকর্ড হয়নি।</p>
              ) : (
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {dashboardData.recent_activities.slice(0, 15).map((act) => (
                    <div
                      key={act.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#071225] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">
                          {act.actor_name} → {act.target_name}
                        </p>
                        <p className="text-[10px] text-slate-400">
                          {act.activity_type === 'level_bonus_claimed'
                            ? `লেভেল ${act.level_number || ''} বোনাস ক্লেইম`
                            : act.activity_type === 'referral_activated'
                              ? 'অ্যাক্টিভ রেফারেল সম্পন্ন'
                              : 'নতুন রেজিস্ট্রেশন'}
                          {' · '}
                          {new Date(act.created_at).toLocaleDateString('bn-BD')}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 font-black tabular-nums ${
                          act.amount_paisa > 0 ? 'text-emerald-300' : 'text-amber-300'
                        }`}
                      >
                        {act.amount_paisa > 0 ? `+${moneyTk(act.amount_paisa)}` : 'অপেক্ষমাণ'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="rounded-2xl border border-emerald-400/25 bg-[#0d1b3e]/90 p-4 space-y-2.5">
              <h3 className="text-sm font-black text-emerald-300">সাম্প্রতিক এক্সট্রা বোনাস ক্লেইম</h3>
              {dashboardData.recent_claims.length === 0 ? (
                <p className="text-xs text-slate-400">এখনো কেউ লেভেল বোনাস ক্লেইম করেননি।</p>
              ) : (
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {dashboardData.recent_claims.slice(0, 15).map((cl) => (
                    <div
                      key={cl.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/20 bg-[#071225] px-3 py-2 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{cl.full_name}</p>
                        <p className="text-[10px] text-slate-400">
                          লেভেল {cl.level_number} ({cl.completed_referrals}/{cl.target_required}) ·{' '}
                          {new Date(cl.claimed_at).toLocaleDateString('bn-BD')}
                        </p>
                      </div>
                      <span className="shrink-0 font-black text-emerald-300 tabular-nums">
                        {moneyTk(cl.amount_paisa)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 2: UNLIMITED DYNAMIC LEVEL MANAGEMENT             */}
      {/* ========================================================= */}
      {subTab === 'levels' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-cyan-400/30 bg-[#0d1b3e]/90 p-4">
            <div>
              <h3 className="text-sm font-black text-white">ডায়নামিক পার্মানেন্ট আইডি লেভেল কনফিগারেশন (সীমাহীন L11+)</h3>
              <p className="text-[11px] text-slate-400 mt-0.5">
                যেকোনো লেভেলের থ্রেশহোল্ড, এক্সট্রা টার্গেট, বোনাস ও ২০% লেভেল-আপ নিয়ম এডিট করুন এবং নতুন লেভেল (L11+) যোগ করুন। ইউজারদের পুরোনো আনলকড লেভেল ও ক্লেইমড বোনাস সুরক্ষিত থাকে।
              </p>
            </div>
            <button
              type="button"
              onClick={openAddLevelModal}
              className="flex items-center gap-1.5 rounded-xl bg-cyan-400 px-3.5 py-2 text-xs font-black text-slate-950 hover:bg-cyan-300 transition shadow"
            >
              <Plus size={15} />
              <span>নতুন লেভেল যোগ করুন</span>
            </button>
          </div>

          <div className="space-y-2.5">
            {[...dashboardData.levels]
              .sort((a, b) => a.level_number - b.level_number)
              .map((lvl) => {
                const quota = lvl.levelup_extra_enabled
                  ? Math.ceil((lvl.extra_target * Number(lvl.levelup_extra_percent || 20)) / 100)
                  : 0
                return (
                  <div
                    key={lvl.id}
                    className={`rounded-2xl border p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                      lvl.is_active
                        ? 'border-blue-500/35 bg-[#0d1b3e]/90'
                        : 'border-slate-600/40 bg-slate-900/60 opacity-75'
                    }`}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="rounded-lg bg-amber-400/20 border border-amber-400/40 px-2 py-0.5 text-[10px] font-black text-amber-300">
                          L{lvl.level_number}
                        </span>
                        <h4 className="text-sm font-black text-white truncate">{lvl.level_name}</h4>
                        {!lvl.is_active && (
                          <span className="rounded-md bg-rose-500/20 px-2 py-0.5 text-[9.5px] font-bold text-rose-300">
                            নিষ্ক্রিয়
                          </span>
                        )}
                        {!lvl.is_visible && (
                          <span className="rounded-md bg-slate-700 px-2 py-0.5 text-[9.5px] font-bold text-slate-300">
                            লুকানো
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-300 tabular-nums">
                        <span>লাইফটাইম থ্রেশহোল্ড: <strong className="text-white">{lvl.lifetime_threshold}</strong></span>
                        <span>এক্সট্রা টার্গেট: <strong className="text-cyan-300">{lvl.extra_target} জন</strong></span>
                        <span>বোনাস: <strong className="text-emerald-300">{moneyTk(lvl.bonus_paisa)}</strong></span>
                        <span>
                          লেভেল-আপ কোটা:{' '}
                          <strong className="text-amber-300">
                            {lvl.levelup_extra_enabled ? `${lvl.levelup_extra_percent}% (+${quota} জন)` : 'বন্ধ'}
                          </strong>
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleToggleLevelFlag(lvl, 'is_visible')}
                        className="rounded-xl border border-white/15 bg-[#071225] p-2 text-slate-200 hover:border-cyan-400/50"
                        title={lvl.is_visible ? 'ইউজার অ্যাপ থেকে লুকান' : 'ইউজার অ্যাপে দেখান'}
                      >
                        {lvl.is_visible ? <Eye size={14} className="text-cyan-300" /> : <EyeOff size={14} className="text-slate-400" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleToggleLevelFlag(lvl, 'is_active')}
                        className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
                          lvl.is_active
                            ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                            : 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                        }`}
                      >
                        {lvl.is_active ? 'Active' : 'Inactive'}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditLevelModal(lvl)}
                        className="flex items-center gap-1 rounded-xl border border-blue-400/40 bg-blue-500/20 px-3 py-1.5 text-[11px] font-bold text-cyan-200 hover:bg-blue-500/30"
                      >
                        <Edit size={13} />
                        <span>Edit</span>
                      </button>
                    </div>
                  </div>
                )
              })}
          </div>

          {/* Config Audit History */}
          {dashboardData.audit_logs.length > 0 && (
            <div className="rounded-2xl border border-white/10 bg-[#0d1b3e]/80 p-4 space-y-2.5">
              <h4 className="text-xs font-black text-cyan-300 flex items-center gap-1.5">
                <History size={14} />
                <span>কনফিগারেশন অডিট লগ</span>
              </h4>
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
                {dashboardData.audit_logs.map((log) => (
                  <div key={log.id} className="flex items-center justify-between gap-2 rounded-xl bg-[#071225] px-3 py-2 text-[11px]">
                    <span className="text-slate-200 truncate">{log.note || log.action}</span>
                    <span className="shrink-0 text-[10px] text-slate-400">
                      {new Date(log.created_at).toLocaleString('bn-BD')}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 3: LIVE BONUS CAMPAIGN CONTROL                    */}
      {/* ========================================================= */}
      {subTab === 'live_campaign' && (
        <form onSubmit={handleSaveLiveCampaign} className="rounded-2xl border border-amber-400/35 bg-[#0d1b3e]/90 p-4 space-y-4">
          <div>
            <h3 className="text-sm font-black text-white">লাইভ বোনাস ক্যাম্পেইন সেটিংস ও ইউজার অ্যাপ কন্ট্রোল</h3>
            <p className="text-[11px] text-slate-400 mt-0.5">
              এই সেটিংস সরাসরি ইউজার অ্যাপের Referral সেকশনের লাইভ বোনাস ক্যাম্পেইন কার্ড ও ডিটেইলস স্ক্রিনে রিয়েলটাইম সিঙ্ক হয়।
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            {[
              { label: 'ক্যাম্পেইন সিস্টেম চালু (Enabled)', value: lcEnabled, toggle: () => setLcEnabled(!lcEnabled) },
              { label: 'ক্যাম্পেইন সক্রিয় (Active)', value: lcActive, toggle: () => setLcActive(!lcActive) },
              { label: 'ইউজার অ্যাপে দেখান (Visible)', value: lcShowInApp, toggle: () => setLcShowInApp(!lcShowInApp) },
            ].map((item) => (
              <div key={item.label} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#071225] px-3 py-2.5">
                <span className="text-xs font-bold text-slate-200">{item.label}</span>
                <button
                  type="button"
                  onClick={item.toggle}
                  className={`w-11 h-6 flex items-center rounded-full p-1 transition ${
                    item.value ? 'bg-emerald-400 justify-end' : 'bg-slate-700 justify-start'
                  }`}
                >
                  <span className="h-4 w-4 rounded-full bg-white shadow" />
                </button>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-200 mb-1">ক্যাম্পেইন শিরোনাম (Title)</label>
              <input
                type="text"
                value={lcTitle}
                onChange={(e) => setLcTitle(e.target.value)}
                required
                className="w-full rounded-xl border border-white/15 bg-[#071225] px-3 py-2 text-white"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-200 mb-1">সাব-টাইটেল (Subtitle)</label>
              <input
                type="text"
                value={lcSubtitle}
                onChange={(e) => setLcSubtitle(e.target.value)}
                className="w-full rounded-xl border border-white/15 bg-[#071225] px-3 py-2 text-white"
              />
            </div>
          </div>

          {/* Banner Upload & Preview */}
          <div className="space-y-2 text-xs">
            <label className="block font-bold text-slate-200">ব্যানার ছবি (Banner Image Upload / URL)</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={lcBannerUrl}
                onChange={(e) => setLcBannerUrl(e.target.value)}
                className="flex-1 min-w-[200px] rounded-xl border border-white/15 bg-[#071225] px-3 py-2 text-white font-mono text-[11px]"
              />
              <label className="cursor-pointer inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/45 bg-cyan-500/20 px-3 py-2 font-bold text-cyan-200 hover:bg-cyan-500/30">
                <Upload size={14} />
                <span>{lcBannerUploading ? 'আপলোড হচ্ছে…' : 'ছবি আপলোড'}</span>
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0]
                    if (!file) return
                    setLcBannerUploading(true)
                    try {
                      const res = await processAndUploadImage(file, 'live-campaign', 1280)
                      if (res.url) setLcBannerUrl(res.url)
                    } finally {
                      setLcBannerUploading(false)
                    }
                  }}
                />
              </label>
            </div>
            {lcBannerUrl && (
              <div className="h-28 w-full max-w-md overflow-hidden rounded-xl border border-white/15 bg-[#071225]">
                <img src={lcBannerUrl} alt="Live Campaign Banner Preview" className="h-full w-full object-cover" />
              </div>
            )}
          </div>

          <div className="text-xs">
            <label className="block font-bold text-slate-200 mb-1">বিস্তারিত বিবরণ (Description)</label>
            <textarea
              rows={3}
              value={lcDescription}
              onChange={(e) => setLcDescription(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-[#071225] px-3 py-2 text-white"
            />
          </div>

          <div className="text-xs">
            <label className="block font-bold text-slate-200 mb-1">ক্যাম্পেইন নিয়মাবলি (Campaign Rules)</label>
            <textarea
              rows={5}
              value={lcRulesText}
              onChange={(e) => setLcRulesText(e.target.value)}
              className="w-full rounded-xl border border-white/15 bg-[#071225] px-3 py-2 text-white"
            />
          </div>

          <button
            type="submit"
            disabled={lcSaving}
            className="w-full sm:w-auto flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-cyan-400 px-6 py-2.5 text-xs font-black text-slate-950 hover:brightness-110 transition disabled:opacity-60"
          >
            <Save size={15} />
            <span>{lcSaving ? 'সংরক্ষণ হচ্ছে…' : 'লাইভ ক্যাম্পেইন সেটিংস সেভ করুন'}</span>
          </button>
        </form>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 4: USER-LEVEL MANAGEMENT & INSPECTOR              */}
      {/* ========================================================= */}
      {subTab === 'users' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={userSearch}
                onChange={(e) => setUserSearch(e.target.value)}
                placeholder="নাম, মোবাইল নম্বর বা রেফারেল কোড দিয়ে খুঁজুন..."
                className="w-full rounded-xl border border-white/15 bg-[#0d1b3e] pl-8 pr-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
              />
            </div>
            <select
              value={userLevelFilter}
              onChange={(e) => setUserLevelFilter(e.target.value)}
              className="rounded-xl border border-white/15 bg-[#0d1b3e] px-3 py-2 text-xs font-bold text-white"
            >
              <option value="all">সকল লেভেল</option>
              <option value="0">লেভেল ০</option>
              {dashboardData.levels.map((l) => (
                <option key={l.level_number} value={String(l.level_number)}>
                  লেভেল {l.level_number}
                </option>
              ))}
            </select>
          </div>

          {filteredUsers.length === 0 ? (
            <div className="rounded-2xl border border-white/10 bg-[#0d1b3e]/70 p-6 text-center text-xs text-slate-400">
              এই সার্চ বা ফিল্টারে কোনো ইউজার পাওয়া যায়নি।
            </div>
          ) : (
            <div className="space-y-2">
              {filteredUsers.map((u) => (
                <div
                  key={u.user_id}
                  className="rounded-2xl border border-blue-500/25 bg-[#0d1b3e]/90 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-white truncate">{u.full_name}</span>
                      <span className="rounded-md bg-cyan-500/20 border border-cyan-400/40 px-2 py-0.5 text-[10px] font-black text-cyan-200">
                        লেভেল {u.current_level}
                      </span>
                      {u.phone && (
                        <span className="font-mono text-[10.5px] font-bold text-amber-300">{u.phone}</span>
                      )}
                      {u.referral_code && (
                        <span className="font-mono text-[10px] text-slate-400">কোড: {u.referral_code}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-300 tabular-nums">
                      <span>মোট রেফার: <strong className="text-white">{u.total_referrals ?? u.lifetime_active_referrals}</strong></span>
                      <span>অ্যাক্টিভ: <strong className="text-emerald-300">{u.active_referrals ?? u.lifetime_active_referrals}</strong></span>
                      <span>লাইফটাইম: <strong className="text-cyan-300">{u.lifetime_active_referrals}</strong></span>
                      <span>টার্গেট: <strong className="text-white">{u.current_target_completed}/{u.current_target_required}</strong> ({u.current_target_status})</span>
                      <span>ক্লেইমড: <strong className="text-emerald-300">{moneyTk(u.claimed_bonus_paisa)}</strong></span>
                      {u.pending_bonus_paisa > 0 && (
                        <span>পেন্ডিং ক্লেইম: <strong className="text-amber-300">{moneyTk(u.pending_bonus_paisa)}</strong></span>
                      )}
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={inspectLoading}
                    onClick={() => void openUserDetailInspector(u.user_id)}
                    className="shrink-0 rounded-xl border border-cyan-400/50 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    বিস্তারিত দেখুন
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ========================================================= */}
      {/* SUB-TAB 5: LIFETIME LEADERBOARD & ATTRIBUTION ANALYTICS   */}
      {/* ========================================================= */}
      {subTab === 'leaderboard' && <div className="space-y-4">{leaderboardChildren}</div>}

      {/* ========================================================= */}
      {/* MODAL: ADD / EDIT UNLIMITED LEVEL CONFIG                  */}
      {/* ========================================================= */}
      {showLevelForm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md">
          <form
            onSubmit={handleSaveLevel}
            className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border-2 border-cyan-400/60 bg-[#071225] p-4 space-y-3 text-xs shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <h3 className="text-sm font-black text-white">
                {editingLevel ? `লেভেল ${editingLevel.level_number} এডিট করুন` : 'নতুন আইডি লেভেল তৈরি করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setShowLevelForm(false)}
                className="h-8 w-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center"
              >
                <X size={15} />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-200 mb-1">লেভেল নম্বর *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={lvlNumber}
                  onChange={(e) => setLvlNumber(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#040b18] px-3 py-2 text-white font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-200 mb-1">লাইফটাইম থ্রেশহোল্ড *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={lvlThreshold}
                  onChange={(e) => setLvlThreshold(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#040b18] px-3 py-2 text-white font-bold"
                />
              </div>
            </div>

            <div>
              <label className="block font-bold text-slate-200 mb-1">লেভেলের নাম *</label>
              <input
                type="text"
                required
                value={lvlName}
                onChange={(e) => setLvlName(e.target.value)}
                placeholder="যেমন: লেভেল ১১ — ডায়মন্ড"
                className="w-full rounded-xl border border-white/15 bg-[#040b18] px-3 py-2 text-white font-bold"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block font-bold text-slate-200 mb-1">এক্সট্রা টার্গেট (জন) *</label>
                <input
                  type="number"
                  min={1}
                  required
                  value={lvlExtraTarget}
                  onChange={(e) => setLvlExtraTarget(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#040b18] px-3 py-2 text-white font-bold"
                />
              </div>
              <div>
                <label className="block font-bold text-slate-200 mb-1">বোনাস রিওয়ার্ড (৳) *</label>
                <input
                  type="number"
                  min={0}
                  required
                  value={lvlBonusTaka}
                  onChange={(e) => setLvlBonusTaka(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#040b18] px-3 py-2 text-white font-bold"
                />
              </div>
            </div>

            <div className="rounded-xl border border-amber-400/25 bg-amber-500/10 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-200">২০% লেভেল-আপ নিয়ম চালু রাখুন</span>
                <button
                  type="button"
                  onClick={() => setLvlExtraEnabled(!lvlExtraEnabled)}
                  className={`w-10 h-5 flex items-center rounded-full p-0.5 transition ${
                    lvlExtraEnabled ? 'bg-emerald-400 justify-end' : 'bg-slate-700 justify-start'
                  }`}
                >
                  <span className="h-4 w-4 rounded-full bg-white" />
                </button>
              </div>
              {lvlExtraEnabled && (
                <div>
                  <label className="block text-[10.5px] text-slate-300 mb-1">শতকরা হার (%)</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    step="1"
                    value={lvlExtraPercent}
                    onChange={(e) => setLvlExtraPercent(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-[#040b18] px-3 py-1.5 text-white font-bold"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#040b18] p-2.5 cursor-pointer">
                <input type="checkbox" checked={lvlActive} onChange={(e) => setLvlActive(e.target.checked)} />
                <span className="font-bold text-white">Active</span>
              </label>
              <label className="flex items-center gap-2 rounded-xl border border-white/10 bg-[#040b18] p-2.5 cursor-pointer">
                <input type="checkbox" checked={lvlVisible} onChange={(e) => setLvlVisible(e.target.checked)} />
                <span className="font-bold text-white">User App-এ Visible</span>
              </label>
            </div>

            <button
              type="submit"
              disabled={lvlSaving}
              className="w-full rounded-xl bg-cyan-400 py-2.5 text-xs font-black text-slate-950 hover:bg-cyan-300 transition disabled:opacity-60"
            >
              {lvlSaving ? 'সেভ হচ্ছে…' : 'লেভেল কনফিগ সেভ করুন'}
            </button>
          </form>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: USER REFERRAL DETAIL INSPECTOR                     */}
      {/* ========================================================= */}
      {inspectingUser && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-3 backdrop-blur-md">
          <div className="w-full max-w-xl max-h-[88vh] flex flex-col rounded-3xl border-2 border-cyan-400/60 bg-[#071225] shadow-2xl overflow-hidden">
            <div className="flex items-center justify-between border-b border-white/10 px-4 py-3 bg-[#0a1a36]">
              <div>
                <h3 className="text-sm font-black text-white">
                  {inspectingUser.user.full_name}{' '}
                  {inspectingUser.user.phone && (
                    <span className="font-mono text-xs text-amber-300">({inspectingUser.user.phone})</span>
                  )}
                </h3>
                <p className="text-[11px] text-cyan-300 tabular-nums">
                  পার্মানেন্ট লেভেল {inspectingUser.current_level} · মোট রেফার: {inspectingUser.total_referrals ?? 0} · অ্যাক্টিভ: {inspectingUser.active_referrals ?? inspectingUser.lifetime_active_referrals} · লাইফটাইম: {inspectingUser.lifetime_active_referrals}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectingUser(null)}
                className="h-8 w-8 rounded-full bg-slate-800 text-slate-300 flex items-center justify-center"
              >
                <X size={16} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-xl border border-cyan-400/30 bg-[#040c1c] p-2.5">
                  <p className="text-[10px] text-slate-400">বর্তমান টার্গেট</p>
                  <p className="text-sm font-black text-white tabular-nums">
                    {inspectingUser.current_target
                      ? `${inspectingUser.current_target.completed_referrals}/${inspectingUser.current_target.target_required}`
                      : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-400/30 bg-[#040c1c] p-2.5">
                  <p className="text-[10px] text-slate-400">ক্লেইমড বোনাস</p>
                  <p className="text-sm font-black text-emerald-300 tabular-nums">
                    {moneyTk(inspectingUser.claimed_bonus_paisa)}
                  </p>
                </div>
                <div className="rounded-xl border border-amber-400/30 bg-[#040c1c] p-2.5">
                  <p className="text-[10px] text-slate-400">পেন্ডিং ক্লেইম</p>
                  <p className="text-sm font-black text-amber-300 tabular-nums">
                    {moneyTk(inspectingUser.pending_bonus_paisa)}
                  </p>
                </div>
              </div>

              {/* Targets History */}
              <div className="space-y-1.5">
                <h4 className="font-black text-amber-300 flex items-center gap-1.5">
                  <Target size={14} /> লেভেল ক্যাম্পেইন ইতিহাস ({inspectingUser.targets.length})
                </h4>
                {inspectingUser.targets.length === 0 ? (
                  <p className="text-[11px] text-slate-400">এখনো কোনো লেভেল টার্গেট শুরু হয়নি।</p>
                ) : (
                  inspectingUser.targets.map((t) => (
                    <div key={t.id} className="flex items-center justify-between rounded-xl border border-white/10 bg-[#040c1c] px-3 py-2">
                      <div>
                        <p className="font-bold text-white">{t.level_name || `লেভেল ${t.level_number}`}</p>
                        <p className="text-[10px] text-slate-400 tabular-nums">
                          {t.completed_referrals}/{t.target_required} · বোনাস {moneyTk(t.bonus_paisa)}
                        </p>
                      </div>
                      <span className="rounded-md border border-white/15 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
                        {t.status}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {/* Referral Bonus Payment History */}
              <div className="space-y-1.5">
                <h4 className="font-black text-emerald-300 flex items-center gap-1.5">
                  <History size={14} /> বোনাস পেমেন্ট হিস্ট্রি ({inspectingUser.bonus_payment_history?.length ?? 0})
                </h4>
                {!inspectingUser.bonus_payment_history || inspectingUser.bonus_payment_history.length === 0 ? (
                  <p className="text-[11px] text-slate-400">এখনো কোনো বোনাস পেমেন্ট যুক্ত হয়নি।</p>
                ) : (
                  inspectingUser.bonus_payment_history.map((pay) => (
                    <div key={pay.id} className="flex items-center justify-between gap-2 rounded-xl border border-emerald-400/20 bg-[#040c1c] px-3 py-2">
                      <div className="min-w-0">
                        <p className="font-bold text-white truncate">{pay.title}</p>
                        <p className="text-[10px] text-slate-400">
                          {new Date(pay.created_at).toLocaleString('bn-BD')}
                        </p>
                      </div>
                      <span className="shrink-0 font-black text-emerald-300 tabular-nums">
                        +{moneyTk(pay.amount_paisa)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {/* Direct 1-Level Referral Allocation History */}
              <div className="space-y-1.5">
                <h4 className="font-black text-cyan-300 flex items-center gap-1.5">
                  <Award size={14} /> ১-লেভেল রেফারেল ইতিহাস ({inspectingUser.referral_history.length})
                </h4>
                {inspectingUser.referral_history.length === 0 ? (
                  <p className="text-[11px] text-slate-400">কোনো রেফারেল পাওয়া যায়নি।</p>
                ) : (
                  inspectingUser.referral_history.map((rh) => {
                    const badge = allocationLabel(rh.allocation_type)
                    return (
                      <div key={rh.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#040c1c] px-3 py-2">
                        <div className="min-w-0">
                          <p className="font-bold text-white truncate">{rh.referred_name}</p>
                          <p className="text-[10px] text-slate-400">
                            {rh.is_activated ? `অ্যাক্টিভ (${moneyTk(rh.normal_bonus_paisa)})` : 'রেজিস্ট্রেশন বাকি'}
                            {rh.allocation_level ? ` · L${rh.allocation_level}` : ''}
                          </p>
                        </div>
                        <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[9.5px] font-bold ${badge.cls}`}>
                          {badge.label}
                        </span>
                      </div>
                    )
                  })
                )}
              </div>
            </div>

            <div className="border-t border-white/10 p-3 bg-[#0a1a36]">
              <button
                type="button"
                onClick={() => setInspectingUser(null)}
                className="w-full rounded-xl bg-cyan-400 py-2 text-xs font-black text-slate-950"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
