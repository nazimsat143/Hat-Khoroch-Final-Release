import { useState } from 'react'
import {
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Banknote,
  Check,
  Coins,
  Copy,
  Crown,
  Gift,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Trophy,
  UserCheck,
  Users,
  Wallet,
} from 'lucide-react'
import {
  buildFinancialReportText,
  formatLastUpdatedTimestamp,
  formatTakaUI,
  type AdminLiveFinancialMetrics,
} from '../../lib/adminFinancialOverview'

interface AdminLiveFinancialOverviewProps {
  metrics: AdminLiveFinancialMetrics
  loading: boolean
  refreshing: boolean
  error: string
  onRefresh: () => void
}

async function copyTextWithFallback(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below for restricted WebViews / iframes
    }
  }
  if (typeof document === 'undefined') return false
  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.setAttribute('readonly', '')
  textarea.style.position = 'fixed'
  textarea.style.top = '-9999px'
  textarea.style.left = '-9999px'
  textarea.style.opacity = '0'
  document.body.appendChild(textarea)
  textarea.focus()
  textarea.select()
  let ok = false
  try {
    ok = document.execCommand('copy')
  } catch {
    ok = false
  } finally {
    document.body.removeChild(textarea)
  }
  return ok
}

export default function AdminLiveFinancialOverview({
  metrics,
  loading,
  refreshing,
  error,
  onRefresh,
}: AdminLiveFinancialOverviewProps) {
  const [copied, setCopied] = useState(false)
  const [copyError, setCopyError] = useState('')

  const lastUpdatedText = formatLastUpdatedTimestamp(metrics.computedAt)
  const isNetNegative = metrics.remainingBusinessFundPaisa < 0
  const isCashNegative = metrics.businessCashRemainingPaisa < 0

  const handleCopyReport = async () => {
    setCopyError('')
    const reportText = buildFinancialReportText(metrics, lastUpdatedText)
    const ok = await copyTextWithFallback(reportText)
    if (ok) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 2200)
    } else {
      setCopyError('ক্লিপবোর্ডে কপি করা যায়নি, অনুগ্রহ করে আবার চেষ্টা করুন।')
      window.setTimeout(() => setCopyError(''), 3000)
    }
  }

  return (
    <section
      aria-label="ব্যবসার লাইভ আর্থিক হিসাব"
      className="space-y-3.5"
    >
      {/* ১. মূল আর্থিক সারসংক্ষেপ হিরো কার্ড */}
      <div className="relative overflow-hidden rounded-3xl border border-cyan-400/50 bg-gradient-to-br from-[#0e2d6e] via-[#0a1d48] to-[#06112b] p-3.5 sm:p-5 shadow-[0_0_28px_rgba(0,180,255,0.22)]">
        <div className="pointer-events-none absolute -top-12 -right-10 h-36 w-36 rounded-full bg-cyan-400/15 blur-2xl" />

        {/* Row 1: Full-width Header + Copy & Refresh buttons (zero ellipsis) */}
        <div className="relative flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
          <p className="text-xs sm:text-sm font-black text-cyan-200 leading-tight">
            ব্যবসার লাইভ আর্থিক হিসাব
          </p>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleCopyReport}
              disabled={loading}
              className="min-h-[34px] inline-flex items-center gap-1.5 rounded-xl border border-cyan-300/45 bg-cyan-500/20 px-2.5 py-1 text-[11px] font-bold text-cyan-100 hover:bg-cyan-500/30 disabled:opacity-60 transition whitespace-nowrap shrink-0"
              title="সম্পূর্ণ আর্থিক রিপোর্ট কপি করুন"
            >
              {copied ? <Check size={13} className="text-emerald-300" /> : <Copy size={13} />}
              <span>{copied ? 'কপি হয়েছে' : 'রিপোর্ট কপি'}</span>
            </button>
            <button
              type="button"
              onClick={onRefresh}
              disabled={refreshing || loading}
              aria-label="হিসাব হালনাগাদ করুন"
              title="হিসাব হালনাগাদ করুন"
              className="min-h-[34px] min-w-[34px] inline-flex items-center justify-center rounded-xl border border-white/20 bg-white/10 p-1.5 text-slate-100 hover:border-cyan-400/50 hover:text-cyan-200 disabled:opacity-60 transition shrink-0"
            >
              <RefreshCw size={14} className={refreshing || loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Row 2: Main focal net balance */}
        <div className="relative mt-3 flex items-start gap-3">
          <div className="flex h-11 w-11 sm:h-12 sm:w-12 shrink-0 items-center justify-center rounded-2xl border border-cyan-300/40 bg-gradient-to-br from-cyan-500/25 to-blue-600/35 text-cyan-200 shadow-inner">
            <TrendingUp size={22} />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="text-sm sm:text-base font-black text-white leading-snug">
              সব পাওনা পরিশোধের পর আমার হাতে থাকবে
            </h2>
            {loading ? (
              <div className="mt-1.5 h-8 w-44 rounded-xl bg-white/10" />
            ) : (
              <p
                className={`mt-0.5 text-3xl sm:text-4xl font-black tracking-tight tabular-nums ${
                  isNetNegative ? 'text-rose-300' : 'text-amber-300'
                }`}
              >
                {formatTakaUI(metrics.remainingBusinessFundPaisa)}
              </p>
            )}
            <p className="mt-0.5 text-[11px] sm:text-xs text-slate-300 leading-snug">
              ব্যবসার নগদ টাকা থেকে ইউজারদের পাওনা বাদ দিয়ে প্রকৃত অবশিষ্ট অর্থ
            </p>
          </div>
        </div>

        {/* Row 3: ২-কলাম মূল সূত্র (হাতে নগদ বনাম ইউজারদের পাওনা) */}
        <div className="relative mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-cyan-400/30 bg-[#06112b]/85 px-2.5 sm:px-3 py-2.5 flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300">
              <Wallet size={15} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] sm:text-xs font-bold text-slate-300 leading-tight">
                ব্যবসার হাতে নগদ
              </p>
              <p
                className={`mt-0.5 text-sm sm:text-base font-black tabular-nums ${
                  isCashNegative ? 'text-rose-300' : 'text-white'
                }`}
              >
                {loading ? '—' : formatTakaUI(metrics.businessCashRemainingPaisa)}
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-amber-400/30 bg-[#06112b]/85 px-2.5 sm:px-3 py-2.5 flex items-center gap-2 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
              <Gift size={15} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[10.5px] sm:text-xs font-bold text-slate-300 leading-tight">
                ইউজারদের পাওনা
              </p>
              <p className="mt-0.5 text-sm sm:text-base font-black tabular-nums text-amber-200">
                {loading ? '—' : formatTakaUI(metrics.withdrawableBonusLiabilityPaisa)}
              </p>
            </div>
          </div>
        </div>

        {/* Row 4: ৩-কলাম নগদ প্রবাহ (কোনো ... কাটা লেখা ছাড়াই) */}
        <div className="relative mt-2 grid grid-cols-3 gap-1.5 sm:gap-2">
          <div className="rounded-2xl border border-emerald-400/30 bg-emerald-950/35 px-2 py-2 text-center">
            <div className="inline-flex items-center justify-center gap-1 text-[10px] sm:text-xs font-bold text-emerald-200 leading-tight">
              <ArrowDownLeft size={12} className="shrink-0" />
              <span>মোট টাকা এসেছে</span>
            </div>
            <p className="mt-1 text-xs sm:text-sm font-black text-white tabular-nums">
              {loading ? '—' : formatTakaUI(metrics.approvedAddMoneyPaisa)}
            </p>
          </div>

          <div className="rounded-2xl border border-sky-400/30 bg-sky-950/35 px-2 py-2 text-center">
            <div className="inline-flex items-center justify-center gap-1 text-[10px] sm:text-xs font-bold text-sky-200 leading-tight">
              <ArrowUpRight size={12} className="shrink-0" />
              <span>মোট টাকা দিয়েছি</span>
            </div>
            <p className="mt-1 text-xs sm:text-sm font-black text-white tabular-nums">
              {loading ? '—' : formatTakaUI(metrics.paidWithdrawalPaisa)}
            </p>
          </div>

          <div className="rounded-2xl border border-amber-400/30 bg-amber-950/30 px-2 py-2 text-center">
            <div className="inline-flex items-center justify-center gap-1 text-[10px] sm:text-xs font-bold text-amber-200 leading-tight">
              <ShieldAlert size={12} className="shrink-0" />
              <span>এখনো দিতে হবে</span>
            </div>
            <p className="mt-1 text-xs sm:text-sm font-black text-amber-200 tabular-nums">
              {loading ? '—' : formatTakaUI(metrics.withdrawableBonusLiabilityPaisa)}
            </p>
          </div>
        </div>

        <div className="relative mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-[10.5px] text-slate-300">
          <span>সর্বশেষ আপডেট: {lastUpdatedText}</span>
          {metrics.source === 'fallback' && !loading && (
            <span className="text-amber-300">
              সার্ভারের সম্পূর্ণ হিসাব পেতে সর্বশেষ SQL কোড রান করুন
            </span>
          )}
        </div>

        {(error || copyError) && (
          <div className="relative mt-2 flex items-center gap-2 rounded-xl border border-rose-400/35 bg-rose-500/15 px-3 py-2 text-xs text-rose-200">
            <AlertCircle size={14} className="shrink-0" />
            <span>{copyError || error}</span>
          </div>
        )}
      </div>

      {/* ২. মোট আয় (কমিশন ও বিক্রি) — ৩ কলাম রঙিন গ্রিড */}
      <div className="rounded-3xl border border-blue-400/30 bg-[#081633]/90 p-3.5 sm:p-4 space-y-2.5 shadow-md">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-300">
              <Trophy size={15} />
            </div>
            <h3 className="text-xs sm:text-sm font-black text-white leading-tight">
              মোট আয় (কমিশন ও বিক্রি)
            </h3>
          </div>
          <span className="text-[10.5px] font-semibold text-cyan-200/80 shrink-0 whitespace-nowrap">
            খাতভিত্তিক হিসাব
          </span>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3">
          <div className="rounded-2xl border border-purple-400/45 bg-gradient-to-br from-[#5b21b6] via-[#4c1d95] to-[#2e1065] p-2.5 sm:p-3.5 text-center shadow">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
              <Banknote size={16} />
            </div>
            <p className="mt-1.5 text-[11px] sm:text-xs font-extrabold text-purple-100 leading-tight">
              উইথড্র আয়
            </p>
            <p className="mt-1 text-xs sm:text-base font-black text-white tabular-nums">
              {loading ? '—' : formatTakaUI(metrics.withdrawalCommissionIncomePaisa)}
            </p>
            <p className="mt-0.5 text-[9.5px] sm:text-[10.5px] text-purple-200/85 leading-tight">
              উইথড্র কমিশন
            </p>
          </div>

          <div className="rounded-2xl border border-blue-400/45 bg-gradient-to-br from-[#1d4ed8] via-[#1e40af] to-[#0f296e] p-2.5 sm:p-3.5 text-center shadow">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
              <Crown size={16} />
            </div>
            <p className="mt-1.5 text-[11px] sm:text-xs font-extrabold text-blue-100 leading-tight">
              অ্যাক্টিভেশন আয়
            </p>
            <p className="mt-1 text-xs sm:text-base font-black text-white tabular-nums">
              {loading ? '—' : formatTakaUI(metrics.activationCommissionIncomePaisa)}
            </p>
            <p className="mt-0.5 text-[9.5px] sm:text-[10.5px] text-blue-200/85 leading-tight">
              অ্যাকাউন্ট অ্যাক্টিভেশন
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-400/45 bg-gradient-to-br from-[#059669] via-[#047857] to-[#064e3b] p-2.5 sm:p-3.5 text-center shadow">
            <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-cyan-300/20 text-cyan-200">
              <Coins size={16} />
            </div>
            <p className="mt-1.5 text-[11px] sm:text-xs font-extrabold text-emerald-100 leading-tight">
              কয়েন বিক্রি
            </p>
            <p className="mt-1 text-xs sm:text-base font-black text-white tabular-nums">
              {loading ? '—' : formatTakaUI(metrics.coinPointSalesIncomePaisa)}
            </p>
            <p className="mt-0.5 text-[9.5px] sm:text-[10.5px] text-emerald-100/85 leading-tight">
              পয়েন্ট প্যাকেজ বিক্রি
            </p>
          </div>
        </div>

        {/* ইউজার সংখ্যা সারসংক্ষেপ — ২ কলাম (সম্পূর্ণ লেখা, কোনো ... ছাড়া) */}
        <div className="grid grid-cols-2 gap-2 sm:gap-3 pt-0.5">
          <div className="rounded-2xl border border-sky-400/30 bg-[#061026]/85 px-2.5 sm:px-3 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-sky-500/20 text-sky-300">
                <Users size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-bold text-white leading-tight">মোট ইউজার</p>
                <p className="text-[9.5px] sm:text-[10px] text-slate-400 leading-tight">নিবন্ধিত সদস্য</p>
              </div>
            </div>
            <p className="text-base sm:text-lg font-black text-white tabular-nums shrink-0">
              {loading ? '—' : metrics.totalUsers.toLocaleString('en-US')}
            </p>
          </div>

          <div className="rounded-2xl border border-emerald-400/30 bg-[#061026]/85 px-2.5 sm:px-3 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                <UserCheck size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-bold text-white leading-tight">অ্যাক্টিভ ইউজার</p>
                <p className="text-[9.5px] sm:text-[10px] text-slate-400 leading-tight">সক্রিয় ও যাচাইকৃত</p>
              </div>
            </div>
            <p className="text-base sm:text-lg font-black text-emerald-300 tabular-nums shrink-0">
              {loading ? '—' : metrics.totalActiveUsers.toLocaleString('en-US')}
            </p>
          </div>
        </div>
      </div>
    </section>
  )
}
