import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { ArrowLeft, Eye, EyeOff, Lock, LockKeyhole, Phone, UserRound, AlertCircle, CheckCircle2, Gift, KeyRound, ClipboardPaste } from 'lucide-react'
import { useAuth, normalizeBdPhone11, normalizePin4 } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { supabase } from '../lib/supabase'
import { isCapacitorNativePlatform } from '../lib/pwa'
import {
  extractReferralFromClipboardText,
  normalizeReferralCode,
  parseReferralFromUrl,
  readPendingReferralAttribution,
  restorePendingReferralFromCache,
  savePendingReferralAttribution,
} from '../lib/referralAttribution'
import { readClipboardReliably } from '../lib/nativeBridge'

export default function Register() {
  const { user, profile, signUp, signOut, configured } = useAuth()
  const { settings } = useAppSettings()
  const brandName = settings.project_name?.trim() || 'হাত খরচ'
  const navigate = useNavigate()
  const location = useLocation()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [backupPin, setBackupPin] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [referral, setReferral] = useState(() => {
    const parsedUrl = parseReferralFromUrl(window.location.href)
    if (parsedUrl.code) return parsedUrl.code
    const saved = readPendingReferralAttribution()
    return saved?.code || ''
  })
  const [isReferralLocked, setIsReferralLocked] = useState(() => {
    const parsedUrl = parseReferralFromUrl(window.location.href)
    if (parsedUrl.code) return true
    const saved = readPendingReferralAttribution()
    return Boolean(saved?.code)
  })
  const [attributionToken, setAttributionToken] = useState(() => {
    const parsedUrl = parseReferralFromUrl(window.location.href)
    if (parsedUrl.token) return parsedUrl.token
    const saved = readPendingReferralAttribution()
    return saved?.token || ''
  })
  const [referrerPreview, setReferrerPreview] = useState<{
    valid: boolean
    inviterVisible: boolean
    inviterName: string | null
  } | null>(null)

  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const referralRef = useRef(referral)
  referralRef.current = referral

  useEffect(() => {
    const parsedUrl = parseReferralFromUrl(window.location.href)
    if (parsedUrl.code) {
      setReferral(parsedUrl.code)
      if (parsedUrl.token) setAttributionToken(parsedUrl.token)
      setIsReferralLocked(true)
      savePendingReferralAttribution({
        code: parsedUrl.code,
        token: parsedUrl.token || undefined,
        channel: isCapacitorNativePlatform() ? 'apk' : 'web',
      })
      return
    }
    const syncPending = () => {
      void restorePendingReferralFromCache().then((restored) => {
        if (restored?.code && !referralRef.current) {
          setReferral(restored.code)
          setIsReferralLocked(true)
          if (restored.token) setAttributionToken(restored.token)
        }
      })
    }
    syncPending()
    window.addEventListener('focus', syncPending)
    return () => window.removeEventListener('focus', syncPending)
  }, [location.search])

  useEffect(() => {
    const cleanRef = normalizeReferralCode(referral)
    if (!cleanRef || !supabase) {
      setReferrerPreview(null)
      return
    }
    let active = true
    void supabase
      .rpc('get_referral_invite_preview', { p_code: cleanRef })
      .then(({ data, error: rpcErr }) => {
        if (!active) return
        if (!rpcErr && data && typeof data === 'object') {
          setReferrerPreview({
            valid: Boolean((data as any).valid),
            inviterVisible: Boolean((data as any).inviter_visible),
            inviterName: (data as any).inviter_name || null,
          })
        } else {
          setReferrerPreview(null)
        }
      })
    return () => {
      active = false
    }
  }, [referral])

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    setNotice('')

    if (name.trim().length < 2) {
      setError('আপনার পূর্ণ নাম লিখুন।')
      return
    }

    const cleanPhone = normalizeBdPhone11(phone)
    if (!/^01[3-9]\d{8}$/.test(cleanPhone)) {
      setError('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
      return
    }

    if (password.length < 8) {
      setError('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
      return
    }

    if (password !== confirm) {
      setError('পাসওয়ার্ড এবং নিশ্চিত পাসওয়ার্ড মেলেনি।')
      return
    }

    const cleanPin = normalizePin4(backupPin)
    if (!/^\d{4}$/.test(cleanPin)) {
      setError('পাসওয়ার্ড ব্যাকআপের জন্য ৪ ডিজিটের সংখ্যার পিন দিন (যেমন: 4829)।')
      return
    }

    const normalizedRef = normalizeReferralCode(referral)
    const ownClean = normalizeReferralCode(profile?.referral_code)
    if (normalizedRef && ownClean && normalizedRef === ownClean) {
      setError('নিজের রেফারেল কোড ব্যবহার করে নিজের অ্যাকাউন্ট খোলা যাবে না।')
      return
    }

    setBusy(true)
    try {
      await signUp(name, cleanPhone, password, cleanPin, normalizedRef, attributionToken)
      setNotice('অ্যাকাউন্ট তৈরি সফল হয়েছে! ড্যাশবোর্ডে নেওয়া হচ্ছে…')
      setTimeout(() => navigate('/dashboard'), 900)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'রেজিস্ট্রেশন করা যায়নি।')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen-bg">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-5 inline-flex items-center gap-2 text-sm muted hover:text-cyan-300 transition">
          <ArrowLeft size={16} /> ফিরে যান
        </Link>

        <div className="mb-5 text-center">
          <div className="mx-auto mb-3 flex h-24 w-24 items-center justify-center overflow-hidden rounded-[26px] p-1 border-2 border-cyan-400/80 bg-[#020a24] shadow-[0_0_30px_rgba(0,229,255,0.4)]">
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
              className="h-full w-full rounded-[20px] object-contain"
            />
          </div>
          <h1 className="text-4xl font-black tracking-tight text-white">
            {brandName}
          </h1>
          <p className="-mt-1 text-xs font-light tracking-[0.22em] text-slate-400">Pocket Money</p>
          <p className="mt-3 text-sm text-cyan-100/90 font-medium">আপনার অ্যাকাউন্ট খুলুন</p>
        </div>

        <form onSubmit={submit} className="glass-strong rounded-3xl p-5 sm:p-7 shadow-2xl border border-cyan-400/40">
          {user && (
            <div className="mb-4 rounded-2xl border border-cyan-400/40 bg-cyan-950/60 p-3.5 text-xs text-cyan-200">
              <div className="flex items-center justify-between mb-2">
                <span className="font-bold text-cyan-300">👤 বর্তমান অ্যাকাউন্ট লগইন আছে:</span>
                <span className="font-mono text-white/90">{profile?.phone || user.phone || user.email}</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => void signOut()}
                  className="flex-1 rounded-xl border border-rose-400/40 bg-rose-500/20 py-2 text-rose-200 font-bold hover:bg-rose-500/30 transition text-center"
                >
                  🚪 লগআউট করে নতুন অ্যাকাউন্ট খুলুন
                </button>
                <Link
                  to="/dashboard"
                  className="flex-1 rounded-xl bg-cyan-400 py-2 text-slate-950 font-bold hover:bg-cyan-300 transition text-center"
                >
                  হোমে যান →
                </Link>
              </div>
            </div>
          )}

          {!configured && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-300/40 bg-amber-400/10 p-3 text-xs text-amber-200 leading-relaxed">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-300" />
              <span>সার্ভার কনফিগারেশন প্রক্রিয়াধীন। অনুগ্রহ করে কিছুক্ষণ পর চেষ্টা করুন।</span>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200 leading-relaxed">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          {notice && (
            <div role="status" className="mb-4 flex items-start gap-2.5 rounded-xl border border-emerald-400/40 bg-emerald-500/15 p-3 text-xs text-emerald-200 leading-relaxed">
              <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-300" />
              <span>{notice}</span>
            </div>
          )}

          {/* Full Name */}
          <div className="mb-3.5">
            <label className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-300">
              পুরো নাম
            </label>
            <div className="relative">
              <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                <UserRound size={18} />
              </div>
              <input
                type="text"
                className="field input-with-icon-left"
                placeholder="আপনার নাম লিখুন"
                value={name}
                onChange={e => setName(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Phone Number */}
          <div className="mb-3.5">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold tracking-wide text-slate-300">
                ফোন নম্বর
              </label>
              <span className="text-[11px] text-cyan-400/80 font-mono">01XXXXXXXXX</span>
            </div>
            <div className="relative">
              <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                <Phone size={18} />
              </div>
              <input
                type="tel"
                inputMode="numeric"
                autoComplete="tel"
                className="field input-with-icon-left"
                placeholder="01XXXXXXXXX"
                value={phone}
                onChange={e => setPhone(e.target.value)}
                required
              />
            </div>
          </div>

          {/* Password */}
          <div className="mb-3.5">
            <label className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-300">
              পাসওয়ার্ড
            </label>
            <div className="relative">
              <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                <LockKeyhole size={18} />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                className="field input-with-icons-both"
                placeholder="কমপক্ষে ৮ অক্ষর"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-cyan-300 transition focus:outline-none"
                onClick={() => setShowPassword(v => !v)}
                aria-label={showPassword ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
              >
                {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {/* Confirm Password */}
          <div className="mb-5">
            <label className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-300">
              পাসওয়ার্ড নিশ্চিত করুন
            </label>
            <div className="relative">
              <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                <LockKeyhole size={18} />
              </div>
              <input
                type={showConfirm ? 'text' : 'password'}
                autoComplete="new-password"
                className="field input-with-icons-both"
                placeholder="আবার পাসওয়ার্ড দিন"
                value={confirm}
                onChange={e => setConfirm(e.target.value)}
                required
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-cyan-300 transition focus:outline-none"
                onClick={() => setShowConfirm(v => !v)}
                aria-label={showConfirm ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
              >
                {showConfirm ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
          </div>

          {/* 4-Digit Backup PIN */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold tracking-wide text-slate-300">
                ৪ ডিজিটের ব্যাকআপ পিন
              </label>
              <span className="text-[10.5px] text-amber-300 font-semibold">পাসওয়ার্ড ভুলে গেলে লাগবে</span>
            </div>
            <div className="relative">
              <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-400/80">
                <KeyRound size={18} />
              </div>
              <input
                type={showPin ? 'text' : 'password'}
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                className="field input-with-icons-both font-mono tracking-[0.25em]"
                placeholder="৪ সংখ্যার পিন (যেমন: 4829)"
                value={backupPin}
                onChange={e => setBackupPin(normalizePin4(e.target.value))}
                required
              />
              <button
                type="button"
                className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-cyan-300 transition focus:outline-none"
                onClick={() => setShowPin(v => !v)}
                aria-label={showPin ? 'পিন লুকান' : 'পিন দেখুন'}
              >
                {showPin ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              এই ৪ ডিজিটের গোপন পিন মনে রাখুন — পাসওয়ার্ড ভুলে গেলে শুধু এই পিন দিয়ে রিসেট করতে পারবেন।
            </p>
          </div>

          {/* Optional / Locked Attributed Referral Code */}
          <div className="mb-5">
            <div className="flex items-center justify-between gap-2 mb-1.5">
              <label className="block text-xs font-semibold tracking-wide text-slate-300">
                {isReferralLocked ? 'রেফারেল কোড (লিংক থেকে লক করা)' : 'রেফারেল কোড (ঐচ্ছিক)'}
              </label>
              {isReferralLocked ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                  <Lock size={10} />
                  <span>
                    {referrerPreview?.valid && referrerPreview.inviterVisible && referrerPreview.inviterName
                      ? `লকড · ${referrerPreview.inviterName}`
                      : 'রেফারেল লকড'}
                  </span>
                </span>
              ) : referrerPreview?.valid ? (
                <span className="text-[10.5px] font-bold text-emerald-300">
                  {referrerPreview.inviterVisible && referrerPreview.inviterName
                    ? `✓ আমন্ত্রণকারী: ${referrerPreview.inviterName}`
                    : '✓ ভেরিফাইড রেফারেল কোড'}
                </span>
              ) : !referral ? (
                <button
                  type="button"
                  onClick={async () => {
                    const text = await readClipboardReliably()
                    const extracted = extractReferralFromClipboardText(text)
                    if (extracted.code) {
                      setReferral(extracted.code)
                      if (extracted.token) setAttributionToken(extracted.token)
                      setIsReferralLocked(true)
                      savePendingReferralAttribution({
                        code: extracted.code,
                        token: extracted.token || undefined,
                        channel: 'apk',
                      })
                      setError('')
                    } else {
                      setError('ক্লিপবোর্ডে বৈধ রেফারেল কোড পাওয়া যায়নি—ম্যানুয়ালি কোড লিখুন।')
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[10.5px] font-bold text-cyan-300 hover:text-white transition"
                >
                  <ClipboardPaste size={11} />
                  <span>কপি করা কোড বসান</span>
                </button>
              ) : null}
            </div>
            <div className="relative">
              <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-amber-400/80">
                {isReferralLocked ? <Lock size={17} className="text-emerald-400" /> : <Gift size={18} />}
              </div>
              <input
                type="text"
                readOnly={isReferralLocked}
                aria-readonly={isReferralLocked}
                className={`field input-with-icon-left font-mono uppercase ${
                  isReferralLocked ? 'border-emerald-400/60 bg-emerald-950/30 text-emerald-200 cursor-not-allowed' : ''
                }`}
                placeholder="থাকলে কোড দিন (যেমন: AB12CD34)"
                value={referral}
                onChange={(e) => {
                  if (isReferralLocked) return
                  const raw = e.target.value
                  if (/https?:\/\/|hatkhoroch:\/\//i.test(raw)) {
                    const extracted = extractReferralFromClipboardText(raw)
                    if (extracted.code) {
                      setReferral(extracted.code)
                      if (extracted.token) setAttributionToken(extracted.token)
                      return
                    }
                  }
                  setReferral(raw.toUpperCase())
                }}
              />
            </div>
            {referrerPreview?.valid && referrerPreview.inviterVisible && referrerPreview.inviterName && (
              <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-3 py-2 text-xs font-bold text-cyan-100">
                <CheckCircle2 size={14} className="text-emerald-400 shrink-0" />
                <span>
                  রেফারার: <strong className="text-white">{referrerPreview.inviterName}</strong>
                </span>
              </div>
            )}
            {isReferralLocked && (
              <p className="mt-1 text-[11px] text-emerald-300/90">
                রেফারেল লিংক থেকে কোডটি স্বয়ংক্রিয়ভাবে লক করা হয়েছে যাতে সাইনআপের পর রেফারারের বোনাস সঠিকভাবে যুক্ত হয়।
              </p>
            )}
            {referrerPreview && !referrerPreview.valid && normalizeReferralCode(referral) && (
              <p className="mt-1 text-[11px] text-amber-300">
                এই রেফারেল কোডটি ডাটাবেজে পাওয়া যায়নি; তবুও সাধারণ অ্যাকাউন্ট খুলতে পারবেন।
              </p>
            )}
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            className="neon-button w-full shadow-[0_0_25px_rgba(0,229,255,0.4)]"
            disabled={busy || !configured}
          >
            {busy ? 'অ্যাকাউন্ট তৈরি হচ্ছে…' : 'সাইন আপ করুন'}
          </button>

          <p className="mt-5 text-center text-sm text-slate-300">
            আগেই অ্যাকাউন্ট আছে?{' '}
            <Link to="/login" className="font-bold text-cyan-300 hover:underline">
              লগইন
            </Link>
          </p>
        </form>
      </div>
    </div>
  )
}
