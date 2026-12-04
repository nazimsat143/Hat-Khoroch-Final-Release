import { supabase } from './supabase'
import type {
  ReferralLeaderboardItem,
  ReferralLevelCampaignState,
  ReferralLevelConfig,
  ReferralLevelRoadmapNode,
  ReferralLevelTargetProgress,
  ReferralLiveCampaignConfig,
} from '../types'

export interface ReferralMemberItem {
  id: string
  referred_id: string
  full_name: string
  created_at: string
  activated_at?: string | null
  bonus_paisa?: number
  status: string
}

export interface ReferralDashboardSummary {
  registeredCount: number
  activeCount: number
  totalCount: number
  ranking: number
  bonusPaisa: number
  totalEarnedPaisa: number
  registeredUsers: ReferralMemberItem[]
  activeUsers: ReferralMemberItem[]
}

const ACTIVE_REF_STATUSES = new Set(['qualified', 'rewarded'])
const CREDITED_COMM_STATUSES = new Set(['credited', 'paid', 'approved', 'completed'])

export const DEFAULT_REFERRAL_LEVELS: ReferralLevelConfig[] = [
  { id: 'def-1', level_number: 1, level_name: 'লেভেল ১ — স্টার্টার', lifetime_threshold: 5, extra_target: 5, bonus_paisa: 2500, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-2', level_number: 2, level_name: 'লেভেল ২ — রাইজিং', lifetime_threshold: 15, extra_target: 10, bonus_paisa: 5000, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-3', level_number: 3, level_name: 'লেভেল ৩ — বিল্ডার', lifetime_threshold: 35, extra_target: 15, bonus_paisa: 7500, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-4', level_number: 4, level_name: 'লেভেল ৪ — কানেক্টর', lifetime_threshold: 65, extra_target: 20, bonus_paisa: 10000, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-5', level_number: 5, level_name: 'লেভেল ৫ — লিডার', lifetime_threshold: 110, extra_target: 25, bonus_paisa: 12500, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-6', level_number: 6, level_name: 'লেভেল ৬ — অ্যাচিভার', lifetime_threshold: 170, extra_target: 30, bonus_paisa: 15000, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-7', level_number: 7, level_name: 'লেভেল ৭ — চ্যাম্পিয়ন', lifetime_threshold: 250, extra_target: 35, bonus_paisa: 17500, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-8', level_number: 8, level_name: 'লেভেল ৮ — মাস্টার', lifetime_threshold: 340, extra_target: 45, bonus_paisa: 22500, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-9', level_number: 9, level_name: 'লেভেল ৯ — লিজেন্ড', lifetime_threshold: 425, extra_target: 50, bonus_paisa: 25000, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
  { id: 'def-10', level_number: 10, level_name: 'লেভেল ১০ — ক্রাউন', lifetime_threshold: 500, extra_target: 65, bonus_paisa: 32500, levelup_extra_enabled: true, levelup_extra_percent: 20, is_active: true, is_visible: true },
]

export const DEFAULT_LIVE_BONUS_CAMPAIGN: ReferralLiveCampaignConfig = {
  id: 'primary',
  is_enabled: true,
  is_active: true,
  show_in_user_app: true,
  is_live: true,
  title: 'লাইভ বোনাস ক্যাম্পেইন',
  subtitle: 'প্রতিটি পার্মানেন্ট আইডি লেভেলের এক্সট্রা টার্গেট পূরণ করে নগদ বোনাস নিন!',
  banner_url: '/icons/referral-banner-hero.jpg',
  description:
    'আপনার বর্তমান পার্মানেন্ট আইডি লেভেলের নির্ধারিত ডাইরেক্ট অ্যাক্টিভ রেফারেল টার্গেট পূরণ করলেই Claim Reward বাটনের মাধ্যমে সরাসরি Bonus Wallet-এ নগদ রিওয়ার্ড যুক্ত হবে। নতুন লেভেলে প্রবেশ করলে পরবর্তী লেভেলের টার্গেট ০ থেকে শুরু হবে।',
  rules_text:
    '১. শুধুমাত্র ১-লেভেল ডাইরেক্ট অ্যাক্টিভ রেফারেল (সাইন-আপ + অ্যাকাউন্ট অ্যাক্টিভেশন সম্পন্ন) গণনা হবে।\n' +
    '২. প্রতিটি অ্যাক্টিভ রেফারেল সর্বোচ্চ একটি লেভেলের এক্সট্রা টার্গেটেই গণনা হবে।\n' +
    '৩. এক্সট্রা টার্গেট পূরণের পর অতিরিক্ত ২০% রেফারেল কেবল লেভেল-আপ থ্রেশহোল্ডের জন্য গণনা হবে (স্বাভাবিক রেফার বোনাস নিয়মিত যোগ হবে)।\n' +
    '৪. টার্গেট পূরণের আগেই লাইফটাইম থ্রেশহোল্ড পূর্ণ হয়ে নতুন লেভেলে উঠলে পুরোনো অসম্পূর্ণ টার্গেট বাতিল হবে ও নতুন লেভেল ০ থেকে শুরু হবে।\n' +
    '৫. বোনাস ক্লেইম করলে আপনার লাইফটাইম অ্যাক্টিভ রেফারেল বা পার্মানেন্ট আইডি লেভেল কখনো কমবে না।',
}

function sanitizeDisplayName(raw: unknown, fallback: string): string {
  const clean = typeof raw === 'string' ? raw.trim() : ''
  if (!clean) return fallback
  // Never leak a phone number as a display name
  if (/^(\+?88)?01[3-9]\d{8}$/.test(clean.replace(/\s+/g, ''))) {
    return fallback
  }
  return clean
}

export async function fetchReferralDashboardSummary(
  userId: string,
  fallbackBonusPaisa: number
): Promise<ReferralDashboardSummary> {
  const safeBonusPaisa = Math.max(0, Math.round(Number(fallbackBonusPaisa) || 7500))

  if (!supabase || !userId) {
    return {
      registeredCount: 0,
      activeCount: 0,
      totalCount: 0,
      ranking: 0,
      bonusPaisa: safeBonusPaisa,
      totalEarnedPaisa: 0,
      registeredUsers: [],
      activeUsers: [],
    }
  }

  // Primary: Server-side SECURITY DEFINER RPC (strictly returns full_name only, zero phone fields)
  try {
    const { data, error } = await supabase.rpc('get_my_referral_dashboard')
    if (!error && data && typeof data === 'object') {
      const payload = data as Record<string, any>
      const bonusPaisa = Math.max(0, Math.round(Number(payload.bonus_paisa ?? safeBonusPaisa)))
      const registeredUsers: ReferralMemberItem[] = Array.isArray(payload.registered_users)
        ? payload.registered_users.map((row: any, idx: number) => ({
            id: String(row.id || `reg-${idx}`),
            referred_id: String(row.referred_id || ''),
            full_name: sanitizeDisplayName(row.full_name, `নতুন সদস্য #${idx + 1}`),
            created_at: String(row.created_at || ''),
            status: String(row.status || 'registered'),
          }))
        : []
      const activeUsers: ReferralMemberItem[] = Array.isArray(payload.active_users)
        ? payload.active_users.map((row: any, idx: number) => ({
            id: String(row.id || `act-${idx}`),
            referred_id: String(row.referred_id || ''),
            full_name: sanitizeDisplayName(row.full_name, `সক্রিয় সদস্য #${idx + 1}`),
            created_at: String(row.created_at || ''),
            activated_at: row.activated_at ? String(row.activated_at) : null,
            bonus_paisa: Math.max(0, Math.round(Number(row.bonus_paisa ?? bonusPaisa))),
            status: String(row.status || 'qualified'),
          }))
        : []

      const registeredCount = Number(payload.registered_count ?? registeredUsers.length) || 0
      const activeCount = Number(payload.active_count ?? activeUsers.length) || 0
      const totalCount = Number(payload.total_count ?? registeredCount + activeCount) || 0

      return {
        registeredCount,
        activeCount,
        totalCount,
        ranking: Math.max(0, Math.round(Number(payload.ranking || 0))),
        bonusPaisa,
        totalEarnedPaisa: Math.max(0, Math.round(Number(payload.total_earned_paisa || 0))),
        registeredUsers,
        activeUsers,
      }
    }
  } catch {
    // Fall through cleanly to direct RLS query fallback
  }

  // Fallback if get_my_referral_dashboard RPC hasn't been applied in Supabase yet
  const [relRes, commRes, lbRes] = await Promise.all([
    supabase
      .from('referral_relationships')
      .select('id, referrer_id, referred_id, status, created_at')
      .eq('referrer_id', userId)
      .order('created_at', { ascending: false }),
    supabase
      .from('referral_commissions')
      .select('referral_relationship_id, referred_id, amount, status, credited_at')
      .eq('referrer_id', userId),
    supabase.rpc('get_referral_leaderboard', { p_limit: 200 }),
  ])

  const relRows = Array.isArray(relRes.data) ? (relRes.data as any[]) : []
  const commRows = Array.isArray(commRes.data) ? (commRes.data as any[]) : []

  const referredIds = Array.from(new Set(relRows.map((r) => r.referred_id).filter(Boolean)))
  const profileMap = new Map<string, { full_name: string | null; is_activated: boolean; updated_at?: string | null }>()

  if (referredIds.length > 0) {
    // Strictly select full_name & activation status ONLY (never phone)
    const { data: profData } = await supabase
      .from('profiles')
      .select('id, full_name, is_activated, updated_at')
      .in('id', referredIds)

    if (Array.isArray(profData)) {
      for (const p of profData as any[]) {
        profileMap.set(p.id, {
          full_name: p.full_name || null,
          is_activated: Boolean(p.is_activated),
          updated_at: p.updated_at || null,
        })
      }
    }
  }

  const commByRelId = new Map<string, any>()
  const commByRefId = new Map<string, any>()
  for (const c of commRows) {
    if (!CREDITED_COMM_STATUSES.has(String(c.status || '').toLowerCase())) continue
    if (c.referral_relationship_id) commByRelId.set(c.referral_relationship_id, c)
    if (c.referred_id) commByRefId.set(c.referred_id, c)
  }

  const registeredUsers: ReferralMemberItem[] = []
  const activeUsers: ReferralMemberItem[] = []
  let totalEarnedPaisa = 0

  for (const r of relRows) {
    const st = String(r.status || 'registered').toLowerCase()
    if (st === 'rejected') continue
    const prof = profileMap.get(r.referred_id)
    const comm = commByRelId.get(r.id) || commByRefId.get(r.referred_id)
    const isActive = ACTIVE_REF_STATUSES.has(st) || Boolean(prof?.is_activated) || Boolean(comm)

    if (isActive) {
      const bonus = Math.max(0, Math.round(Number(comm?.amount ?? safeBonusPaisa)))
      totalEarnedPaisa += bonus
      activeUsers.push({
        id: r.id,
        referred_id: r.referred_id,
        full_name: sanitizeDisplayName(prof?.full_name, `সক্রিয় সদস্য #${activeUsers.length + 1}`),
        created_at: r.created_at,
        activated_at: comm?.credited_at || prof?.updated_at || r.created_at,
        bonus_paisa: bonus,
        status: ACTIVE_REF_STATUSES.has(st) ? st : 'qualified',
      })
    } else {
      registeredUsers.push({
        id: r.id,
        referred_id: r.referred_id,
        full_name: sanitizeDisplayName(prof?.full_name, `নতুন সদস্য #${registeredUsers.length + 1}`),
        created_at: r.created_at,
        status: st,
      })
    }
  }

  let ranking = 0
  if (Array.isArray(lbRes.data)) {
    const me = (lbRes.data as ReferralLeaderboardItem[]).find((item) => item.is_current_user)
    if (me?.rank) ranking = Number(me.rank) || 0
  }

  return {
    registeredCount: registeredUsers.length,
    activeCount: activeUsers.length,
    totalCount: registeredUsers.length + activeUsers.length,
    ranking,
    bonusPaisa: safeBonusPaisa,
    totalEarnedPaisa,
    registeredUsers,
    activeUsers,
  }
}

export function buildFallbackLevelCampaignState(
  summary: ReferralDashboardSummary,
  levelsInput?: ReferralLevelConfig[],
  liveCfgInput?: ReferralLiveCampaignConfig | null
): ReferralLevelCampaignState {
  const levels = (levelsInput && levelsInput.length > 0 ? levelsInput : DEFAULT_REFERRAL_LEVELS)
    .filter((l) => l.is_active && l.is_visible)
    .sort((a, b) => a.level_number - b.level_number)

  const liveCfg: ReferralLiveCampaignConfig & { is_live: boolean } = {
    ...DEFAULT_LIVE_BONUS_CAMPAIGN,
    ...(liveCfgInput || {}),
    is_live: Boolean((liveCfgInput?.is_enabled ?? true) && (liveCfgInput?.is_active ?? true)),
  }

  const activeSorted = [...summary.activeUsers].sort((a, b) => {
    const ta = new Date(a.activated_at || a.created_at || 0).getTime()
    const tb = new Date(b.activated_at || b.created_at || 0).getTime()
    return ta - tb
  })

  let currentLevel = 0
  let lifetimeCount = 0
  const progressMap = new Map<number, ReferralLevelTargetProgress>()

  for (const _member of activeSorted) {
    lifetimeCount += 1
    const unlocked = [...levels]
      .reverse()
      .find((l) => l.level_number > currentLevel && l.lifetime_threshold <= lifetimeCount)

    if (unlocked) {
      for (const [lvlNum, pRow] of progressMap.entries()) {
        if (lvlNum < unlocked.level_number && pRow.status === 'active') {
          pRow.status = 'expired'
        }
      }
      currentLevel = unlocked.level_number
      const quota = unlocked.levelup_extra_enabled
        ? Math.ceil((unlocked.extra_target * unlocked.levelup_extra_percent) / 100)
        : 0
      if (!progressMap.has(currentLevel)) {
        progressMap.set(currentLevel, {
          id: `local-L${currentLevel}`,
          level_number: unlocked.level_number,
          level_name: unlocked.level_name,
          target_required: unlocked.extra_target,
          completed_referrals: 0,
          remaining_referrals: unlocked.extra_target,
          completion_percent: 0,
          bonus_paisa: unlocked.bonus_paisa,
          levelup_extra_enabled: unlocked.levelup_extra_enabled,
          levelup_extra_percent: unlocked.levelup_extra_percent,
          levelup_extra_quota: quota,
          levelup_extra_used: 0,
          status: 'active',
          can_claim: false,
        })
      }
    } else if (currentLevel >= 1) {
      const currProg = progressMap.get(currentLevel)
      if (currProg) {
        if (liveCfg.is_live && currProg.status === 'active' && currProg.completed_referrals < currProg.target_required) {
          currProg.completed_referrals += 1
          currProg.remaining_referrals = Math.max(0, currProg.target_required - currProg.completed_referrals)
          currProg.completion_percent = Math.min(100, Math.round((currProg.completed_referrals / currProg.target_required) * 1000) / 10)
          if (currProg.completed_referrals >= currProg.target_required) {
            currProg.status = 'completed'
            currProg.can_claim = liveCfg.is_live
          }
        } else if (
          currProg.levelup_extra_enabled &&
          (currProg.levelup_extra_used || 0) < (currProg.levelup_extra_quota || 0)
        ) {
          currProg.levelup_extra_used = (currProg.levelup_extra_used || 0) + 1
        }
      }
    }
  }

  const currCfg = levels.find((l) => l.level_number === currentLevel) || null
  const nextCfg = levels.find((l) => l.level_number > currentLevel) || null
  const currThreshold = currCfg?.lifetime_threshold ?? 0
  const nextPct = nextCfg
    ? nextCfg.lifetime_threshold > currThreshold
      ? Math.min(
          100,
          Math.max(
            0,
            Math.round(((lifetimeCount - currThreshold) / (nextCfg.lifetime_threshold - currThreshold)) * 1000) / 10
          )
        )
      : 100
    : 100

  const activeTarget = currentLevel > 0 ? progressMap.get(currentLevel) || null : null
  const previousTargets = Array.from(progressMap.values())
    .filter((p) => p.level_number < currentLevel)
    .sort((a, b) => b.level_number - a.level_number)

  const roadmap: ReferralLevelRoadmapNode[] = levels.map((cfg) => {
    const p = progressMap.get(cfg.level_number)
    const quota = cfg.levelup_extra_enabled ? Math.ceil((cfg.extra_target * cfg.levelup_extra_percent) / 100) : 0
    let roadmapState: ReferralLevelRoadmapNode['roadmap_state'] = 'locked'
    if (p?.status === 'claimed') roadmapState = 'claimed'
    else if (p?.status === 'completed') roadmapState = 'completed_unclaimed'
    else if (cfg.level_number === currentLevel) roadmapState = 'current'
    else if (cfg.level_number < currentLevel && p?.status === 'expired') roadmapState = 'expired'
    else if (cfg.level_number < currentLevel) roadmapState = 'unlocked'

    return {
      level_number: cfg.level_number,
      level_name: cfg.level_name,
      lifetime_threshold: cfg.lifetime_threshold,
      extra_target: p?.target_required ?? cfg.extra_target,
      bonus_paisa: p?.bonus_paisa ?? cfg.bonus_paisa,
      levelup_extra_enabled: p?.levelup_extra_enabled ?? cfg.levelup_extra_enabled,
      levelup_extra_percent: p?.levelup_extra_percent ?? cfg.levelup_extra_percent,
      completed_referrals: p?.completed_referrals ?? 0,
      levelup_extra_used: p?.levelup_extra_used ?? 0,
      levelup_extra_quota: p?.levelup_extra_quota ?? quota,
      progress_status: p?.status ?? (cfg.level_number <= currentLevel ? 'active' : 'locked'),
      roadmap_state: roadmapState,
      can_claim: Boolean(liveCfg.is_live && p?.status === 'completed'),
      claimed_at: p?.claimed_at || null,
    }
  })

  return {
    overview: {
      total_referrals: summary.totalCount,
      active_referrals: summary.activeCount,
      inactive_referrals: summary.registeredCount,
      lifetime_active_referrals: lifetimeCount,
      current_level: currentLevel,
      current_level_name: currCfg?.level_name || 'লেভেল ০ — নতুন সদস্য',
      current_level_threshold: currThreshold,
      referral_bonus_paisa: summary.bonusPaisa,
      next_level: nextCfg
        ? {
            level_number: nextCfg.level_number,
            level_name: nextCfg.level_name,
            lifetime_threshold: nextCfg.lifetime_threshold,
            remaining_referrals: Math.max(0, nextCfg.lifetime_threshold - lifetimeCount),
            progress_percent: nextPct,
          }
        : null,
    },
    live_campaign: liveCfg,
    active_target: activeTarget,
    previous_targets: previousTargets,
    claimed_bonuses: [],
    roadmap,
  }
}

export async function fetchReferralLevelCampaignState(
  userId: string,
  summary: ReferralDashboardSummary
): Promise<ReferralLevelCampaignState> {
  if (!supabase || !userId) {
    return buildFallbackLevelCampaignState(summary)
  }

  try {
    const { data, error } = await supabase.rpc('get_my_referral_level_campaign_state')
    if (!error && data && typeof data === 'object') {
      const d = data as Record<string, any>
      const overview = d.overview || {}
      const liveRaw = d.live_campaign || {}
      const isLive = Boolean(liveRaw.is_live ?? ((liveRaw.is_enabled ?? true) && (liveRaw.is_active ?? true)))
      return {
        overview: {
          total_referrals: Number(overview.total_referrals ?? summary.totalCount) || 0,
          active_referrals: Number(overview.active_referrals ?? summary.activeCount) || 0,
          inactive_referrals: Number(overview.inactive_referrals ?? summary.registeredCount) || 0,
          lifetime_active_referrals: Number(overview.lifetime_active_referrals ?? summary.activeCount) || 0,
          current_level: Number(overview.current_level || 0),
          current_level_name: String(overview.current_level_name || 'লেভেল ০ — নতুন সদস্য'),
          current_level_threshold: Number(overview.current_level_threshold || 0),
          referral_bonus_paisa: Number(overview.referral_bonus_paisa ?? summary.bonusPaisa) || 7500,
          next_level: overview.next_level || null,
        },
        live_campaign: {
          ...DEFAULT_LIVE_BONUS_CAMPAIGN,
          ...liveRaw,
          is_enabled: liveRaw.is_enabled ?? true,
          is_active: liveRaw.is_active ?? true,
          show_in_user_app: liveRaw.show_in_user_app ?? true,
          is_live: isLive,
        },
        active_target: (d.active_target as ReferralLevelTargetProgress | null) || null,
        previous_targets: Array.isArray(d.previous_targets) ? d.previous_targets : [],
        claimed_bonuses: Array.isArray(d.claimed_bonuses) ? d.claimed_bonuses : [],
        roadmap: Array.isArray(d.roadmap) ? d.roadmap : [],
      }
    }
  } catch {
    // Fallback cleanly below if migration hasn't run yet
  }

  try {
    const [lvlRes, liveRes] = await Promise.all([
      supabase.from('referral_level_configs').select('*').order('level_number', { ascending: true }),
      supabase.from('referral_live_campaign_config').select('*').eq('id', 'primary').maybeSingle(),
    ])
    const levels = Array.isArray(lvlRes.data) && lvlRes.data.length > 0 ? (lvlRes.data as ReferralLevelConfig[]) : undefined
    const liveCfg = liveRes.data ? (liveRes.data as ReferralLiveCampaignConfig) : undefined
    return buildFallbackLevelCampaignState(summary, levels, liveCfg)
  } catch {
    return buildFallbackLevelCampaignState(summary)
  }
}

export async function claimReferralLevelBonus(levelNumber: number): Promise<{
  success: boolean
  bonus_paisa: number
  level_number: number
}> {
  if (!supabase) {
    throw new Error('সার্ভার সংযোগ পাওয়া যায়নি।')
  }
  const { data, error } = await supabase.rpc('claim_referral_level_bonus', {
    p_level_number: levelNumber,
  })
  if (error) {
    const msg = String(error.message || '')
    if (/bonus_already_claimed/i.test(msg)) throw new Error('এই লেভেলের বোনাস ইতিমধ্যেই ক্লেইম করা হয়েছে।')
    if (/live_campaign_disabled/i.test(msg)) throw new Error('লাইভ বোনাস ক্যাম্পেইন বর্তমানে অ্যাডমিন কর্তৃক বন্ধ আছে।')
    if (/target_not_completed/i.test(msg)) throw new Error('এই লেভেলের এক্সট্রা টার্গেট এখনো সম্পূর্ণ হয়নি।')
    if (/level_target_expired/i.test(msg)) throw new Error('নতুন লেভেলে উন্নীত হওয়ায় পূর্বের অসম্পূর্ণ টার্গেটটি শেষ হয়েছে।')
    if (/account_banned/i.test(msg)) throw new Error('আপনার অ্যাকাউন্ট সীমাবদ্ধ রয়েছে।')
    if (/could not find the function|does not exist/i.test(msg)) {
      throw new Error('বোনাস ক্লেইম সুবিধা চালু করতে Supabase SQL Editor-এ 20261128_referral_levels_live_campaign.sql রান করুন।')
    }
    throw new Error(msg || 'বোনাস ক্লেইম করা যায়নি।')
  }
  const res = (data || {}) as Record<string, any>
  return {
    success: Boolean(res.success ?? true),
    bonus_paisa: Number(res.bonus_paisa || 0),
    level_number: Number(res.level_number || levelNumber),
  }
}

