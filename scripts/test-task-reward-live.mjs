/**
 * Live integration test for task submission -> admin approval -> wallet/ledger.
 * Requires dedicated Supabase test accounts and a dedicated active test task.
 * This mutates the test user's wallet and creates permanent DB rows; never use production accounts.
 */
import assert from 'node:assert/strict'
import { createClient } from '@supabase/supabase-js'

const required = [
  'EARN_TEST_SUPABASE_URL', 'EARN_TEST_SUPABASE_ANON_KEY',
  'EARN_TEST_USER_PHONE', 'EARN_TEST_USER_PASSWORD',
  'EARN_TEST_ADMIN_PHONE', 'EARN_TEST_ADMIN_PASSWORD',
  'EARN_TEST_TASK_ID', 'EARN_TEST_CONFIRM',
]
const missing = required.filter((key) => !process.env[key])
if (missing.length) {
  console.error(`Missing required test environment variables: ${missing.join(', ')}`)
  process.exit(2)
}
if (process.env.EARN_TEST_CONFIRM !== 'YES_I_USE_TEST_ACCOUNTS') {
  console.error('Safety stop: set EARN_TEST_CONFIRM=YES_I_USE_TEST_ACCOUNTS only for dedicated test accounts.')
  process.exit(2)
}
const url = process.env.EARN_TEST_SUPABASE_URL
const key = process.env.EARN_TEST_SUPABASE_ANON_KEY
if (!url.startsWith('https://') || url.includes('YOUR_PROJECT') || /service_role/i.test(key)) {
  console.error('Use a real Supabase project URL and anon/publishable key. Never use service_role here.')
  process.exit(2)
}
const user = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
const fail = (message) => { throw new Error(message) }

async function login(client, phone, password, label) {
  const { data, error } = await client.auth.signInWithPassword({ phone, password })
  if (error || !data.user) fail(`${label} login failed: ${error?.message ?? 'no user returned'}`)
  return data.user
}
async function readWallet(userId) {
  const { data, error } = await admin.from('wallets').select('available_balance,lifetime_earnings').eq('user_id', userId).single()
  if (error || !data) fail(`Wallet read failed: ${error?.message ?? 'no wallet row'}`)
  return data
}

try {
  const testUser = await login(user, process.env.EARN_TEST_USER_PHONE, process.env.EARN_TEST_USER_PASSWORD, 'Test user')
  const adminUser = await login(admin, process.env.EARN_TEST_ADMIN_PHONE, process.env.EARN_TEST_ADMIN_PASSWORD, 'Test admin')
  assert.notEqual(testUser.id, adminUser.id, 'Test user and admin must be different accounts')
  const { data: profile, error: profileError } = await user.from('profiles').select('is_activated,is_banned,role').eq('id', testUser.id).single()
  if (profileError || !profile) fail(`Test profile read failed: ${profileError?.message ?? 'no profile'}`)
  assert.equal(profile.is_activated, true, 'Test user must be activated')
  assert.equal(profile.is_banned, false, 'Test user must not be banned')
  assert.equal(profile.role, 'user', 'Test account must be a regular user')
  const { data: adminProfile, error: adminProfileError } = await admin.from('profiles').select('role').eq('id', adminUser.id).single()
  if (adminProfileError || adminProfile?.role !== 'admin') fail('Admin test account does not have the server-side admin role')

  const { data: task, error: taskError } = await user.from('tasks')
    .select('id,title,reward_amount,cooldown_hours').eq('is_active', true)
    .eq('id', process.env.EARN_TEST_TASK_ID).single()
  if (taskError || !task) fail(`Could not load the dedicated active test task: ${taskError?.message ?? 'no task'}`)
  const before = await readWallet(testUser.id)

  const { data: submissionId, error: submitError } = await user.rpc('submit_task', { p_task_id: task.id })
  if (submitError || !submissionId) fail(`submit_task failed: ${submitError?.message ?? 'no submission id'}`)
  const { data: pending, error: pendingError } = await user.from('task_submissions').select('id,status,user_id,task_id').eq('id', submissionId).single()
  if (pendingError || !pending) fail(`Submission read failed: ${pendingError?.message ?? 'no submission'}`)
  assert.equal(pending.status, 'submitted')
  assert.equal(pending.user_id, testUser.id)
  assert.equal(pending.task_id, task.id)

  const { error: nonAdminError } = await user.rpc('admin_review_task_submission', {
    p_submission_id: submissionId, p_approve: true, p_note: 'negative test: non-admin',
  })
  assert.ok(nonAdminError, 'A non-admin must not approve a task submission')
  const { error: approveError } = await admin.rpc('admin_review_task_submission', {
    p_submission_id: submissionId, p_approve: true, p_note: 'automated test approval',
  })
  if (approveError) fail(`Admin approval failed: ${approveError.message}`)

  const { data: approved, error: approvedError } = await user.from('task_submissions').select('status').eq('id', submissionId).single()
  if (approvedError || approved?.status !== 'approved') fail(`Submission did not reach approved state: ${approvedError?.message ?? approved?.status}`)
  const after = await readWallet(testUser.id)
  assert.equal(Number(after.available_balance), Number(before.available_balance) + Number(task.reward_amount), 'Available balance should increase exactly by reward amount')
  assert.equal(Number(after.lifetime_earnings), Number(before.lifetime_earnings) + Number(task.reward_amount), 'Lifetime earnings should increase exactly by reward amount')

  const idempotencyKey = `task-reward:${submissionId}`
  const { data: ledgerRows, error: ledgerError } = await admin.from('transaction_ledger').select('id,amount,transaction_type,idempotency_key,reference_id').eq('idempotency_key', idempotencyKey)
  if (ledgerError) fail(`Ledger verification failed: ${ledgerError.message}`)
  assert.equal(ledgerRows.length, 1, 'Exactly one ledger row should exist for the approved submission')
  assert.equal(ledgerRows[0].transaction_type, 'task_reward')
  assert.equal(Number(ledgerRows[0].amount), Number(task.reward_amount))
  assert.equal(ledgerRows[0].reference_id, submissionId)

  const { error: duplicateError } = await admin.rpc('admin_review_task_submission', {
    p_submission_id: submissionId, p_approve: true, p_note: 'negative test: duplicate approval',
  })
  assert.ok(duplicateError, 'Duplicate approval must be rejected')
  const afterDuplicate = await readWallet(testUser.id)
  assert.equal(Number(afterDuplicate.available_balance), Number(after.available_balance), 'Duplicate approval must not change available balance')
  assert.equal(Number(afterDuplicate.lifetime_earnings), Number(after.lifetime_earnings), 'Duplicate approval must not change lifetime earnings')
  const { count, error: countError } = await admin.from('transaction_ledger').select('id', { count: 'exact', head: true }).eq('idempotency_key', idempotencyKey)
  if (countError) fail(`Duplicate ledger count failed: ${countError.message}`)
  assert.equal(count, 1, 'Duplicate approval must not create another ledger row')

  console.log('PASS | test user and admin login/profile checks')
  console.log('PASS | submit_task creates an owned submitted row')
  console.log('PASS | non-admin approval is denied')
  console.log('PASS | admin approval updates status, wallet and ledger by exact reward amount')
  console.log('PASS | duplicate approval is rejected with no second credit')
  console.log(`RESULT | Live workflow checks passed for test task “${task.title}” (${task.id}), submission ${submissionId}.`)
} catch (error) {
  console.error(`FAIL | ${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
} finally {
  await Promise.all([user.auth.signOut(), admin.auth.signOut()])
}
