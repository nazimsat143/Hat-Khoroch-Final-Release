import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Lock,
  ShieldCheck,
  Smartphone,
  UserCheck,
} from 'lucide-react'
import { useAuth } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { supabase } from '../lib/supabase'
import { isCapacitorNativePlatform, usePWAInstall } from '../lib/pwa'
import {
  generateClientAttributionToken,
  normalizeReferralCode,
  readPendingReferralAttribution,
  savePendingReferralAttribution,
} from '../lib/referralAttribution'
import { evaluateReferralWelcomeState, type ReferralInvitePreview } from '../lib/referralWelcomeLogic'
import { copyTextReliably, openExternalUrlReliably } from '../lib/nativeBridge'

export default function InviteWelcome() {
  const { code: paramCode } = useParams<{ code?: string }>()
  const [searchParams] = useSearchParams()
  const { user, profile } = useAuth()
  const { settings, businessSettings } = useAppSettings()
  const { canPromptInstall, isInstalled, promptInstall } = usePWAInstall()

  const rawCode = paramCode || searchParams.get('ref') || searchParams.get('code') || ''
  const cleanCode = useMemo(() => normalizeReferralCode(rawCode), [rawCode])
  const existingAttToken = searchParams.get('att') || ''

  const [preview, setPreview] = useState<ReferralInvitePreview | null>(null)
  const [loadingPreview, setLoadingPreview] = useState(Boolean(cleanCode))
  const [attributionToken, setAttributionToken] = useState<string>(() => {
    if (existingAttToken) return existingAttToken
    const existing = readPendingReferralAttribution()
    if (existing?.code === cleanCode && existing.token) return existing.token
    return generateClientAttributionToken()
  })
  const [pwaBuildReady, setPwaBuildReady] = useState(true)
  const trackedVisitKeyRef = useRef<string>('')

  const isNative = isCapacitorNativePlatform()

  useEffect(() => {
    if (existingAttToken && existingAttToken !== attributionToken) {
      setAttributionToken(existingAttToken)
    }
  }, [existingAttToken, attributionToken])

  useEffect(() => {
    document.title = 'হাত খরচ • Pocket Money — Official Invitation'
  }, [])

  // Verify manifest availability for PWA readiness
  useEffect(() => {
    if (isNative || typeof fetch === 'undefined') return
    fetch('/manifest.webmanifest', { cache: 'no-store' })
      .then((r) => setPwaBuildReady(r.ok))
      .catch(() => setPwaBuildReady(true))
  }, [isNative])

  // Fetch privacy-safe inviter preview & track visit attribution
  useEffect(() => {
    let active = true

    if (!cleanCode) {
      setLoadingPreview(false)
      setPreview(null)
      return
    }

    const ownClean = normalizeReferralCode(profile?.referral_code)
    const isSelf = Boolean(ownClean && ownClean === cleanCode)

    if (!isSelf) {
      savePendingReferralAttribution({
        code: cleanCode,
        token: attributionToken,
        channel: 'deep_link',
      })
    }

    async function load() {
      if (!supabase) {
        if (active) {
          setPreview({
            valid: true,
            referral_code: cleanCode,
            inviter_visible: false,
            bonus_paisa: businessSettings.referral_commission_paisa || 7500,
            app_name: settings.project_name || 'হাত খরচ',
            apk_download_url: settings.apk_download_url || '',
          })
          setLoadingPreview(false)
        }
        return
      }

      try {
        const { data, error } = await supabase.rpc('get_referral_invite_preview', { p_code: cleanCode })
        if (!active) return

        if (!error && data && typeof data === 'object') {
          setPreview(data as ReferralInvitePreview)
          if ((data as any).valid && !isSelf) {
            const visitKey = `${cleanCode}:${attributionToken}`
            const sessionKey = `hk_tracked_visit_${cleanCode}`
            let alreadyTracked = trackedVisitKeyRef.current === visitKey
            if (!alreadyTracked && typeof window !== 'undefined') {
              try {
                alreadyTracked = window.sessionStorage.getItem(sessionKey) === attributionToken
              } catch {
                alreadyTracked = false
              }
            }

            if (!alreadyTracked) {
              trackedVisitKeyRef.current = visitKey
              const { data: trackData } = await supabase.rpc('track_referral_visit', {
                p_code: cleanCode,
                p_channel: isNative ? 'apk' : 'deep_link',
                p_token: attributionToken,
              })
              if (active && trackData && typeof trackData === 'object' && (trackData as any).attribution_token) {
                const srvToken = String((trackData as any).attribution_token)
                trackedVisitKeyRef.current = `${cleanCode}:${srvToken}`
                if (typeof window !== 'undefined') {
                  try {
                    window.sessionStorage.setItem(sessionKey, srvToken)
                  } catch {
                    // ignore sessionStorage errors
                  }
                }
                setAttributionToken(srvToken)
                savePendingReferralAttribution({
                  code: cleanCode,
                  token: srvToken,
                  channel: isNative ? 'apk' : 'deep_link',
                })
              } else if (typeof window !== 'undefined') {
                try {
                  window.sessionStorage.setItem(sessionKey, attributionToken)
                } catch {
                  // ignore
                }
              }
            }
          }
        } else {
          setPreview({
            valid: true,
            referral_code: cleanCode,
            inviter_visible: false,
            bonus_paisa: businessSettings.referral_commission_paisa || 7500,
            app_name: settings.project_name || 'হাত খরচ',
            apk_download_url: settings.apk_download_url || '',
          })
        }
      } catch {
        if (active) {
          setPreview({
            valid: true,
            referral_code: cleanCode,
            inviter_visible: false,
            bonus_paisa: businessSettings.referral_commission_paisa || 7500,
            app_name: settings.project_name || 'হাত খরচ',
            apk_download_url: settings.apk_download_url || '',
          })
        }
      } finally {
        if (active) setLoadingPreview(false)
      }
    }

    void load()
    return () => {
      active = false
    }
  }, [
    cleanCode,
    profile?.referral_code,
    attributionToken,
    isNative,
    businessSettings.referral_commission_paisa,
    settings.project_name,
    settings.apk_download_url,
  ])

  const viewState = useMemo(
    () =>
      evaluateReferralWelcomeState({
        rawCode,
        ownReferralCode: profile?.referral_code,
        preview,
        fallbackApkUrl: settings.apk_download_url,
        isNativePlatform: isNative,
        isPwaBuildReady: pwaBuildReady,
      }),
    [rawCode, profile?.referral_code, preview, settings.apk_download_url, isNative, pwaBuildReady]
  )

  const bonusTaka = Math.round(
    Number(preview?.bonus_paisa ?? businessSettings.referral_commission_paisa ?? 7500) / 100
  )

  const registerTarget = viewState.canProceedWithAttribution
    ? `/register?ref=${encodeURIComponent(viewState.normalizedCode)}${attributionToken ? `&att=${encodeURIComponent(attributionToken)}` : ''}`
    : '/register'

  // Single-click direct APK attribution recorder — zero popups, zero permissions, zero blocking steps
  const recordApkDownloadClick = () => {
    if (!viewState.canProceedWithAttribution) return
    savePendingReferralAttribution({
      code: viewState.normalizedCode,
      token: attributionToken,
      channel: 'apk',
    })
    void copyTextReliably(`HK-${viewState.normalizedCode}`)
    if (supabase) {
      void supabase.rpc('track_referral_visit', {
        p_code: viewState.normalizedCode,
        p_channel: 'apk',
        p_token: attributionToken,
      })
    }
  }

  const handlePwaQuickInstall = async () => {
    if (viewState.canProceedWithAttribution) {
      savePendingReferralAttribution({
        code: viewState.normalizedCode,
        token: attributionToken,
        channel: 'pwa',
      })
      if (supabase) {
        void supabase.rpc('track_referral_visit', {
          p_code: viewState.normalizedCode,
          p_channel: 'pwa',
          p_token: attributionToken,
        })
      }
    }
    if (canPromptInstall) {
      await promptInstall()
    }
  }

  return (
    <div className="relative min-h-dvh w-full overflow-x-clip bg-[#020a24] px-3 py-3 sm:py-5 flex items-center justify-center select-none">
      {/* Ambient Neon Blue Radial Light Rays */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 bg-[radial-gradient(ellipse_at_top,rgba(0,180,255,0.28),transparent_55%),radial-gradient(ellipse_at_bottom,rgba(14,116,255,0.22),transparent_55%)]"
      />

      <main className="relative z-10 w-full max-w-[420px] flex flex-col gap-2.5 sm:gap-3">
        {/* ============================================================ */}
        {/* 1. TOP BRAND LOCKUP: LOGO + হাত খরচ / Pocket Money + TAGLINE */}
        {/* ============================================================ */}
        <header className="flex flex-col items-center gap-1.5 pt-0.5">
          <div className="flex items-center justify-center gap-2.5 sm:gap-3">
            <div className="flex h-14 w-14 sm:h-16 sm:w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl border border-cyan-300/85 bg-[#020a24] p-1 shadow-[0_0_24px_rgba(0,220,255,0.65)]">
              <img
                src={settings.app_logo_url || '/icons/hat-khoroch-approved-logo.png'}
                alt="হাত খরচ • Pocket Money"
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
            </div>

            <div aria-hidden="true" className="h-11 w-[2px] shrink-0 rounded-full bg-gradient-to-b from-transparent via-cyan-300/70 to-transparent" />

            <div className="text-left leading-none min-w-0">
              <h1 className="text-[26px] sm:text-[32px] font-black tracking-tight text-white drop-shadow-[0_2px_10px_rgba(0,200,255,0.45)] whitespace-nowrap">
                হাত খরচ
              </h1>
              <div className="mt-0.5 flex items-center gap-1.5">
                <span className="text-sm sm:text-base font-extrabold tracking-wide text-cyan-300 whitespace-nowrap">
                  Pocket Money
                </span>
                <svg viewBox="0 0 36 10" className="h-2.5 w-8 shrink-0" aria-hidden="true">
                  <path
                    d="M2 7 Q18 1 34 6"
                    fill="none"
                    stroke="#facc15"
                    strokeWidth="2.4"
                    strokeLinecap="round"
                  />
                </svg>
              </div>
            </div>
          </div>

          <div className="flex w-full items-center gap-2.5 px-2">
            <div className="h-px flex-1 bg-gradient-to-r from-transparent to-cyan-300/60" />
            <p className="text-xs sm:text-sm font-black tracking-wide text-white whitespace-nowrap">
              আপনার সময়, আপনার সুযোগ!
            </p>
            <div className="h-px flex-1 bg-gradient-to-l from-transparent to-cyan-300/60" />
          </div>
        </header>

        {/* ============================================================ */}
        {/* 2. FOUR NEON BLUE CRYSTAL GLASS FEATURE CARDS                 */}
        {/* ============================================================ */}
        <section aria-label="Pocket Money সুবিধাসমূহ" className="flex flex-col gap-2">
          {/* Card 1: Referral Bonus (Dynamic from Admin Settings) */}
          <div className="relative overflow-hidden rounded-2xl border border-cyan-300/80 bg-gradient-to-r from-[#072b69]/90 via-[#062052]/90 to-[#04163b]/95 px-3 py-2.5 shadow-[0_0_20px_rgba(0,174,255,0.28),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              {/* Left Emblem: People + Badge */}
              <div className="flex w-[86px] shrink-0 flex-col items-center justify-center border-r border-cyan-300/25 pr-2">
                <svg viewBox="0 0 76 48" className="h-10 w-16 drop-shadow-[0_2px_8px_rgba(56,189,248,0.45)]" aria-hidden="true">
                  <defs>
                    <linearGradient id="pwBlue" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#93e2ff" />
                      <stop offset="100%" stopColor="#0284c7" />
                    </linearGradient>
                  </defs>
                  <circle cx="24" cy="17" r="7" fill="url(#pwBlue)" />
                  <path d="M12 37 c0-7 5-12 12-12 s12 5 12 12" fill="url(#pwBlue)" />
                  <circle cx="44" cy="13" r="8" fill="#bae6fd" />
                  <path d="M30 37 c0-8 6-14 14-14 s14 6 14 14" fill="url(#pwBlue)" />
                  <circle cx="58" cy="31" r="10" fill="#fde047" stroke="#0f172a" strokeWidth="1.5" />
                  <path d="M58 26 v10 M53 31 h10" stroke="#0f172a" strokeWidth="2.6" strokeLinecap="round" />
                </svg>
                <span className="mt-0.5 rounded-md bg-gradient-to-r from-amber-300 to-yellow-400 px-1.5 py-0.5 text-[9.5px] font-black text-slate-950 shadow whitespace-nowrap">
                  প্রতি সফল রেফারে
                </span>
              </div>

              {/* Right Copy + Dynamic Bonus Amount */}
              <div className="min-w-0 flex-1 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[12px] sm:text-[13px] font-bold text-white leading-snug">
                    বন্ধুদের আমন্ত্রণ করে
                    <br />
                    সফল অ্যাক্টিভে পেয়ে যান
                  </p>
                  <span className="mt-1 inline-block rounded-md bg-gradient-to-r from-amber-300 to-yellow-400 px-2 py-0.5 text-[10.5px] font-black text-slate-950 shadow">
                    রেফার বোনাস!
                  </span>
                </div>
                <div className="shrink-0 text-right">
                  <span className="text-[32px] sm:text-[36px] font-black tracking-tight text-amber-300 drop-shadow-[0_2px_10px_rgba(250,204,21,0.55)] tabular-nums leading-none">
                    ৳{bonusTaka}
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Card 2: Watch YouTube & Facebook Videos to Earn Points */}
          <div className="relative overflow-hidden rounded-2xl border border-cyan-300/75 bg-gradient-to-r from-[#072b69]/85 via-[#062052]/85 to-[#04163b]/95 px-3 py-2 shadow-[0_0_16px_rgba(0,174,255,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              <div className="flex w-[86px] shrink-0 items-center justify-center gap-1.5 border-r border-cyan-300/25 pr-2">
                <div className="flex h-8 w-10 items-center justify-center rounded-lg bg-[#ff0000] text-white shadow-[0_0_12px_rgba(239,68,68,0.55)] -rotate-6">
                  <svg viewBox="0 0 24 24" className="h-5 w-5 fill-current" aria-hidden="true">
                    <polygon points="9,7 17,12 9,17" />
                  </svg>
                </div>
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#1877f2] text-white text-lg font-black shadow-[0_0_12px_rgba(37,99,235,0.55)] rotate-6">
                  f
                </div>
              </div>
              <p className="min-w-0 flex-1 text-[12px] sm:text-[13px] font-bold text-white leading-snug">
                YouTube ও Facebook ভিডিও দেখে{' '}
                <span className="font-black text-amber-300">পয়েন্ট অর্জন করুন!</span>
              </p>
              <svg viewBox="0 0 42 42" className="h-9 w-9 shrink-0 drop-shadow-[0_2px_8px_rgba(250,204,21,0.45)]" aria-hidden="true">
                <rect x="8" y="16" width="24" height="19" rx="3" fill="#1d4ed8" stroke="#93c5fd" strokeWidth="1.4" />
                <rect x="18" y="16" width="4" height="19" fill="#facc15" />
                <path d="M14 14 c-3-4 2-8 6-3 c4-5 9-1 6 3 Z" fill="#facc15" />
                <circle cx="31" cy="31" r="6" fill="#fde047" stroke="#b45309" strokeWidth="1.2" />
              </svg>
            </div>
          </div>

          {/* Card 3: Boost Own Videos with Points */}
          <div className="relative overflow-hidden rounded-2xl border border-cyan-300/75 bg-gradient-to-r from-[#072b69]/85 via-[#062052]/85 to-[#04163b]/95 px-3 py-2 shadow-[0_0_16px_rgba(0,174,255,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              <div className="flex w-[86px] shrink-0 items-center justify-center gap-1 border-r border-cyan-300/25 pr-2">
                <svg viewBox="0 0 64 42" className="h-9 w-16" aria-hidden="true">
                  <path d="M12 10 h14 v10 c0 5-3 9-7 9 s-7-4-7-9 Z" fill="#facc15" stroke="#fef08a" strokeWidth="1.2" />
                  <rect x="16" y="29" width="6" height="6" fill="#eab308" />
                  <rect x="12" y="35" width="14" height="3" rx="1" fill="#fde047" />
                  <rect x="33" y="25" width="6" height="12" rx="1.5" fill="#38bdf8" />
                  <rect x="42" y="18" width="6" height="19" rx="1.5" fill="#0ea5e9" />
                  <rect x="51" y="11" width="6" height="26" rx="1.5" fill="#60a5fa" />
                  <path d="M31 20 L55 7" stroke="#fde047" strokeWidth="2.4" strokeLinecap="round" />
                </svg>
              </div>
              <p className="min-w-0 flex-1 text-[12px] sm:text-[13px] font-bold text-white leading-snug">
                পয়েন্ট দিয়ে নিজের YouTube ও Facebook{' '}
                <span className="font-black text-amber-300">ভিডিও বুস্ট করুন!</span>
              </p>
              <svg viewBox="0 0 40 40" className="h-9 w-9 shrink-0" aria-hidden="true">
                <path d="M27 7 c-6 1-11 6-13 13 l6 6 c7-2 12-7 13-13 l-6-6 Z" fill="#e2e8f0" stroke="#38bdf8" strokeWidth="1.4" />
                <circle cx="24" cy="16" r="3" fill="#0284c7" />
                <path d="M14 20 l-5 2 l4 4 Z M20 26 l-2 5 l-4-4 Z" fill="#ef4444" />
                <path d="M11 29 l-4 5 l6-3 Z" fill="#facc15" />
              </svg>
            </div>
          </div>

          {/* Card 4: Organic Views from Real App Users */}
          <div className="relative overflow-hidden rounded-2xl border border-cyan-300/75 bg-gradient-to-r from-[#072b69]/85 via-[#062052]/85 to-[#04163b]/95 px-3 py-2 shadow-[0_0_16px_rgba(0,174,255,0.22),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-md">
            <div className="flex items-center gap-2.5">
              <div className="flex w-[86px] shrink-0 items-center justify-center border-r border-cyan-300/25 pr-2">
                <svg viewBox="0 0 68 44" className="h-9 w-16" aria-hidden="true">
                  <circle cx="21" cy="16" r="6" fill="#7dd3fc" />
                  <path d="M11 35 c0-6 4-10 10-10 s10 4 10 10" fill="#0ea5e9" />
                  <circle cx="38" cy="14" r="7" fill="#bae6fd" />
                  <path d="M26 35 c0-7 5-12 12-12 s12 5 12 12" fill="#38bdf8" />
                  <circle cx="51" cy="30" r="8" fill="#22c55e" stroke="#ffffff" strokeWidth="1.4" />
                  <path d="M47 30 l3 3 l5-6" fill="none" stroke="#ffffff" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              <p className="min-w-0 flex-1 text-[12px] sm:text-[13px] font-bold text-white leading-snug">
                অ্যাপের ব্যবহারকারীদের মাধ্যমে আপনার ভিডিওর{' '}
                <span className="font-black text-amber-300">অর্গানিক ভিউ বাড়ান!</span>
              </p>
              <svg viewBox="0 0 42 42" className="h-9 w-9 shrink-0" aria-hidden="true">
                <path d="M5 21 c4-7 10-10 16-10 s12 3 16 10 c-4 7-10 10-16 10 s-12-3-16-10 Z" fill="#f8fafc" stroke="#38bdf8" strokeWidth="1.5" />
                <circle cx="21" cy="21" r="6" fill="#1d4ed8" />
                <circle cx="21" cy="21" r="2.5" fill="#0f172a" />
                <path d="M29 18 l7-7 M31 11 h5 v5" fill="none" stroke="#4ade80" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* 3. INVITER BANNER & REFERRAL ID BOX                          */}
        {/* ============================================================ */}
        <section aria-label="আমন্ত্রণকারীর তথ্য" className="relative pt-2.5">
          {/* Overlapping Neon Pill Title */}
          <div className="relative z-10 mx-auto -mb-3 w-fit rounded-full border border-cyan-200/90 bg-gradient-to-r from-cyan-400 via-sky-300 to-cyan-400 px-4 py-0.5 text-[11px] sm:text-xs font-black text-slate-950 shadow-[0_0_16px_rgba(34,211,238,0.65)]">
            ✦ আপনাকে আমন্ত্রণ জানিয়েছেন ✦
          </div>

          <div className="rounded-2xl border border-cyan-300/75 bg-gradient-to-b from-[#062458]/95 to-[#041436]/95 px-4 pb-3 pt-4.5 shadow-[0_0_20px_rgba(0,174,255,0.24)] backdrop-blur-md">
            {loadingPreview ? (
              <div className="flex items-center justify-center gap-2 py-1 text-xs text-cyan-200">
                <div className="h-4 w-4 animate-spin rounded-full border-2 border-cyan-300/25 border-t-cyan-300" />
                <span>আমন্ত্রণ তথ্য যাচাই হচ্ছে…</span>
              </div>
            ) : (
              <div className="flex items-center justify-center gap-3">
                <div className="h-11 w-11 shrink-0 rounded-full border-2 border-cyan-300/80 bg-[#051a40] flex items-center justify-center overflow-hidden shadow-[0_0_12px_rgba(0,229,255,0.3)]">
                  {viewState.canShowInviterIdentity && preview?.inviter_avatar ? (
                    <img
                      src={preview.inviter_avatar}
                      alt={preview.inviter_name || 'আমন্ত্রণকারী'}
                      className="h-full w-full object-cover"
                    />
                  ) : viewState.canShowInviterIdentity ? (
                    <UserCheck size={20} className="text-cyan-300" />
                  ) : (
                    <Lock size={18} className="text-amber-300" />
                  )}
                </div>

                <div className="min-w-0 text-left">
                  <p className="truncate text-sm sm:text-base font-black text-white leading-tight">
                    {viewState.inviterDisplayLabel}
                  </p>
                  {viewState.normalizedCode && preview?.valid !== false && (
                    <p className="mt-0.5 text-xs font-bold text-slate-200 tabular-nums">
                      Referral ID:{' '}
                      <span className="font-mono font-black tracking-wide text-amber-300">
                        {viewState.normalizedCode}
                      </span>
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
        </section>

        {/* Self-referral or Invalid Code Inline Notice (Non-modal) */}
        {viewState.isSelfReferral && (
          <div className="rounded-xl border border-amber-400/50 bg-amber-500/15 px-3 py-2 text-[11px] text-amber-200 flex items-start gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-amber-300" />
            <span>এটি আপনার নিজের রেফারেল লিংক — বন্ধুদের সাথে শেয়ার করুন।</span>
          </div>
        )}

        {!loadingPreview && preview && !preview.valid && viewState.normalizedCode && (
          <div className="rounded-xl border border-rose-400/50 bg-rose-500/15 px-3 py-2 text-[11px] text-rose-200 flex items-start gap-2">
            <AlertTriangle size={14} className="shrink-0 mt-0.5 text-rose-300" />
            <span>রেফারেল কোড ({viewState.normalizedCode}) পাওয়া যায়নি বা নিষ্ক্রিয়।</span>
          </div>
        )}

        {/* ============================================================ */}
        {/* 4. SINGLE-CLICK DIRECT APK DOWNLOAD CTA                      */}
        {/* ============================================================ */}
        <section aria-label="Pocket Money অ্যাপ ডাউনলোড" className="space-y-2">
          {viewState.showApkOption ? (
            <a
              href={viewState.apkDownloadUrl}
              download="PocketMoney-User.apk"
              rel="noopener noreferrer"
              onClick={(e) => {
                recordApkDownloadClick()
                if (typeof window !== 'undefined' && window.HatKhorochWatchOverlay?.openExternalUrl) {
                  e.preventDefault()
                  openExternalUrlReliably(viewState.apkDownloadUrl)
                }
              }}
              className="group relative flex w-full items-center justify-center gap-3 rounded-full border-2 border-cyan-200/90 bg-gradient-to-b from-[#2fd8ff] via-[#0694ff] to-[#0055e5] px-5 py-3 text-white shadow-[0_0_28px_rgba(0,200,255,0.6),inset_0_2px_4px_rgba(255,255,255,0.45)] hover:brightness-110 active:scale-[0.98] transition"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 border border-white/30">
                <Download size={20} className="stroke-[2.75] text-white" />
              </span>
              <span className="text-left leading-tight">
                <span className="block text-[15px] sm:text-base font-black tracking-tight text-white">
                  Download Pocket Money App
                </span>
                <span className="block text-[11px] font-bold text-cyan-100/95">
                  Android APK
                  {preview?.apk_latest_version ? ` • v${preview.apk_latest_version}` : ''}
                </span>
              </span>
            </a>
          ) : (
            <div className="space-y-2">
              {viewState.showPwaOption && canPromptInstall && !isInstalled ? (
                <button
                  type="button"
                  onClick={() => void handlePwaQuickInstall()}
                  className="flex w-full items-center justify-center gap-3 rounded-full border-2 border-cyan-200/90 bg-gradient-to-b from-[#2fd8ff] via-[#0694ff] to-[#0055e5] px-5 py-3 text-white shadow-[0_0_28px_rgba(0,200,255,0.55),inset_0_2px_4px_rgba(255,255,255,0.45)] hover:brightness-110 active:scale-[0.98] transition"
                >
                  <Smartphone size={20} className="shrink-0" />
                  <span className="text-left leading-tight">
                    <span className="block text-[15px] font-black text-white">
                      Install Pocket Money App
                    </span>
                    <span className="block text-[11px] font-bold text-cyan-100">
                      Direct Web App (PWA)
                    </span>
                  </span>
                </button>
              ) : (
                <Link
                  to={registerTarget}
                  className="flex w-full items-center justify-center gap-3 rounded-full border-2 border-cyan-200/90 bg-gradient-to-b from-[#2fd8ff] via-[#0694ff] to-[#0055e5] px-5 py-3 text-white shadow-[0_0_28px_rgba(0,200,255,0.55),inset_0_2px_4px_rgba(255,255,255,0.45)] hover:brightness-110 active:scale-[0.98] transition"
                >
                  <CheckCircle2 size={20} className="shrink-0" />
                  <span className="text-left leading-tight">
                    <span className="block text-[15px] font-black text-white">
                      অ্যাকাউন্ট খুলুন • Pocket Money
                    </span>
                    <span className="block text-[11px] font-bold text-cyan-100">
                      রেফারেল কোড স্বয়ংক্রিয়ভাবে যুক্ত থাকবে
                    </span>
                  </span>
                </Link>
              )}

              {!isNative && (
                <p className="text-center text-[10.5px] font-semibold text-amber-200/90">
                  Android APK রিলিজ লিংক অ্যাডমিন প্যানেল থেকে প্রকাশ হলেই এখান থেকে সরাসরি ডাউনলোড শুরু হবে।
                </p>
              )}
            </div>
          )}

          {/* Subtle Secondary Links (Web Signup / Existing User Login / Logged-in Return) */}
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 pt-0.5 text-[11px] font-semibold text-cyan-200/90">
            {user && !viewState.isSelfReferral ? (
              <Link
                to="/dashboard"
                className="inline-flex items-center gap-1 rounded-full border border-emerald-400/40 bg-emerald-500/15 px-3 py-1 text-emerald-200 hover:bg-emerald-500/25 transition"
              >
                <ShieldCheck size={12} />
                <span>অ্যাকাউন্ট লগইন আছে • ড্যাশবোর্ডে যান</span>
              </Link>
            ) : (
              <>
                <Link to={registerTarget} className="hover:text-white underline underline-offset-2">
                  ওয়েবে সাইন আপ করুন
                </Link>
                <span aria-hidden="true" className="text-cyan-400/50">•</span>
                <Link to="/login" className="hover:text-white underline underline-offset-2">
                  আগেই অ্যাকাউন্ট আছে? লগইন
                </Link>
                {viewState.showApkOption && viewState.showPwaOption && canPromptInstall && !isInstalled && (
                  <>
                    <span aria-hidden="true" className="text-cyan-400/50">•</span>
                    <button
                      type="button"
                      onClick={() => void handlePwaQuickInstall()}
                      className="text-cyan-300 hover:text-white underline underline-offset-2"
                    >
                      PWA ইনস্টল
                    </button>
                  </>
                )}
                {!isNative && viewState.canProceedWithAttribution && (
                  <>
                    <span aria-hidden="true" className="text-cyan-400/50">•</span>
                    <a
                      href={`hatkhoroch://invite/${encodeURIComponent(viewState.normalizedCode)}${attributionToken ? `?att=${encodeURIComponent(attributionToken)}` : ''}`}
                      onClick={() => recordApkDownloadClick()}
                      className="text-emerald-300 hover:text-white underline underline-offset-2"
                    >
                      ইনস্টল করা অ্যাপে খুলুন
                    </a>
                  </>
                )}
              </>
            )}
          </div>
        </section>

        {/* Footer Signature */}
        <footer className="flex items-center gap-2.5 px-2 pt-0.5 pb-1">
          <div className="h-px flex-1 bg-gradient-to-r from-transparent to-cyan-300/40" />
          <span className="text-[11px] font-bold tracking-wide text-slate-200 whitespace-nowrap">
            Pocket Money • Official Invitation
          </span>
          <div className="h-px flex-1 bg-gradient-to-l from-transparent to-cyan-300/40" />
        </footer>
      </main>
    </div>
  )
}
