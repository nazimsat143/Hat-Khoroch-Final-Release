import { useState } from 'react'
import { Download, Smartphone, Share, PlusSquare, WifiOff, X } from 'lucide-react'
import { useLocation } from 'react-router-dom'
import { useOnlineStatus, usePWAInstall } from '../../lib/pwa'
import { useAppSettings } from '../../context/AppSettingsContext'

const DISMISS_KEY = 'hat_khoroch_pwa_install_dismissed_until'

export default function PWAInstallBanner() {
  const { pathname } = useLocation()
  const { settings } = useAppSettings()
  const { canPromptInstall, isInstalled, isIOS, promptInstall } = usePWAInstall()
  const isOnline = useOnlineStatus()
  const [showIOSGuide, setShowIOSGuide] = useState(false)
  const [dismissed, setDismissed] = useState<boolean>(() => {
    try {
      const until = Number(localStorage.getItem(DISMISS_KEY) || 0)
      return Date.now() < until
    } catch {
      return false
    }
  })

  const isAdminRoute = import.meta.env.VITE_APP_FLAVOR === 'admin' || pathname.startsWith('/admin')
  const isInviteRoute =
    pathname === '/invite' ||
    pathname.startsWith('/invite/') ||
    pathname === '/r' ||
    pathname.startsWith('/r/')

  const handleDismiss = () => {
    setDismissed(true)
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now() + 7 * 24 * 60 * 60 * 1000))
    } catch {
      // ignore
    }
  }

  if (isInviteRoute) return null

  return (
    <>
      {/* Offline Indicator Banner */}
      {!isOnline && (
        <div className="fixed top-2 left-1/2 -translate-x-1/2 z-[90] flex items-center gap-2 rounded-2xl border border-amber-400/60 bg-amber-950/95 px-3.5 py-2 text-xs font-bold text-amber-200 shadow-xl backdrop-blur-md max-w-[92vw]">
          <WifiOff size={15} className="text-amber-300 shrink-0" />
          <span>অফলাইন মোড — সংরক্ষণ করা তথ্য দেখানো হচ্ছে</span>
        </div>
      )}

      {/* Install Banner (User App only when installable/iOS and not already installed) */}
      {!isAdminRoute && !isInstalled && !dismissed && (canPromptInstall || isIOS) && (
        <div className="fixed bottom-20 left-1/2 -translate-x-1/2 z-40 w-[92vw] max-w-[440px] rounded-2xl border border-cyan-400/50 bg-[#051433]/95 p-3 shadow-[0_8px_30px_rgba(0,180,255,0.35)] backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2.5">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-cyan-400/50 bg-[#020a24] p-0.5">
                <img
                  src={settings.app_logo_url || '/icons/hat-khoroch-approved-logo.png'}
                  alt={settings.project_name || 'হাত খরচ'}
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
                  className="h-full w-full rounded-lg object-contain"
                />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black text-white truncate">
                  {settings.project_name || 'হাত খরচ'} অ্যাপ ইনস্টল করুন
                </p>
                <p className="text-[10px] text-cyan-200/85 truncate">
                  হোম স্ক্রিনে যোগ করে দ্রুত ও অফলাইনে ব্যবহার করুন
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {canPromptInstall ? (
                <button
                  type="button"
                  onClick={() => void promptInstall()}
                  className="flex items-center gap-1 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-3 py-1.5 text-[11px] font-black text-slate-950 shadow hover:brightness-110 active:scale-95 transition"
                >
                  <Download size={13} />
                  <span>ইনস্টল</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(true)}
                  className="flex items-center gap-1 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-3 py-1.5 text-[11px] font-black text-slate-950 shadow hover:brightness-110 active:scale-95 transition"
                >
                  <Smartphone size={13} />
                  <span>গাইড</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDismiss}
                aria-label="বন্ধ করুন"
                className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* iOS Safari Installation Instructions Modal */}
      {showIOSGuide && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-md">
          <div className="w-full max-w-sm rounded-3xl border border-cyan-400/50 bg-[#061534] p-5 text-white shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-white/10 pb-2.5">
              <h3 className="text-sm font-black text-cyan-300">iPhone / iPad অ্যাপ ইনস্টল গাইড</h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="rounded-full bg-white/10 p-1 text-slate-300 hover:text-white"
              >
                <X size={15} />
              </button>
            </div>
            <ol className="space-y-2.5 text-xs text-slate-200 leading-relaxed">
              <li className="flex items-start gap-2">
                <Share size={16} className="text-cyan-400 shrink-0 mt-0.5" />
                <span>১. Safari ব্রাউজারের নিচের (বা উপরের) <strong>Share</strong> আইকনে ট্যাপ করুন।</span>
              </li>
              <li className="flex items-start gap-2">
                <PlusSquare size={16} className="text-emerald-400 shrink-0 mt-0.5" />
                <span>২. মেনু থেকে <strong>&ldquo;Add to Home Screen&rdquo;</strong> অপশনটি নির্বাচন করুন।</span>
              </li>
              <li className="flex items-start gap-2">
                <Smartphone size={16} className="text-amber-300 shrink-0 mt-0.5" />
                <span>৩. ডান কোণায় <strong>Add</strong> চাপুন — অ্যাপটি হোম স্ক্রিনে যুক্ত হবে!</span>
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full rounded-xl bg-cyan-400 py-2 text-xs font-black text-slate-950"
            >
              বুঝেছি
            </button>
          </div>
        </div>
      )}
    </>
  )
}
