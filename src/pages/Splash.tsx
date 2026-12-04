import { useEffect } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { ArrowRight, ChartNoAxesCombined, Sparkles, ShieldCheck, Wallet } from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { normalizeReferralCode, savePendingReferralAttribution } from '../lib/referralAttribution'

export default function Splash() {
  const { user, loading } = useAuth()
  const { settings } = useAppSettings()
  const navigate = useNavigate()
  const referralCode = normalizeReferralCode(new URLSearchParams(window.location.search).get('ref'))
  const brandName = settings.project_name?.trim() || 'হাত খরচ'

  useEffect(() => {
    if (referralCode) {
      savePendingReferralAttribution({ code: referralCode, channel: 'web' })
    }
    document.title = `${brandName} — ${settings.project_mission || 'কাজ করুন, শিখুন, আয় করুন'}`
  }, [referralCode, brandName, settings.project_mission])

  function startApp() {
    navigate(referralCode ? `/invite/${encodeURIComponent(referralCode)}` : '/register')
  }

  if (!loading && user) return <Navigate to="/dashboard" replace />

  return (
    <div className="screen-bg overflow-hidden flex items-center justify-center min-h-screen px-4 py-8">
      <div className="w-full max-w-md text-center">
        {/* Animated App Crest Logo */}
        <div
          className="relative mx-auto mb-4 flex h-20 w-20 items-center justify-center rounded-2xl p-1 border-2 border-cyan-300/80 bg-[#020a24] shadow-[0_0_25px_rgba(0,229,255,0.4)]"
        >
          <img
            src={settings.app_logo_url || '/icons/hat-khoroch-approved-logo.png'}
            alt={brandName}
            referrerPolicy="no-referrer"
            onError={(e) => {
              const img = e.currentTarget
              if (img.dataset.fallbackStep !== '1') {
                img.dataset.fallbackStep = '1'
                img.src = '/icons/hat-khoroch-approved-logo.png'
              } else if (img.dataset.fallbackStep !== '2') {
                img.dataset.fallbackStep = '2'
                img.src = '/icons/header-logo.png'
              }
            }}
            className="h-full w-full rounded-xl object-contain"
          />
          <div className="absolute -top-1.5 -right-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-amber-400 text-slate-950 font-black shadow-md">
            <Sparkles size={11} />
          </div>
        </div>

        {/* App Title & Tagline */}
        <h1 className="text-4xl font-black tracking-tight text-white drop-shadow-lg">
          {brandName}
        </h1>
        <p className="mt-1 text-xs font-light tracking-[0.22em] text-slate-400">Pocket Money</p>
        <p className="mt-3 text-sm text-cyan-200 font-medium">{settings.project_mission || 'কাজ করুন • শিখুন • আয় করুন'}</p>
        <p className="mt-1 text-xs text-slate-400">{settings.app_tagline || 'আপনার প্রতিদিনের অতিরিক্ত আয়ের নিরাপদ প্ল্যাটফর্ম'}</p>

        {/* Feature Welcome Card */}
        <div className="glass-strong mt-8 rounded-3xl p-6 text-left border border-cyan-400/40 shadow-2xl">
          <div className="mb-4 flex items-center gap-3">
            <div className="icon-tile">
              <ChartNoAxesCombined size={22} className="text-cyan-300" />
            </div>
            <div>
              <p className="font-bold text-white text-sm">সহজ কাজ ও স্মার্ট ইনকাম</p>
              <p className="text-xs text-slate-400">ভিডিও ক্যাম্পেইন ও রেফারেল রিওয়ার্ড</p>
            </div>
          </div>

          <div className="space-y-2 mb-6">
            <div className="flex items-center gap-2 text-xs text-cyan-100/90">
              <ShieldCheck size={14} className="text-emerald-400 shrink-0" />
              <span>১০০% নিরাপদ অ্যাকাউন্ট ও বিশ্বস্ত লেনদেন</span>
            </div>
            <div className="flex items-center gap-2 text-xs text-cyan-100/90">
              <Wallet size={14} className="text-amber-400 shrink-0" />
              <span>সহজেই বিকাশ ও নগদে টাকা উত্তোলন</span>
            </div>
          </div>

          {/* Primary Action: "শুরু করুন" */}
          <button
            type="button"
            className="neon-button w-full text-base font-bold shadow-[0_0_25px_rgba(0,229,255,0.4)]"
            onClick={startApp}
          >
            <span>শুরু করুন</span>
            <ArrowRight size={18} />
          </button>

          {/* Secondary Action: "লগইন করুন" */}
          <Link
            to="/login"
            className="mt-4 block text-center text-sm font-semibold text-cyan-300 hover:text-white transition"
          >
            আগেই অ্যাকাউন্ট আছে? <span className="underline">লগইন করুন</span>
          </Link>
        </div>

        {/* Clean Footer */}
        <p className="mt-8 text-xs text-slate-500">
          হাত খরচ • নিরাপদ অ্যাকাউন্ট • স্বচ্ছ হিসাব • সহায়তা
        </p>
      </div>
    </div>
  )
}
