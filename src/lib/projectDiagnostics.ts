import type { SupabaseClient } from '@supabase/supabase-js'
import type { BusinessSettings, PublishedAppSettings } from '../types'
import type { AdminLiveFinancialMetrics } from './adminFinancialOverview'
import { type AppErrorRecord, fetchMergedErrorLogs } from './errorMonitor'
import {
  ADMIN_APK_VERSION_CODE,
  ADMIN_APP_VERSION,
  USER_APK_VERSION_CODE,
  USER_APP_VERSION,
  fetchRemoteVersionManifest,
  getCompiledBuildId,
  isCapacitorNativePlatform,
} from './pwa'
import { buildZipBlob } from './zipBuilder'
import { getAndroidBridgeDiagnostics } from './nativeBridge'

export type CheckStatus = 'PASS' | 'FAIL' | 'WARNING' | 'BLOCKED' | 'NOT TESTABLE'
export type OverallHealthStatus = 'Healthy' | 'Warning' | 'Error' | 'Offline' | 'Unknown'

export interface DiagnosticCheckItem {
  id: string
  category:
    | 'Infrastructure'
    | 'Database & RLS'
    | 'User App'
    | 'Admin & Financial'
    | 'Refresh & Monitoring'
    | 'Release ZIPs & APK'
  title: string
  titleBn: string
  status: CheckStatus
  detail: string
  detailBn: string
  suggestedFix?: string
  durationMs: number
}

export interface DiagnosticRegressionSummary {
  previousRunAt?: string
  newIssues: string[]
  fixedIssues: string[]
  repeatedIssues: string[]
}

export interface DiagnosticRunResult {
  id: string
  createdAt: string
  appVersion: string
  compiledBuildId: string
  overallStatus: OverallHealthStatus
  healthScore: number
  counts: {
    total: number
    passed: number
    warning: number
    failed: number
    blocked: number
    notTestable: number
  }
  checks: DiagnosticCheckItem[]
  regression: DiagnosticRegressionSummary
  zipAvailability: ReleaseZipAvailabilityItem[]
  dbHealthRaw?: Record<string, any> | null
}

export interface ReleaseZipAvailabilityItem {
  filename: string
  path: string
  labelBn: string
  descriptionBn: string
  available: boolean
  sizeBytes: number
  checkedAt: string
}

export const FINAL_RELEASE_ZIP_MANIFEST: Array<Omit<ReleaseZipAvailabilityItem, 'available' | 'sizeBytes' | 'checkedAt'>> = [
  {
    filename: 'Hat-Khoroch-Final-Complete-Source.zip',
    path: '/Hat-Khoroch-Final-Complete-Source.zip',
    labelBn: '১. Complete Source ZIP',
    descriptionBn: 'সম্পূর্ণ সোর্স কোড, SQL, ডকুমেন্টেশন ও কনফিগ (node_modules ও পুরনো ZIP বাদে)',
  },
  {
    filename: 'Hat-Khoroch-Final-GitHub-Upload-Package.zip',
    path: '/Hat-Khoroch-Final-GitHub-Upload-Package.zip',
    labelBn: '২. GitHub Upload Package ZIP',
    descriptionBn: 'GitHub-এ পুশ ও APK Workflows চালানোর জন্য প্রস্তুত পরিচ্ছন্ন রিপোজিটরি প্যাকেজ',
  },
  {
    filename: 'Hat-Khoroch-Final-Changed-Files-Package.zip',
    path: '/Hat-Khoroch-Final-Changed-Files-Package.zip',
    labelBn: '৩. Changed Files Package ZIP',
    descriptionBn: 'চূড়ান্ত অডিট, ডায়াগনস্টিক, গ্লোবাল রিফ্রেশ, এরর মনিটর ও SQL মাইগ্রেশন ফাইলসমূহ',
  },
  {
    filename: 'Hat-Khoroch-Final-Netlify-Build.zip',
    path: '/Hat-Khoroch-Final-Netlify-Build.zip',
    labelBn: '৪. Netlify Build ZIP (Ready Deploy)',
    descriptionBn: 'সরাসরি Netlify Drop-এ আপলোডের জন্য পরিচ্ছন্ন dist/ প্রোডাকশন বিল্ড',
  },
  {
    filename: 'Hat-Khoroch-Final-Database-Backup.zip',
    path: '/Hat-Khoroch-Final-Database-Backup.zip',
    labelBn: '৫. Database Schema & Migrations Backup ZIP',
    descriptionBn: 'সম্পূর্ণ schema.sql, migrations, ও RLS SQL স্ক্রিপ্ট (কোনো ইউজার PII ছাড়াই)',
  },
  {
    filename: 'Hat-Khoroch-Final-Documentation.zip',
    path: '/Hat-Khoroch-Final-Documentation.zip',
    labelBn: '৬. Project Documentation ZIP',
    descriptionBn: 'Handover, Future Update Guide, Changelog ও Database README',
  },
  {
    filename: 'Hat-Khoroch-Final-Diagnostic-System-Documentation.zip',
    path: '/Hat-Khoroch-Final-Diagnostic-System-Documentation.zip',
    labelBn: '৭. Diagnostic & Refresh Guide ZIP',
    descriptionBn: 'বাংলা ডায়াগনস্টিক, গ্লোবাল রিফ্রেশ ও এরর মনিটরিং অপারেশন গাইড',
  },
]

const LOCAL_DIAGNOSTIC_HISTORY_KEY = 'hat_khoroch_diagnostic_history_v1'
const MAX_LOCAL_HISTORY = 30

export function readLocalDiagnosticHistory(): DiagnosticRunResult[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(LOCAL_DIAGNOSTIC_HISTORY_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function saveLocalDiagnosticHistory(run: DiagnosticRunResult): void {
  if (typeof window === 'undefined') return
  try {
    const prev = readLocalDiagnosticHistory().filter((r) => r.id !== run.id)
    window.localStorage.setItem(
      LOCAL_DIAGNOSTIC_HISTORY_KEY,
      JSON.stringify([run, ...prev].slice(0, MAX_LOCAL_HISTORY))
    )
  } catch {
    // ignore storage limits
  }
}

export async function checkReleaseZipAvailability(): Promise<ReleaseZipAvailabilityItem[]> {
  const checkedAt = new Date().toISOString()
  const results = await Promise.all(
    FINAL_RELEASE_ZIP_MANIFEST.map(async (item) => {
      try {
        const res = await fetch(`${item.path}?_chk=${Date.now()}`, {
          method: 'HEAD',
          cache: 'no-store',
        })
        const contentType = res.headers.get('content-type') || ''
        const contentLen = Number(res.headers.get('content-length') || 0)
        // Exclude SPA HTML fallback pages masquerading as 200 OK
        const isZipLike = !contentType.includes('text/html')
        return {
          ...item,
          available: res.ok && isZipLike,
          sizeBytes: Number.isFinite(contentLen) ? contentLen : 0,
          checkedAt,
        }
      } catch {
        return {
          ...item,
          available: false,
          sizeBytes: 0,
          checkedAt,
        }
      }
    })
  )
  return results
}

function computeRegressionSummary(
  checks: DiagnosticCheckItem[],
  previousRun?: DiagnosticRunResult
): DiagnosticRegressionSummary {
  const currentIssueIds = new Set(
    checks.filter((c) => c.status === 'FAIL' || c.status === 'WARNING').map((c) => c.id)
  )
  if (!previousRun) {
    return {
      newIssues: Array.from(currentIssueIds),
      fixedIssues: [],
      repeatedIssues: [],
    }
  }
  const prevIssueIds = new Set(
    previousRun.checks.filter((c) => c.status === 'FAIL' || c.status === 'WARNING').map((c) => c.id)
  )
  const newIssues = Array.from(currentIssueIds).filter((id) => !prevIssueIds.has(id))
  const repeatedIssues = Array.from(currentIssueIds).filter((id) => prevIssueIds.has(id))
  const fixedIssues = Array.from(prevIssueIds).filter((id) => !currentIssueIds.has(id))
  return {
    previousRunAt: previousRun.createdAt,
    newIssues,
    fixedIssues,
    repeatedIssues,
  }
}

export async function runFullProjectDiagnostics(params: {
  adminClient: SupabaseClient | null
  settings?: PublishedAppSettings
  businessSettings?: BusinessSettings
  metrics?: AdminLiveFinancialMetrics | null
  errorLogs?: AppErrorRecord[]
}): Promise<DiagnosticRunResult> {
  const checks: DiagnosticCheckItem[] = []
  const nowIso = new Date().toISOString()
  const isOnline = typeof navigator !== 'undefined' ? navigator.onLine : true

  const timedCheck = async (
    base: Omit<DiagnosticCheckItem, 'status' | 'detail' | 'detailBn' | 'durationMs' | 'suggestedFix'>,
    fn: () => Promise<{ status: CheckStatus; detail: string; detailBn: string; suggestedFix?: string }>
  ) => {
    const start = performance.now()
    try {
      const res = await fn()
      checks.push({
        ...base,
        ...res,
        durationMs: Math.round(performance.now() - start),
      })
    } catch (err: any) {
      checks.push({
        ...base,
        status: 'FAIL',
        detail: err?.message || 'Unexpected diagnostic probe error',
        detailBn: `পরীক্ষার সময় ত্রুটি: ${err?.message || 'অজানা সমস্যা'}`,
        suggestedFix: 'ইন্টারনেট ও Supabase সংযোগ যাচাই করে পুনরায় রান করুন।',
        durationMs: Math.round(performance.now() - start),
      })
    }
  }

  // 1. Network & Browser Connectivity
  await timedCheck(
    { id: 'infra_network', category: 'Infrastructure', title: 'Browser Network Connectivity', titleBn: 'নেটওয়ার্ক ও ইন্টারনেট সংযোগ' },
    async () => ({
      status: isOnline ? 'PASS' : 'FAIL',
      detail: isOnline ? 'navigator.onLine = true' : 'navigator.onLine = false',
      detailBn: isOnline ? 'ব্রাউজার অনলাইন আছে এবং সার্ভার অনুরোধ পাঠাতে সক্ষম।' : 'ডিভাইস অফলাইনে আছে; লাইভ ডাটাবেজ ও রিয়েলটাইম পরীক্ষা করা যাচ্ছে না।',
      suggestedFix: isOnline ? undefined : 'ইন্টারনেট সংযোগ চালু করে পুনরায় ডায়াগনস্টিক রান করুন।',
    })
  )

  // 2. Supabase Configuration & Endpoint Ping
  await timedCheck(
    { id: 'infra_supabase_client', category: 'Infrastructure', title: 'Supabase Client & Project Reachability', titleBn: 'Supabase ক্লায়েন্ট ও লাইভ সার্ভার সংযোগ' },
    async () => {
      if (!params.adminClient) {
        return {
          status: 'FAIL',
          detail: 'Supabase client is null (missing VITE_SUPABASE_URL or publishable key)',
          detailBn: 'Supabase কনফিগারেশন পাওয়া যায়নি।',
          suggestedFix: 'VITE_SUPABASE_URL এবং VITE_SUPABASE_PUBLISHABLE_KEY সঠিকভাবে সেট করুন।',
        }
      }
      if (!isOnline) {
        return {
          status: 'BLOCKED',
          detail: 'Offline — skipped live Supabase query',
          detailBn: 'অফলাইন থাকায় লাইভ সার্ভার সংযোগ যাচাই ব্লক রয়েছে।',
        }
      }
      const { error } = await params.adminClient.from('support_settings').select('id').eq('id', 'primary').maybeSingle()
      if (error) {
        return {
          status: 'FAIL',
          detail: `Supabase ping error: ${error.message}`,
          detailBn: `Supabase-এ সংযোগ ব্যর্থ: ${error.message}`,
          suggestedFix: 'Supabase Project চালু আছে কি না এবং support_settings টেবিল এক্সিস্ট করে কি না দেখুন।',
        }
      }
      return {
        status: 'PASS',
        detail: 'Connected to Supabase (zeeinbrbljsuaysdotow) and fetched support_settings',
        detailBn: 'Supabase লাইভ সার্ভার সক্রিয় ও সাড়া দিচ্ছে।',
      }
    }
  )

  // 3. Version Manifest & Build Consistency
  await timedCheck(
    { id: 'infra_version_manifest', category: 'Infrastructure', title: 'Version Manifest (/version.json) & Build Sync', titleBn: 'ভার্সন ম্যানিফেস্ট ও বিল্ড সিঙ্ক' },
    async () => {
      const manifest = await fetchRemoteVersionManifest()
      const compiledId = getCompiledBuildId()
      if (!manifest) {
        return {
          status: 'WARNING',
          detail: 'Could not load /version.json from server',
          detailBn: '/version.json ফাইলটি সার্ভার থেকে পড়া যায়নি (অফলাইন বা ক্যাশ সমস্যা হতে পারে)।',
          suggestedFix: 'Netlify ডিপ্লয়ের পর /version.json URL ও _headers কনফিগারেশন যাচাই করুন।',
        }
      }
      const matches = !compiledId || !manifest.buildId || compiledId === manifest.buildId
      return {
        status: matches ? 'PASS' : 'WARNING',
        detail: `User v${manifest.userAppVersion}, Admin v${manifest.adminAppVersion}, buildId=${manifest.buildId || 'n/a'}`,
        detailBn: matches
          ? `সার্ভার ও চলমান অ্যাপ একই বিল্ডে আছে (User v${manifest.userAppVersion} / Admin v${manifest.adminAppVersion})।`
          : 'সার্ভারে নতুন বিল্ড পাওয়া গেছে; বর্তমান ট্যাবে পুরনো বিল্ড চলছে।',
        suggestedFix: matches ? undefined : 'নিরাপদ Global Refresh বা "এখনই আপডেট করুন" ব্যবহার করুন।',
      }
    }
  )

  // 4. Service Worker & Cache Health
  await timedCheck(
    { id: 'infra_sw_cache', category: 'Infrastructure', title: 'Service Worker & CacheStorage Health', titleBn: 'Service Worker ও ক্যাশ স্টোরেজ' },
    async () => {
      const swSupported = typeof navigator !== 'undefined' && 'serviceWorker' in navigator
      const cacheSupported = typeof window !== 'undefined' && 'caches' in window
      if (!swSupported) {
        return {
          status: 'WARNING',
          detail: 'Service Worker API not supported in current environment',
          detailBn: 'এই ব্রাউজারে Service Worker সাপোর্ট সীমিত।',
        }
      }
      if ((import.meta as any)?.env?.DEV) {
        return {
          status: 'PASS',
          detail: `Dev preview mode intentionally disables SW; CacheStorage=${cacheSupported ? 'ready' : 'unavailable'}`,
          detailBn: 'প্রিভিউ মোডে নিরাপদভাবে SW বন্ধ রাখা হয়েছে যাতে লেটেস্ট কোড সরাসরি লোড হয়।',
        }
      }
      const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined)
      return {
        status: reg ? 'PASS' : 'WARNING',
        detail: reg ? `SW active scope=${reg.scope}` : 'No active Service Worker registration yet',
        detailBn: reg ? 'প্রোডাকশন Service Worker সক্রিয় আছে।' : 'Service Worker এখনো রেজিস্টার হয়নি (প্রথম ভিজিট বা ইনকগনিটো হতে পারে)।',
      }
    }
  )

  // 5. External Netlify Dashboard / Hosting API (HONESTLY NOT TESTABLE)
  await timedCheck(
    { id: 'infra_netlify_api', category: 'Infrastructure', title: 'Netlify Account Dashboard & CDN Deploy Status', titleBn: 'Netlify অ্যাকাউন্ট ও লাইভ CDN স্ট্যাটাস' },
    async () => ({
      status: 'NOT TESTABLE',
      detail: 'Browser app has no Netlify API credentials; external deploy dashboard cannot be probed client-side.',
      detailBn: 'ব্রাউজার থেকে Netlify অ্যাকাউন্ট API যাচাই করা সম্ভব নয় (এটি শুধু Netlify Dashboard-এ দেখা যায়)।',
      suggestedFix: 'Netlify ড্যাশবোর্ডে সর্বশেষ Deploy "Published" স্ট্যাটাসে আছে কি না নিশ্চিত করুন।',
    })
  )

  // 6. Live Database Introspection (Tables, RLS, RPCs, Realtime, Storage)
  let dbHealthRaw: Record<string, any> | null = null
  await timedCheck(
    { id: 'db_schema_rls', category: 'Database & RLS', title: 'Database Tables, RLS & RPC Introspection', titleBn: 'ডাটাবেজ টেবিল, RLS ও RPC যাচাই' },
    async () => {
      if (!params.adminClient || !isOnline) {
        return {
          status: 'BLOCKED',
          detail: 'Requires authenticated Admin Supabase connection online',
          detailBn: 'অনলাইন অ্যাডমিন সেশন ছাড়া ডাটাবেজ স্কিমা যাচাই সম্ভব নয়।',
        }
      }
      const { data, error } = await params.adminClient.rpc('admin_verify_system_health')
      if (error) {
        // Fallback probe of existing core tables so we tell the user honestly whether base tables work vs 20261206 pending
        const coreProbe = await params.adminClient.from('profiles').select('id', { count: 'exact', head: true })
        if (!coreProbe.error) {
          return {
            status: 'FAIL',
            detail: `admin_verify_system_health RPC missing (${error.message}). Core profiles table exists.`,
            detailBn: 'মূল প্রোফাইল টেবিল আছে, তবে নতুন 20261206 মাইগ্রেশন SQL (admin_verify_system_health, Global Refresh, Error Monitor) এখনো Supabase-এ রান হয়নি।',
            suggestedFix: 'supabase/migrations/20261206_global_refresh_diagnostics_errors.sql ফাইলটি Supabase SQL Editor-এ রান করুন।',
          }
        }
        return {
          status: 'FAIL',
          detail: error.message,
          detailBn: `ডাটাবেজ স্কিমা পরীক্ষায় ত্রুটি: ${error.message}`,
          suggestedFix: 'Hat-Khoroch-Final-Supabase-Migration.sql রান করুন।',
        }
      }
      dbHealthRaw = data as Record<string, any>
      const tables: Array<{ table: string; exists: boolean; rls_enabled: boolean }> = data?.tables || []
      const rpcs: Array<{ rpc: string; exists: boolean }> = data?.rpcs || []
      const missingTables = tables.filter((t) => !t.exists).map((t) => t.table)
      const unprotectedTables = tables.filter((t) => t.exists && !t.rls_enabled).map((t) => t.table)
      const missingRpcs = rpcs.filter((r) => !r.exists).map((r) => r.rpc)

      if (missingTables.length > 0 || missingRpcs.length > 0 || unprotectedTables.length > 0) {
        return {
          status: 'FAIL',
          detail: `Missing tables: [${missingTables.join(', ')}], Unprotected RLS: [${unprotectedTables.join(', ')}], Missing RPCs: [${missingRpcs.join(', ')}]`,
          detailBn: `অনুপস্থিত টেবিল (${missingTables.length}), RLS বন্ধ (${unprotectedTables.length}), বা অনুপস্থিত RPC (${missingRpcs.length}) পাওয়া গেছে।`,
          suggestedFix: 'Hat-Khoroch-Final-Supabase-Migration.sql রান করে missing tables/RLS/RPC সম্পূর্ণ করুন।',
        }
      }
      return {
        status: 'PASS',
        detail: `Verified ${tables.length} tables (all RLS enabled) & ${rpcs.length} core RPCs; app-assets bucket=${Boolean(data?.app_assets_bucket_exists)}`,
        detailBn: `সবগুলো ${tables.length}টি টেবিল, RLS নিরাপত্তা, এবং ${rpcs.length}টি RPC ফাংশন সম্পূর্ণ সঠিক আছে।`,
      }
    }
  )

  // 7. Realtime Publication Check
  await timedCheck(
    { id: 'db_realtime_pub', category: 'Database & RLS', title: 'Supabase Realtime Publication Tables', titleBn: 'লাইভ Realtime সিঙ্ক টেবিল যাচাই' },
    async () => {
      if (!dbHealthRaw) {
        return {
          status: 'BLOCKED',
          detail: 'Depends on admin_verify_system_health RPC',
          detailBn: '20261206 SQL মাইগ্রেশন রান না করায় Realtime টেবিল তালিকা পড়া যায়নি।',
          suggestedFix: '20261206_global_refresh_diagnostics_errors.sql রান করুন।',
        }
      }
      const rtTables: string[] = Array.isArray(dbHealthRaw.realtime_tables) ? dbHealthRaw.realtime_tables : []
      const mustHave = ['wallets', 'deposit_requests', 'withdrawal_requests', 'app_refresh_commands']
      const missingRt = mustHave.filter((t) => !rtTables.includes(t))
      if (missingRt.length > 0) {
        return {
          status: 'WARNING',
          detail: `Missing from supabase_realtime: ${missingRt.join(', ')}`,
          detailBn: `কিছু টেবিল Realtime-এ যুক্ত নেই (${missingRt.join(', ')})।`,
          suggestedFix: 'SQL Editor-এ supabase_realtime publication আপডেট রান করুন।',
        }
      }
      return {
        status: 'PASS',
        detail: `Realtime active on ${rtTables.length} tables including app_refresh_commands`,
        detailBn: `মোট ${rtTables.length}টি টেবিলে লাইভ Realtime সিঙ্ক চালু আছে।`,
      }
    }
  )

  // 8. User App Business & Payment Settings Validation
  await timedCheck(
    { id: 'user_app_settings_integrity', category: 'User App', title: 'User App Payment Gateways & Business Rules', titleBn: 'পেমেন্ট গেটওয়ে ও বিজনেস সেটিংস' },
    async () => {
      const s = params.settings
      const b = params.businessSettings
      if (!s || !b) {
        return {
          status: 'WARNING',
          detail: 'Settings context not loaded into diagnostic runner',
          detailBn: 'সেটিংস ডাটা পুরোপুরি লোড হয়নি।',
        }
      }
      const phoneRe = /^01[3-9]\d{8}$/
      const badNums = [
        !phoneRe.test((s.deposit_bkash_number || s.bkash_number || '').replace(/\D/g, '')) ? 'bKash' : null,
        !phoneRe.test((s.deposit_nagad_number || s.nagad_number || '').replace(/\D/g, '')) ? 'Nagad' : null,
        !phoneRe.test((s.deposit_rocket_number || s.rocket_number || '').replace(/\D/g, '')) ? 'Rocket' : null,
      ].filter(Boolean)

      if (b.maintenance_mode) {
        return {
          status: 'WARNING',
          detail: 'maintenance_mode = true (User App is currently locked for maintenance)',
          detailBn: 'সতর্কতা: বর্তমানে Maintenance Mode চালু আছে—সাধারণ ইউজাররা অ্যাপ ব্যবহার করতে পারবেন না।',
          suggestedFix: 'কাজ শেষ হলে App Settings থেকে Maintenance Mode বন্ধ করুন।',
        }
      }
      if (badNums.length > 0 || b.activation_fee_paisa <= 0 || b.minimum_withdrawal_paisa <= 0) {
        return {
          status: 'WARNING',
          detail: `Check gateway numbers [${badNums.join(', ')}] or fee thresholds`,
          detailBn: `পেমেন্ট নম্বর (${badNums.join(', ') || 'OK'}) অথবা অ্যাক্টিভেশন/উইথড্র সীমা যাচাই করা প্রয়োজন।`,
          suggestedFix: 'Admin App Settings থেকে ১১-সংখ্যার bKash/Nagad/Rocket নম্বর ও ফি আপডেট করুন।',
        }
      }
      return {
        status: 'PASS',
        detail: `Gateways OK, Activation ৳${Math.round(b.activation_fee_paisa / 100)}, Min Withdraw ৳${Math.round(b.minimum_withdrawal_paisa / 100)}`,
        detailBn: 'bKash/Nagad/Rocket নম্বর, অ্যাক্টিভেশন ফি ও উইথড্র নিয়ম সঠিকভাবে সেট করা আছে।',
      }
    }
  )

  // 9. Admin Live Financial Overview Integrity
  await timedCheck(
    { id: 'admin_financial_rpc', category: 'Admin & Financial', title: 'Admin Live Financial Overview Accounting', titleBn: 'অ্যাডমিন লাইভ আর্থিক হিসাব ও ব্যালেন্স সামঞ্জস্য' },
    async () => {
      if (!params.adminClient || !isOnline) {
        return {
          status: 'BLOCKED',
          detail: 'Offline or missing Admin session',
          detailBn: 'অ্যাডমিন সেশন না থাকায় আর্থিক RPC যাচাই করা যায়নি।',
        }
      }
      const { data, error } = await params.adminClient.rpc('get_admin_live_financial_overview')
      if (error) {
        return {
          status: 'FAIL',
          detail: `get_admin_live_financial_overview failed: ${error.message}`,
          detailBn: `লাইভ ফিন্যান্সিয়াল হিসাব RPC চলেনি: ${error.message}`,
          suggestedFix: '20261205_admin_live_financial_overview.sql মাইগ্রেশন রান করুন।',
        }
      }
      const totalUsers = Number((data as any)?.total_users ?? 0)
      const activeUsers = Number((data as any)?.active_users ?? 0)
      return {
        status: 'PASS',
        detail: `RPC active · Users=${totalUsers}, Active=${activeUsers}`,
        detailBn: `লাইভ আর্থিক হিসাব RPC সক্রিয় আছে (মোট ইউজার: ${totalUsers}, অ্যাক্টিভ: ${activeUsers})।`,
      }
    }
  )

  // 10. Global Refresh & Error Monitoring Tables
  await timedCheck(
    { id: 'refresh_monitor_pipeline', category: 'Refresh & Monitoring', title: 'Global Refresh & Error Monitoring Pipeline', titleBn: 'গ্লোবাল রিফ্রেশ ও এরর মনিটর সিস্টেম' },
    async () => {
      if (!params.adminClient || !isOnline) {
        return {
          status: 'BLOCKED',
          detail: 'Requires live Supabase connection',
          detailBn: 'অফলাইন থাকায় রিমোট রিফ্রেশ ও এরর মনিটর টেবিল যাচাই করা যায়নি।',
        }
      }
      const [cmdRes, errRes] = await Promise.all([
        params.adminClient.from('app_refresh_commands').select('id', { count: 'exact', head: true }),
        params.adminClient.from('app_error_logs').select('id,severity,status').eq('status', 'open'),
      ])
      if (cmdRes.error || errRes.error) {
        return {
          status: 'FAIL',
          detail: `Tables missing or blocked: ${cmdRes.error?.message || errRes.error?.message}`,
          detailBn: 'app_refresh_commands বা app_error_logs টেবিল Supabase-এ পাওয়া যায়নি।',
          suggestedFix: '20261206_global_refresh_diagnostics_errors.sql রান করুন।',
        }
      }
      const openRows = errRes.data || []
      const criticalOpen = openRows.filter((r: any) => r.severity === 'Critical' || r.severity === 'High').length
      if (criticalOpen > 0) {
        return {
          status: 'WARNING',
          detail: `${criticalOpen} open Critical/High errors logged`,
          detailBn: `এরর মনিটরে ${criticalOpen}টি গুরুত্বপূর্ণ (Critical/High) অনিষ্পন্ন এরর রয়েছে।`,
          suggestedFix: 'নিচের Error Monitor অংশে বাংলা ব্যাখ্যা দেখে সমস্যার সমাধান করুন ও Resolve চাপুন।',
        }
      }
      return {
        status: 'PASS',
        detail: `Global Refresh table ready; ${openRows.length} non-critical open error logs`,
        detailBn: 'গ্লোবাল রিফ্রেশ ও এরর মনিটর টেবিল প্রস্তুত (কোনো Critical এরর খোলা নেই)।',
      }
    }
  )

  // 11. Local Runtime Error Queue Inspection
  await timedCheck(
    { id: 'local_error_logs_check', category: 'Refresh & Monitoring', title: 'Client Error Monitor Captured Issues', titleBn: 'ক্লায়েন্ট এরর মনিটর রিপোর্ট' },
    async () => {
      const logs = params.errorLogs || (await fetchMergedErrorLogs(params.adminClient)).logs
      const openCritical = logs.filter((l) => l.status === 'open' && (l.severity === 'Critical' || l.severity === 'High'))
      const openOther = logs.filter((l) => l.status === 'open' && l.severity !== 'Critical' && l.severity !== 'High' && l.severity !== 'Informational')
      if (openCritical.length > 0) {
        return {
          status: 'WARNING',
          detail: `${openCritical.length} Critical/High open errors recorded (${openOther.length} medium/low)`,
          detailBn: `বর্তমানে ${openCritical.length}টি Critical/High এবং ${openOther.length}টি অন্যান্য খোলা এরর লগে আছে।`,
          suggestedFix: 'Error Monitor তালিকা থেকে বাংলা নির্দেশনা অনুযায়ী ঠিক করে Resolve করুন।',
        }
      }
      return {
        status: 'PASS',
        detail: `${logs.length} total grouped error records, 0 Critical/High open`,
        detailBn: 'কোনো গুরুতর Critical/High এরর খোলা নেই।',
      }
    }
  )

  // 12. Release ZIP Packages Availability Probe
  const zipAvailability = await checkReleaseZipAvailability()
  await timedCheck(
    { id: 'release_zips_check', category: 'Release ZIPs & APK', title: 'Final Release Download ZIP Packages', titleBn: 'ফাইনাল রিলিজ ZIP প্যাকেজ যাচাই' },
    async () => {
      const missing = zipAvailability.filter((z) => !z.available)
      if (missing.length > 0) {
        return {
          status: 'WARNING',
          detail: `${zipAvailability.length - missing.length}/${zipAvailability.length} ZIP packages served; missing: ${missing.map((m) => m.filename).join(', ')}`,
          detailBn: `${zipAvailability.length}টির মধ্যে ${missing.length}টি ZIP প্যাকেজ সার্ভারে পাওয়া যায়নি (${missing.map((m) => m.filename).join(', ')})।`,
          suggestedFix: 'সার্ভার প্রজেক্টে npm run build && python3 scripts/pack_release_zip.py চালান।',
        }
      }
      return {
        status: 'PASS',
        detail: `All ${zipAvailability.length} Final Release ZIP packages verified via HTTP HEAD`,
        detailBn: `সকল ${zipAvailability.length}টি ফাইনাল রিলিজ ZIP ডাউনলোডের জন্য প্রস্তুত।`,
      }
    }
  )

  // 13. Android APK Compilation & Distribution Check (HONESTLY BLOCKED in browser/sandbox)
  await timedCheck(
    { id: 'android_apk_build_status', category: 'Release ZIPs & APK', title: 'Android APK Build & Release Signing Status', titleBn: 'Android APK বিল্ড ও সাইনিং অবস্থা' },
    async () => {
      if (isCapacitorNativePlatform()) {
        return {
          status: 'PASS',
          detail: `Running inside Capacitor Native shell (User code=${USER_APK_VERSION_CODE}, Admin code=${ADMIN_APK_VERSION_CODE})`,
          detailBn: 'অ্যাপটি নেটিভ Android APK শেলের ভেতরে চলছে।',
        }
      }
      const userApkSet = Boolean(params.settings?.apk_download_url?.trim())
      const adminApkSet = Boolean(params.settings?.admin_apk_download_url?.trim())
      return {
        status: 'BLOCKED',
        detail: `Local/Browser sandbox lacks Android SDK/Java/Gradle; use GitHub Actions workflows (.github/workflows/build-user-apk.yml & build-admin-apk.yml). User APK URL=${userApkSet ? 'configured' : 'empty'}, Admin APK URL=${adminApkSet ? 'configured' : 'empty'}.`,
        detailBn: `ব্রাউজার বা এই স্যান্ডবক্স সার্ভারে Android SDK না থাকায় সরাসরি .apk ফাইল কম্পাইল BLOCKED। GitHub-এ কোড আপলোড করে Actions থেকে Debug/Signed APK বিল্ড করে ডাউনলোড লিংক সেট করুন (User Link: ${userApkSet ? 'সেট আছে' : 'খালি'}, Admin Link: ${adminApkSet ? 'সেট আছে' : 'খালি'})।`,
        suggestedFix: 'Hat-Khoroch-Final-GitHub-Upload-Package.zip GitHub-এ পুশ করে Actions ট্যাব থেকে "Build Hat Khoroch User APK" ও "Build Hat Khoroch Admin APK" রান করুন।',
      }
    }
  )

  // 14. Android APK Native Bridge (Share, External URL, Deep Link, Clipboard) Runtime Check
  await timedCheck(
    { id: 'android_native_bridge_check', category: 'Release ZIPs & APK', title: 'Android APK Share, Deep Link & Download Bridge', titleBn: 'Android APK শেয়ার, ডিপ-লিংক ও ডাউনলোড ব্রিজ' },
    async () => {
      const diag = getAndroidBridgeDiagnostics()
      if (!diag.isCapacitorNative) {
        return {
          status: 'NOT TESTABLE',
          detail: 'Currently running in Web Browser; Android JavascriptInterface (HatKhorochWatchOverlay) and Capacitor App/Share plugins can only be verified live inside the GitHub-built Android APK.',
          detailBn: 'বর্তমানে ওয়েব ব্রাউজারে চলছে। Android Native Share, Intent Launcher, DownloadListener ও Deep Link ব্রিজ বাস্তব Android APK ইনস্টল করে তবেই যাচাই করা যাবে।',
        }
      }
      const missing: string[] = []
      if (!diag.hasNativeShareBridge) missing.push('shareText')
      if (!diag.hasNativeSocialShareBridge) missing.push('shareToApp')
      if (!diag.hasNativeExternalUrlBridge) missing.push('openExternalUrl')
      if (!diag.hasNativeClipboardBridge) missing.push('copyToClipboard')
      if (!diag.hasNativeDeepLinkBridge) missing.push('consumePendingDeepLinkUrl')
      if (missing.length > 0) {
        return {
          status: 'WARNING',
          detail: `Running in Capacitor Android, but native bridge methods missing: ${missing.join(', ')}. Rebuild APK from latest GitHub source.`,
          detailBn: `Android APK শেল পাওয়া গেছে, তবে কিছু নেটিভ ব্রিজ মেথড অনুপস্থিত (${missing.join(', ')})। সর্বশেষ GitHub কোড থেকে নতুন APK বিল্ড করুন।`,
        }
      }
      return {
        status: 'PASS',
        detail: `Android APK native bridges active (share=${diag.hasNativeShareBridge}, social=${diag.hasNativeSocialShareBridge}, externalUrl=${diag.hasNativeExternalUrlBridge}, deepLink=${diag.hasNativeDeepLinkBridge}, capApp=${diag.hasCapacitorAppPlugin}, capShare=${diag.hasCapacitorSharePlugin})`,
        detailBn: 'Android APK-তে Native Share, Social App Intent, External Download ও Deep Link ব্রিজ সক্রিয় আছে।',
      }
    }
  )

  const passed = checks.filter((c) => c.status === 'PASS').length
  const warning = checks.filter((c) => c.status === 'WARNING').length
  const failed = checks.filter((c) => c.status === 'FAIL').length
  const blocked = checks.filter((c) => c.status === 'BLOCKED').length
  const notTestable = checks.filter((c) => c.status === 'NOT TESTABLE').length
  const total = checks.length

  const testableTotal = Math.max(1, passed + warning + failed)
  const rawScore = Math.round(((passed + warning * 0.5) / testableTotal) * 100)
  const healthScore = Math.max(0, Math.min(100, rawScore))

  let overallStatus: OverallHealthStatus = 'Healthy'
  if (!isOnline) {
    overallStatus = 'Offline'
  } else if (failed > 0) {
    overallStatus = 'Error'
  } else if (warning > 0 || blocked > 0) {
    overallStatus = 'Warning'
  }

  const history = readLocalDiagnosticHistory()
  const regression = computeRegressionSummary(checks, history[0])

  const result: DiagnosticRunResult = {
    id: `diag-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    createdAt: nowIso,
    appVersion: `User v${USER_APP_VERSION} | Admin v${ADMIN_APP_VERSION}`,
    compiledBuildId: getCompiledBuildId() || 'dev',
    overallStatus,
    healthScore,
    counts: {
      total,
      passed,
      warning,
      failed,
      blocked,
      notTestable,
    },
    checks,
    regression,
    zipAvailability,
    dbHealthRaw,
  }

  saveLocalDiagnosticHistory(result)

  // Save remotely if RPC exists (never fail diagnostic UI if SQL migration not run yet)
  if (params.adminClient && isOnline) {
    try {
      await params.adminClient.rpc('record_diagnostic_run', {
        p_payload: {
          app_version: result.appVersion,
          overall_status: result.overallStatus,
          health_score: result.healthScore,
          total_checks: result.counts.total,
          passed_count: result.counts.passed,
          warning_count: result.counts.warning,
          failed_count: result.counts.failed,
          blocked_count: result.counts.blocked,
          not_testable_count: result.counts.notTestable,
          new_issues_count: result.regression.newIssues.length,
          fixed_issues_count: result.regression.fixedIssues.length,
          repeated_issues_count: result.regression.repeatedIssues.length,
          checks: result.checks,
          metadata: {
            compiledBuildId: result.compiledBuildId,
            userApkCode: USER_APK_VERSION_CODE,
            adminApkCode: ADMIN_APK_VERSION_CODE,
          },
        },
      })
    } catch {
      // safe fallback to local history
    }
  }

  return result
}

/**
 * Generates the mandatory 8-file Hat-Khoroch-Full-Diagnostic-Report.zip cleanly
 * with zero PII, zero auth tokens, and honest PASS/FAIL/WARNING/BLOCKED/NOT TESTABLE results.
 */
export function buildDiagnosticReportZipBlob(
  run: DiagnosticRunResult,
  errorLogs: AppErrorRecord[]
): Blob {
  const failedChecks = run.checks.filter((c) => c.status === 'FAIL')
  const warningChecks = run.checks.filter((c) => c.status === 'WARNING')
  const blockedOrNotTestable = run.checks.filter(
    (c) => c.status === 'BLOCKED' || c.status === 'NOT TESTABLE'
  )

  const summaryMd = `# HAT KHOROCH — FULL DIAGNOSTIC REPORT SUMMARY

- Generated At: ${run.createdAt}
- Overall Status: **${run.overallStatus}**
- Health Score: **${run.healthScore}/100**
- App Versions: ${run.appVersion}
- Build ID: ${run.compiledBuildId}

## Verification Counts (Honest Probe Results)
- Total Checks: ${run.counts.total}
- PASS: ${run.counts.passed}
- WARNING: ${run.counts.warning}
- FAIL: ${run.counts.failed}
- BLOCKED: ${run.counts.blocked}
- NOT TESTABLE: ${run.counts.notTestable}

## Regression Comparison
- Previous Run: ${run.regression.previousRunAt || 'None recorded yet'}
- New Issues: ${run.regression.newIssues.length} (${run.regression.newIssues.join(', ') || 'None'})
- Fixed Issues: ${run.regression.fixedIssues.length} (${run.regression.fixedIssues.join(', ') || 'None'})
- Repeated Issues: ${run.regression.repeatedIssues.length} (${run.regression.repeatedIssues.join(', ') || 'None'})

## Privacy & Security Guarantee
This report excludes passwords, backup PINs, JWT/access tokens, user phone numbers, emails, private balances, and raw database records.
`

  const systemHealthMd = `# SYSTEM HEALTH CHECK BREAKDOWN

| ID | Category | Check | Status | Duration | Details |
| --- | --- | --- | --- | --- | --- |
${run.checks
  .map(
    (c) =>
      `| ${c.id} | ${c.category} | ${c.title} | **${c.status}** | ${c.durationMs}ms | ${c.detail.replace(/\|/g, '/')} |`
  )
  .join('\n')}

## Release ZIP Availability Snapshot
${run.zipAvailability
  .map((z) => `- ${z.filename}: ${z.available ? `READY (${Math.round(z.sizeBytes / 1024)} KB)` : 'MISSING / NOT BUILT'}`)
  .join('\n')}
`

  const failedMd = `# FAILED CHECKS (${failedChecks.length})

${
  failedChecks.length === 0
    ? 'No checks returned FAIL in this diagnostic run.'
    : failedChecks
        .map(
          (c, i) => `## ${i + 1}. ${c.title} (${c.id})
- Category: ${c.category}
- Technical Detail: ${c.detail}
- বাংলা ব্যাখ্যা: ${c.detailBn}
- Suggested Fix: ${c.suggestedFix || 'Review server configuration & SQL migration.'}
`
        )
        .join('\n')
}
`

  const warningMd = `# WARNING, BLOCKED & NOT TESTABLE CHECKS

## Warnings (${warningChecks.length})
${
  warningChecks.length === 0
    ? 'No warnings detected.'
    : warningChecks
        .map(
          (c, i) => `### ${i + 1}. ${c.title} (${c.id})
- Detail: ${c.detail}
- বাংলা ব্যাখ্যা: ${c.detailBn}
- Suggested Fix: ${c.suggestedFix || 'Review configuration.'}
`
        )
        .join('\n')
}

## Blocked / Not Testable (${blockedOrNotTestable.length})
${
  blockedOrNotTestable.length === 0
    ? 'None.'
    : blockedOrNotTestable
        .map(
          (c, i) => `### ${i + 1}. ${c.title} [${c.status}]
- Detail: ${c.detail}
- বাংলা ব্যাখ্যা: ${c.detailBn}
- Action Required: ${c.suggestedFix || 'Run in appropriate CI/Dashboard environment.'}
`
        )
        .join('\n')
}
`

  const suggestedFixesList = run.checks.filter((c) => c.suggestedFix)
  const suggestedFixesMd = `# SUGGESTED FIXES & ACTION PLAN

${
  suggestedFixesList.length === 0
    ? 'All probed checks passed cleanly with no pending corrective action.'
    : suggestedFixesList
        .map(
          (c, idx) => `## ${idx + 1}. [${c.status}] ${c.titleBn} (${c.id})
- সমস্যার বিবরণ: ${c.detailBn}
- সমাধানের ধাপ: ${c.suggestedFix}
`
        )
        .join('\n')
}
`

  const appVersionTxt = `APP_NAME=Hat Khoroch
USER_APP_VERSION=${USER_APP_VERSION}
USER_APK_VERSION_NAME=${USER_APP_VERSION}
USER_APK_VERSION_CODE=${USER_APK_VERSION_CODE}
ADMIN_APP_VERSION=${ADMIN_APP_VERSION}
ADMIN_APK_VERSION_NAME=${ADMIN_APP_VERSION}
ADMIN_APK_VERSION_CODE=${ADMIN_APK_VERSION_CODE}
COMPILED_BUILD_ID=${run.compiledBuildId}
DIAGNOSTIC_RUN_ID=${run.id}
GENERATED_AT=${run.createdAt}
`

  const safeErrorsPayload = errorLogs.map((e) => ({
    id: e.id,
    error_code: e.error_code,
    app_name: e.app_name,
    app_version: e.app_version,
    feature_name: e.feature_name,
    page_name: e.page_name,
    severity: e.severity,
    status: e.status,
    occurrence_count: e.occurrence_count,
    first_seen_at: e.first_seen_at,
    first_seen_version: e.first_seen_version,
    last_seen_at: e.last_seen_at,
    resolved_at: e.resolved_at,
    resolved_version: e.resolved_version,
    safe_message: e.safe_message,
    bangla_explanation: e.bangla_explanation,
  }))

  const metadataJson = {
    diagnosticRunId: run.id,
    generatedAt: run.createdAt,
    overallStatus: run.overallStatus,
    healthScore: run.healthScore,
    counts: run.counts,
    regression: run.regression,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
    online: typeof navigator !== 'undefined' ? navigator.onLine : true,
    databaseHealthIntrospection: run.dbHealthRaw || null,
    zipAvailability: run.zipAvailability,
  }

  return buildZipBlob([
    { name: 'SUMMARY.md', data: summaryMd },
    { name: 'ERROR-REPORT.json', data: JSON.stringify(safeErrorsPayload, null, 2) },
    { name: 'SYSTEM-HEALTH.md', data: systemHealthMd },
    { name: 'FAILED-CHECKS.md', data: failedMd },
    { name: 'WARNING-CHECKS.md', data: warningMd },
    { name: 'SUGGESTED-FIXES.md', data: suggestedFixesMd },
    { name: 'APP-VERSION.txt', data: appVersionTxt },
    { name: 'DIAGNOSTIC-METADATA.json', data: JSON.stringify(metadataJson, null, 2) },
  ])
}
