import type { SupabaseClient } from '@supabase/supabase-js'
import { ADMIN_APP_VERSION, USER_APP_VERSION } from './pwa'
import { supabase as defaultUserSupabase } from './supabase'

export type ErrorSeverity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Informational'
export type ErrorStatus = 'open' | 'investigating' | 'resolved' | 'ignored'
export type ErrorAppName = 'User App' | 'Admin App' | 'Shared'
export type CauseConfidence = 'Confirmed Cause' | 'Probable Cause'

export interface BanglaErrorExplanation {
  whatHappened: string
  whichApp: string
  whereOccurred: string
  causeConfidence: CauseConfidence
  probableCause: string
  affectedArea: string
  severity: ErrorSeverity
  whatToCheck: string
  suggestedFix: string
}

export interface AppErrorRecord {
  id: string
  fingerprint: string
  error_code: string
  app_name: ErrorAppName
  app_version: string
  feature_name: string
  page_name: string
  error_type: string
  safe_message: string
  safe_stack: string
  component_info: string
  request_id: string
  severity: ErrorSeverity
  bangla_explanation: BanglaErrorExplanation
  occurrence_count: number
  first_seen_at: string
  first_seen_version: string
  last_seen_at: string
  resolved_at: string | null
  resolved_version: string | null
  status: ErrorStatus
  source?: 'supabase' | 'local'
}

export interface CaptureErrorInput {
  error?: unknown
  message?: string
  stack?: string
  appName?: ErrorAppName
  featureName?: string
  pageName?: string
  errorType?: string
  errorCode?: string
  severity?: ErrorSeverity
  componentInfo?: string
  requestId?: string
}

const LOCAL_ERROR_STORAGE_KEY = 'hat_khoroch_error_logs_v1'
const ERROR_UPDATE_EVENT = 'hat-khoroch:error-logs-updated'
const MAX_LOCAL_ERRORS = 80
const MAX_BATCH_SIZE = 15
const MAX_SESSION_FLUSHES = 25

let monitorInitialized = false
let defaultAppScope: ErrorAppName = 'Shared'
let flushTimer: number | null = null
let sessionFlushCount = 0
let flushingNow = false
const pendingQueue = new Map<string, AppErrorRecord & { occurrence_delta: number }>()

export function sanitizeSensitiveText(raw: string): string {
  if (!raw) return ''
  return raw
    .replace(/eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g, '[REDACTED_JWT]')
    .replace(/sb_(?:secret|publishable)_[A-Za-z0-9_-]+/gi, '[REDACTED_KEY]')
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED_TOKEN]')
    .replace(/\b01[3-9]\d{8}\b/g, '[PHONE_MASKED]')
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[EMAIL_MASKED]')
    .replace(/(password|pin|otp|secret|token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 1200)
}

function detectAppName(explicit?: ErrorAppName): ErrorAppName {
  if (explicit) return explicit
  if (typeof window !== 'undefined') {
    const metaEnv = (import.meta as any)?.env || {}
    if (metaEnv.VITE_APP_FLAVOR === 'admin') return 'Admin App'
    if (window.location.pathname.startsWith('/admin')) return 'Admin App'
    if (window.location.pathname.startsWith('/audit')) return 'Shared'
  }
  return defaultAppScope === 'Shared' ? 'User App' : defaultAppScope
}

function getAppVersionFor(appName: ErrorAppName): string {
  return appName === 'Admin App' ? ADMIN_APP_VERSION : USER_APP_VERSION
}

function detectFeatureFromPath(pagePath: string, explicitFeature?: string): string {
  if (explicitFeature) return explicitFeature
  const p = pagePath.toLowerCase()
  if (p.includes('/wallet')) return 'Wallet & Withdrawal / Add Money'
  if (p.includes('/referral') || p.includes('/invite')) return 'Referral & Campaign System'
  if (p.includes('/youtube') || p.includes('/facebook') || p.includes('/media') || p.includes('/point-store')) {
    return 'Media Booster & Point Store'
  }
  if (p.includes('/admin')) return 'Admin Control Panel'
  if (p.includes('/login') || p.includes('/register') || p.includes('/forgot')) return 'Authentication & PIN Recovery'
  if (p.includes('/support')) return 'Support Center'
  if (p.includes('/profile')) return 'Profile Management'
  if (p.includes('/dashboard') || p === '/') return 'Dashboard Home'
  return 'Core Runtime'
}

export function buildBanglaErrorExplanation(params: {
  safeMessage: string
  appName: ErrorAppName
  featureName: string
  pageName: string
  errorType: string
  explicitSeverity?: ErrorSeverity
}): { code: string; severity: ErrorSeverity; explanation: BanglaErrorExplanation } {
  const msg = params.safeMessage
  const lower = msg.toLowerCase()
  const whichApp =
    params.appName === 'Admin App'
      ? 'Admin App (অ্যাডমিন প্যানেল)'
      : params.appName === 'Shared'
        ? 'Shared Core (উভয় অ্যাপ)'
        : 'User App (ইউজার অ্যাপ)'
  const whereOccurred = `${params.featureName} (${params.pageName || '/'})`

  if (lower.includes('42p01') || lower.includes('pgrst205') || lower.includes('does not exist') || lower.includes('pgrst202') || lower.includes('42883')) {
    const severity = params.explicitSeverity || 'Critical'
    return {
      code: 'ERR-DB-SCHEMA',
      severity,
      explanation: {
        whatHappened: 'ডাটাবেজের একটি প্রয়োজনীয় টেবিল বা RPC ফাংশন পাওয়া যাচ্ছে না।',
        whichApp,
        whereOccurred,
        causeConfidence: 'Confirmed Cause',
        probableCause: 'সর্বশেষ SQL মাইগ্রেশন এখনো Supabase SQL Editor-এ রান করা হয়নি বা Schema Cache রিফ্রেশ হয়নি।',
        affectedArea: 'ডাটাবেজ কানেকশন ও সংশ্লিষ্ট ফিচার',
        severity,
        whatToCheck: 'Supabase Dashboard → SQL Editor ও Database Tables পরীক্ষা করুন এবং নোটিসকৃত মাইগ্রেশন ফাইলটি দেখুন।',
        suggestedFix: 'Hat-Khoroch-Final-Supabase-Migration.sql (বা নতুন 20261206 মাইগ্রেশন SQL) Supabase SQL Editor-এ রান করুন এবং schema reload করুন।',
      },
    }
  }

  if (lower.includes('42501') || lower.includes('row-level security') || lower.includes('admin_required') || lower.includes('permission denied')) {
    const severity = params.explicitSeverity || 'High'
    return {
      code: 'ERR-RLS-AUTH',
      severity,
      explanation: {
        whatHappened: 'নিরাপত্তা নীতি (RLS / Admin Permission) অনুযায়ী অনুরোধটি ব্লক হয়েছে।',
        whichApp,
        whereOccurred,
        causeConfidence: 'Confirmed Cause',
        probableCause: 'বর্তমান ইউজারের সেশন মেয়াদ শেষ হয়েছে অথবা এই অপারেশনের জন্য Admin/Authorized রোল অনুমোদিত নয়।',
        affectedArea: 'অ্যাক্সেস কন্ট্রোল ও ডাটা সিকিউরিটি',
        severity,
        whatToCheck: 'অ্যাকাউন্ট লগইন আছে কি না এবং অ্যাডমিন হলে profiles.role = "admin" সেট করা আছে কি না যাচাই করুন।',
        suggestedFix: 'লগআউট করে পুনরায় লগইন করুন অথবা Admin RLS নীতি ঠিক করতে মাইগ্রেশন SQL রান করুন।',
      },
    }
  }

  if (lower.includes('loading chunk') || lower.includes('failed to fetch dynamically imported module') || lower.includes('importing a module script failed')) {
    const severity = params.explicitSeverity || 'High'
    return {
      code: 'ERR-SW-STALE-CHUNK',
      severity,
      explanation: {
        whatHappened: 'নতুন আপডেটের পর ব্রাউজারে পুরনো ক্যাশ ফাইল থাকায় স্ক্রিন লোড হতে পারেনি।',
        whichApp,
        whereOccurred,
        causeConfidence: 'Confirmed Cause',
        probableCause: 'PWA বা ব্রাউজার ক্যাশে পুরনো JS চাঙ্ক আটকে ছিল কিন্তু সার্ভারে নতুন ভার্সন ডিপ্লয় হয়েছে।',
        affectedArea: 'অ্যাপ আপডেট ও ব্রাউজার ক্যাশ',
        severity,
        whatToCheck: 'অ্যাডমিন প্যানেলের Global Refresh ও version.json সিঙ্ক অবস্থা দেখুন।',
        suggestedFix: 'Global App Refresh চালান অথবা "এখনই আপডেট করুন" চাপলে নিরাপদ ক্যাশ ক্লিয়ার হয়ে ঠিক হয়ে যাবে।',
      },
    }
  }

  if (lower.includes('failed to fetch') || lower.includes('networkerror') || lower.includes('load failed') || lower.includes('timeout')) {
    const severity = params.explicitSeverity || 'Medium'
    return {
      code: 'ERR-NET-CONN',
      severity,
      explanation: {
        whatHappened: 'ইন্টারনেট বা সার্ভারের সাথে সংযোগ বিচ্ছিন্ন হয়ে অনুরোধ সম্পন্ন হয়নি।',
        whichApp,
        whereOccurred,
        causeConfidence: 'Confirmed Cause',
        probableCause: 'ব্যবহারকারীর মোবাইল ডাটা/ওয়াই-ফাই দুর্বল বা সাময়িকভাবে অফলাইন, অথবা Supabase endpoint-এ রেসপন্স আসেনি।',
        affectedArea: 'নেটওয়ার্ক ও লাইভ ডাটা সিঙ্ক',
        severity,
        whatToCheck: 'ইন্টারনেট সংযোগ ও Supabase Project Status (Paused কি না) পরীক্ষা করুন।',
        suggestedFix: 'সংযোগ স্বাভাবিক হলে ড্যাশবোর্ডের রিফ্রেশ বাটন চাপুন; প্রজেক্ট পজ করা থাকলে Supabase-এ Resume করুন।',
      },
    }
  }

  if (params.errorType === 'react_boundary' || lower.includes('cannot read properties') || lower.includes('is not a function') || lower.includes('undefined')) {
    const severity = params.explicitSeverity || 'High'
    return {
      code: 'ERR-UI-RUNTIME',
      severity,
      explanation: {
        whatHappened: 'স্ক্রিনের একটি অংশ দেখানোর সময় অপ্রত্যাশিত ডাটা আসায় রানটাইম সমস্যা হয়েছে।',
        whichApp,
        whereOccurred,
        causeConfidence: 'Probable Cause',
        probableCause: 'সম্ভবত কোনো ফিল্ড খালি (null/undefined) থাকায় বা অপ্রত্যাশিত ফরম্যাট আসায় UI রেন্ডার থেমে গেছে।',
        affectedArea: 'ইউজার ইন্টারফেস / ডিসপ্লে',
        severity,
        whatToCheck: 'Diagnostic Report ZIP-এর ERROR-REPORT.json-এ সংশ্লিষ্ট কম্পোনেন্ট ও মেসেজ দেখুন।',
        suggestedFix: 'প্রথমে Safe Refresh করে পুনরায় চেষ্টা করুন; বারবার হলে এই এরর কোডসহ ডেভেলপারকে রিপোর্ট করুন।',
      },
    }
  }

  if (params.errorType === 'diagnostic_test') {
    return {
      code: 'INFO-SELF-TEST',
      severity: 'Informational',
      explanation: {
        whatHappened: 'এটি অ্যাডমিনের একটি নিরাপদ সিস্টেম পরীক্ষা বার্তা (আসল কোনো ক্র্যাশ নয়)।',
        whichApp,
        whereOccurred,
        causeConfidence: 'Confirmed Cause',
        probableCause: 'Error Monitoring এবং Bangla Explanation পাইপলাইন ঠিকমতো কাজ করছে কি না তা যাচাই করতে এটি পাঠানো হয়েছে।',
        affectedArea: 'মনিটরিং সিস্টেম যাচাই',
        severity: 'Informational',
        whatToCheck: 'লিস্টে এন্ট্রি ও ৮-পয়েন্ট বাংলা ব্যাখ্যা দেখা গেলে বুঝবেন মনিটর সচল আছে।',
        suggestedFix: 'যাচাই শেষে "Resolve" বাটনে ক্লিক করে এটি বন্ধ করে দিন।',
      },
    }
  }

  const severity = params.explicitSeverity || 'Medium'
  return {
    code: 'ERR-APP-GEN',
    severity,
    explanation: {
      whatHappened: 'অ্যাপ চলার সময় একটি অপ্রত্যাশিত ত্রুটি ধরা পড়েছে।',
      whichApp,
      whereOccurred,
      causeConfidence: 'Probable Cause',
      probableCause: 'সম্ভবত নেটওয়ার্ক বিরতি, অসম্পূর্ণ ডাটা অথবা কনফিগারেশন অমিলের কারণে অপারেশনটি বাধাগ্রস্ত হয়েছে।',
      affectedArea: params.featureName,
      severity,
      whatToCheck: 'নিচের মেসেজ এবং সিস্টেম ডায়াগনস্টিক চালিয়ে ডাটাবেজ ও ভার্সন সিঙ্ক পরীক্ষা করুন।',
      suggestedFix: 'সিস্টেম ডায়াগনস্টিক রান করুন ও নিরাপদ গ্লোবাল রিফ্রেশ চালিয়ে দেখুন।',
    },
  }
}

function readLocalErrorLogs(): AppErrorRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(LOCAL_ERROR_STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function writeLocalErrorLogs(records: AppErrorRecord[]): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(LOCAL_ERROR_STORAGE_KEY, JSON.stringify(records.slice(0, MAX_LOCAL_ERRORS)))
    window.dispatchEvent(new CustomEvent(ERROR_UPDATE_EVENT))
  } catch {
    // ignore quota issues
  }
}

function normalizeMessageForFingerprint(msg: string): string {
  return msg
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '<uuid>')
    .replace(/\d{6,}/g, '<num>')
    .toLowerCase()
    .slice(0, 140)
}

async function flushErrorQueue(): Promise<void> {
  if (flushingNow || pendingQueue.size === 0 || !defaultUserSupabase) return
  if (typeof navigator !== 'undefined' && !navigator.onLine) return
  if (sessionFlushCount >= MAX_SESSION_FLUSHES) return

  flushingNow = true
  const items = Array.from(pendingQueue.values()).slice(0, MAX_BATCH_SIZE)
  for (const item of items) {
    pendingQueue.delete(item.fingerprint)
  }

  try {
    sessionFlushCount += 1
    const payload = items.map((x) => ({
      fingerprint: x.fingerprint,
      error_code: x.error_code,
      app_name: x.app_name,
      app_version: x.app_version,
      feature_name: x.feature_name,
      page_name: x.page_name,
      error_type: x.error_type,
      safe_message: x.safe_message,
      safe_stack: x.safe_stack,
      component_info: x.component_info,
      request_id: x.request_id,
      severity: x.severity,
      bangla_explanation: x.bangla_explanation,
      occurrence_delta: x.occurrence_delta,
    }))
    await defaultUserSupabase.rpc('report_app_error_batch', { p_errors: payload })
  } catch {
    // Never create recursive error reporting loops
  } finally {
    flushingNow = false
  }
}

function scheduleFlush(immediate = false): void {
  if (typeof window === 'undefined') return
  if (flushTimer !== null) {
    window.clearTimeout(flushTimer)
    flushTimer = null
  }
  if (immediate) {
    void flushErrorQueue()
    return
  }
  flushTimer = window.setTimeout(() => {
    flushTimer = null
    void flushErrorQueue()
  }, 4000)
}

const EXTENSION_ORIGIN_PATTERN =
  /(?:chrome|moz|safari|safari-web|edge)-extension:\/\//i
const APP_STACK_FRAME_PATTERN = /(?:https?:\/\/|capacitor:\/\/)/i

function isBrowserExtensionError(details: {
  filename?: string
  stack?: string
  message?: string
}): boolean {
  const filename = details.filename || ''
  const stack = details.stack || ''
  if (filename && EXTENSION_ORIGIN_PATTERN.test(filename)) return true
  if (stack && EXTENSION_ORIGIN_PATTERN.test(stack) && !APP_STACK_FRAME_PATTERN.test(stack)) {
    return true
  }
  return false
}

export function captureAppError(input: CaptureErrorInput): AppErrorRecord | null {
  try {
    const rawMsg =
      input.message ||
      (input.error instanceof Error
        ? input.error.message
        : typeof input.error === 'string'
          ? input.error
          : '')
    const rawStack =
      input.stack || (input.error instanceof Error ? input.error.stack || '' : '')
    if (isBrowserExtensionError({ stack: rawStack, message: rawMsg })) {
      return null
    }
    const safeMessage = sanitizeSensitiveText(rawMsg).trim()
    if (!safeMessage) return null

    // Prevent noisy browser ResizeObserver/Script error loops
    if (/resizeobserver loop/i.test(safeMessage)) return null

    const safeStack = sanitizeSensitiveText(rawStack)
    const appName = detectAppName(input.appName)
    const appVersion = getAppVersionFor(appName)
    const pageName =
      input.pageName ||
      (typeof window !== 'undefined' ? window.location.pathname || '/' : '/')
    const featureName = detectFeatureFromPath(pageName, input.featureName)
    const errorType = input.errorType || 'runtime'

    const built = buildBanglaErrorExplanation({
      safeMessage,
      appName,
      featureName,
      pageName,
      errorType,
      explicitSeverity: input.severity,
    })

    const errorCode = input.errorCode || built.code
    const severity = input.severity || built.severity
    const fingerprint = `${appName}|${errorCode}|${pageName}|${normalizeMessageForFingerprint(safeMessage)}`.slice(0, 180)
    const nowIso = new Date().toISOString()

    const localLogs = readLocalErrorLogs()
    const existingIdx = localLogs.findIndex((item) => item.fingerprint === fingerprint)

    let record: AppErrorRecord
    if (existingIdx >= 0) {
      const existing = localLogs[existingIdx]
      record = {
        ...existing,
        app_version: appVersion,
        safe_message: safeMessage,
        safe_stack: safeStack || existing.safe_stack,
        occurrence_count: existing.occurrence_count + 1,
        last_seen_at: nowIso,
        bangla_explanation: built.explanation,
        status: existing.status === 'resolved' ? 'open' : existing.status,
        resolved_at: existing.status === 'resolved' ? null : existing.resolved_at,
        source: 'local',
      }
      localLogs.splice(existingIdx, 1)
      localLogs.unshift(record)
    } else {
      record = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        fingerprint,
        error_code: errorCode,
        app_name: appName,
        app_version: appVersion,
        feature_name: featureName,
        page_name: pageName,
        error_type: errorType,
        safe_message: safeMessage,
        safe_stack: safeStack,
        component_info: sanitizeSensitiveText(input.componentInfo || '').slice(0, 280),
        request_id: sanitizeSensitiveText(input.requestId || '').slice(0, 64),
        severity,
        bangla_explanation: built.explanation,
        occurrence_count: 1,
        first_seen_at: nowIso,
        first_seen_version: appVersion,
        last_seen_at: nowIso,
        resolved_at: null,
        resolved_version: null,
        status: 'open',
        source: 'local',
      }
      localLogs.unshift(record)
    }

    writeLocalErrorLogs(localLogs)

    const queued = pendingQueue.get(fingerprint)
    pendingQueue.set(fingerprint, {
      ...record,
      occurrence_delta: queued ? queued.occurrence_delta + 1 : 1,
    })

    scheduleFlush(errorType === 'diagnostic_test' || severity === 'Critical')
    return record
  } catch {
    return null
  }
}

export function initErrorMonitor(scope: ErrorAppName = 'Shared'): void {
  defaultAppScope = scope
  if (monitorInitialized || typeof window === 'undefined') return
  monitorInitialized = true

  window.addEventListener('error', (event) => {
    const target = event.target as HTMLElement | null
    if (target && target !== (window as unknown as HTMLElement) && target.tagName) {
      const tag = target.tagName.toLowerCase()
      if (tag === 'script' || tag === 'link') {
        const src = (target as HTMLScriptElement).src || (target as HTMLLinkElement).href || ''
        if (src && !src.includes('extension')) {
          captureAppError({
            message: `Failed to load ${tag} resource: ${src}`,
            errorType: 'resource_load',
            errorCode: 'ERR-ASSET-LOAD',
            severity: 'High',
          })
        }
      }
      return
    }
    const errStack = event.error instanceof Error ? event.error.stack || '' : ''
    if (
      isBrowserExtensionError({
        filename: event.filename,
        stack: errStack,
        message: event.message,
      })
    ) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    captureAppError({
      error: event.error,
      message: event.message || 'Unhandled window error',
      errorType: 'window_error',
    })
  }, true)

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    const stack = reason instanceof Error ? reason.stack || '' : ''
    const msg =
      reason instanceof Error
        ? reason.message
        : typeof reason === 'string'
          ? reason
          : typeof reason === 'object' && reason?.message
            ? String(reason.message)
            : ''
    if (!msg) return
    if (isBrowserExtensionError({ stack, message: msg })) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    captureAppError({
      error: reason,
      message: msg,
      errorType: 'unhandled_rejection',
    })
  })

  window.addEventListener('online', () => {
    scheduleFlush(false)
  })
}

export async function fetchMergedErrorLogs(
  adminClient: SupabaseClient | null
): Promise<{ logs: AppErrorRecord[]; remoteSupported: boolean; remoteError?: string }> {
  const local = readLocalErrorLogs()
  if (!adminClient) {
    return { logs: local, remoteSupported: false }
  }

  try {
    const { data, error } = await adminClient
      .from('app_error_logs')
      .select('*')
      .order('last_seen_at', { ascending: false })
      .limit(150)

    if (error) {
      return {
        logs: local,
        remoteSupported: false,
        remoteError: error.message,
      }
    }

    const remoteList = (Array.isArray(data) ? data : []).map((row: any) => ({
      ...row,
      bangla_explanation:
        row.bangla_explanation && typeof row.bangla_explanation === 'object'
          ? row.bangla_explanation
          : buildBanglaErrorExplanation({
              safeMessage: row.safe_message || '',
              appName: row.app_name || 'User App',
              featureName: row.feature_name || 'General',
              pageName: row.page_name || '/',
              errorType: row.error_type || 'runtime',
              explicitSeverity: row.severity,
            }).explanation,
      source: 'supabase' as const,
    })) as AppErrorRecord[]

    const byFingerprint = new Map<string, AppErrorRecord>()
    for (const r of remoteList) byFingerprint.set(r.fingerprint, r)
    for (const l of local) {
      if (!byFingerprint.has(l.fingerprint)) {
        byFingerprint.set(l.fingerprint, l)
      }
    }

    const merged = Array.from(byFingerprint.values()).sort(
      (a, b) => new Date(b.last_seen_at).getTime() - new Date(a.last_seen_at).getTime()
    )
    return { logs: merged, remoteSupported: true }
  } catch (err: any) {
    return {
      logs: local,
      remoteSupported: false,
      remoteError: err?.message || 'Remote error log fetch failed',
    }
  }
}

export async function updateErrorLogStatus(
  adminClient: SupabaseClient | null,
  record: AppErrorRecord,
  status: ErrorStatus
): Promise<{ ok: boolean; error?: string }> {
  const version = getAppVersionFor(record.app_name)
  const local = readLocalErrorLogs()
  const idx = local.findIndex((item) => item.fingerprint === record.fingerprint || item.id === record.id)
  if (idx >= 0) {
    local[idx] = {
      ...local[idx],
      status,
      resolved_at: status === 'resolved' ? new Date().toISOString() : null,
      resolved_version: status === 'resolved' ? version : local[idx].resolved_version,
    }
    writeLocalErrorLogs(local)
  }

  if (!adminClient || record.source === 'local') {
    return { ok: true }
  }

  try {
    const { error } = await adminClient.rpc('admin_update_error_log_status', {
      p_id: record.id,
      p_status: status,
      p_resolved_version: version,
    })
    if (error) return { ok: false, error: error.message }
    return { ok: true }
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to update status' }
  }
}

export function clearLocalErrorLogs(): void {
  pendingQueue.clear()
  writeLocalErrorLogs([])
}

export function subscribeLocalErrorLogs(callback: () => void): () => void {
  if (typeof window === 'undefined') return () => {}
  const handler = () => callback()
  window.addEventListener(ERROR_UPDATE_EVENT, handler)
  return () => window.removeEventListener(ERROR_UPDATE_EVENT, handler)
}

export function getLocalErrorLogsSnapshot(): AppErrorRecord[] {
  return readLocalErrorLogs()
}
