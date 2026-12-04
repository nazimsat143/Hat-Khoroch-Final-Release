import { useEffect, useRef, useState } from 'react'
import { RefreshCw, Wifi, WifiOff } from 'lucide-react'
import { useOnlineStatus } from '../../lib/pwa'
import { SOFT_DATA_REFRESH_EVENT } from '../../lib/globalRefresh'

export default function OfflineBanner() {
  const isOnline = useOnlineStatus()
  const wasOfflineRef = useRef(false)
  const [reconnectedToast, setReconnectedToast] = useState(false)
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    if (!isOnline) {
      wasOfflineRef.current = true
      setReconnectedToast(false)
      return
    }
    if (wasOfflineRef.current) {
      wasOfflineRef.current = false
      setReconnectedToast(true)
      window.dispatchEvent(new CustomEvent(SOFT_DATA_REFRESH_EVENT))
      const timer = window.setTimeout(() => setReconnectedToast(false), 3200)
      return () => window.clearTimeout(timer)
    }
  }, [isOnline])

  const handleRetryConnection = () => {
    setChecking(true)
    window.dispatchEvent(new CustomEvent(SOFT_DATA_REFRESH_EVENT))
    window.setTimeout(() => setChecking(false), 750)
  }

  if (isOnline && !reconnectedToast) {
    return null
  }

  return (
    <div
      role="status"
      aria-live="polite"
      className={`sticky top-0 z-50 w-full border-b px-3 py-2 text-xs font-bold backdrop-blur-md transition ${
        isOnline
          ? 'border-emerald-400/40 bg-emerald-950/90 text-emerald-200'
          : 'border-amber-400/50 bg-amber-950/95 text-amber-100 shadow-lg'
      }`}
    >
      <div className="mx-auto flex max-w-4xl items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {isOnline ? (
            <Wifi size={14} className="text-emerald-300 shrink-0" />
          ) : (
            <WifiOff size={14} className="text-amber-300 shrink-0" />
          )}
          <span className="truncate">
            {isOnline
              ? 'ইন্টারনেট সংযোগ পুনরায় সক্রিয় হয়েছে — লাইভ ডেটা আপডেট হচ্ছে।'
              : 'ইন্টারনেট সংযোগ বিচ্ছিন্ন রয়েছে — অফলাইন ক্যাশ থেকে দেখা যাচ্ছে।'}
          </span>
        </div>

        {!isOnline && (
          <button
            type="button"
            disabled={checking}
            onClick={handleRetryConnection}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-amber-300/45 bg-amber-400/20 px-2.5 py-1 text-[11px] font-black text-amber-100 hover:bg-amber-400/30 transition disabled:opacity-60"
          >
            <RefreshCw size={11} className={checking ? 'animate-spin' : ''} />
            <span>{checking ? 'চেক হচ্ছে…' : 'পুনরায় চেষ্টা'}</span>
          </button>
        )}
      </div>
    </div>
  )
}
