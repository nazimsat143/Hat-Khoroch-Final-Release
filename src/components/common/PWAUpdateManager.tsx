import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useRegisterSW } from 'virtual:pwa-register/react'
import {
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  ShieldAlert,
  Smartphone,
  Sparkles,
  X,
} from 'lucide-react'
import { useAppSettings } from '../../context/AppSettingsContext'
import {
  ADMIN_APK_VERSION_CODE,
  ADMIN_APP_VERSION,
  USER_APK_VERSION_CODE,
  USER_APP_VERSION,
  fetchRemoteVersionManifest,
  getCompiledBuildId,
  getNativeAppBuildInfo,
  isCapacitorNativePlatform,
  type NativeAppBuildInfo,
  type RemoteVersionManifest,
} from '../../lib/pwa'
import { openExternalUrlReliably } from '../../lib/nativeBridge'
import { evaluateAppUpdateState } from '../../lib/updateEngine'

const OPTIONAL_DISMISS_PREFIX = 'hat_khoroch_ack_optional_'
const RELOAD_GUARD_KEY = 'hat_khoroch_sw_reload_guard'

export const CHECK_UPDATES_EVENT = 'hat-khoroch:check-updates'
export const CHECK_UPDATES_RESULT_EVENT = 'hat-khoroch:check-updates-result'

export function dispatchManualUpdateCheck() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(CHECK_UPDATES_EVENT))
  }
}

export default function PWAUpdateManager() {
  const { pathname } = useLocation()
  const { settings, refreshSettings } = useAppSettings()
  const isAdminRoute = import.meta.env.VITE_APP_FLAVOR === 'admin' || pathname.startsWith('/admin')
  const isAuditRoute = pathname === '/audit' || pathname === '/audit-report'
  const isInviteRoute =
    pathname === '/invite' ||
    pathname.startsWith('/invite/') ||
    pathname === '/r' ||
    pathname.startsWith('/r/')
  const target = isAdminRoute ? 'admin' : 'user'

  const [updating, setUpdating] = useState(false)
  const [statusMessage, setStatusMessage] = useState('')
  const [remoteManifest, setRemoteManifest] = useState<RemoteVersionManifest | null>(null)
  const [nativeInfo, setNativeInfo] = useState<NativeAppBuildInfo>(() => ({
    isNative: isCapacitorNativePlatform(),
    platform: isCapacitorNativePlatform() ? 'android' : 'web',
    versionName: isAdminRoute ? ADMIN_APP_VERSION : USER_APP_VERSION,
    versionCode: isAdminRoute ? ADMIN_APK_VERSION_CODE : USER_APK_VERSION_CODE,
  }))
  const [dismissedTags, setDismissedTags] = useState<Record<'user' | 'admin', string>>(() => {
    try {
      return {
        user: localStorage.getItem(`${OPTIONAL_DISMISS_PREFIX}user`) || '',
        admin: localStorage.getItem(`${OPTIONAL_DISMISS_PREFIX}admin`) || '',
      }
    } catch {
      return { user: '', admin: '' }
    }
  })

  const {
    needRefresh: [needSwRefresh, setNeedSwRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_swUrl, registration) {
      if (!registration || import.meta.env.DEV) return
      // Periodic background update check every 10 minutes
      setInterval(() => {
        void registration.update().catch(() => {})
      }, 10 * 60 * 1000)
    },
    onRegisterError(err) {
      console.warn('Service worker registration error:', err)
    },
  })

  const checkingRef = useRef(false)
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  const needSwRefreshRef = useRef(needSwRefresh)
  needSwRefreshRef.current = needSwRefresh

  // Detect native Capacitor runtime build info cleanly
  useEffect(() => {
    let mounted = true
    void getNativeAppBuildInfo(isAdminRoute).then((info) => {
      if (mounted) setNativeInfo(info)
    })
    return () => {
      mounted = false
    }
  }, [isAdminRoute])

  const checkAllUpdateSources = useCallback(
    async (notifyResult = false) => {
      if (checkingRef.current) return
      checkingRef.current = true
      try {
        await refreshSettings()

        let manifest: RemoteVersionManifest | null = null
        if (!isCapacitorNativePlatform()) {
          manifest = await fetchRemoteVersionManifest()
          if (manifest) setRemoteManifest(manifest)

          if (!import.meta.env.DEV && 'serviceWorker' in navigator) {
            const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined)
            await reg?.update().catch(() => {})
          }
        }

        const freshNative = await getNativeAppBuildInfo(isAdminRoute)
        setNativeInfo(freshNative)

        if (notifyResult) {
          const checkEval = evaluateAppUpdateState({
            target,
            isNativeApk: freshNative.isNative,
            installedAppVersion: isAdminRoute ? ADMIN_APP_VERSION : USER_APP_VERSION,
            installedApkVersion: freshNative.versionName,
            installedApkCode: freshNative.versionCode,
            compiledBuildId: getCompiledBuildId(),
            needSwRefresh: needSwRefreshRef.current,
            remoteManifest: manifest,
            settings: settingsRef.current,
            dismissedOptionalTag: '',
          })
          window.dispatchEvent(
            new CustomEvent(CHECK_UPDATES_RESULT_EVENT, {
              detail: {
                hasUpdate: checkEval.shouldShow,
                latestVersion: checkEval.latestVersion,
                isMandatory: checkEval.isMandatory,
                channel: checkEval.channel,
              },
            })
          )
        }
      } finally {
        checkingRef.current = false
      }
    },
    [isAdminRoute, refreshSettings, target]
  )

  // Check /version.json on mount, visibilitychange, window focus, every 5m, and manual request
  useEffect(() => {
    void checkAllUpdateSources(false)

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void checkAllUpdateSources(false)
      }
    }
    const onFocus = () => {
      void checkAllUpdateSources(false)
    }
    const onManual = () => {
      // Clear optional dismissal on explicit user/admin check
      setDismissedTags((prev) => ({ ...prev, [target]: '' }))
      try {
        localStorage.removeItem(`${OPTIONAL_DISMISS_PREFIX}${target}`)
      } catch {
        // ignore
      }
      void checkAllUpdateSources(true)
    }

    const interval = setInterval(() => {
      void checkAllUpdateSources(false)
    }, 5 * 60 * 1000)

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener(CHECK_UPDATES_EVENT, onManual)

    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener(CHECK_UPDATES_EVENT, onManual)
    }
  }, [checkAllUpdateSources, target])

  // Prevent infinite reload loops while preserving Supabase auth in localStorage
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return
    const onControllerChange = () => {
      try {
        const lastReload = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0)
        if (Date.now() - lastReload < 10_000) return
        sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()))
      } catch {
        // ignore
      }
      window.location.reload()
    }
    navigator.serviceWorker.addEventListener('controllerchange', onControllerChange)
    return () => {
      navigator.serviceWorker.removeEventListener('controllerchange', onControllerChange)
    }
  }, [])

  const evaluation = useMemo(
    () =>
      evaluateAppUpdateState({
        target,
        isNativeApk: nativeInfo.isNative,
        installedAppVersion: isAdminRoute ? ADMIN_APP_VERSION : USER_APP_VERSION,
        installedApkVersion: nativeInfo.versionName,
        installedApkCode: nativeInfo.versionCode,
        compiledBuildId: getCompiledBuildId(),
        needSwRefresh,
        remoteManifest,
        settings,
        dismissedOptionalTag: dismissedTags[target],
      }),
    [dismissedTags, isAdminRoute, nativeInfo, needSwRefresh, remoteManifest, settings, target]
  )

  // Lock page scrolling when Mandatory Update overlay is blocking core features
  useEffect(() => {
    if (typeof document === 'undefined') return
    if (evaluation.shouldShow && evaluation.blocksCoreFeatures && !isAuditRoute && !isInviteRoute) {
      document.body.style.overflow = 'hidden'
      return () => {
        document.body.style.overflow = ''
      }
    }
    document.body.style.overflow = ''
  }, [evaluation.shouldShow, evaluation.blocksCoreFeatures, isAuditRoute, isInviteRoute])

  if (isAuditRoute || isInviteRoute || !evaluation.shouldShow) return null

  const handleLater = () => {
    if (!evaluation.canDismiss || evaluation.isMandatory) return
    setNeedSwRefresh(false)
    setDismissedTags((prev) => ({ ...prev, [target]: evaluation.updateTag }))
    try {
      localStorage.setItem(`${OPTIONAL_DISMISS_PREFIX}${target}`, evaluation.updateTag)
    } catch {
      // ignore
    }
  }

  const handleUpdateNow = async () => {
    setUpdating(true)
    setStatusMessage('')
    try {
      if (evaluation.channel === 'apk') {
        const targetUrl = evaluation.apkDownloadUrl || evaluation.updateUrl
        if (targetUrl) {
          openExternalUrlReliably(targetUrl)
          setStatusMessage('APK ডাউনলোড শুরু হয়েছে। ডাউনলোড শেষে ফাইলটি খুলে আপডেট ইনস্টল করুন।')
        } else {
          setStatusMessage('অ্যাডমিন প্যানেল থেকে APK ডাউনলোড লিংক এখনো সেট করা হয়নি।')
        }
        return
      }

      // Never bypass mandatory update via localStorage acknowledgement
      if (!evaluation.isMandatory) {
        setDismissedTags((prev) => ({ ...prev, [target]: evaluation.updateTag }))
        try {
          localStorage.setItem(`${OPTIONAL_DISMISS_PREFIX}${target}`, evaluation.updateTag)
        } catch {
          // ignore
        }
      }

      // Clear stale browser caches safely WITHOUT clearing Supabase auth localStorage
      if ('caches' in window) {
        try {
          const keys = await caches.keys()
          await Promise.all(keys.map((k) => caches.delete(k)))
        } catch {
          // ignore cache cleanup failures
        }
      }

      if (evaluation.hasSwUpdate) {
        await updateServiceWorker(true)
        return
      }

      if ('serviceWorker' in navigator) {
        const reg = await navigator.serviceWorker.getRegistration().catch(() => undefined)
        await reg?.update().catch(() => {})
        if (reg?.waiting) {
          reg.waiting.postMessage({ type: 'SKIP_WAITING' })
          return
        }
      }

      // Check latest version.json again; if still behind, reload cleanly once
      try {
        const lastReload = Number(sessionStorage.getItem(RELOAD_GUARD_KEY) || 0)
        if (Date.now() - lastReload >= 4000) {
          sessionStorage.setItem(RELOAD_GUARD_KEY, String(Date.now()))
          window.location.reload()
          return
        }
      } catch {
        window.location.reload()
        return
      }

      setStatusMessage('সর্বশেষ বিল্ড সার্ভার থেকে যাচাই হয়েছে।')
    } finally {
      setUpdating(false)
    }
  }

  const isMandatoryLock = evaluation.blocksCoreFeatures
  const showApkGuide = evaluation.channel === 'apk'
  const secondaryApkUrl =
    evaluation.channel === 'pwa' && evaluation.hasApkNoticeForWeb ? evaluation.apkDownloadUrl : ''

  const cardBody = (
    <div
      className={`w-full max-w-md rounded-3xl border-2 ${
        isMandatoryLock
          ? 'border-rose-400/80 bg-[#051029]/98 shadow-[0_0_50px_rgba(244,63,94,0.35)]'
          : 'border-cyan-400/75 bg-[#04112b]/96 shadow-[0_0_30px_rgba(0,229,255,0.45)]'
      } p-4 sm:p-5 text-white backdrop-blur-xl space-y-3`}
      role={isMandatoryLock ? 'alertdialog' : 'dialog'}
      aria-modal={isMandatoryLock}
      aria-label={evaluation.title}
    >
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border ${
              isMandatoryLock
                ? 'border-rose-400/70 bg-rose-500/20 text-rose-300'
                : 'border-cyan-400/60 bg-cyan-500/20 text-cyan-300'
            }`}
          >
            {isMandatoryLock ? (
              <ShieldAlert size={20} />
            ) : showApkGuide ? (
              <Smartphone size={20} />
            ) : (
              <Sparkles size={20} />
            )}
          </div>
          <div>
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-black uppercase tracking-wider text-cyan-200">
                {evaluation.target === 'admin' ? 'Admin App' : 'User App'} •{' '}
                {evaluation.channel === 'apk' ? 'Native APK' : 'PWA / Web'}
              </span>
              {isMandatoryLock && (
                <span className="rounded-full bg-rose-500/25 border border-rose-400/50 px-2 py-0.5 text-[9px] font-black text-rose-200">
                  বাধ্যতামূলক আপডেট
                </span>
              )}
            </div>
            <p className="mt-1 text-sm font-black text-white leading-snug">{evaluation.title}</p>
            <p className="text-[11px] font-mono text-cyan-300">
              বর্তমান: v{evaluation.currentVersion}
              {evaluation.channel === 'apk' ? ` (Code ${evaluation.currentApkCode})` : ''} → নতুন: v
              {evaluation.latestVersion}
              {evaluation.channel === 'apk' ? ` (Code ${evaluation.latestApkCode})` : ''}
            </p>
          </div>
        </div>

        {evaluation.canDismiss && (
          <button
            type="button"
            onClick={handleLater}
            aria-label="পরে করুন"
            className="rounded-lg p-1 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X size={16} />
          </button>
        )}
      </div>

      {(evaluation.description || evaluation.newFeatures || evaluation.bugFixes) && (
        <div className="rounded-2xl border border-white/10 bg-black/40 p-3 text-xs space-y-1.5 text-slate-200 max-h-40 overflow-y-auto">
          {evaluation.description && <p className="leading-relaxed">{evaluation.description}</p>}
          {evaluation.newFeatures && (
            <p className="text-emerald-300">
              <strong>নতুন ফিচার:</strong> {evaluation.newFeatures}
            </p>
          )}
          {evaluation.bugFixes && (
            <p className="text-cyan-200">
              <strong>বাগ ফিক্স:</strong> {evaluation.bugFixes}
            </p>
          )}
        </div>
      )}

      {showApkGuide && (
        <div className="rounded-2xl border border-amber-400/35 bg-amber-500/10 p-3 text-[11px] text-amber-100 space-y-1 leading-relaxed">
          <p className="font-black text-amber-300">Android APK আপডেট নির্দেশিকা:</p>
          <p>১. নিচের বাটনে ট্যাপ করে নতুন APK ফাইল ডাউনলোড করুন।</p>
          <p>২. ডাউনলোড সম্পন্ন হলে APK ফাইলটি খুলুন ও “Update / Install” চাপুন।</p>
          <p className="text-[10px] text-amber-200/80">
            নোট: শুধু Netlify ওয়েবসাইট ডিপ্লয় করলে ইনস্টল করা Native APK নিজে থেকে আপডেট হয় না।
          </p>
        </div>
      )}

      {isMandatoryLock && (
        <p className="text-[11px] font-semibold text-rose-200 bg-rose-950/50 border border-rose-500/30 rounded-xl px-3 py-2">
          নিরাপত্তা ও সঠিক হিসাবের স্বার্থে এই ভার্সন আপডেট না করা পর্যন্ত {evaluation.target === 'admin' ? 'অ্যাডমিন' : 'ইউজার'} অ্যাপের মূল ফিচার বন্ধ রাখা হয়েছে।
        </p>
      )}

      {statusMessage && (
        <p className="text-[11px] font-semibold text-cyan-200 bg-cyan-950/50 border border-cyan-400/30 rounded-xl px-3 py-2">
          {statusMessage}
        </p>
      )}

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          {evaluation.canDismiss && (
            <button
              type="button"
              onClick={handleLater}
              className="flex-1 rounded-xl border border-white/15 bg-white/5 py-2.5 text-xs font-bold text-slate-300 hover:bg-white/10 transition"
            >
              পরে করব
            </button>
          )}
          <button
            type="button"
            disabled={updating}
            onClick={() => void handleUpdateNow()}
            className="flex-[2] flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-2.5 text-xs font-black text-slate-950 shadow-[0_0_16px_rgba(0,229,255,0.45)] hover:brightness-110 active:scale-95 transition disabled:opacity-60"
          >
            {updating ? (
              <RefreshCw size={14} className="animate-spin" />
            ) : showApkGuide ? (
              <Download size={14} />
            ) : (
              <CheckCircle2 size={14} />
            )}
            <span>
              {updating
                ? 'আপডেট হচ্ছে...'
                : showApkGuide
                  ? 'নতুন APK ডাউনলোড করুন'
                  : 'এখনই আপডেট করুন'}
            </span>
          </button>
        </div>

        {evaluation.updateUrl && evaluation.channel === 'pwa' && (
          <a
            href={evaluation.updateUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/10 py-2 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/20 transition"
          >
            <ExternalLink size={13} />
            <span>অফিশিয়াল আপডেট / ডাউনলোড লিংক খুলুন</span>
          </a>
        )}

        {secondaryApkUrl && (
          <a
            href={secondaryApkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full flex items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/10 py-2 text-[11px] font-bold text-amber-200 hover:bg-amber-500/20 transition"
          >
            <Download size={13} />
            <span>নতুন Android APK (v{settings.apk_latest_version}) ডাউনলোড করুন</span>
          </a>
        )}
      </div>
    </div>
  )

  if (isMandatoryLock) {
    return (
      <div
        data-testid="mandatory-update-lock"
        className="fixed inset-0 z-[9999] flex items-center justify-center bg-[#02091f]/95 p-4 backdrop-blur-xl pointer-events-auto"
      >
        {cardBody}
      </div>
    )
  }

  return (
    <div
      data-testid="optional-update-banner"
      className="fixed inset-x-0 top-3 z-[95] flex justify-center px-3 pointer-events-none"
    >
      <div className="pointer-events-auto w-full max-w-md">{cardBody}</div>
    </div>
  )
}
