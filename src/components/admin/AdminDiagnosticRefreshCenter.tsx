import { useCallback, useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import {
  Activity,
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  History,
  Info,
  RefreshCw,
  Rocket,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  Wrench,
} from 'lucide-react'
import type { BusinessSettings, PublishedAppSettings } from '../../types'
import type { AdminLiveFinancialMetrics } from '../../lib/adminFinancialOverview'
import { triggerDirectFileDownload } from '../../lib/downloadZip'
import {
  ADMIN_APK_VERSION_CODE,
  ADMIN_APP_VERSION,
  USER_APK_VERSION_CODE,
  USER_APP_VERSION,
} from '../../lib/pwa'
import {
  type AppErrorRecord,
  type ErrorStatus,
  captureAppError,
  fetchMergedErrorLogs,
  subscribeLocalErrorLogs,
  updateErrorLogStatus,
} from '../../lib/errorMonitor'
import {
  type GlobalRefreshClientState,
  type GlobalRefreshCommand,
  type RefreshTargetApp,
  REFRESH_STATE_CHANGED_EVENT,
  fetchRefreshHistory,
  getGlobalRefreshClientState,
  issueGlobalRefresh,
  triggerLocalAdminRefresh,
} from '../../lib/globalRefresh'
import {
  type CheckStatus,
  type DiagnosticRunResult,
  type ReleaseZipAvailabilityItem,
  buildDiagnosticReportZipBlob,
  checkReleaseZipAvailability,
  readLocalDiagnosticHistory,
  runFullProjectDiagnostics,
} from '../../lib/projectDiagnostics'
import { downloadBlobFile } from '../../lib/zipBuilder'

interface Props {
  adminClient: SupabaseClient | null
  settings: PublishedAppSettings
  businessSettings: BusinessSettings
  metrics: AdminLiveFinancialMetrics | null
  isDevInspectActive?: boolean
  onNotify: (msg: string) => void
  onReloadAdminData: () => Promise<void>
}

const STATUS_BADGE_MAP: Record<CheckStatus, { label: string; cls: string }> = {
  PASS: { label: 'PASS', cls: 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200' },
  WARNING: { label: 'WARNING', cls: 'border-amber-400/50 bg-amber-500/20 text-amber-200' },
  FAIL: { label: 'FAIL', cls: 'border-rose-400/60 bg-rose-500/25 text-rose-200' },
  BLOCKED: { label: 'BLOCKED', cls: 'border-orange-400/50 bg-orange-500/20 text-orange-200' },
  'NOT TESTABLE': { label: 'NOT TESTABLE', cls: 'border-slate-400/40 bg-slate-500/20 text-slate-200' },
}

const OVERALL_COLOR_MAP: Record<string, string> = {
  Healthy: 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200',
  Warning: 'border-amber-400/60 bg-amber-500/15 text-amber-200',
  Error: 'border-rose-400/70 bg-rose-500/20 text-rose-200',
  Offline: 'border-slate-400/60 bg-slate-500/20 text-slate-200',
  Unknown: 'border-blue-400/50 bg-blue-500/15 text-cyan-200',
}

function formatDateTimeBn(iso?: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString('bn-BD', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

export default function AdminDiagnosticRefreshCenter({
  adminClient,
  settings,
  businessSettings,
  metrics,
  isDevInspectActive = false,
  onNotify,
  onReloadAdminData,
}: Props) {
  const [diagRunning, setDiagRunning] = useState(false)
  const [diagResult, setDiagResult] = useState<DiagnosticRunResult | null>(() => readLocalDiagnosticHistory()[0] || null)
  const [diagHistory, setDiagHistory] = useState<DiagnosticRunResult[]>(() => readLocalDiagnosticHistory())
  const [diagFilter, setDiagFilter] = useState<'ALL' | 'ISSUES'>('ALL')

  const [errorLogs, setErrorLogs] = useState<AppErrorRecord[]>([])
  const [errorRemoteSupported, setErrorRemoteSupported] = useState(true)
  const [errorRemoteHint, setErrorRemoteHint] = useState('')
  const [errorFilter, setErrorFilter] = useState<'open' | 'all' | 'resolved' | 'ignored'>('open')
  const [expandedErrorId, setExpandedErrorId] = useState<string | null>(null)
  const [errorBusyId, setErrorBusyId] = useState<string | null>(null)

  const [refreshTarget, setRefreshTarget] = useState<RefreshTargetApp>('all')
  const [refreshReason, setRefreshReason] = useState('সিস্টেম সিঙ্ক ও নিরাপদ ক্যাশ রিফ্রেশ')
  const [refreshBusy, setRefreshBusy] = useState(false)
  const [localRefreshBusy, setLocalRefreshBusy] = useState(false)
  const [refreshHistory, setRefreshHistory] = useState<GlobalRefreshCommand[]>([])
  const [refreshRemoteSupported, setRefreshRemoteSupported] = useState(true)
  const [clientRefreshState, setClientRefreshState] = useState<GlobalRefreshClientState>(() =>
    getGlobalRefreshClientState()
  )

  const [zipItems, setZipItems] = useState<ReleaseZipAvailabilityItem[]>([])
  const [zipChecking, setZipChecking] = useState(false)
  const [downloadingZip, setDownloadingZip] = useState<{ file: string; percent: number } | null>(null)

  const loadMonitoringData = useCallback(async () => {
    const [errRes, refRes] = await Promise.all([
      fetchMergedErrorLogs(adminClient),
      fetchRefreshHistory(adminClient),
    ])
    setErrorLogs(errRes.logs)
    setErrorRemoteSupported(errRes.remoteSupported)
    setErrorRemoteHint(errRes.remoteError || '')
    setRefreshHistory(refRes.rows)
    setRefreshRemoteSupported(refRes.remoteSupported)
  }, [adminClient])

  const verifyZips = useCallback(async () => {
    setZipChecking(true)
    try {
      const list = await checkReleaseZipAvailability()
      setZipItems(list)
    } finally {
      setZipChecking(false)
    }
  }, [])

  useEffect(() => {
    void loadMonitoringData()
    void verifyZips()

    const unsubErrors = subscribeLocalErrorLogs(() => {
      void loadMonitoringData()
    })
    const onRefreshState = () => {
      setClientRefreshState(getGlobalRefreshClientState())
    }
    window.addEventListener(REFRESH_STATE_CHANGED_EVENT, onRefreshState)

    return () => {
      unsubErrors()
      window.removeEventListener(REFRESH_STATE_CHANGED_EVENT, onRefreshState)
    }
  }, [loadMonitoringData, verifyZips])

  const handleRunFullDiagnostic = async () => {
    setDiagRunning(true)
    try {
      const errSnapshot = await fetchMergedErrorLogs(adminClient)
      setErrorLogs(errSnapshot.logs)
      const result = await runFullProjectDiagnostics({
        adminClient,
        settings,
        businessSettings,
        metrics,
        errorLogs: errSnapshot.logs,
      })
      setDiagResult(result)
      setDiagHistory(readLocalDiagnosticHistory())
      setZipItems(result.zipAvailability)
      onNotify(
        `ডায়াগনস্টিক সম্পন্ন: ${result.overallStatus} (${result.healthScore}/100) · PASS ${result.counts.passed}, WARNING ${result.counts.warning}, FAIL ${result.counts.failed}`
      )
    } catch (err: any) {
      onNotify(`ডায়াগনস্টিক ব্যর্থ: ${err?.message || 'অজানা ত্রুটি'}`)
    } finally {
      setDiagRunning(false)
    }
  }

  const handleDownloadDiagnosticZip = async () => {
    let activeRun = diagResult
    let currentErrors = errorLogs
    if (!activeRun) {
      setDiagRunning(true)
      try {
        const errSnapshot = await fetchMergedErrorLogs(adminClient)
        currentErrors = errSnapshot.logs
        activeRun = await runFullProjectDiagnostics({
          adminClient,
          settings,
          businessSettings,
          metrics,
          errorLogs: currentErrors,
        })
        setDiagResult(activeRun)
        setDiagHistory(readLocalDiagnosticHistory())
      } finally {
        setDiagRunning(false)
      }
    }
    if (!activeRun) return
    const blob = buildDiagnosticReportZipBlob(activeRun, currentErrors)
    downloadBlobFile(blob, 'Hat-Khoroch-Full-Diagnostic-Report.zip')
    onNotify('৮-ফাইল সমৃদ্ধ Hat-Khoroch-Full-Diagnostic-Report.zip ডাউনলোড শুরু হয়েছে।')
  }

  const handleSendGlobalRefresh = async () => {
    if (isDevInspectActive) {
      onNotify('Preview Inspect মোডে Global Refresh পাঠানো যায় না। আসল Admin একাউন্টে লগইন করুন।')
      return
    }
    setRefreshBusy(true)
    try {
      const res = await issueGlobalRefresh(adminClient, {
        targetApp: refreshTarget,
        minDelayMs: 250,
        maxDelayMs: 3200,
        clearCaches: true,
        reloadSw: true,
        reason: refreshReason.trim() || 'Admin triggered safe global refresh',
      })
      if (!res.ok) {
        onNotify(`Global Refresh ব্যর্থ: ${res.error || 'SQL মাইগ্রেশন প্রয়োজন হতে পারে'}`)
        return
      }
      await onReloadAdminData()
      await loadMonitoringData()
      setClientRefreshState(getGlobalRefreshClientState())
      onNotify(
        res.deduplicated
          ? 'সাম্প্রতিক কমান্ডটি ইতিমধ্যেই সক্রিয় আছে (অতিরিক্ত ডুপ্লিকেট থামানো হয়েছে)।'
          : `নিরাপদ Global Refresh কমান্ড পাঠানো হয়েছে (${refreshTarget.toUpperCase()})! ইউজার লগইন/ব্যালেন্স সম্পূর্ণ নিরাপদ রয়েছে।`
      )
    } finally {
      setRefreshBusy(false)
    }
  }

  const handleLocalAdminRefresh = async () => {
    setLocalRefreshBusy(true)
    try {
      const next = await triggerLocalAdminRefresh()
      setClientRefreshState(next)
      await onReloadAdminData()
      await loadMonitoringData()
      onNotify(`নিজের Admin অ্যাপ নিরাপদভাবে রিফ্রেশ হয়েছে (${next.cachesClearedCount}টি ক্যাশ পরিষ্কার)।`)
    } finally {
      setLocalRefreshBusy(false)
    }
  }

  const handleErrorStatusChange = async (record: AppErrorRecord, nextStatus: ErrorStatus) => {
    setErrorBusyId(record.id)
    try {
      const res = await updateErrorLogStatus(adminClient, record, nextStatus)
      if (!res.ok) {
        onNotify(`স্ট্যাটাস আপডেট ব্যর্থ: ${res.error}`)
      } else {
        await loadMonitoringData()
        onNotify(`এরর (${record.error_code}) স্ট্যাটাস "${nextStatus}" করা হয়েছে।`)
      }
    } finally {
      setErrorBusyId(null)
    }
  }

  const handleSendSafeMonitorProbe = async () => {
    captureAppError({
      message: 'Admin Self-Verification Informational Check (No Crash)',
      appName: 'Admin App',
      featureName: 'Diagnostic & Error Monitor',
      pageName: '/admin?tab=diagnostics',
      errorType: 'diagnostic_test',
      errorCode: 'INFO-SELF-TEST',
      severity: 'Informational',
    })
    window.setTimeout(() => {
      void loadMonitoringData()
    }, 350)
    onNotify('নিরাপদ Informational মনিটর এন্ট্রি যুক্ত হয়েছে।')
  }

  const handleReleaseZipDownload = async (item: ReleaseZipAvailabilityItem) => {
    if (!item.available) {
      onNotify(`${item.filename} এখনো সার্ভারে বিল্ড করা হয়নি।`)
      return
    }
    setDownloadingZip({ file: item.filename, percent: 1 })
    try {
      const res = await triggerDirectFileDownload(item.path, item.filename, (pct) => {
        setDownloadingZip({ file: item.filename, percent: pct })
      })
      onNotify(
        res.ok
          ? `${item.filename} ডাউনলোড সম্পন্ন হয়েছে!`
          : `${item.filename} ব্রাউজারে ওপেন হয়েছে।`
      )
    } finally {
      setDownloadingZip(null)
    }
  }

  const filteredChecks = useMemo(() => {
    if (!diagResult) return []
    if (diagFilter === 'ISSUES') {
      return diagResult.checks.filter((c) => c.status !== 'PASS')
    }
    return diagResult.checks
  }, [diagResult, diagFilter])

  const filteredErrors = useMemo(() => {
    if (errorFilter === 'all') return errorLogs
    return errorLogs.filter((e) => e.status === errorFilter)
  }, [errorLogs, errorFilter])

  const openErrorCount = useMemo(
    () => errorLogs.filter((e) => e.status === 'open').length,
    [errorLogs]
  )
  const criticalOpenCount = useMemo(
    () =>
      errorLogs.filter(
        (e) => e.status === 'open' && (e.severity === 'Critical' || e.severity === 'High')
      ).length,
    [errorLogs]
  )

  return (
    <div className="space-y-4">
      {/* HERO HEADER */}
      <section className="rounded-3xl border border-cyan-400/45 bg-gradient-to-br from-[#0b2350] via-[#081736] to-[#061025] p-4 shadow-xl space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-0.5 text-[10px] font-black text-cyan-200">
                <ShieldCheck size={12} /> সিস্টেম ডায়াগনস্টিক ও গ্লোবাল রিফ্রেশ সেন্টার
              </span>
              {diagResult && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-black ${
                    OVERALL_COLOR_MAP[diagResult.overallStatus] || OVERALL_COLOR_MAP.Unknown
                  }`}
                >
                  {diagResult.overallStatus} • {diagResult.healthScore}/100
                </span>
              )}
            </div>
            <h2 className="text-base sm:text-lg font-black text-white">
              পূর্ণাঙ্গ প্রজেক্ট স্বাস্থ্য যাচাই, এরর মনিটর ও নিরাপদ রিকভারি
            </h2>
            <p className="text-xs text-slate-300 leading-relaxed">
              এক ক্লিকে ডাটাবেজ, RLS, User App, Admin App, Global Refresh ও Release ZIP যাচাই করুন এবং বাংলায় সহজ সমাধান দেখুন।
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            <button
              type="button"
              disabled={diagRunning}
              onClick={() => void handleRunFullDiagnostic()}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2 text-xs font-black text-slate-950 shadow-[0_0_20px_rgba(0,229,255,0.35)] hover:brightness-110 active:scale-[0.98] transition disabled:opacity-60"
            >
              <RefreshCw size={15} className={diagRunning ? 'animate-spin' : ''} />
              <span>{diagRunning ? 'পরীক্ষা চলছে...' : 'RUN FULL DIAGNOSTIC'}</span>
            </button>

            <button
              type="button"
              disabled={diagRunning}
              onClick={() => void handleDownloadDiagnosticZip()}
              className="min-h-[42px] inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-400/50 bg-emerald-500/15 px-3.5 py-2 text-xs font-black text-emerald-200 hover:bg-emerald-500/25 active:scale-[0.98] transition disabled:opacity-60"
            >
              <Archive size={15} />
              <span>ডায়াগনস্টিক রিপোর্ট ZIP (৮ ফাইল)</span>
            </button>
          </div>
        </div>

        {/* Summary Counters */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-xs">
          <div className="rounded-2xl border border-emerald-400/35 bg-emerald-500/10 p-2.5">
            <p className="text-[11px] font-bold text-emerald-200">PASS (সফল)</p>
            <p className="mt-0.5 text-lg font-black text-white tabular-nums">
              {diagResult ? diagResult.counts.passed : '—'}
            </p>
          </div>
          <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-2.5">
            <p className="text-[11px] font-bold text-amber-200">WARNING (সতর্কতা)</p>
            <p className="mt-0.5 text-lg font-black text-white tabular-nums">
              {diagResult ? diagResult.counts.warning : '—'}
            </p>
          </div>
          <div className="rounded-2xl border border-rose-400/35 bg-rose-500/10 p-2.5">
            <p className="text-[11px] font-bold text-rose-200">FAIL (ত্রুটি)</p>
            <p className="mt-0.5 text-lg font-black text-white tabular-nums">
              {diagResult ? diagResult.counts.failed : '—'}
            </p>
          </div>
          <div className="rounded-2xl border border-orange-400/35 bg-orange-500/10 p-2.5">
            <p className="text-[11px] font-bold text-orange-200">BLOCKED / NOT TESTABLE</p>
            <p className="mt-0.5 text-lg font-black text-white tabular-nums">
              {diagResult ? diagResult.counts.blocked + diagResult.counts.notTestable : '—'}
            </p>
          </div>
          <div className="col-span-2 sm:col-span-1 rounded-2xl border border-cyan-400/35 bg-cyan-500/10 p-2.5">
            <p className="text-[11px] font-bold text-cyan-200">খোলা এরর লগ</p>
            <p className="mt-0.5 text-lg font-black text-white tabular-nums">
              {openErrorCount} {criticalOpenCount > 0 ? `(${criticalOpenCount} Critical)` : ''}
            </p>
          </div>
        </div>
      </section>

      {/* SECTION 1: SAFE GLOBAL APP REFRESH & RECOVERY CENTER */}
      <section className="rounded-3xl border border-indigo-400/40 bg-[#081533]/95 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/50 bg-indigo-500/20 text-indigo-300">
              <Rocket size={18} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white">
                Global App Refresh & Safe Cache Recovery
              </h3>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                সকল সক্রিয় ইউজার বা অ্যাডমিন ডিভাইসে স্ট্যাগার্ড ডিলে (২৫০ms–৩.২s) নিরাপদ ক্যাশ ও Service Worker রিফ্রেশ পাঠান।{' '}
                <strong className="text-emerald-300">লগইন সেশন, পাসওয়ার্ড, ব্যালেন্স ও ডাটাবেজ কখনোই মুছবে না।</strong>
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={localRefreshBusy}
            onClick={() => void handleLocalAdminRefresh()}
            className="min-h-[38px] shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/45 bg-cyan-500/15 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
          >
            <RefreshCw size={13} className={localRefreshBusy ? 'animate-spin' : ''} />
            <span>নিজের Admin রিফ্রেশ করুন</span>
          </button>
        </div>

        {!refreshRemoteSupported && (
          <div className="rounded-2xl border border-amber-400/45 bg-amber-500/10 p-3 text-xs text-amber-100">
            <strong>SQL মাইগ্রেশন প্রয়োজন:</strong> রিমোট Global Refresh চালু করতে Supabase SQL Editor-এ{' '}
            <code className="text-amber-300">supabase/migrations/20261206_global_refresh_diagnostics_errors.sql</code> রান করুন।
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-4 space-y-1">
            <label className="text-[11px] font-bold text-slate-300">কোন অ্যাপে রিফ্রেশ পাঠাবেন?</label>
            <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-[#050d21] p-1">
              {[
                { id: 'all', label: 'All Apps' },
                { id: 'user', label: 'User App' },
                { id: 'admin', label: 'Admin App' },
              ].map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setRefreshTarget(opt.id as RefreshTargetApp)}
                  className={`rounded-xl py-2 text-[11px] font-black transition ${
                    refreshTarget === opt.id
                      ? 'bg-indigo-500 text-white shadow'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="md:col-span-5 space-y-1">
            <label className="text-[11px] font-bold text-slate-300">রিফ্রেশের কারণ / নোট</label>
            <input
              type="text"
              value={refreshReason}
              onChange={(e) => setRefreshReason(e.target.value)}
              placeholder="উদাহরণ: নতুন আপডেট ও সেটিংস সিঙ্ক"
              className="w-full rounded-xl border border-blue-500/35 bg-[#050d21] px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
            />
          </div>

          <div className="md:col-span-3">
            <button
              type="button"
              disabled={refreshBusy}
              onClick={() => void handleSendGlobalRefresh()}
              className="w-full min-h-[40px] inline-flex items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-400 to-cyan-400 px-3 py-2 text-xs font-black text-slate-950 shadow hover:brightness-110 transition disabled:opacity-60"
            >
              <RefreshCw size={14} className={refreshBusy ? 'animate-spin' : ''} />
              <span>{refreshBusy ? 'পাঠানো হচ্ছে...' : 'গ্লোবাল রিফ্রেশ পাঠান'}</span>
            </button>
          </div>
        </div>

        {/* Client Last Refresh Telemetry (Local Device Safety Record) */}
        <div className="rounded-2xl border border-white/10 bg-[#050d21]/90 p-3 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="space-y-0.5">
            <p className="font-bold text-cyan-200">
              সর্বশেষ ক্লায়েন্ট রিফ্রেশ:{' '}
              <span className="text-white">{formatDateTimeBn(clientRefreshState.lastExecutedAt)}</span> ·{' '}
              স্ট্যাটাস:{' '}
              <span
                className={
                  clientRefreshState.lastStatus === 'success'
                    ? 'text-emerald-300'
                    : clientRefreshState.lastStatus === 'failed'
                      ? 'text-rose-300'
                      : 'text-amber-300'
                }
              >
                {clientRefreshState.lastStatus}
              </span>
            </p>
            <p className="text-slate-400">
              ভার্সন: v{clientRefreshState.lastVersionTag} · ক্যাশ পরিষ্কার: {clientRefreshState.cachesClearedCount}টি ·{' '}
              স্ট্যাগার ডিলে: {clientRefreshState.lastDelayMs}ms
            </p>
          </div>
          {refreshHistory.length > 0 && (
            <span className="rounded-xl border border-indigo-400/35 bg-indigo-500/15 px-2.5 py-1 font-bold text-indigo-200">
              সর্বশেষ কমান্ড: {refreshHistory[0].target_app.toUpperCase()} ({formatDateTimeBn(refreshHistory[0].created_at)})
            </span>
          )}
        </div>

        {refreshHistory.length > 0 && (
          <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
            {refreshHistory.slice(0, 5).map((cmd) => (
              <div
                key={cmd.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#061129] px-3 py-1.5 text-[11px]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="rounded-md bg-cyan-500/20 px-1.5 py-0.5 font-black text-cyan-200 uppercase">
                    {cmd.target_app}
                  </span>
                  <span className="text-slate-200 truncate">{cmd.reason || 'Global Refresh'}</span>
                </div>
                <span className="text-slate-400 tabular-nums shrink-0">{formatDateTimeBn(cmd.created_at)}</span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* SECTION 2: DIAGNOSTIC CHECKLIST & REGRESSION DIFF */}
      <section className="rounded-3xl border border-blue-500/35 bg-[#081533]/95 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <Activity size={17} className="text-cyan-300" />
              <span>বিস্তারিত সিস্টেম ডায়াগনস্টিক ফলাফল</span>
            </h3>
            <p className="text-[11px] text-slate-300">
              {diagResult
                ? `সর্বশেষ পরীক্ষা: ${formatDateTimeBn(diagResult.createdAt)} · বিল্ড: ${diagResult.compiledBuildId}`
                : 'এখনো ডায়াগনস্টিক চালানো হয়নি — উপরের "RUN FULL DIAGNOSTIC" বাটন চাপুন।'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-[#050d21] p-1 text-[11px]">
            <button
              type="button"
              onClick={() => setDiagFilter('ALL')}
              className={`rounded-lg px-2.5 py-1 font-bold ${
                diagFilter === 'ALL' ? 'bg-cyan-400 text-slate-950' : 'text-slate-300'
              }`}
            >
              সব ({diagResult?.checks.length || 0})
            </button>
            <button
              type="button"
              onClick={() => setDiagFilter('ISSUES')}
              className={`rounded-lg px-2.5 py-1 font-bold ${
                diagFilter === 'ISSUES' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
              }`}
            >
              সমস্যা / নোটিশ ({diagResult ? diagResult.checks.filter((c) => c.status !== 'PASS').length : 0})
            </button>
          </div>
        </div>

        {/* Regression Comparison Strip */}
        {diagResult && (
          <div className="grid grid-cols-3 gap-2 rounded-2xl border border-white/10 bg-[#050d21]/90 p-2.5 text-[11px]">
            <div>
              <span className="text-slate-400">নতুন সমস্যা: </span>
              <strong className={diagResult.regression.newIssues.length > 0 ? 'text-rose-300' : 'text-emerald-300'}>
                {diagResult.regression.newIssues.length}
              </strong>
            </div>
            <div>
              <span className="text-slate-400">সমাধান হয়েছে: </span>
              <strong className="text-emerald-300">{diagResult.regression.fixedIssues.length}</strong>
            </div>
            <div>
              <span className="text-slate-400">পুনরাবৃত্তি: </span>
              <strong className={diagResult.regression.repeatedIssues.length > 0 ? 'text-amber-300' : 'text-slate-200'}>
                {diagResult.regression.repeatedIssues.length}
              </strong>
            </div>
          </div>
        )}

        <div className="space-y-2">
          {filteredChecks.map((check) => {
            const badge = STATUS_BADGE_MAP[check.status]
            return (
              <div
                key={check.id}
                className="rounded-2xl border border-white/10 bg-[#061129]/95 p-3 space-y-1.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className={`rounded-lg border px-2 py-0.5 text-[10px] font-black shrink-0 ${badge.cls}`}>
                      {badge.label}
                    </span>
                    <span className="rounded-md bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-cyan-300 shrink-0">
                      {check.category}
                    </span>
                    <p className="font-black text-white">{check.titleBn}</p>
                  </div>
                  <span className="text-[10px] font-mono text-slate-400 shrink-0">{check.durationMs}ms</span>
                </div>

                <p className="text-[11.5px] text-slate-200 leading-relaxed">{check.detailBn}</p>
                <p className="text-[10.5px] font-mono text-slate-400 break-words">{check.detail}</p>

                {check.suggestedFix && (
                  <div className="rounded-xl border border-cyan-400/25 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] text-cyan-100 flex items-start gap-1.5">
                    <Wrench size={13} className="shrink-0 mt-0.5 text-cyan-300" />
                    <span>
                      <strong>সমাধান:</strong> {check.suggestedFix}
                    </span>
                  </div>
                )}
              </div>
            )
          })}
        </div>

        {/* Recent Diagnostic History */}
        {diagHistory.length > 1 && (
          <div className="pt-2 border-t border-white/10 space-y-1.5">
            <p className="text-[11px] font-black text-slate-300 flex items-center gap-1.5">
              <History size={13} className="text-cyan-300" /> সাম্প্রতিক ডায়াগনস্টিক হিস্ট্রি ({diagHistory.length})
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {diagHistory.slice(0, 3).map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl border border-white/10 bg-[#050d21] p-2.5 text-[11px] space-y-0.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-white">{item.overallStatus}</span>
                    <span className="font-mono text-cyan-300">{item.healthScore}/100</span>
                  </div>
                  <p className="text-slate-400">{formatDateTimeBn(item.createdAt)}</p>
                  <p className="text-[10px] text-slate-300">
                    PASS {item.counts.passed} · WARN {item.counts.warning} · FAIL {item.counts.failed}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* SECTION 3: AUTOMATIC ERROR MONITOR + 8-POINT BANGLA EXPLAINER */}
      <section className="rounded-3xl border border-rose-400/35 bg-[#081533]/95 p-4 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-start gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-rose-400/50 bg-rose-500/20 text-rose-300">
              <ShieldAlert size={18} />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-black text-white">
                Automatic Error Monitor ও সহজ বাংলা ব্যাখ্যা
              </h3>
              <p className="text-[11px] text-slate-300">
                পাসওয়ার্ড, পিন, ফোন ও টোকেন অটোমেটিক মাস্ক করে একই এরর গ্রুপ আকারে দেখায় এবং Confirmed vs Probable কারণ শনাক্ত করে।
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleSendSafeMonitorProbe()}
            className="min-h-[34px] shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-[11px] font-bold text-slate-200 hover:bg-white/10 transition"
          >
            <Info size={13} className="text-cyan-300" />
            <span>টেস্ট মনিটর এন্ট্রি পাঠান</span>
          </button>
        </div>

        {!errorRemoteSupported && (
          <div className="rounded-2xl border border-amber-400/45 bg-amber-500/10 p-2.5 text-[11px] text-amber-100">
            <strong>লোকালাইজড মোড:</strong> রিমোট <code className="text-amber-300">app_error_logs</code> টেবিল এখনো পাওয়া যায়নি ({errorRemoteHint || 'SQL pending'})। বর্তমান ব্রাউজারের লগ দেখানো হচ্ছে।
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5 text-[11px]">
            {(
              [
                ['open', `খোলা (${errorLogs.filter((e) => e.status === 'open').length})`],
                ['all', `সব (${errorLogs.length})`],
                ['resolved', `সমাধান হয়েছে (${errorLogs.filter((e) => e.status === 'resolved').length})`],
                ['ignored', `উপেক্ষিত (${errorLogs.filter((e) => e.status === 'ignored').length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setErrorFilter(id)}
                className={`rounded-xl px-3 py-1 font-bold border transition ${
                  errorFilter === id
                    ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                    : 'border-white/10 bg-[#050d21] text-slate-300 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => void loadMonitoringData()}
            className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300 hover:underline"
          >
            <RefreshCw size={12} /> রিফ্রেশ লগ
          </button>
        </div>

        {filteredErrors.length === 0 ? (
          <div className="rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-center text-xs text-emerald-200">
            <CheckCircle2 size={20} className="mx-auto mb-1 text-emerald-300" />
            এই ফিল্টারে কোনো এরর লগ নেই! সিস্টেম পরিষ্কার রয়েছে।
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredErrors.map((err) => {
              const isExpanded = expandedErrorId === err.id
              const bn = err.bangla_explanation
              const sevColor =
                err.severity === 'Critical'
                  ? 'border-rose-500/60 bg-rose-500/20 text-rose-200'
                  : err.severity === 'High'
                    ? 'border-orange-400/60 bg-orange-500/20 text-orange-200'
                    : err.severity === 'Informational'
                      ? 'border-cyan-400/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-amber-400/50 bg-amber-500/15 text-amber-200'

              return (
                <div
                  key={err.id}
                  className="rounded-2xl border border-white/15 bg-[#061129] p-3 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="space-y-1 min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`rounded-md border px-2 py-0.5 text-[10px] font-black ${sevColor}`}>
                          {err.severity}
                        </span>
                        <span className="rounded-md bg-white/10 px-2 py-0.5 text-[10px] font-mono text-cyan-200">
                          {err.error_code}
                        </span>
                        <span className="rounded-md bg-blue-500/20 px-2 py-0.5 text-[10px] font-bold text-blue-200">
                          {err.app_name} v{err.app_version}
                        </span>
                        <span className="rounded-md bg-purple-500/20 px-2 py-0.5 text-[10px] font-black text-purple-200 tabular-nums">
                          {err.occurrence_count}x ঘটেছে
                        </span>
                        <span
                          className={`rounded-md px-2 py-0.5 text-[10px] font-bold ${
                            bn?.causeConfidence === 'Confirmed Cause'
                              ? 'bg-emerald-500/20 text-emerald-200'
                              : 'bg-amber-500/20 text-amber-200'
                          }`}
                        >
                          {bn?.causeConfidence || 'Probable Cause'}
                        </span>
                      </div>

                      <p className="font-bold text-white leading-snug">{bn?.whatHappened || err.safe_message}</p>
                      <p className="text-[10.5px] font-mono text-slate-400 break-words">
                        {err.safe_message}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        প্রথম দেখা: {formatDateTimeBn(err.first_seen_at)} (v{err.first_seen_version}) · সর্বশেষ:{' '}
                        {formatDateTimeBn(err.last_seen_at)}
                        {err.resolved_at ? ` · সমাধান: ${formatDateTimeBn(err.resolved_at)} (v${err.resolved_version || err.app_version})` : ''}
                      </p>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setExpandedErrorId(isExpanded ? null : err.id)}
                        className="rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-2.5 py-1.5 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/20 inline-flex items-center gap-1"
                      >
                        <span>৮-পয়েন্ট বাংলা ব্যাখ্যা</span>
                        {isExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
                      </button>
                    </div>
                  </div>

                  {isExpanded && bn && (
                    <div className="rounded-2xl border border-cyan-400/25 bg-[#040c1f] p-3 grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-cyan-300 font-bold">১. কী সমস্যা হয়েছে: </span>
                        <span className="text-slate-200">{bn.whatHappened}</span>
                      </div>
                      <div>
                        <span className="text-cyan-300 font-bold">২. কোন অ্যাপে: </span>
                        <span className="text-slate-200">{bn.whichApp}</span>
                      </div>
                      <div>
                        <span className="text-cyan-300 font-bold">৩. কোথায় হয়েছে: </span>
                        <span className="text-slate-200">{bn.whereOccurred}</span>
                      </div>
                      <div>
                        <span className="text-cyan-300 font-bold">৪. কারণ ({bn.causeConfidence}): </span>
                        <span className="text-slate-200">{bn.probableCause}</span>
                      </div>
                      <div>
                        <span className="text-cyan-300 font-bold">৫. কোন অংশ প্রভাবিত: </span>
                        <span className="text-slate-200">{bn.affectedArea}</span>
                      </div>
                      <div>
                        <span className="text-cyan-300 font-bold">৬. কতটা গুরুতর: </span>
                        <span className="text-slate-200">{bn.severity}</span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-amber-300 font-bold">৭. কী পরীক্ষা করতে হবে: </span>
                        <span className="text-slate-200">{bn.whatToCheck}</span>
                      </div>
                      <div className="sm:col-span-2">
                        <span className="text-emerald-300 font-bold">৮. কীভাবে ঠিক করবেন: </span>
                        <span className="text-slate-100">{bn.suggestedFix}</span>
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {err.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={errorBusyId === err.id}
                        onClick={() => void handleErrorStatusChange(err, 'resolved')}
                        className="rounded-xl bg-emerald-500/20 border border-emerald-400/45 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                      >
                        Mark Resolved
                      </button>
                    )}
                    {err.status === 'open' && (
                      <button
                        type="button"
                        disabled={errorBusyId === err.id}
                        onClick={() => void handleErrorStatusChange(err, 'investigating')}
                        className="rounded-xl bg-amber-500/15 border border-amber-400/40 px-2.5 py-1 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25"
                      >
                        Investigating
                      </button>
                    )}
                    {err.status !== 'ignored' && err.status !== 'resolved' && (
                      <button
                        type="button"
                        disabled={errorBusyId === err.id}
                        onClick={() => void handleErrorStatusChange(err, 'ignored')}
                        className="rounded-xl bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-300 hover:bg-white/10"
                      >
                        Ignore
                      </button>
                    )}
                    {err.status !== 'open' && (
                      <button
                        type="button"
                        disabled={errorBusyId === err.id}
                        onClick={() => void handleErrorStatusChange(err, 'open')}
                        className="rounded-xl bg-white/5 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-slate-300 hover:bg-white/10"
                      >
                        Reopen
                      </button>
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* SECTION 4: FINAL VERIFIED RELEASE ZIP CENTER & APK BUILD STATUS */}
      <section className="rounded-3xl border border-emerald-400/35 bg-[#081533]/95 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm sm:text-base font-black text-white flex items-center gap-2">
              <Download size={17} className="text-emerald-300" />
              <span>Verified Final Release ZIP Download Center (৭টি প্যাকেজ)</span>
            </h3>
            <p className="text-[11px] text-slate-300">
              প্রতিটি ZIP ফাইলের প্রাপ্যতা লাইভ HTTP HEAD চেক করে দেখানো হয়েছে (অসম্পূর্ণ বা মিসিং ফাইল থাকলে পরিষ্কার সতর্কতা দেখাবে)।
            </p>
          </div>
          <button
            type="button"
            disabled={zipChecking}
            onClick={() => void verifyZips()}
            className="rounded-xl border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/25 inline-flex items-center gap-1"
          >
            <RefreshCw size={12} className={zipChecking ? 'animate-spin' : ''} />
            <span>পুনরায় যাচাই করুন</span>
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {zipItems.map((item) => {
            const isBusy = downloadingZip?.file === item.filename
            const sizeText =
              item.sizeBytes > 0
                ? item.sizeBytes >= 1024 * 1024
                  ? `${(item.sizeBytes / (1024 * 1024)).toFixed(2)} MB`
                  : `${Math.max(1, Math.round(item.sizeBytes / 1024))} KB`
                : 'Ready'

            return (
              <div
                key={item.filename}
                className="rounded-2xl border border-white/10 bg-[#061129] p-3 flex flex-col justify-between gap-2 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="font-black text-white">{item.labelBn}</p>
                    <span
                      className={`rounded-md border px-1.5 py-0.5 text-[10px] font-black shrink-0 ${
                        item.available
                          ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200'
                          : 'border-rose-400/50 bg-rose-500/20 text-rose-200'
                      }`}
                    >
                      {item.available ? `READY · ${sizeText}` : 'MISSING'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-300 leading-snug">{item.descriptionBn}</p>
                  <p className="text-[10px] font-mono text-cyan-300/85 truncate">{item.filename}</p>
                </div>

                <button
                  type="button"
                  disabled={!item.available || Boolean(downloadingZip)}
                  onClick={() => void handleReleaseZipDownload(item)}
                  className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:brightness-110 transition disabled:opacity-50"
                >
                  <Download size={13} />
                  <span>
                    {isBusy
                      ? `ডাউনলোড হচ্ছে (${downloadingZip?.percent || 0}%)`
                      : item.available
                        ? 'সরাসরি ডাউনলোড করুন'
                        : 'ফাইল পাওয়া যায়নি'}
                  </span>
                </button>
              </div>
            )
          })}
        </div>

        {/* Supabase Final SQL Setup & README + Security Hardening Direct Downloads */}
        <div className="rounded-2xl border border-cyan-400/35 bg-cyan-500/10 p-3.5 text-xs space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="font-black text-cyan-200 flex items-center gap-1.5">
              <Archive size={15} />
              <span>Supabase SQL Editor ফাইনাল সেটআপ ফাইল ও প্রজেক্ট ডেলিভারেবলস</span>
            </p>
            <span className="rounded-lg border border-cyan-400/45 bg-cyan-500/20 px-2 py-0.5 text-[10px] font-black text-cyan-100">
              IDEMPOTENT · ZERO DATA LOSS
            </span>
          </div>
          <p className="text-[11px] text-slate-200 leading-relaxed">
            গ্লোবাল রিফ্রেশ, অটো এরর মনিটর ও সিকিউরিটি/RLS হার্ডেনিং লাইভ Supabase-এ চালু করতে নিচের SQL ও README ডাউনলোড করে SQL Editor-এ রান করুন (কোনো ডেটা মুছে যাবে না)।
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                triggerDirectFileDownload('/HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql', 'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql')
              }
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:brightness-110 transition"
            >
              <Download size={13} />
              <span>HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDirectFileDownload('/HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql', 'HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql')
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/45 bg-emerald-400/15 px-3 py-1.5 text-[11px] font-black text-emerald-100 hover:bg-emerald-400/25 transition"
            >
              <Download size={13} />
              <span>RLS Security Hardening (.sql)</span>
            </button>
            <button
              type="button"
              onClick={() =>
                triggerDirectFileDownload(
                  '/HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md',
                  'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP-README.md'
                )
              }
              className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-300/45 bg-cyan-400/15 px-3 py-1.5 text-[11px] font-black text-cyan-100 hover:bg-cyan-400/25 transition"
            >
              <Download size={13} />
              <span>SQL Setup README (.md)</span>
            </button>
            <button
              type="button"
              onClick={() => triggerDirectFileDownload('/BUILD-REPORT-BN.md', 'BUILD-REPORT-BN.md')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300/45 bg-blue-400/15 px-3 py-1.5 text-[11px] font-black text-blue-100 hover:bg-blue-400/25 transition"
            >
              <Download size={13} />
              <span>Build Report (.md)</span>
            </button>
            <button
              type="button"
              onClick={() => triggerDirectFileDownload('/TESTING-AND-LIMITATIONS-REPORT.md', 'TESTING-AND-LIMITATIONS-REPORT.md')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300/45 bg-amber-400/15 px-3 py-1.5 text-[11px] font-black text-amber-100 hover:bg-amber-400/25 transition"
            >
              <Download size={13} />
              <span>Testing &amp; Limitations (.md)</span>
            </button>
            <button
              type="button"
              onClick={() => triggerDirectFileDownload('/PROJECT-SETUP-DEPLOYMENT-GUIDE.md', 'PROJECT-SETUP-DEPLOYMENT-GUIDE.md')}
              className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300/45 bg-emerald-400/15 px-3 py-1.5 text-[11px] font-black text-emerald-100 hover:bg-emerald-400/25 transition"
            >
              <Download size={13} />
              <span>Setup &amp; Deploy Guide (.md)</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
            <div className="rounded-xl border border-white/10 bg-[#050d21]/90 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-black text-white">User App Android APK</span>
                <span className="rounded px-1.5 py-0.5 text-[9.5px] font-bold bg-amber-500/20 text-amber-200">
                  v{settings.apk_latest_version || USER_APP_VERSION} ({settings.apk_version_code || USER_APK_VERSION_CODE})
                </span>
              </div>
              <p className="text-[10.5px] text-slate-300">Package: <code className="text-cyan-300">com.hatkhoroch.app</code></p>
              {settings.apk_download_url ? (
                <a
                  href={settings.apk_download_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[10.5px] font-black text-emerald-300 hover:underline"
                >
                  <Download size={11} /> ডাউনলোড লিংক খুলুন
                </a>
              ) : (
                <p className="text-[10px] text-slate-400">GitHub Actions থেকে বিল্ড করে Update Settings-এ স্থায়ী লিংক সেট করুন।</p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-[#050d21]/90 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="font-black text-white">Admin App Android APK</span>
                <span className="rounded px-1.5 py-0.5 text-[9.5px] font-bold bg-purple-500/20 text-purple-200">
                  v{settings.admin_latest_version || ADMIN_APP_VERSION} ({settings.admin_apk_version_code || ADMIN_APK_VERSION_CODE})
                </span>
              </div>
              <p className="text-[10.5px] text-slate-300">Package: <code className="text-purple-300">com.hatkhoroch.admin</code></p>
              {settings.admin_apk_download_url ? (
                <a
                  href={settings.admin_apk_download_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 text-[10.5px] font-black text-emerald-300 hover:underline"
                >
                  <Download size={11} /> ডাউনলোড লিংক খুলুন
                </a>
              ) : (
                <p className="text-[10px] text-slate-400">GitHub Actions (Build Admin APK) রান করে স্থায়ী লিংক সেট করুন।</p>
              )}
            </div>

            <div className="rounded-xl border border-white/10 bg-[#050d21]/90 p-2.5 space-y-1 sm:col-span-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="font-black text-white">অফিসিয়াল GitHub Source &amp; Netlify Production</span>
                <span className="rounded px-1.5 py-0.5 text-[9.5px] font-bold bg-cyan-500/20 text-cyan-200">
                  2026-11-30 • Synchronized
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-[10.5px]">
                <a
                  href="https://github.com/nazimsat143/Pocket-Money-pro"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-cyan-300 hover:underline"
                >
                  GitHub Repository →
                </a>
                <a
                  href="https://hatkhoroch.netlify.app"
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold text-emerald-300 hover:underline"
                >
                  Live Netlify Web/PWA →
                </a>
              </div>
            </div>
          </div>
        </div>

        {/* Honest Android APK CI / Release Status */}
        <div className="rounded-2xl border border-orange-400/40 bg-orange-500/10 p-3.5 text-xs space-y-1.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <p className="font-black text-orange-200 flex items-center gap-1.5">
              <Smartphone size={15} />
              <span>Android APK বিল্ড ও রিলিজ সাইনিং স্ট্যাটাস</span>
            </p>
            <span className="rounded-lg border border-orange-400/50 bg-orange-500/20 px-2 py-0.5 text-[10px] font-black text-orange-100">
              LOCAL BUILD: BLOCKED (Android SDK নেই)
            </span>
          </div>
          <p className="text-[11px] text-orange-100/90 leading-relaxed">
            এই ব্রাউজার/সার্ভার স্যান্ডবক্সে Java/Gradle/Android SDK নেই, তাই এখান থেকে সরাসরি <code className="text-white">.apk</code> বাইনারি তৈরি করা যাবে না।
            <strong className="text-white"> GitHub Repository</strong>-তে পুশ করে <strong>GitHub Actions</strong> থেকে{' '}
            <code>Build Hat Khoroch User Android APK</code> ও <code>Build Hat Khoroch Admin Android APK</code> ওয়ার্কফ্লো রান করুন। Keystore Secrets সেট থাকলে অটো Signed Release APK ও SHA-256 Fingerprint তৈরি হবে, নাহলে Debug APK আর্টিফ্যাক্ট তৈরি হবে।
          </p>
        </div>
      </section>
    </div>
  )
}
