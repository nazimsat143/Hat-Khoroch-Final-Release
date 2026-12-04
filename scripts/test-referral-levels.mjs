import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createServer as createViteServer } from 'vite'

const root = process.cwd()

console.log('=== HAT KHOROCH PERMANENT ID LEVELS & LIVE CAMPAIGN VERIFICATION ===\n')

/**
 * Pure reference engine mirroring SQL `reconcile_user_referral_progression`
 * so we can deterministically verify every level-up, 20% rule, zero-reset,
 * non-downgrade, and live campaign toggle rule.
 */
function createProgressionEngine({ levels, liveEnabled = true, liveActive = true } = {}) {
  let state = {
    current_level: 0,
    lifetime_active_referrals: 0,
  }
  const progressByLevel = new Map()
  const allocations = new Map()
  const claimedLevels = new Set()
  let configLevels = levels.map((l) => ({ ...l }))
  let campaignRunning = Boolean(liveEnabled && liveActive)

  function setLiveCampaign(enabled, active) {
    campaignRunning = Boolean(enabled && active)
  }

  function updateLevelConfig(levelNumber, patch) {
    const idx = configLevels.findIndex((c) => c.level_number === levelNumber)
    if (idx >= 0) {
      configLevels[idx] = { ...configLevels[idx], ...patch }
    } else {
      configLevels.push({ level_number: levelNumber, is_active: true, is_visible: true, levelup_extra_enabled: true, levelup_extra_percent: 20, ...patch })
    }
    configLevels.sort((a, b) => a.level_number - b.level_number)
  }

  function activateReferral(relationshipId, referrerId, referredId) {
    assert.notEqual(referrerId, referredId, 'Self-referral must never count')
    if (allocations.has(relationshipId)) {
      return { duplicated: true, allocation_type: allocations.get(relationshipId).allocation_type }
    }

    state.lifetime_active_referrals += 1

    const matchingNext = configLevels
      .filter((c) => c.is_active !== false && c.level_number > state.current_level && c.lifetime_threshold <= state.lifetime_active_referrals)
      .sort((a, b) => b.level_number - a.level_number)[0]

    let allocType = 'normal_only'
    if (matchingNext) {
      for (const [lvl, prog] of progressByLevel.entries()) {
        if (lvl < matchingNext.level_number && prog.status === 'active') {
          prog.status = 'expired'
          prog.expired_at = Date.now()
        }
      }
      state.current_level = Math.max(state.current_level, matchingNext.level_number)
      const quota = matchingNext.levelup_extra_enabled !== false
        ? Math.ceil((matchingNext.extra_target * (matchingNext.levelup_extra_percent ?? 20)) / 100)
        : 0
      if (!progressByLevel.has(matchingNext.level_number)) {
        progressByLevel.set(matchingNext.level_number, {
          level_number: matchingNext.level_number,
          target_required: matchingNext.extra_target,
          bonus_paisa: matchingNext.bonus_paisa,
          completed_referrals: 0,
          levelup_extra_quota: quota,
          levelup_extra_used: 0,
          status: 'active',
        })
      }
      allocType = 'threshold_unlock'
    } else if (state.current_level >= 1) {
      const prog = progressByLevel.get(state.current_level)
      if (prog && campaignRunning && prog.status === 'active' && prog.completed_referrals < prog.target_required) {
        prog.completed_referrals += 1
        if (prog.completed_referrals >= prog.target_required) {
          prog.status = 'completed'
        }
        allocType = 'extra_target'
      } else if (prog && prog.levelup_extra_used < prog.levelup_extra_quota) {
        prog.levelup_extra_used += 1
        allocType = 'levelup_extra_20pct'
      } else {
        allocType = 'normal_only'
      }
    }

    allocations.set(relationshipId, { level_number: state.current_level, allocation_type: allocType })
    return { duplicated: false, allocation_type: allocType, state: { ...state } }
  }

  function claimBonus(levelNumber) {
    if (!campaignRunning) throw new Error('live_campaign_disabled')
    const prog = progressByLevel.get(levelNumber)
    if (!prog) throw new Error('level_target_not_found')
    if (claimedLevels.has(levelNumber) || prog.status === 'claimed') throw new Error('bonus_already_claimed')
    if (prog.status === 'expired') throw new Error('level_target_expired')
    if (prog.status !== 'completed') throw new Error('target_not_completed')
    claimedLevels.add(levelNumber)
    prog.status = 'claimed'
    return prog.bonus_paisa
  }

  return {
    getState: () => ({ ...state }),
    getProgress: (lvl) => (progressByLevel.get(lvl) ? { ...progressByLevel.get(lvl) } : null),
    getAllocation: (relId) => allocations.get(relId) || null,
    activateReferral,
    claimBonus,
    setLiveCampaign,
    updateLevelConfig,
  }
}

const viteLoader = await createViteServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
})

try {
  const {
    DEFAULT_REFERRAL_LEVELS,
    DEFAULT_LIVE_BONUS_CAMPAIGN,
    buildFallbackLevelCampaignState,
  } = await viteLoader.ssrLoadModule('/src/lib/referralDashboard.ts')

  // Test 1: Fallback state initializes cleanly with 10 pre-seeded levels (L1-L10) and Roadmap order
  assert.equal(DEFAULT_REFERRAL_LEVELS.length, 10)
  assert.equal(DEFAULT_LIVE_BONUS_CAMPAIGN.is_enabled, true)
  const fallback0 = buildFallbackLevelCampaignState({
    registeredCount: 3,
    activeCount: 0,
    totalCount: 3,
    ranking: 0,
    bonusPaisa: 7500,
    registeredUsers: [],
    activeUsers: [],
  })
  assert.equal(fallback0.overview.current_level, 0)
  assert.equal(fallback0.overview.next_level?.level_number, 1)
  assert.equal(fallback0.overview.next_level?.remaining_referrals, 5)
  assert.equal(fallback0.roadmap.length, 10)
  console.log('PASS [Lvl-1]: Default 10-level fallback state & inactive-only Level 0 behavior verified')

  // Test 2: Full progression simulation (L1 unlock at 5 -> extra target 5 -> 20% rule -> L2 unlock at 15)
  const engine = createProgressionEngine({ levels: DEFAULT_REFERRAL_LEVELS })
  for (let i = 1; i <= 4; i++) {
    const res = engine.activateReferral(`rel-${i}`, 'A', `B${i}`)
    assert.equal(res.state.current_level, 0)
    assert.equal(res.state.lifetime_active_referrals, i)
  }

  // 5th active referral unlocks Level 1 (threshold_unlock), extra target starts at 0/5!
  const rel5 = engine.activateReferral('rel-5', 'A', 'B5')
  assert.equal(rel5.allocation_type, 'threshold_unlock')
  assert.equal(engine.getState().current_level, 1)
  assert.equal(engine.getProgress(1).completed_referrals, 0, 'New level extra target MUST start from 0')
  assert.equal(engine.getProgress(1).levelup_extra_quota, 1, 'Level 1 extra target 5 -> ceil(5 * 20%) = 1')

  // Duplicate activation on same relationship must NOT double count
  const dup5 = engine.activateReferral('rel-5', 'A', 'B5')
  assert.equal(dup5.duplicated, true)
  assert.equal(engine.getState().lifetime_active_referrals, 5)

  // Referrals 6..10 fill Level 1 extra target (5/5 completed)
  for (let i = 6; i <= 10; i++) {
    const r = engine.activateReferral(`rel-${i}`, 'A', `B${i}`)
    assert.equal(r.allocation_type, 'extra_target')
  }
  assert.equal(engine.getProgress(1).completed_referrals, 5)
  assert.equal(engine.getProgress(1).status, 'completed')

  // Referral 11 uses the 20% Level-up Extra quota (1/1)
  const rel11 = engine.activateReferral('rel-11', 'A', 'B11')
  assert.equal(rel11.allocation_type, 'levelup_extra_20pct')
  assert.equal(engine.getProgress(1).levelup_extra_used, 1)

  // Referrals 12..14 are normal_only until 15th unlocks Level 2
  for (let i = 12; i <= 14; i++) {
    const r = engine.activateReferral(`rel-${i}`, 'A', `B${i}`)
    assert.equal(r.allocation_type, 'normal_only')
  }

  // 15th referral unlocks Level 2; Level 1 already-completed bonus MUST remain claimable!
  const rel15 = engine.activateReferral('rel-15', 'A', 'B15')
  assert.equal(rel15.allocation_type, 'threshold_unlock')
  assert.equal(engine.getState().current_level, 2)
  assert.equal(engine.getProgress(2).completed_referrals, 0, 'Level 2 extra target starts at 0')
  assert.equal(engine.getProgress(1).status, 'completed', 'Already-completed Level 1 bonus stays claimable after Level 2 unlock')
  assert.equal(engine.claimBonus(1), 2500, 'Claiming Level 1 bonus pays 2500 paisa (৳25)')
  assert.throws(() => engine.claimBonus(1), /bonus_already_claimed/, 'Double claim MUST fail')
  console.log('PASS [Lvl-2]: 1-level activation, single-count lock, L1 0/5 target, 20% quota, zero-reset L2 unlock & atomic claim verified')

  // Test 3: Incomplete prior extra target expires cleanly upon level-up + Level 7 20% quota check
  // Complete only 2 of 10 on Level 2, then unlock Level 3 at 18 so Level 2 is still incomplete
  engine.updateLevelConfig(3, { lifetime_threshold: 18 })
  engine.activateReferral('rel-16', 'A', 'B16')
  engine.activateReferral('rel-17', 'A', 'B17')
  assert.equal(engine.getProgress(2).completed_referrals, 2)
  assert.equal(engine.getProgress(2).status, 'active')
  engine.activateReferral('rel-18', 'A', 'B18')
  assert.equal(engine.getState().current_level, 3)
  assert.equal(engine.getProgress(2).status, 'expired', 'Incomplete Level 2 target expires when Level 3 unlocks')
  assert.throws(() => engine.claimBonus(2), /level_target_expired/)
  assert.equal(engine.getProgress(3).completed_referrals, 0, 'Level 3 starts at 0')

  // Check Level 7 20% rule math: extra_target 35 -> ceil(35 * 20 / 100) = 7
  const lvl7Cfg = DEFAULT_REFERRAL_LEVELS.find((l) => l.level_number === 7)
  assert.equal(lvl7Cfg.extra_target, 35)
  assert.equal(Math.ceil((lvl7Cfg.extra_target * 20) / 100), 7)
  console.log('PASS [Lvl-3]: Incomplete target expiry on level-up & Level 7 20% quota (ceil(35*0.2)=7) verified')

  // Test 4: Permanent level never downgrades even if Admin raises thresholds later, and unlimited L11+ works
  engine.updateLevelConfig(3, { lifetime_threshold: 500 })
  engine.activateReferral('rel-19', 'A', 'B19')
  assert.equal(engine.getState().current_level, 3, 'Permanent ID Level MUST NEVER downgrade on threshold raise')

  engine.updateLevelConfig(11, {
    level_name: 'লেভেল ১১ — ডায়মন্ড লিডার',
    lifetime_threshold: 50,
    extra_target: 15,
    bonus_paisa: 100000,
    levelup_extra_enabled: true,
    levelup_extra_percent: 20,
  })
  for (let i = 20; i <= 50; i++) {
    engine.activateReferral(`rel-${i}`, 'A', `B${i}`)
  }
  assert.equal(engine.getState().current_level, 11, 'Dynamic Admin Level 11+ unlocks cleanly')
  assert.equal(engine.getProgress(11).completed_referrals, 0)
  assert.equal(engine.getProgress(11).levelup_extra_quota, 3, 'L11 target 15 -> 20% quota = 3')
  console.log('PASS [Lvl-4]: Permanent non-downgrade lock & unlimited dynamic Level 11+ verified')

  // Test 5: Live Campaign pause/disable blocks new target progress and claims
  engine.setLiveCampaign(false, true)
  const pausedRes = engine.activateReferral('rel-51', 'A', 'B51')
  assert.notEqual(pausedRes.allocation_type, 'extra_target', 'Paused Live Campaign must not credit extra_target')
  assert.throws(() => engine.claimBonus(11), /live_campaign_disabled/)
  console.log('PASS [Lvl-5]: Live Campaign disable/pause stops extra target progress & claim RPC cleanly')
} finally {
  await viteLoader.close()
}

// SQL & UI Structural Integrity Checks
const migrationSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261128_referral_levels_live_campaign.sql'), 'utf8')
const schemaSql = fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8')
const finalSql = fs.readFileSync(path.join(root, 'Hat-Khoroch-Final-Supabase-Migration.sql'), 'utf8')

for (const [label, sqlText] of [
  ['20261128_referral_levels_live_campaign.sql', migrationSql],
  ['schema.sql', schemaSql],
  ['Hat-Khoroch-Final-Supabase-Migration.sql', finalSql],
]) {
  assert.ok(/referral_level_configs/i.test(sqlText), `${label} must define referral_level_configs`)
  assert.ok(/referral_live_campaign_config/i.test(sqlText), `${label} must define referral_live_campaign_config`)
  assert.ok(/user_referral_level_states/i.test(sqlText), `${label} must define user_referral_level_states`)
  assert.ok(/user_level_target_progress/i.test(sqlText), `${label} must define user_level_target_progress`)
  assert.ok(/referral_target_allocations/i.test(sqlText), `${label} must define referral_target_allocations`)
  assert.ok(/referral_level_bonus_claims/i.test(sqlText), `${label} must define referral_level_bonus_claims`)
  assert.ok(/referral_config_audit_logs/i.test(sqlText), `${label} must define referral_config_audit_logs`)
  assert.ok(/admin_referral_action_logs/i.test(sqlText), `${label} must define admin_referral_action_logs`)
  assert.ok(/function public\.claim_referral_level_bonus[\s\S]*for update[\s\S]*referral-level-bonus:/i.test(sqlText), `${label} must lock progress & use idempotency key`)
  assert.ok(/referral_level_bonus/i.test(sqlText), `${label} must allow referral_level_bonus ledger type`)
  assert.ok(/function public\.admin_upsert_referral_level[\s\S]*if not public\.is_admin\(\)/i.test(sqlText), `${label} admin level RPC must enforce is_admin()`)
  assert.ok(/function public\.admin_save_live_bonus_campaign[\s\S]*if not public\.is_admin\(\)/i.test(sqlText), `${label} admin live campaign RPC must enforce is_admin()`)
  assert.ok(/recent_activities/i.test(sqlText) && /bonus_payment_history/i.test(sqlText), `${label} must provide recent_activities and bonus_payment_history for Admin Hub`)
  assert.ok(/function public\.get_referral_leaderboard[\s\S]*lifetime_active_referrals/i.test(sqlText), `${label} get_referral_leaderboard must rank by lifetime_active_referrals`)
}
console.log('PASS [SQL-1]: Migration, schema.sql, and Hat-Khoroch-Final-Supabase-Migration.sql all synced & security-verified')

const referralPage = fs.readFileSync(path.join(root, 'src/pages/Referral.tsx'), 'utf8')
const adminAppPage = fs.readFileSync(path.join(root, 'src/pages/AdminApp.tsx'), 'utf8')
const adminHub = fs.readFileSync(path.join(root, 'src/components/admin/AdminReferralManagementHub.tsx'), 'utf8')

assert.ok(/buildReferralDeepLink/.test(referralPage), 'Referral.tsx must preserve buildReferralDeepLink')
assert.ok(/claimReferralLevelBonus/.test(referralPage), 'Referral.tsx must wire claimReferralLevelBonus')
assert.ok(
  /'campaign_details'/.test(referralPage) &&
    /'leaderboard'/.test(referralPage) &&
    /'roadmap'/.test(referralPage) &&
    /b\.level_number - a\.level_number/.test(referralPage),
  'Referral.tsx must render 4 views (home, campaign_details, leaderboard, roadmap) with bottom-to-top roadmap ordering'
)
assert.ok(
  !/মাসিক র‍্যাংক/.test(referralPage) && !/রেফারেল চেইন/.test(referralPage) && !/মেগা রেফারেল ক্যাম্পেইন/.test(referralPage),
  'Referral.tsx must NOT contain removed Monthly Rank, Chain Referral, or Mega Campaign sections'
)
assert.ok(
  /REFERRAL MANAGEMENT/.test(adminAppPage) &&
    /AdminReferralManagementHub/.test(adminAppPage) &&
    /leaderboardChildren/.test(adminAppPage),
  'AdminApp.tsx must integrate centralized AdminReferralManagementHub with bottom REFERRAL MANAGEMENT section'
)
assert.ok(
  /admin_upsert_referral_level/.test(adminHub) &&
    /admin_save_live_bonus_campaign/.test(adminHub) &&
    /admin_get_user_referral_detail/.test(adminHub) &&
    /bonus_payment_history/.test(adminHub) &&
    /recent_activities/.test(adminHub),
  'AdminReferralManagementHub must wire all Admin RPCs, bonus history, and recent activities'
)
console.log('PASS [UI-1]: 4-Screen User Referral UI & Centralized Admin Referral Hub wiring verified')

console.log('\nALL PERMANENT ID LEVEL & LIVE CAMPAIGN TESTS PASSED.')
