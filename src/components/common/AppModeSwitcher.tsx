import { useState, useEffect } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Shield, Smartphone, ChevronDown, ChevronUp, Sparkles, Download, UserPlus, LogIn, LogOut } from 'lucide-react'
import { useAuth } from '../../context/AuthContext'
import { isCapacitorNativePlatform } from '../../lib/pwa'
import { triggerDirectFileDownload } from '../../lib/downloadZip'

export default function AppModeSwitcher() {
  const location = useLocation()
  const navigate = useNavigate()
  const { user, signOut } = useAuth()
  const [collapsed, setCollapsed] = useState(true)
  const [zipBusy, setZipBusy] = useState(false)
  const [zipPercent, setZipPercent] = useState<number | null>(null)
  const isAdmin = location.pathname.startsWith('/admin')
  const isInviteRoute =
    location.pathname === '/invite' ||
    location.pathname.startsWith('/invite/') ||
    location.pathname === '/r' ||
    location.pathname.startsWith('/r/')
  const isHiddenPlatform =
    isCapacitorNativePlatform() || import.meta.env.VITE_APP_FLAVOR === 'admin' || isInviteRoute

  // Auto-collapse whenever route changes so the bar never blocks the page header or hero cards
  useEffect(() => {
    setCollapsed(true)
  }, [location.pathname])

  // Auto-redirect if URL contains ?view=admin or ?mode=admin
  useEffect(() => {
    if (isHiddenPlatform) return
    const params = new URLSearchParams(location.search)
    const viewParam = params.get('view') || params.get('mode') || params.get('app')
    if (viewParam === 'admin' && !location.pathname.startsWith('/admin')) {
      navigate('/admin', { replace: true })
    }
  }, [isHiddenPlatform, location.search, location.pathname, navigate])

  if (isHiddenPlatform) return null

  const handleZipDownload = async () => {
    if (zipBusy) return
    setZipBusy(true)
    setZipPercent(1)
    try {
      await triggerDirectFileDownload(
        '/Hat-Khoroch-Final-Complete-Source.zip',
        'Hat-Khoroch-Final-Complete-Source.zip',
        (pct) => setZipPercent(pct)
      )
    } finally {
      window.setTimeout(() => {
        setZipBusy(false)
        setZipPercent(null)
      }, 1500)
    }
  }

  return (
    <aside
      aria-label="AI Studio App Switcher"
      className={
        isAdmin
          ? 'relative z-[9999] w-full border-b border-blue-500/20 bg-[#040a18] px-3 py-1 pointer-events-auto'
          : 'fixed top-1.5 right-2 z-[9999] pointer-events-auto transition-all duration-200'
      }
    >
      <div className={isAdmin ? 'mx-auto flex w-full items-center justify-between gap-2' : 'flex flex-col items-end'}>
        {collapsed ? (
          isAdmin ? (
            <>
              <span className="text-[10.5px] font-bold text-cyan-200/85 truncate">
                🛡️ অ্যাডমিন প্রিভিউ কন্ট্রোল
              </span>
              <button
                type="button"
                onClick={() => setCollapsed(false)}
                className="flex items-center gap-1 rounded-full border border-cyan-400/50 bg-[#071225] px-2.5 py-0.5 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/20 transition active:scale-95 whitespace-nowrap shrink-0"
                title="ভিউ পরিবর্তন প্যানেল খুলুন"
              >
                <Sparkles size={10} className="text-cyan-400" />
                <span>অ্যাপ সুইচার</span>
                <ChevronDown size={11} className="text-slate-400" />
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="flex items-center gap-1 rounded-full border border-cyan-400/50 bg-[#071225]/90 px-2.5 py-1 text-[10px] font-bold text-cyan-200 shadow-[0_2px_12px_rgba(0,180,255,0.3)] backdrop-blur-md hover:bg-cyan-500/20 transition active:scale-95"
              title="ভিউ পরিবর্তন প্যানেল খুলুন"
            >
              <Sparkles size={11} className="text-cyan-400" />
              <span>👤 ইউজার</span>
              <ChevronDown size={11} className="text-slate-400" />
            </button>
          )
        ) : (
          <div
            className={`flex flex-wrap items-center justify-center gap-1 rounded-2xl border border-blue-500/50 bg-[#071225]/98 p-1.5 shadow-[0_4px_28px_rgba(0,140,255,0.5)] backdrop-blur-xl ${
              isAdmin ? 'w-full' : 'max-w-[95vw]'
            }`}
          >
            {/* User App Button */}
            <button
              type="button"
              onClick={() => {
                setCollapsed(true)
                if (isAdmin) navigate('/')
              }}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition-all ${
                !isAdmin && location.pathname !== '/register' && location.pathname !== '/login' && location.pathname !== '/developer'
                  ? 'bg-gradient-to-r from-blue-600 to-cyan-500 text-white shadow-[0_0_12px_rgba(0,210,255,0.5)]'
                  : 'text-slate-300 hover:text-white hover:bg-white/10'
              }`}
            >
              <Smartphone size={13} />
              <span>হোম</span>
            </button>

            {/* Direct Sign-up Button for instant testing */}
            <button
              type="button"
              onClick={() => {
                setCollapsed(true)
                navigate('/register')
              }}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition-all ${
                location.pathname === '/register'
                  ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 shadow-[0_0_12px_rgba(0,229,255,0.6)]'
                  : 'text-cyan-300 hover:text-white hover:bg-white/10'
              }`}
              title="নতুন সাইন-আপ টেস্ট করুন"
            >
              <UserPlus size={13} />
              <span>সাইন-আপ</span>
            </button>

            {/* Direct Login Button for instant testing */}
            <button
              type="button"
              onClick={() => {
                setCollapsed(true)
                navigate('/login')
              }}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition-all ${
                location.pathname === '/login'
                  ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 shadow-[0_0_12px_rgba(0,229,255,0.6)]'
                  : 'text-cyan-300 hover:text-white hover:bg-white/10'
              }`}
              title="লগইন টেস্ট করুন"
            >
              <LogIn size={13} />
              <span>লগইন</span>
            </button>

            {/* Admin App Button */}
            <button
              type="button"
              onClick={() => {
                setCollapsed(true)
                if (!isAdmin) navigate('/admin')
              }}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition-all ${
                isAdmin
                  ? 'bg-gradient-to-r from-amber-500 via-rose-500 to-purple-600 text-white shadow-[0_0_15px_rgba(245,158,11,0.6)]'
                  : 'text-slate-300 hover:text-amber-300 hover:bg-white/10'
              }`}
            >
              <Shield size={13} className={isAdmin ? 'text-amber-200' : 'text-amber-400'} />
              <span>অ্যাডমিন</span>
              {isAdmin && <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />}
            </button>

            {/* Developer Section Button */}
            <button
              type="button"
              onClick={() => {
                setCollapsed(true)
                navigate('/developer')
              }}
              className={`flex items-center gap-1 rounded-full px-2 py-1 text-xs font-bold transition-all ${
                location.pathname === '/developer'
                  ? 'bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 shadow-[0_0_12px_rgba(245,158,11,0.6)]'
                  : 'text-slate-300 hover:text-amber-300 hover:bg-white/10'
              }`}
              title="ডেভেলপার পরিচিতি পেজ"
            >
              <span>👑 ডেভেলপার</span>
            </button>

            {/* One-Click Copy Audit Report Button */}
            <button
              type="button"
              onClick={() => {
                setCollapsed(true)
                navigate('/audit-report')
              }}
              className={`flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold transition-all ${
                location.pathname === '/audit-report' || location.pathname === '/audit'
                  ? 'bg-gradient-to-r from-emerald-400 to-cyan-500 text-slate-950 shadow-[0_0_12px_rgba(16,185,129,0.6)]'
                  : 'bg-emerald-500/10 border border-emerald-400/40 text-emerald-300 hover:bg-emerald-500/20'
              }`}
              title="এক ক্লিকে সম্পূর্ণ অডিট রিপোর্ট কপি ও পরিদর্শন করুন"
            >
              <span>📋 অডিট রিপোর্ট</span>
            </button>

            {/* 1-Click Direct ZIP Download Button */}
            <button
              type="button"
              disabled={zipBusy}
              onClick={() => void handleZipDownload()}
              className="flex items-center gap-1 rounded-full bg-emerald-500/20 border border-emerald-400/50 px-2.5 py-1 text-xs font-bold text-emerald-300 hover:bg-emerald-500 hover:text-slate-950 transition-all shadow-[0_0_10px_rgba(16,185,129,0.3)] disabled:opacity-70"
              title="এক ক্লিকে সম্পূর্ণ প্রজেক্টের আপডেট সোর্সকোড জিপ ফাইল ডাউনলোড করুন"
            >
              <Download size={13} />
              <span>{zipBusy ? `${zipPercent ?? 1}%...` : 'ZIP ডাউনলোড'}</span>
            </button>

            {/* Quick Test Logout if User is Logged In */}
            {user && (
              <button
                type="button"
                onClick={() => {
                  setCollapsed(true)
                  void signOut()
                }}
                className="flex items-center gap-1 rounded-full bg-rose-500/20 border border-rose-400/40 px-2 py-1 text-xs font-bold text-rose-300 hover:bg-rose-500 hover:text-white transition-all"
                title="সেশন লগআউট করে শুরু থেকে নতুন অ্যাকাউন্ট টেস্ট করুন"
              >
                <LogOut size={12} />
                <span>লগআউট</span>
              </button>
            )}

            {/* Collapse toggle */}
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="ml-0.5 flex h-6 w-6 items-center justify-center rounded-full text-slate-400 hover:text-white hover:bg-white/10 transition"
              title="মিনিমাইজ করুন"
            >
              <ChevronUp size={12} />
            </button>
          </div>
        )}
      </div>
    </aside>
  )
}
