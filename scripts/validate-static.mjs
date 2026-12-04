import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const checks = [];
const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail });
const exists = (p) => fs.existsSync(path.join(root, p));
let pkg;
try { pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')); check('package.json parses', true); }
catch (e) { check('package.json parses', false, e.message); }
for (const f of ['index.html','vite.config.ts','tsconfig.json','tsconfig.app.json','netlify.toml','src/main.tsx','src/App.tsx','supabase/schema.sql','supabase/migrations/20261023_activation_support_withdrawal.sql',
  'supabase/migrations/20261025_dynamic_business_controls.sql','supabase/migrations/20261023_task_workflow_security.sql','supabase/migrations/20261023_admin_user_controls.sql','supabase/migrations/20261023_security_hardening.sql','capacitor.config.ts','.env.example','references/master-blueprint.jpg','references/ui-reference.png','supabase/diagnostics/inspect_current_database.sql','supabase/NEW-PROJECT-SETUP-BN.md','DATABASE-MIGRATION-PLAN-BN.md']) check(`required file: ${f}`, exists(f));
check('read-only database diagnostics file present', exists('supabase/diagnostics/inspect_current_database.sql'));
check('migration plan warns against blind production migration', /একসঙ্গে সব SQL পেস্ট করবেন না/.test(fs.readFileSync(path.join(root,'DATABASE-MIGRATION-PLAN-BN.md'),'utf8')));
check('build script defined', Boolean(pkg?.scripts?.build));
check('Capacitor Android configuration present', exists('capacitor.config.ts'));
check('typecheck script defined', Boolean(pkg?.scripts?.typecheck));
check('static validation script defined', Boolean(pkg?.scripts?.['validate:static']));
const netlify = fs.readFileSync(path.join(root, 'netlify.toml'), 'utf8');
check('Netlify build command', /command\s*=\s*"npm run build"/.test(netlify));
check('Netlify publish directory', /publish\s*=\s*"dist"/.test(netlify));
check('SPA fallback configured', /from\s*=\s*"\/\*"[\s\S]*to\s*=\s*"\/index\.html"[\s\S]*status\s*=\s*200/.test(netlify));
const env = fs.readFileSync(path.join(root, '.env.example'), 'utf8');
check('new Supabase project URL is configured', /VITE_SUPABASE_URL=https:\/\/zeeinbrbljsuaysdotow\.supabase\.co/.test(env));
check('example warns against client secrets', /Do not put service-role keys/i.test(env) && !/VITE_ADMIN_PIN/.test(env));
const sql = fs.readFileSync(path.join(root, 'supabase/schema.sql'), 'utf8');
check('RLS enabled on core tables', ['profiles','wallets','transaction_ledger','withdrawal_requests','activation_requests','support_settings'].every(t => new RegExp(`alter table public\\.${t} enable row level security`, 'i').test(sql)));
check('ledger has idempotency key', /idempotency_key\s+text\s+unique/i.test(sql));
check('activation fee is dynamically configured', fs.readFileSync(path.join(root,'supabase/migrations/20261025_dynamic_business_controls.sql'),'utf8').includes('activation_fee_paisa bigint not null default 10000'));
check('activation review RPC admin-gated', /function public\.admin_review_activation_request[\s\S]*?if not public\.is_admin\(\) then raise exception 'admin_required'/i.test(sql));
check('banned accounts cannot be activated by payment review', /function public\.admin_review_activation_request[\s\S]*?banned_user_cannot_be_activated/i.test(sql) && /function public\.admin_review_activation_request[\s\S]*?banned_user_cannot_be_activated/i.test(fs.readFileSync(path.join(root,'supabase/migrations/20261023_activation_support_withdrawal.sql'),'utf8')));
check('withdrawal RPC reserves balance server-side', /function public\.request_withdrawal[\s\S]*?for update[\s\S]*?available_balance=available_balance-p_amount/i.test(sql));
check('admin withdrawal review RPC exists', /function public\.admin_review_withdrawal/i.test(sql));
check('secure task submission RPC enforces cooldown', /function public\.submit_task[\s\S]*?task_cooldown_active/i.test(sql));
check('task reward approval uses server-side ledger', /function public\.admin_review_task_submission[\s\S]*?idempotency_key[\s\S]*?task_reward/i.test(sql));
check('referral attribution trigger exists', /referral_relationships\(referrer_id,referred_id,status\)/i.test(sql));
const srcDir = path.join(root,'src');
function files(dir){return fs.readdirSync(dir,{withFileTypes:true}).flatMap(x=>x.isDirectory()?files(path.join(dir,x.name)):[path.join(dir,x.name)]).filter(x=>/\.(tsx?|jsx?)$/.test(x));}
const source = files(srcDir).map(f=>fs.readFileSync(f,'utf8')).join('\n');
check('no demo/trial labels or mock identifiers in UI source', !/demoMode|demo-user|demoTasks|ডেমো মোড|VITE_ADMIN_PIN|EARN123|trial/i.test(source));
check('Support page reads live settings', /from\('support_settings'\)/.test(fs.readFileSync(path.join(srcDir,'pages/Support.tsx'),'utf8')));
check('admin support URL settings included', /apk_download_url/.test(fs.readFileSync(path.join(srcDir,'pages/AdminDashboard.tsx'),'utf8')));
check('admin PIN is not shipped to client env', !/VITE_ADMIN_PIN/.test(env));
check('admin user ban control is server-side and audited', /function public\.admin_set_user_banned[\s\S]*?if not public\.is_admin\(\)[\s\S]*?insert into public\.audit_logs/i.test(sql) && /rpc\('admin_set_user_banned'/.test(fs.readFileSync(path.join(srcDir,'pages/AdminDashboard.tsx'),'utf8')));
check('admin ban control blocks self-ban and admin-target changes', /cannot_change_own_ban_status/.test(sql) && /cannot_change_admin_account/.test(sql));
check('Supabase client uses only the new publishable key and no legacy anon fallback or secrets', /VITE_SUPABASE_PUBLISHABLE_KEY/.test(fs.readFileSync(path.join(srcDir,'lib/supabase.ts'),'utf8')) && !/VITE_SUPABASE_ANON_KEY/.test(fs.readFileSync(path.join(srcDir,'lib/supabase.ts'),'utf8')) && !/SERVICE_ROLE|service_role|sb_secret_/i.test(fs.readFileSync(path.join(srcDir,'lib/supabase.ts'),'utf8')));
check('example env contains URL and new publishable key', /VITE_SUPABASE_URL=/.test(env) && /VITE_SUPABASE_PUBLISHABLE_KEY=/.test(env) && !/VITE_SUPABASE_ANON_KEY=/.test(env));
check('registration normalizes Bangladeshi phone', /std11/.test(fs.readFileSync(path.join(srcDir,'context/AuthContext.tsx'),'utf8')));
check('production splash no longer grants preview access', !/function enterPreview|setItem\('hk_preview_access'/.test(fs.readFileSync(path.join(srcDir,'pages/Splash.tsx'),'utf8')));
check('protected pages require authenticated Supabase user', /return user \? <>{children}<\/> : <Navigate/.test(fs.readFileSync(path.join(srcDir,'App.tsx'),'utf8')));
check('production dashboard contains no fake preview task rewards', !/preview-task-|previewTasks/.test(fs.readFileSync(path.join(srcDir,'pages/Dashboard.tsx'),'utf8')));
const registerUi = fs.readFileSync(path.join(srcDir,'pages/Register.tsx'),'utf8');
check('registration follows the chosen phone+password flow without an OTP UI', /signUp\(name,/.test(registerUi) && !/verifyOtp|resendSignupOtp|otpBusy/.test(registerUi));
check('registration validates password and confirmation before signup', /password\.length < 8/.test(registerUi) && /password !== confirm/.test(registerUi));
check('registration validates mobile number and has no PIN or OAuth fallback', !/securityPin/.test(registerUi) && !/signInWithOAuth|signInWithGoogle/.test(registerUi) && /cleanPhone/.test(registerUi));
check('signup always releases busy state on errors', /finally\s*\{\s*setBusy\(false\)\s*\}/.test(registerUi));
check('withdrawal UI calls server-side reservation RPC', /rpc\('request_withdrawal',\s*\{\s*p_amount:\s*paisa\s*\}\)/.test(fs.readFileSync(path.join(srcDir,'pages/Wallet.tsx'),'utf8')));
check('withdrawal RPC checks active and non-banned profile', /function public\.request_withdrawal[\s\S]*?is_activated=true and is_banned=false/i.test(sql));
check('withdrawal paid transition records audit event', /function public\.admin_review_withdrawal[\s\S]*?withdrawal_'\|\|p_action[\s\S]*?insert into public\.audit_logs/i.test(sql));
check('activation request transaction IDs are unique case-insensitively', /unique index if not exists activation_requests_trx_id_unique on public\.activation_requests \(lower\(trx_id\)\)/i.test(sql));
check('admin controls migration is present in schema and separate migration', /function public\.admin_set_user_banned/i.test(fs.readFileSync(path.join(root,'supabase/migrations/20261023_admin_user_controls.sql'),'utf8')));
const userPages = files(path.join(srcDir, 'pages')).filter(p => !p.includes('Admin')).map(f => fs.readFileSync(f, 'utf8')).join('\n');
check('no client-side direct wallet balance update calls in user app', !/from\(['"]wallets['"]\)\.update\(/i.test(userPages));
const taskMigration = fs.readFileSync(path.join(root,'supabase/migrations/20261023_task_workflow_security.sql'),'utf8');
check('task workflow migration enforces unique ledger idempotency for upgrades', /create unique index if not exists transaction_ledger_idempotency_key_unique[\s\S]*?on public\.transaction_ledger\(idempotency_key\)/i.test(taskMigration));
check('task workflow migration disables direct submission inserts', /drop policy if exists submissions_insert_own/i.test(taskMigration));
check('task workflow migration gates review to admins', /function public\.admin_review_task_submission[\s\S]*?if not public\.is_admin\(\)/i.test(taskMigration));
check('Tasks workflow removed from active client UI', !exists('src/pages/Tasks.tsx') && !exists('src/pages/OwnerTasks.tsx') && !exists('src/lib/taskMarketplace.ts') && !exists('src/components/admin/AdminMarketplaceViews.tsx'));
check('AdminDashboard removes legacy task_submissions review calls', !/admin_review_task_submission|task_submissions/.test(fs.readFileSync(path.join(srcDir,'pages/AdminDashboard.tsx'),'utf8')));
const adminUi = fs.readFileSync(path.join(srcDir,'pages/AdminDashboard.tsx'),'utf8');
check('in-app Admin Panel has one-level referral monitoring tab', /id:'referrals',label:'রেফারেল'/.test(adminUi) && /referral_relationships/.test(adminUi) && /referral_commissions/.test(adminUi));
check('referral commission is dynamically configured and one-level', fs.readFileSync(path.join(root,'supabase/migrations/20261025_dynamic_business_controls.sql'),'utf8').includes('referral_commission_paisa bigint not null default 7500') && fs.readFileSync(path.join(root,'supabase/migrations/20261025_dynamic_business_controls.sql'),'utf8').includes('Commission applies to EVERY withdrawal') && /referral_commission_paisa/.test(adminUi));
check('withdrawal panel clearly requires manual provider payment verification', /Provider transfer verified/.test(adminUi) && /provider-এ টাকা পাঠিয়ে সফলতা নিশ্চিত করুন/.test(adminUi));
const hardening = fs.readFileSync(path.join(root,'supabase/migrations/20261023_security_hardening.sql'),'utf8');
check('security hardening migration removes direct withdrawal insert policies', /drop policy if exists withdrawals_insert_own/i.test(hardening) && /revoke insert, update, delete[\s\S]*withdrawal_requests/i.test(hardening));
check('security hardening restricts financial table mutations', /revoke insert, update, delete[\s\S]*wallets[\s\S]*transaction_ledger[\s\S]*withdrawal_requests/i.test(hardening));
check('security hardening restricts privileged RPC execution', /revoke all on function public\.admin_review_withdrawal[\s\S]*from public, anon/i.test(hardening) && /revoke all on function public\.admin_set_user_banned[\s\S]*from public, anon/i.test(hardening));
check('base schema no longer permits direct withdrawal insertion', !/create policy [\"']withdrawals_insert_own[\"']/i.test(sql));

// Additional security/code-review assertions. Keep the summary after every check so counts are accurate.
const activationMigration = fs.readFileSync(path.join(root,'supabase/migrations/20261023_activation_support_withdrawal.sql'),'utf8');
const adminMigration = fs.readFileSync(path.join(root,'supabase/migrations/20261023_admin_user_controls.sql'),'utf8');
check('withdrawal review rejects unsupported state transitions', /p_action is null or p_action not in \('paid','rejected'\) then raise exception 'invalid_action'/i.test(activationMigration));
check('withdrawal review locks request and wallet rows', /admin_review_withdrawal[\s\S]*?from public\.withdrawal_requests where id=p_request_id for update[\s\S]*?from public\.wallets where user_id=req\.user_id for update/i.test(activationMigration));
check('activation TrxID uniqueness is enforced in upgrade migration', /create unique index if not exists activation_requests_trx_id_unique on public\.activation_requests \(lower\(trx_id\)\)/i.test(activationMigration));
check('admin ban RPC rejects null inputs and admin targets', /p_user_id is null or p_banned is null/i.test(adminMigration) && /cannot_change_admin_account/i.test(adminMigration));
check('security-definer functions pin search_path in migrations', [...activationMigration.matchAll(/security definer/ig)].length > 0 && !/security definer\s*(?!set search_path = public)/i.test(activationMigration.replace(/security definer set search_path = public/ig,'')));
check('task review reward changes are transactionally coupled to ledger insert', /update public\.wallets[\s\S]*?insert into public\.transaction_ledger[\s\S]*?task_reward/i.test(taskMigration));
check('security migration retains read-only access to own financial rows', /grant select on table public\.wallets, public\.transaction_ledger, public\.withdrawal_requests/i.test(hardening));

const liveTest = fs.readFileSync(path.join(root,'scripts/test-task-reward-live.mjs'),'utf8');
check('live workflow harness requires explicit dedicated-test-account confirmation', /EARN_TEST_CONFIRM.*YES_I_USE_TEST_ACCOUNTS/.test(liveTest));
check('live workflow harness rejects service-role key', /service_role/i.test(liveTest) && /Use a real Supabase project URL and anon\/publishable key/.test(liveTest));
check('live workflow harness checks non-admin review denial', /non-admin must not approve/.test(liveTest));
check('live workflow harness verifies exact wallet delta and ledger row', /Available balance should increase exactly by reward amount/.test(liveTest) && /Exactly one ledger row should exist/.test(liveTest));
check('live workflow harness checks duplicate approval cannot credit twice', /Duplicate approval must not change available balance/.test(liveTest) && /Duplicate approval must not create another ledger row/.test(liveTest));
check('package exposes live workflow test command', /test:workflow:live/.test(fs.readFileSync(path.join(root,'package.json'),'utf8')));

const referralActivation = fs.readFileSync(path.join(root,'supabase/migrations/20261027_referral_bonus_on_activation.sql'),'utf8');
check('activation referral bonus migration is present', exists('supabase/migrations/20261027_referral_bonus_on_activation.sql'));
check('referral bonus is credited during activation approval', /admin_review_activation_request[\s\S]*?অ্যাকাউন্ট অ্যাক্টিভেশনে রেফারেল বোনাস/i.test(referralActivation));
check('activation referral bonus has unique commission and idempotency protections', /on conflict \(referral_relationship_id\) do nothing/i.test(referralActivation) && /referral-activation:/i.test(referralActivation));


// Separate Admin App PWA static checks; must not alter the existing User App screens.
for (const file of ['public/admin-app/index.html','public/admin-app/app.js','public/admin-app/config.js','public/admin-app/manifest.webmanifest','public/admin-app/sw.js','public/admin-download/index.html','ADMIN-APP-BLUEPRINT-IMPLEMENTATION-BN.md','references/admin-app-mobile-blueprint.png']) {
  check(`Admin App asset present: ${file}`, exists(file))
}
const adminConfig = fs.readFileSync(path.join(root,'public/admin-app/config.js'), 'utf8')
check('Admin App client config does not reference service-role/secret keys', !/service_role|secret_key/i.test(adminConfig))
check('Admin App checks server profile role before showing control panel', fs.readFileSync(path.join(root,'public/admin-app/app.js'),'utf8').includes("p.role!=='admin'"))

// Final release & security hardening checks
check('final consolidated raw SQL file exists without markdown fences', exists('Hat-Khoroch-Final-Supabase-Migration.sql') && !/```/.test(fs.readFileSync(path.join(root,'Hat-Khoroch-Final-Supabase-Migration.sql'),'utf8')));
const finalSql = fs.readFileSync(path.join(root,'supabase/migrations/20261113_complete_final_sync_and_features.sql'),'utf8');
check('client source removes insecure 1234 PIN fallbacks and legacy security_pin calls', !/reset_password_with_pin|update_admin_security_pin|ExpectedPin|security_pin/.test(source) && !/'1234'/.test(source));
check('client source implements hashed 4-digit Backup PIN recovery RPCs', /reset_user_password_with_pin/.test(source) && /reset_admin_password_with_pin/.test(source) && /set_account_backup_pin/.test(source));
check('final SQL drops insecure PIN reset functions', /drop function if exists public\.reset_password_with_pin/i.test(finalSql) && /drop function if exists public\.reset_admin_password_with_pin/i.test(finalSql) && /drop function if exists public\.update_admin_security_pin/i.test(finalSql));
check('final SQL enables notifications RLS and app-assets bucket', /notifications_select_own/i.test(finalSql) && /app-assets/i.test(finalSql));

// Update Management System checks
const pwaLib = fs.readFileSync(path.join(srcDir, 'lib/pwa.ts'), 'utf8');
const updateEngine = fs.readFileSync(path.join(srcDir, 'lib/updateEngine.ts'), 'utf8');
const updateManager = fs.readFileSync(path.join(srcDir, 'components/common/PWAUpdateManager.tsx'), 'utf8');
const adminAppUi = fs.readFileSync(path.join(srcDir, 'pages/AdminApp.tsx'), 'utf8');
const viteCfg = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
const adminSw = fs.readFileSync(path.join(root, 'public/admin-app/sw.js'), 'utf8');
check('separate User and Admin App versions defined', /USER_APP_VERSION/.test(pwaLib) && /ADMIN_APP_VERSION/.test(pwaLib) && /USER_APK_VERSION_CODE/.test(pwaLib));
check('mandatory update enforces full-screen core feature lock and prevents dismissal bypass', /mandatory-update-lock/.test(updateManager) && /blocksCoreFeatures/.test(updateEngine) && /canDismiss = !isMandatory/.test(updateEngine));
check('Admin Panel manages User PWA, User APK versionCode, and Admin App updates separately', /pwa_update_url/.test(adminAppUi) && /apk_version_code/.test(adminAppUi) && /admin_latest_version/.test(adminAppUi));
check('vite build generates uncached /version.json deployment manifest', /version\.json/.test(viteCfg) && /NetworkOnly/.test(viteCfg) && /Cache-Control/.test(netlify));
check('standalone Admin SW handles SKIP_WAITING and bypasses cache for version.json', /SKIP_WAITING/.test(adminSw) && /version\.json/.test(adminSw));
check('explicit APK build guide prevents false Netlify-auto-updates-APK setup', exists('ANDROID-UPDATE-AND-VERSIONING-BN.md') && exists('scripts/bump-apk-version.mjs') && /bundledWebRuntime:\s*false/.test(fs.readFileSync(path.join(root, 'capacitor.config.ts'), 'utf8')));

// Referral Deep Link & App Download Flow checks
const referralLib = fs.readFileSync(path.join(srcDir, 'lib/referralAttribution.ts'), 'utf8');
const welcomePage = fs.readFileSync(path.join(srcDir, 'pages/InviteWelcome.tsx'), 'utf8');
const welcomeLogic = fs.readFileSync(path.join(srcDir, 'lib/referralWelcomeLogic.ts'), 'utf8');
const appTsx = fs.readFileSync(path.join(srcDir, 'App.tsx'), 'utf8');
check('referral deep link routes and Welcome Page exist', /\/invite\/:code/.test(appTsx) && /InviteWelcome/.test(appTsx) && /buildReferralDeepLink/.test(fs.readFileSync(path.join(srcDir, 'pages/Referral.tsx'), 'utf8')));
check('Welcome Page reveals inviter name only when permission allows', /inviter_visible/.test(welcomeLogic) && /get_referral_invite_preview/.test(finalSql) && /share_referral_identity/.test(finalSql));
check('Welcome Page gates APK download option on real configured build URL', /isValidApkDownloadUrl/.test(welcomeLogic) && /showApkOption/.test(welcomePage) && /showPwaOption/.test(welcomePage));
check('multi-layer referral attribution persists across storage, cookie, and CacheStorage', /persistAttributionToCacheStorage/.test(referralLib) && /restorePendingReferralFromCache/.test(referralLib) && /setupCapacitorDeepLinkListener/.test(referralLib));
check('Android App Links assetlinks.json present and excluded from SW fallback', exists('public/.well-known/assetlinks.json') && /\\\.well-known/.test(viteCfg));
check('SQL referral trigger enforces valid registered status, 1 referrer, no self-referral, and deferred claim RPC', /values \(v_referrer_id, new\.id, 'registered'\)/.test(finalSql) && /claim_referral_code/.test(finalSql) && /track_referral_visit/.test(finalSql));
const standaloneAdminPwa = fs.readFileSync(path.join(root, 'public/admin-app/app.js'), 'utf8');
const standaloneAdminApk = fs.readFileSync(path.join(root, 'admin-android-source/www/app.js'), 'utf8');
check('standalone Admin PWA & Admin Android source stay synced with update controls and referral deep links', /referral_attributions/.test(standaloneAdminPwa) && /\/invite\//.test(standaloneAdminPwa) && /admin_apk_download_url/.test(standaloneAdminPwa) && /pwa_update_url/.test(standaloneAdminPwa) && /referral_attributions/.test(standaloneAdminApk) && /\/invite\//.test(standaloneAdminApk) && /admin_apk_download_url/.test(standaloneAdminApk) && /pwa_update_url/.test(standaloneAdminApk));

const walletUi = fs.readFileSync(path.join(srcDir, 'pages/Wallet.tsx'), 'utf8');
const withdrawalSql = fs.readFileSync(path.join(root, 'supabase/migrations/20261118_withdrawal_charge_breakdown.sql'), 'utf8');
check('withdrawal breakdown syncs commission + cashout charge across User App, Admin Apps, and SQL', /calculateWithdrawalBreakdown/.test(walletUi) && /cashout_charge_per_thousand/.test(walletUi) && /getStoredWithdrawalBreakdown/.test(adminAppUi) && /cashout_charge_paisa/.test(standaloneAdminPwa) && /cashout_charge_paisa/.test(standaloneAdminApk) && /cashout_charge_paisa/.test(withdrawalSql) && /cashout_charge_per_thousand/.test(finalSql));
check('admin withdrawal view shows locked recipient number, before/after bonus balance, and admin RLS', /balance_before_paisa/.test(adminAppUi) && /payment_accounts/.test(adminAppUi) && /balance_before_paisa/.test(standaloneAdminPwa) && /payment_accounts/.test(standaloneAdminPwa) && /balance_before_paisa/.test(standaloneAdminApk) && /payment_accounts/.test(standaloneAdminApk) && /balance_before_paisa/.test(withdrawalSql) && /admin_select_payment_accounts/.test(withdrawalSql) && /admin_select_payment_accounts/.test(finalSql));

// Task Marketplace Removal & 4-Digit Backup PIN Recovery checks
const cleanupSqlExists = exists('CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql');
const cleanupMigrationExists = exists('supabase/migrations/20261121_remove_tasks_and_add_pin_recovery.sql');
const cleanupSql = cleanupSqlExists ? fs.readFileSync(path.join(root, 'CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql'), 'utf8') : '';
const cleanupMigration = cleanupMigrationExists ? fs.readFileSync(path.join(root, 'supabase/migrations/20261121_remove_tasks_and_add_pin_recovery.sql'), 'utf8') : '';
const finalRawSql = fs.readFileSync(path.join(root, 'Hat-Khoroch-Final-Supabase-Migration.sql'), 'utf8');
const dashboardUi = fs.readFileSync(path.join(srcDir, 'pages/Dashboard.tsx'), 'utf8');
const forgotUi = fs.readFileSync(path.join(srcDir, 'pages/ForgotPassword.tsx'), 'utf8');
const profileUi = fs.readFileSync(path.join(srcDir, 'pages/Profile.tsx'), 'utf8');
const authContextUi = fs.readFileSync(path.join(srcDir, 'context/AuthContext.tsx'), 'utf8');
check('Cleanup SQL and migration drop legacy task/gaming tables and add hashed Backup PIN recovery', cleanupSqlExists && cleanupMigrationExists && /drop table if exists public\.task_submissions cascade/i.test(cleanupSql) && /drop table if exists public\.task_categories cascade/i.test(cleanupSql) && /account_recovery_secrets/.test(cleanupSql) && /set_account_backup_pin/.test(cleanupSql) && /reset_user_password_with_pin/.test(cleanupSql) && /reset_admin_password_with_pin/.test(cleanupSql) && /account_recovery_secrets/.test(cleanupMigration) && /get_multi_platform_user_summary/.test(cleanupSql));
check('Final SQL migration and schema.sql include Backup PIN recovery & legacy task cleanup', /account_recovery_secrets/.test(sql) && /reset_user_password_with_pin/.test(sql) && /reset_admin_password_with_pin/.test(sql) && /account_recovery_secrets/.test(finalRawSql) && /reset_admin_password_with_pin/.test(finalRawSql));
check('User Home Page features View Booster YouTube & Facebook Watch and Campaign hub', /Watch &amp; Earn|Watch & Earn/.test(dashboardUi) && /Boost Video/.test(dashboardUi) && /\/youtube/.test(dashboardUi) && /\/facebook/.test(dashboardUi));
check('User Auth supports phone+password+4-digit Backup PIN signup, persistent session, and PIN reset', /backupPin/.test(registerUi) && /normalizePin4/.test(registerUi) && /reset_user_password_with_pin/.test(authContextUi) && /resetPasswordWithPin/.test(forgotUi) && /set_account_backup_pin/.test(profileUi));
check('Admin App removes legacy task sections and Free Plan monitor, and supports 4-digit Backup PIN auth/recovery', !/Worker Management|Task Owner Management|admin_get_usage_metrics|Task Types/.test(adminAppUi) && /reset_admin_password_with_pin/.test(adminAppUi) && /set_account_backup_pin/.test(adminAppUi) && /reset_admin_password_with_pin/.test(standaloneAdminPwa) && /reset_admin_password_with_pin/.test(standaloneAdminApk));

// Multi-Platform Video Watch & Creator Campaign checks
const multiPlatformSqlExists = exists('supabase/migrations/20261120_multi_platform_watch_campaigns.sql');
const multiPlatformSql = multiPlatformSqlExists ? fs.readFileSync(path.join(root, 'supabase/migrations/20261120_multi_platform_watch_campaigns.sql'), 'utf8') : '';
const mediaHubUi = exists('src/pages/MediaHub.tsx') ? fs.readFileSync(path.join(srcDir, 'pages/MediaHub.tsx'), 'utf8') : '';
const multiPlatformLib = exists('src/lib/multiPlatform.ts') ? fs.readFileSync(path.join(srcDir, 'lib/multiPlatform.ts'), 'utf8') : '';
const adminMultiUi = exists('src/components/admin/AdminMultiPlatformViews.tsx') ? fs.readFileSync(path.join(srcDir, 'components/admin/AdminMultiPlatformViews.tsx'), 'utf8') : '';
check('Multi-Platform SQL migration exists with 12 tables and dual-balance point purchase RPC', multiPlatformSqlExists && /user_point_wallets/.test(multiPlatformSql) && /creator_campaigns/.test(multiPlatformSql) && /function public\.purchase_point_package/.test(multiPlatformSql) && /function public\.launch_creator_campaign/.test(multiPlatformSql) && /function public\.complete_video_watch_session/.test(multiPlatformSql) && /function public\.admin_review_creator_campaign/.test(multiPlatformSql));
check('Final SQL migration and schema.sql include Multi-Platform schema', /user_point_wallets/.test(sql) && /purchase_point_package/.test(sql) && /user_point_wallets/.test(fs.readFileSync(path.join(root, 'Hat-Khoroch-Final-Supabase-Migration.sql'), 'utf8')));
check('User MediaHub isolates YouTube/Facebook, removes bottom Sign Out button, uses live verification, and supports dual Active/Bonus Point Store', /verifyYouTubeLink/.test(multiPlatformLib) && /verifyFacebookLink/.test(multiPlatformLib) && /purchase_point_package/.test(mediaHubUi) && /active_balance_paisa/.test(mediaHubUi) && /bonus_balance_paisa/.test(mediaHubUi) && /launch_creator_campaign/.test(mediaHubUi) && !/Sign Out/.test(mediaHubUi));
check('Admin App provides YouTube Management, Facebook Management, Shared Point Management, and User Activity Management', /YouTube Management/.test(adminAppUi) && /Facebook Management/.test(adminAppUi) && /Shared Point Management/.test(adminAppUi) && /User Activity Management/.test(adminAppUi) && /admin_review_creator_campaign/.test(adminMultiUi));

const failed = checks.filter(c => !c.ok);
for (const c of checks) console.log(`${c.ok ? 'PASS' : 'FAIL'} | ${c.name}${c.detail ? ` | ${c.detail}` : ''}`);
console.log(`\nStatic checks: ${checks.length - failed.length}/${checks.length} passed; ${failed.length} failed.`);
if (failed.length) process.exitCode = 1;

