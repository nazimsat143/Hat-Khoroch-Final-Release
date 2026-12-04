import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createServer as createViteServer, preview as startVitePreview } from 'vite'

const root = process.cwd()
const distDir = path.join(root, 'dist')

console.log('=== HAT KHOROCH REFERRAL DEEP LINK & DOWNLOAD FLOW VERIFICATION ===\n')

const viteLoader = await createViteServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
})

try {
  const {
    normalizeReferralCode,
    buildReferralDeepLink,
    parseReferralFromUrl,
    extractReferralFromClipboardText,
    isValidApkDownloadUrl,
  } = await viteLoader.ssrLoadModule('/src/lib/referralAttribution.ts')
  const { evaluateReferralWelcomeState } = await viteLoader.ssrLoadModule('/src/lib/referralWelcomeLogic.ts')

  // Test 1: Unique Referral Link format + Referrer ID normalization (supports HK- prefix)
  assert.equal(normalizeReferralCode('  hk-ab12cd34  '), 'AB12CD34')
  assert.equal(normalizeReferralCode('x'), '')
  const link = buildReferralDeepLink('AB12CD34', 'https://pocket-money-pro.netlify.app')
  assert.equal(link, 'https://pocket-money-pro.netlify.app/invite/AB12CD34')
  console.log('PASS [Ref-1]: Unique Referral Deep Link generated & normalized:', link)

  // Test 2: Deep Link parsing across Web (/invite/:code, /r/:code, /?ref=), Register, and Custom APK Scheme (hatkhoroch://)
  const pInvite = parseReferralFromUrl('https://pocket-money-pro.netlify.app/invite/AB12CD34?att=ATT-9988')
  assert.equal(pInvite.code, 'AB12CD34')
  assert.equal(pInvite.token, 'ATT-9988')
  assert.equal(pInvite.routePath, '/invite/AB12CD34?att=ATT-9988')

  const pShort = parseReferralFromUrl('https://pocket-money-pro.netlify.app/r/HK-XY99ZZ11')
  assert.equal(pShort.code, 'XY99ZZ11')
  assert.equal(pShort.routePath, '/invite/XY99ZZ11')

  const pQuery = parseReferralFromUrl('https://pocket-money-pro.netlify.app/?ref=QWER5678')
  assert.equal(pQuery.code, 'QWER5678')
  assert.equal(pQuery.routePath, '/invite/QWER5678')

  const pApkScheme = parseReferralFromUrl('hatkhoroch://invite/APK55667?att=ATT-APK1')
  assert.equal(pApkScheme.code, 'APK55667')
  assert.equal(pApkScheme.token, 'ATT-APK1')
  assert.equal(pApkScheme.routePath, '/invite/APK55667?att=ATT-APK1')

  const pApkShort = parseReferralFromUrl('hatkhoroch://r/APK55667?att=ATT-R1')
  assert.equal(pApkShort.code, 'APK55667')
  assert.equal(pApkShort.token, 'ATT-R1')
  assert.equal(pApkShort.routePath, '/invite/APK55667?att=ATT-R1')

  const pApkQuery = parseReferralFromUrl('hatkhoroch://invite?ref=APK55667&att=ATT-Q1')
  assert.equal(pApkQuery.code, 'APK55667')
  assert.equal(pApkQuery.token, 'ATT-Q1')
  assert.equal(pApkQuery.routePath, '/invite/APK55667?att=ATT-Q1')
  console.log('PASS [Ref-2]: Web (/invite, /r, ?ref) and Android Custom Scheme (hatkhoroch://invite & hatkhoroch://r) parsed accurately')

  // Test 3: Welcome Page inviter privacy permission gating
  const visibleWelcome = evaluateReferralWelcomeState({
    rawCode: 'AB12CD34',
    preview: {
      valid: true,
      referral_code: 'AB12CD34',
      inviter_visible: true,
      inviter_name: 'রহিম উদ্দিন',
      bonus_paisa: 7500,
      apk_download_url: 'https://cdn.example.com/hat-khoroch-v1.0.0.apk',
    },
    isNativePlatform: false,
    isPwaBuildReady: true,
  })
  assert.equal(visibleWelcome.canShowInviterIdentity, true)
  assert.match(visibleWelcome.inviterDisplayLabel, /রহিম উদ্দিন/)
  assert.equal(visibleWelcome.showApkOption, true)
  assert.equal(visibleWelcome.showPwaOption, true)
  assert.equal(visibleWelcome.canProceedWithAttribution, true)

  const hiddenWelcome = evaluateReferralWelcomeState({
    rawCode: 'AB12CD34',
    preview: {
      valid: true,
      referral_code: 'AB12CD34',
      inviter_visible: false,
      inviter_name: null,
      bonus_paisa: 7500,
      apk_download_url: '',
    },
    fallbackApkUrl: '',
    isNativePlatform: false,
    isPwaBuildReady: true,
  })
  assert.equal(hiddenWelcome.canShowInviterIdentity, false, 'Inviter name MUST remain hidden when permission is denied')
  assert.match(hiddenWelcome.inviterDisplayLabel, /গোপন/)
  assert.equal(hiddenWelcome.showApkOption, false, 'APK Download option MUST stay hidden when APK build URL is not configured')
  assert.equal(hiddenWelcome.showPwaOption, true)
  console.log('PASS [Ref-3]: Welcome Page enforces inviter privacy gating & hides unbuilt APK download button')

  // Test 4: Self-referral prevention on Welcome & Register evaluation
  const selfRefState = evaluateReferralWelcomeState({
    rawCode: 'AB12CD34',
    ownReferralCode: 'AB12CD34',
    preview: {
      valid: true,
      referral_code: 'AB12CD34',
      inviter_visible: true,
      inviter_name: 'Self User',
    },
  })
  assert.equal(selfRefState.isSelfReferral, true)
  assert.equal(selfRefState.canProceedWithAttribution, false)
  assert.equal(isValidApkDownloadUrl('javascript:alert(1)'), false)
  assert.equal(isValidApkDownloadUrl('https://pocket-money-pro.netlify.app/admin'), false)
  assert.equal(isValidApkDownloadUrl('https://cdn.example.com/com.hatkhoroch.admin.apk'), false)
  assert.equal(isValidApkDownloadUrl('https://cdn.example.com/app.apk'), true)
  const clipParsed = extractReferralFromClipboardText('হাত খরচ অ্যাপে জয়েন করুন: https://pocket-money-pro.netlify.app/invite/AB12CD34?att=ATT-CLIP1')
  assert.equal(clipParsed.code, 'AB12CD34')
  assert.equal(clipParsed.token, 'ATT-CLIP1')
  console.log('PASS [Ref-4]: Self-referral blocked, Admin/unsafe APK URLs rejected & clipboard share-link extraction verified')

  // Test 5: SQL Backend Constraints & Bonus Eligibility Verification
  const sql = fs.readFileSync(path.join(root, 'Hat-Khoroch-Final-Supabase-Migration.sql'), 'utf8')
  const baseSql = fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8')
  assert.ok(baseSql.includes('referred_id uuid not null unique'), 'Schema must enforce at most 1 referrer per user')
  assert.ok(baseSql.includes('check (referrer_id <> referred_id)'), 'Schema must forbid self-referral row')
  assert.ok(baseSql.includes('unique (referral_relationship_id)'), 'Schema must allow at most 1 commission row per referral')
  assert.ok(/values \(v_referrer_id, new\.id, 'registered'\)/i.test(sql), "handle_new_user must insert valid 'registered' status")
  assert.ok(!/values \(v_referrer_id, new\.id, 'pending'\)/i.test(sql), "handle_new_user must NOT insert invalid 'pending' status")
  assert.ok(/referral_attributions/i.test(sql) && /claim_referral_code/i.test(sql) && /get_referral_invite_preview/i.test(sql))
  assert.ok(/referral-activation:/i.test(sql) && /idempotency_key/i.test(sql))
  // Step 6: Verify handle_new_user() & claim_referral_code() across all 5 relationship scenarios
  assert.match(sql, /create or replace function public\.handle_new_user[\s\S]*if v_ref_code <> '' then[\s\S]*if v_referrer_id is not null then[\s\S]*insert into public\.referral_relationships \(referrer_id, referred_id, status\)[\s\S]*on conflict \(referred_id\) do nothing/i, 'handle_new_user must safely guard valid/empty/invalid codes and duplicate conflicts')
  assert.match(sql, /handle_new_user[\s\S]*where upper\(referral_code\) = v_ref_code and id <> new\.id[\s\S]*coalesce\(phone, ''\) <> coalesce\(v_phone, '__none__'\)/i, 'handle_new_user must block self-referral by ID and phone')
  assert.match(sql, /claim_referral_code[\s\S]*already_referred[\s\S]*invalid_or_self_referral[\s\S]*on conflict \(referred_id\) do nothing/i, 'claim_referral_code must enforce 1-referrer lock and reject invalid/self/duplicate claims')
  assert.match(sql, /update public\.referral_attributions[\s\S]*where attribution_token = v_token[\s\S]*and referrer_id = v_ref\.id[\s\S]*and claimed_by is null/i, 'claim_referral_code must bind attribution token only to matching referrer & unclaimed row')
  // Step 7: Activation-only referral bonus, dynamic app_business_settings.referral_commission_paisa & duplicate-credit prevention
  assert.ok(!/values \(v_referrer\.id,\s*p_referred_user_id,\s*'pending'\)/i.test(sql) && !/values \(v_referrer\.id,\s*p_referred_user_id,\s*'pending'\)/i.test(baseSql), 'admin_resolve_user_referral must NOT insert invalid pending status into referral_relationships')
  assert.match(sql, /create or replace function public\.trg_qualify_referral_on_activation[\s\S]*coalesce\(old\.is_activated,\s*false\)\s*=\s*false[\s\S]*coalesce\(new\.is_activated,\s*false\)\s*=\s*true[\s\S]*select coalesce\(referral_commission_paisa,\s*7500\)[\s\S]*from public\.app_business_settings[\s\S]*on conflict \(referral_relationship_id\) do nothing[\s\S]*refer_balance = coalesce\(refer_balance,\s*0\) \+ v_comm[\s\S]*'referral-activation:' \|\| v_rel\.id::text/i, 'trg_qualify_referral_on_activation must credit dynamic referral_commission_paisa once on activation with wallet & ledger consistency')
  assert.match(sql, /create or replace function public\.activate_account_with_main_balance[\s\S]*referral_commission_paisa[\s\S]*on conflict \(referral_relationship_id\) do nothing[\s\S]*'referral-activation:' \|\| v_rel\.id::text/i, 'activate_account_with_main_balance must enforce idempotent bonus credit')
  assert.match(sql, /create or replace function public\.admin_review_activation_request[\s\S]*if p_approve then[\s\S]*referral_commission_paisa[\s\S]*on conflict \(referral_relationship_id\) do nothing[\s\S]*'referral-activation:' \|\| rel\.id::text/i, 'admin_review_activation_request must credit referral bonus only on approval with idempotency lock')
  console.log('PASS [Ref-5]: Supabase SQL schema, handle_new_user(), claim_referral_code(), activation-only bonus credit & duplicate-credit guards verified')

  // Test 6: Attribution Persistence, Registration Handoff & Post-Signup Cleanup
  const attrModule = await viteLoader.ssrLoadModule('/src/lib/referralAttribution.ts')
  const memoryStore = new Map()
  const prevWindow = globalThis.window
  const prevDocument = globalThis.document
  globalThis.window = {
    location: { origin: 'https://pocket-money-pro.netlify.app', href: 'https://pocket-money-pro.netlify.app/register', protocol: 'https:' },
    localStorage: {
      getItem: (k) => (memoryStore.has(k) ? memoryStore.get(k) : null),
      setItem: (k, v) => memoryStore.set(k, String(v)),
      removeItem: (k) => memoryStore.delete(k),
    },
    sessionStorage: {
      getItem: (k) => (memoryStore.has(`s:${k}`) ? memoryStore.get(`s:${k}`) : null),
      setItem: (k, v) => memoryStore.set(`s:${k}`, String(v)),
      removeItem: (k) => memoryStore.delete(`s:${k}`),
    },
  }
  globalThis.document = { cookie: '' }
  try {
    attrModule.savePendingReferralAttribution({ code: 'AB12CD34', token: 'ATT-KEEP1', channel: 'deep_link' })
    // Re-saving same code without token must preserve existing token & deep_link channel
    const preserved = attrModule.savePendingReferralAttribution({ code: 'AB12CD34' })
    assert.equal(preserved?.code, 'AB12CD34')
    assert.equal(preserved?.token, 'ATT-KEEP1')
    assert.equal(preserved?.channel, 'deep_link')
    const readBack = attrModule.readPendingReferralAttribution()
    assert.equal(readBack?.code, 'AB12CD34')
    assert.equal(readBack?.token, 'ATT-KEEP1')
    attrModule.clearPendingReferralAttribution()
    assert.equal(attrModule.readPendingReferralAttribution(), null)
  } finally {
    globalThis.window = prevWindow
    globalThis.document = prevDocument
  }

  const registerSrc = fs.readFileSync(path.join(root, 'src/pages/Register.tsx'), 'utf8')
  const authCtxSrc = fs.readFileSync(path.join(root, 'src/context/AuthContext.tsx'), 'utf8')
  assert.match(registerSrc, /signUp\(name,\s*cleanPhone,\s*password,\s*cleanPin,\s*normalizedRef,\s*attributionToken\)/, 'Register must pass referral & attributionToken to signUp')
  assert.match(authCtxSrc, /referral_attribution_token:\s*cleanToken/, 'AuthContext must pass attribution token into signUp metadata')
  assert.match(authCtxSrc, /claim_referral_code[\s\S]*clearPendingReferralAttribution\(\)/, 'AuthContext must claim referral and clear pending attribution after signup')
  console.log('PASS [Ref-6]: Attribution persistence, token preservation, registration handoff & post-signup cleanup verified')

  // Test 7: Admin Referral Management, Settings Validation & RLS/RPC Admin Permission Guards
  const sqlAll = fs.readFileSync(path.join(root, 'Hat-Khoroch-Final-Supabase-Migration.sql'), 'utf8')
  const adminAppSrc = fs.readFileSync(path.join(root, 'src/pages/AdminApp.tsx'), 'utf8')
  const adminHubSrc = fs.readFileSync(path.join(root, 'src/components/admin/AdminReferralManagementHub.tsx'), 'utf8')
  assert.match(sqlAll, /create policy business_settings_admin_all on public\.app_business_settings[\s\S]*public\.is_admin\(\)/i, 'app_business_settings write must require public.is_admin()')
  assert.match(sqlAll, /create policy support_settings_admin_all on public\.support_settings[\s\S]*public\.is_admin\(\)/i, 'support_settings write must require public.is_admin()')
  assert.match(sqlAll, /create function public\.admin_save_all_settings[\s\S]*if not public\.is_admin\(\) then[\s\S]*raise exception 'admin_required'/i, 'admin_save_all_settings must enforce is_admin()')
  assert.match(sqlAll, /create or replace function public\.admin_resolve_user_referral[\s\S]*if not public\.is_admin\(\) then[\s\S]*raise exception 'admin_required'/i, 'admin_resolve_user_referral must enforce is_admin()')
  assert.match(sqlAll, /create or replace function public\.admin_get_referral_management_dashboard[\s\S]*if not public\.is_admin\(\) then[\s\S]*raise exception 'admin_required'/i, 'admin_get_referral_management_dashboard must enforce is_admin()')
  assert.match(adminAppSrc, /rejectedReferralsList/, 'AdminApp must compute & render Rejected referrals alongside Registered & Qualified')
  assert.match(adminAppSrc, /!Number\.isFinite\(parsedRefComm\)\s*\|\|\s*parsedRefComm\s*<\s*0/, 'AdminApp must validate referral_commission_paisa >= 0 before saving')
  assert.match(adminHubSrc, /referralShareNote/, 'AdminReferralManagementHub must expose referral share notice editor')
  console.log('PASS [Ref-7]: Admin Referral Management, Settings validation & RLS/is_admin() permission guards verified')

  // Test 8: Referral SQL Migration & Schema Parity, Idempotency & assetlinks.json Readiness
  const schemaAll = fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8')
  for (const [label, sqlText] of [
    ['Hat-Khoroch-Final-Supabase-Migration.sql', sqlAll],
    ['supabase/schema.sql', schemaAll],
  ]) {
    assert.match(sqlText, /create table if not exists public\.referral_attributions/i, `${label} must define referral_attributions`)
    assert.match(sqlText, /add column if not exists activated_at timestamptz/i, `${label} must define referral_relationships.activated_at`)
    assert.match(sqlText, /create or replace function public\.claim_referral_code/i, `${label} must define claim_referral_code`)
    assert.match(sqlText, /create or replace function public\.track_referral_visit/i, `${label} must define track_referral_visit`)
    assert.match(sqlText, /create or replace function public\.get_referral_invite_preview/i, `${label} must define get_referral_invite_preview`)
    assert.match(sqlText, /create or replace function public\.admin_resolve_user_referral[\s\S]*'registered'[\s\S]*on conflict \(referred_id\) do nothing/i, `${label} admin_resolve_user_referral must use registered + conflict safety`)
    assert.match(sqlText, /admin_resolve_user_referral[\s\S]*reconcile_user_referral_progression/i, `${label} admin_resolve_user_referral must call reconcile_user_referral_progression`)
    assert.match(sqlText, /drop policy if exists "referrals_select_related" on public\.referral_relationships/i, `${label} referrals_select_related policy must be idempotent`)
    assert.match(sqlText, /drop policy if exists "commissions_select_referrer" on public\.referral_commissions/i, `${label} commissions_select_referrer policy must be idempotent`)
    assert.match(sqlText, /drop trigger if exists on_profile_activated_qualify_referral on public\.profiles/i, `${label} activation trigger must be idempotent`)
  }
  const assetLinksRaw = fs.readFileSync(path.join(root, 'public/.well-known/assetlinks.json'), 'utf8')
  const assetLinksParsed = JSON.parse(assetLinksRaw)
  assert.equal(assetLinksParsed[0]?.target?.package_name, 'com.hatkhoroch.app')
  console.log('PASS [Ref-8]: SQL Migration/Schema parity, idempotency, RLS/RPC security & assetlinks.json readiness verified')
} finally {
  await viteLoader.close()
}

// Live Production Dist + Vite Preview HTTP Verification
assert.ok(fs.existsSync(path.join(distDir, '.well-known/assetlinks.json')), 'dist/.well-known/assetlinks.json must exist')

const previewServer = await startVitePreview({
  root,
  logLevel: 'silent',
  preview: {
    port: 0,
    host: '127.0.0.1',
  },
})

try {
  const addr = previewServer.httpServer.address()
  const previewPort = typeof addr === 'object' && addr ? addr.port : 4173
  const baseUrl = `http://127.0.0.1:${previewPort}`

  // HTTP 1: Invite Welcome SPA Route returns 200 HTML shell
  const inviteRes = await fetch(`${baseUrl}/invite/TEST8899`)
  assert.equal(inviteRes.status, 200)
  const inviteHtml = await inviteRes.text()
  assert.match(inviteHtml, /<div id="root">/i)
  console.log('PASS [HTTP-Ref-1]: GET /invite/TEST8899 -> 200 OK (SPA Welcome route served cleanly)')

  // HTTP 2: /.well-known/assetlinks.json returns real JSON (not SPA HTML)
  const assetRes = await fetch(`${baseUrl}/.well-known/assetlinks.json`)
  assert.equal(assetRes.status, 200)
  const assetJson = await assetRes.json()
  assert.ok(Array.isArray(assetJson) && assetJson[0]?.target?.package_name === 'com.hatkhoroch.app')
  console.log('PASS [HTTP-Ref-2]: GET /.well-known/assetlinks.json -> 200 JSON (package com.hatkhoroch.app)')

  // HTTP 3: Service Worker must NOT hijack /.well-known/* or /version.json
  const swRes = await fetch(`${baseUrl}/sw.js`)
  assert.equal(swRes.status, 200)
  const swText = await swRes.text()
  assert.match(swText, /well-known/, 'Workbox navigateFallbackDenylist must exclude /.well-known')
  console.log('PASS [HTTP-Ref-3]: GET /sw.js -> 200 OK, /.well-known excluded from navigateFallback')
} finally {
  previewServer.httpServer.closeAllConnections?.()
  await new Promise((resolve) => previewServer.httpServer.close(() => resolve()))
}

console.log('\nALL REFERRAL DEEP LINK & DOWNLOAD FLOW TESTS PASSED.')
