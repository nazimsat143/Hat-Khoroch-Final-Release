import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createServer as createViteServer } from 'vite'

const root = process.cwd()

console.log('=== HAT KHOROCH DEPOSIT / ADD MONEY & ADMIN APPROVAL VERIFICATION ===\n')

const viteLoader = await createViteServer({
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'silent',
})

try {
  const {
    isValidBdPhone,
    normalizeDepositPhone,
    normalizeDepositTrxId,
    validateDepositSubmission,
    formatDepositErrorMessage,
  } = await viteLoader.ssrLoadModule('/src/lib/depositUtils.ts')

  // ---------------------------------------------------------------------------
  // 1. Unit Tests: Input Normalization & Validation
  // ---------------------------------------------------------------------------
  assert.equal(normalizeDepositPhone(' 017-1234-5678 '), '01712345678')
  assert.equal(isValidBdPhone('01712345678'), true)
  assert.equal(isValidBdPhone('01922236743'), true)
  assert.equal(isValidBdPhone('01212345678'), false)
  assert.equal(isValidBdPhone('12345'), false)
  assert.equal(normalizeDepositTrxId('  ab9x12  '), 'AB9X12')

  const validBkash = validateDepositSubmission({
    amount: 100,
    provider: 'bKash',
    senderNumber: '017-1234-5678',
    trxId: '  ab9x12cd  ',
  })
  assert.equal(validBkash.ok, true)
  if (validBkash.ok) {
    assert.equal(validBkash.amountPaisa, 10000)
    assert.equal(validBkash.amountTaka, 100)
    assert.equal(validBkash.provider, 'bKash')
    assert.equal(validBkash.senderNumber, '01712345678')
    assert.equal(validBkash.trxId, 'AB9X12CD')
  }

  const validNagadDecimal = validateDepositSubmission({
    amount: 250.5,
    provider: 'Nagad',
    senderNumber: '01812345678',
    trxId: 'NGD778899',
  })
  assert.equal(validNagadDecimal.ok, true)
  if (validNagadDecimal.ok) {
    assert.equal(validNagadDecimal.amountPaisa, 25050)
  }

  const validRocket = validateDepositSubmission({
    amount: '500',
    provider: 'Rocket',
    senderNumber: '01612345678',
    trxId: 'RKT102030',
  })
  assert.equal(validRocket.ok, true)

  for (const bad of [
    { amount: 0, provider: 'bKash', senderNumber: '01712345678', trxId: 'TRX12345' },
    { amount: -50, provider: 'bKash', senderNumber: '01712345678', trxId: 'TRX12345' },
    { amount: 99, provider: 'bKash', senderNumber: '01712345678', trxId: 'TRX12345' },
    { amount: 'abc', provider: 'bKash', senderNumber: '01712345678', trxId: 'TRX12345' },
    { amount: 150, provider: 'Upay', senderNumber: '01712345678', trxId: 'TRX12345' },
    { amount: 150, provider: 'bKash', senderNumber: '01212345678', trxId: 'TRX12345' },
    { amount: 150, provider: 'bKash', senderNumber: '01712345678', trxId: 'AB' },
    { amount: 150, provider: 'bKash', senderNumber: '01712345678', trxId: 'AB 1234' },
  ]) {
    const res = validateDepositSubmission(bad)
    assert.equal(res.ok, false, `Invalid payload must fail: ${JSON.stringify(bad)}`)
  }
  console.log('PASS [Dep-1]: Deposit amount/provider/phone/TrxID validation & normalization verified')

  // ---------------------------------------------------------------------------
  // 2. Unit Tests: Sanitized Bangla Error Mapping (Zero Raw DB Error Leakage)
  // ---------------------------------------------------------------------------
  const permUser = formatDepositErrorMessage(
    { code: '42501', message: 'permission denied for table deposit_requests' },
    'user_submit'
  )
  assert.equal(permUser.message, 'আপনার Request জমা দেওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।')
  assert.equal(permUser.fixSqlRequired, false)
  assert.ok(!permUser.message.includes('permission denied for table deposit_requests'))

  const permAdminReview = formatDepositErrorMessage(
    { code: '42501', message: 'permission denied for table deposit_requests' },
    'admin_review'
  )
  assert.equal(permAdminReview.message, 'এই কাজ করার অনুমতি নেই।')
  assert.equal(permAdminReview.fixSqlRequired, true)

  const notAdminErr = formatDepositErrorMessage(
    { message: 'admin_required' },
    'admin_review'
  )
  assert.equal(notAdminErr.message, 'এই কাজ করার অনুমতি নেই।')
  assert.equal(notAdminErr.fixSqlRequired, false)

  const alreadyProcessedErr = formatDepositErrorMessage(
    { message: 'request_already_processed' },
    'admin_review'
  )
  assert.equal(alreadyProcessedErr.message, 'এই Request ইতোমধ্যে Approve করা হয়েছে।')

  const alreadyCreditedErr = formatDepositErrorMessage(
    { message: 'deposit_already_credited' },
    'admin_review'
  )
  assert.equal(alreadyCreditedErr.message, 'এই Request ইতোমধ্যে Approve করা হয়েছে।')

  const notFoundErr = formatDepositErrorMessage(
    { message: 'request_not_found' },
    'admin_review'
  )
  assert.equal(notFoundErr.message, 'Deposit Request পাওয়া যায়নি।')

  const duplicateTrxErr = formatDepositErrorMessage(
    { code: '23505', message: 'duplicate key value violates unique constraint "deposit_requests_trx_id_unique"' },
    'user_submit'
  )
  assert.match(duplicateTrxErr.message, /TrxID/)
  assert.ok(!duplicateTrxErr.message.includes('deposit_requests_trx_id_unique'))

  const schemaMissingAdmin = formatDepositErrorMessage(
    { code: '42883', message: 'function public.admin_review_deposit_request does not exist' },
    'admin_review'
  )
  assert.equal(schemaMissingAdmin.fixSqlRequired, true)
  assert.ok(!schemaMissingAdmin.message.includes('admin_review_deposit_request'))

  const schemaMissingUser = formatDepositErrorMessage(
    { code: 'PGRST205', message: "Could not find the table 'public.deposit_requests' in the schema cache" },
    'user_submit'
  )
  assert.equal(schemaMissingUser.message, 'আপনার Request জমা দেওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।')
  assert.equal(schemaMissingUser.fixSqlRequired, false)

  const networkErr = formatDepositErrorMessage(
    { message: 'TypeError: Failed to fetch' },
    'user_submit'
  )
  assert.match(networkErr.message, /ইন্টারনেট|সংযোগ/)

  console.log('PASS [Dep-2]: Sanitized Bangla error mapping & raw SQL message suppression verified')

  // ---------------------------------------------------------------------------
  // 3. SQL Schema & Migration Security Invariants
  // ---------------------------------------------------------------------------
  const finalSql = fs.readFileSync(path.join(root, 'Hat-Khoroch-Final-Supabase-Migration.sql'), 'utf8')
  const schemaSql = fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8')

  for (const [label, sqlText] of [
    ['Hat-Khoroch-Final-Supabase-Migration.sql', finalSql],
    ['supabase/schema.sql', schemaSql],
  ]) {
    assert.match(sqlText, /create table if not exists public\.deposit_requests/i, `${label}: deposit_requests table missing`)
    assert.match(sqlText, /deposit_requests_trx_id_unique/i, `${label}: trx_id unique index missing`)
    assert.match(sqlText, /notifications_user_dedup_key_unique/i, `${label}: notifications dedup index missing`)
    assert.match(sqlText, /create or replace function public\.format_taka_from_paisa\s*\(\s*p_paisa bigint\s*\)/i, `${label}: format_taka_from_paisa missing`)
    assert.match(sqlText, /grant usage on schema public to anon,\s*authenticated/i, `${label}: schema usage grant missing`)
    assert.match(sqlText, /revoke all on table public\.deposit_requests from public,\s*anon/i, `${label}: anon revoke missing`)
    assert.match(sqlText, /revoke update,\s*delete,\s*truncate on table public\.deposit_requests from authenticated/i, `${label}: authenticated write revoke missing`)
    assert.match(sqlText, /grant select,\s*insert on table public\.deposit_requests to authenticated/i, `${label}: authenticated select/insert grant missing`)
    assert.match(sqlText, /create policy deposit_select_own on public\.deposit_requests[\s\S]*using\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s*\)/i, `${label}: deposit_select_own policy missing`)
    assert.match(sqlText, /create policy deposit_insert_own on public\.deposit_requests[\s\S]*with check\s*\(\s*user_id\s*=\s*auth\.uid\(\)\s+and status\s*=\s*'pending'\s+and reviewed_at is null\s+and reviewer_id is null\s+and admin_note is null\s+and amount_paisa\s*>\s*0\s*\)/i, `${label}: strict deposit_insert_own policy missing`)
    assert.match(sqlText, /create policy admin_select_deposit_requests on public\.deposit_requests[\s\S]*using\s*\(\s*public\.is_admin\(\)\s*\)/i, `${label}: admin_select_deposit_requests policy missing`)
    assert.match(sqlText, /drop policy if exists admin_all_deposit_requests on public\.deposit_requests/i, `${label}: legacy admin_all_deposit_requests drop missing`)

    // Verify no permissive USING (true) or WITH CHECK (true) exists on deposit_requests
    assert.doesNotMatch(sqlText, /on public\.deposit_requests[\s\S]{0,160}(using|with check)\s*\(\s*true\s*\)/i, `${label}: overly permissive policy on deposit_requests`)

    // Verify atomic SECURITY DEFINER admin_review_deposit_request implementation
    assert.match(sqlText, /create or replace function public\.admin_review_deposit_request\s*\(\s*p_request_id uuid,\s*p_approved boolean,\s*p_admin_note text default null\s*\)[\s\S]*security definer\s+set search_path = public/i, `${label}: admin_review_deposit_request must be SECURITY DEFINER with search_path = public`)
    assert.match(sqlText, /admin_review_deposit_request[\s\S]*if not public\.is_admin\(\) then\s+raise exception 'admin_required'/i, `${label}: admin_review_deposit_request must enforce is_admin()`)
    assert.match(sqlText, /admin_review_deposit_request[\s\S]*from public\.deposit_requests[\s\S]*where id = p_request_id[\s\S]*for update/i, `${label}: admin_review_deposit_request must lock deposit row FOR UPDATE`)
    assert.match(sqlText, /admin_review_deposit_request[\s\S]*if v_req\.status <> 'pending' then\s+raise exception 'request_already_processed'/i, `${label}: admin_review_deposit_request must prevent re-processing`)
    assert.match(sqlText, /admin_review_deposit_request[\s\S]*'deposit:' \|\| v_req\.id::text/i, `${label}: ledger idempotency_key missing`)
    assert.match(sqlText, /admin_review_deposit_request[\s\S]*update public\.deposit_requests[\s\S]*set status = 'approved'/i, `${label}: approved status update missing`)
    assert.match(sqlText, /admin_review_deposit_request[\s\S]*revoke all on function public\.admin_review_deposit_request[\s\S]*grant execute on function public\.admin_review_deposit_request/i, `${label}: RPC execute permissions missing`)
  }
  console.log('PASS [Dep-3]: SQL privilege, strict RLS, row-locked atomic RPC & schema parity verified')

  // ---------------------------------------------------------------------------
  // 4. Client Code Security & Parity Invariants
  // ---------------------------------------------------------------------------
  const walletSrc = fs.readFileSync(path.join(root, 'src/pages/Wallet.tsx'), 'utf8')
  const adminAppSrc = fs.readFileSync(path.join(root, 'src/pages/AdminApp.tsx'), 'utf8')
  const pwaAdminJs = fs.readFileSync(path.join(root, 'public/admin-app/app.js'), 'utf8')
  const androidAdminJs = fs.readFileSync(path.join(root, 'admin-android-source/www/app.js'), 'utf8')
  const pwaAdminHtml = fs.readFileSync(path.join(root, 'public/admin-app/index.html'), 'utf8')
  const androidAdminHtml = fs.readFileSync(path.join(root, 'admin-android-source/www/index.html'), 'utf8')

  // Zero client-side deposit_requests updates anywhere in frontend/admin apps
  for (const [label, src] of [
    ['src/pages/Wallet.tsx', walletSrc],
    ['src/pages/AdminApp.tsx', adminAppSrc],
    ['public/admin-app/app.js', pwaAdminJs],
    ['admin-android-source/www/app.js', androidAdminJs],
  ]) {
    assert.doesNotMatch(
      src,
      /from\(\s*['"]deposit_requests['"]\s*\)\s*\.update\s*\(/,
      `${label} must NOT perform direct client-side deposit_requests.update()`
    )
    assert.doesNotMatch(src, /window\.alert\s*\(/, `${label} must not call window.alert`)
    assert.doesNotMatch(src, /window\.open\s*\(/, `${label} must not call window.open`)
  }

  // User Wallet checks
  assert.match(walletSrc, /validateDepositSubmission\(/, 'Wallet.tsx must use validateDepositSubmission')
  assert.match(walletSrc, /formatDepositErrorMessage\(/, 'Wallet.tsx must sanitize errors with formatDepositErrorMessage')
  assert.match(walletSrc, /if \(depositBusy\) return/, 'Wallet.tsx must guard against double submission')
  assert.match(walletSrc, /Deposit Request জমা হয়েছে।/, 'Wallet.tsx must show required Bangla success message')

  // Admin App React checks
  assert.match(adminAppSrc, /supabase\.rpc\('admin_review_deposit_request'/, 'AdminApp.tsx must call admin_review_deposit_request RPC')
  assert.match(adminAppSrc, /if \(!supabase \|\| busy\) return/, 'AdminApp.tsx must guard against concurrent/duplicate review')
  assert.match(adminAppSrc, /isDevInspectActive && !adminProfile/, 'AdminApp.tsx must guard Preview Mode before reviewing deposit')
  assert.match(adminAppSrc, /depositStatusFilter/, 'AdminApp.tsx must expose Pending/Approved/Rejected/All filters')

  // Standalone Admin PWA & Android Admin APK parity checks
  for (const [label, jsSrc, htmlSrc] of [
    ['public/admin-app', pwaAdminJs, pwaAdminHtml],
    ['admin-android-source/www', androidAdminJs, androidAdminHtml],
  ]) {
    assert.match(jsSrc, /rpc\('admin_review_deposit_request'/, `${label}/app.js must review deposits via admin_review_deposit_request RPC`)
    assert.match(jsSrc, /formatDepositErr\(/, `${label}/app.js must sanitize deposit errors`)
    assert.match(jsSrc, /if\s*\(\s*!sb\s*\|\|\s*depositBusy\s*\)\s*return/, `${label}/app.js must guard against duplicate review clicks`)
    assert.match(jsSrc, /openDepositRejectModal/, `${label}/app.js must support rejection reason modal`)
    assert.match(htmlSrc, /id="depositFilters"/, `${label}/index.html must include deposit status filters`)
    assert.match(htmlSrc, /id="actionModal"/, `${label}/index.html must include #actionModal for rejection reason input`)
  }

  console.log('PASS [Dep-4]: Client RPC-only review, double-submit guards, error sanitization & Admin parity verified')
} finally {
  await viteLoader.close()
}

console.log('\nALL DEPOSIT / ADD MONEY & ADMIN APPROVAL VERIFICATION CHECKS PASSED.')
