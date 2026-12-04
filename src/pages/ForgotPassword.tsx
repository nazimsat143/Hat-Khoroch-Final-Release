import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Headphones,
  KeyRound,
  LockKeyhole,
  Mail,
  MessageCircle,
  Phone,
} from 'lucide-react'
import { supabase } from '../lib/supabase'
import { normalizeBdPhone11, normalizePin4, useAuth } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'

export default function ForgotPassword() {
  const { resetPasswordWithPin, configured } = useAuth()
  const { settings } = useAppSettings()
  const brandName = settings.project_name?.trim() || 'হাত খরচ'
  const navigate = useNavigate()

  const [phone, setPhone] = useState('')
  const [backupPin, setBackupPin] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [showPin, setShowPin] = useState(false)
  const [showNewPass, setShowNewPass] = useState(false)
  const [showConfirmPass, setShowConfirmPass] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [success, setSuccess] = useState(false)

  // Collapsible support fallback for legacy accounts without a PIN
  const [showSupportFallback, setShowSupportFallback] = useState(false)
  const [supportName, setSupportName] = useState('')
  const [supportDetails, setSupportDetails] = useState('')
  const [whatsappRaw, setWhatsappRaw] = useState('')
  const [telegramRaw, setTelegramRaw] = useState('')
  const [supportPhone, setSupportPhone] = useState('')
  const [supportEmail, setSupportEmail] = useState('')

  useEffect(() => {
    if (!supabase) return
    void supabase
      .from('support_settings')
      .select('whatsapp_url, telegram_url, support_whatsapp_number, support_telegram_username, support_phone, support_email')
      .eq('id', 'primary')
      .maybeSingle()
      .then(({ data }) => {
        if (data) {
          setWhatsappRaw(data.support_whatsapp_number || data.whatsapp_url || '')
          setTelegramRaw(data.support_telegram_username || data.telegram_url || '')
          setSupportPhone(data.support_phone || '')
          setSupportEmail(data.support_email || '')
        }
      })
  }, [])

  async function handlePinReset(e: React.FormEvent) {
    e.preventDefault()
    setError('')

    const cleanPhone = normalizeBdPhone11(phone)
    const cleanPin = normalizePin4(backupPin)

    if (!/^01[3-9]\d{8}$/.test(cleanPhone)) {
      setError('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
      return
    }
    if (!/^\d{4}$/.test(cleanPin)) {
      setError('সাইন আপের সময় দেওয়া ৪ ডিজিটের ব্যাকআপ পিন দিন।')
      return
    }
    if (newPassword.length < 8) {
      setError('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
      return
    }
    if (newPassword !== confirmPassword) {
      setError('নতুন পাসওয়ার্ড এবং নিশ্চিত পাসওয়ার্ড মেলেনি।')
      return
    }

    setBusy(true)
    try {
      await resetPasswordWithPin(cleanPhone, cleanPin, newPassword)
      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'পাসওয়ার্ড রিসেট করা যায়নি।')
    } finally {
      setBusy(false)
    }
  }

  function getDynamicWhatsAppLink() {
    const rawMsg = `আসসালামু আলাইকুম, আমি হাত খরচ অ্যাপ থেকে পাসওয়ার্ড রিকভারি করতে চাই।\nআমার নাম: ${supportName || '[নাম দেওয়া হয়নি]'}\nরেজিস্টার্ড ফোন নম্বর: ${phone || '[নম্বর দেওয়া হয়নি]'}\nবিবরণ: ${supportDetails || 'পাসওয়ার্ড ভুলে গেছি, রিকভারি সহায়তা প্রয়োজন।'}`
    const target = (whatsappRaw || '01717234567').trim()
    if (target.startsWith('http://') || target.startsWith('https://')) {
      const separator = target.includes('?') ? '&' : '?'
      return `${target}${separator}text=${encodeURIComponent(rawMsg)}`
    }
    const digitsOnly = target.replace(/\D/g, '')
    const num = digitsOnly.startsWith('88') ? digitsOnly : (digitsOnly.startsWith('0') ? `88${digitsOnly}` : `880${digitsOnly}`)
    return `https://wa.me/${num}?text=${encodeURIComponent(rawMsg)}`
  }

  function getTelegramLink() {
    const tg = telegramRaw.trim()
    if (!tg) return ''
    if (tg.startsWith('http://') || tg.startsWith('https://')) return tg
    return `https://t.me/${tg.replace(/^@/, '')}`
  }

  const resolvedTelegramUrl = getTelegramLink()

  return (
    <div className="min-h-screen bg-[#02091f] text-[#edf7ff] px-4 py-8 flex items-center justify-center">
      <div className="w-full max-w-md">
        <Link to="/login" className="mb-6 inline-flex items-center gap-2 text-sm text-cyan-300 hover:text-cyan-200 transition">
          <ArrowLeft size={16} /> লগইন পেজে ফিরে যান
        </Link>

        <div className="mb-6 text-center">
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
          <h1 className="text-3xl font-black tracking-tight text-white">
            পাসওয়ার্ড <span className="text-cyan-300">রিসেট</span>
          </h1>
          <p className="mt-1 text-xs text-slate-400">আপনার আগের কোনো ব্যালেন্স বা ডাটা মুছবে না — নতুন পাসওয়ার্ড দিয়েই লগইন করুন</p>
        </div>

        <div className="glass-strong rounded-3xl p-5 sm:p-7 space-y-4 border border-cyan-400/40 shadow-2xl">
          {success ? (
            <div className="space-y-4 text-center py-2">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-400/50 text-emerald-300">
                <CheckCircle2 size={30} />
              </div>
              <h2 className="text-lg font-black text-white">পাসওয়ার্ড সফলভাবে পরিবর্তন হয়েছে!</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                আপনার মোবাইল নম্বর (<span className="font-mono text-cyan-300">{normalizeBdPhone11(phone)}</span>) এবং নতুন পাসওয়ার্ড দিয়ে এখনই লগইন করতে পারবেন। আপনার সব ব্যালেন্স, রেফারেল ও ডাটা সম্পূর্ণ সুরক্ষিত আছে।
              </p>
              <button
                type="button"
                onClick={() => navigate('/login')}
                className="neon-button w-full shadow-[0_0_20px_rgba(0,229,255,0.35)]"
              >
                এখনই লগইন করুন
              </button>
            </div>
          ) : (
            <form onSubmit={handlePinReset} className="space-y-3.5">
              <div className="rounded-2xl border border-cyan-400/25 bg-cyan-950/35 p-3 text-xs leading-relaxed text-cyan-100">
                সাইন আপ করার সময় দেওয়া আপনার <strong className="text-cyan-300">মোবাইল নম্বর (01XXXXXXXXX)</strong> এবং <strong className="text-amber-300">৪ ডিজিটের ব্যাকআপ পিন</strong> বসিয়ে নতুন পাসওয়ার্ড সেট করুন।
              </div>

              {!configured && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-300/40 bg-amber-400/10 p-3 text-xs text-amber-200">
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-300" />
                  <span>সার্ভার কনফিগারেশন সম্পন্ন হয়নি।</span>
                </div>
              )}

              {error && (
                <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200">
                  <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-300" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-semibold text-slate-300">ফোন নম্বর</label>
                  <span className="text-[11px] text-cyan-400/80 font-mono">01XXXXXXXXX</span>
                </div>
                <div className="relative">
                  <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                    <Phone size={18} />
                  </div>
                  <input
                    type="tel"
                    inputMode="numeric"
                    className="field input-with-icon-left"
                    placeholder="01XXXXXXXXX"
                    value={phone}
                    onChange={e => setPhone(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">৪ ডিজিটের ব্যাকআপ পিন</label>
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
                    placeholder="সাইন আপের ৪ সংখ্যার পিন"
                    value={backupPin}
                    onChange={e => setBackupPin(normalizePin4(e.target.value))}
                    required
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-cyan-300 transition"
                    onClick={() => setShowPin(v => !v)}
                    aria-label={showPin ? 'পিন লুকান' : 'পিন দেখুন'}
                  >
                    {showPin ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)</label>
                <div className="relative">
                  <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                    <LockKeyhole size={18} />
                  </div>
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="field input-with-icons-both"
                    placeholder="নতুন পাসওয়ার্ড লিখুন"
                    value={newPassword}
                    onChange={e => setNewPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-cyan-300 transition"
                    onClick={() => setShowNewPass(v => !v)}
                    aria-label={showNewPass ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                  >
                    {showNewPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-1">নতুন পাসওয়ার্ড নিশ্চিত করুন</label>
                <div className="relative">
                  <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                    <LockKeyhole size={18} />
                  </div>
                  <input
                    type={showConfirmPass ? 'text' : 'password'}
                    autoComplete="new-password"
                    className="field input-with-icons-both"
                    placeholder="আবার নতুন পাসওয়ার্ড দিন"
                    value={confirmPassword}
                    onChange={e => setConfirmPassword(e.target.value)}
                    required
                  />
                  <button
                    type="button"
                    className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-cyan-300 transition"
                    onClick={() => setShowConfirmPass(v => !v)}
                    aria-label={showConfirmPass ? 'পাসওয়ার্ড লুকান' : 'পাসওয়ার্ড দেখুন'}
                  >
                    {showConfirmPass ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={busy || !configured}
                className="neon-button w-full shadow-[0_0_20px_rgba(0,229,255,0.35)]"
              >
                {busy ? 'রিসেট হচ্ছে…' : 'নতুন পাসওয়ার্ড সেট করুন'}
              </button>
            </form>
          )}

          {/* Collapsible Support Center Fallback */}
          <div className="pt-2 border-t border-white/10">
            <button
              type="button"
              onClick={() => setShowSupportFallback(v => !v)}
              className="w-full flex items-center justify-between text-xs font-semibold text-slate-300 hover:text-cyan-300 transition py-1"
            >
              <span className="flex items-center gap-2">
                <Headphones size={14} className="text-cyan-400" />
                <span>ব্যাকআপ পিন ভুলে গেছেন বা পুরনো অ্যাকাউন্ট?</span>
              </span>
              <ChevronDown size={15} className={`transition-transform ${showSupportFallback ? 'rotate-180' : ''}`} />
            </button>

            {showSupportFallback && (
              <div className="mt-3 space-y-3 pt-2 border-t border-white/10">
                <p className="text-[11px] text-slate-400 leading-relaxed">
                  ব্যাকআপ পিন সেট করা না থাকলে বা ভুলে গেলে অফিশিয়াল সাপোর্ট সেন্টার বা WhatsApp-এ যোগাযোগ করুন।
                </p>
                <div className="space-y-2">
                  <input
                    type="text"
                    placeholder="আপনার পূর্ণ নাম"
                    value={supportName}
                    onChange={e => setSupportName(e.target.value)}
                    className="field text-xs"
                  />
                  <textarea
                    placeholder="সমস্যার বিবরণ লিখুন"
                    value={supportDetails}
                    onChange={e => setSupportDetails(e.target.value)}
                    className="field min-h-16 text-xs"
                  />
                </div>
                <Link
                  to="/support"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-4 py-2.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
                >
                  <MessageCircle size={15} />
                  <span>সাপোর্ট সেন্টারে টিকিট জমা দিন</span>
                </Link>
                <a
                  href={getDynamicWhatsAppLink()}
                  target="_blank"
                  rel="noreferrer"
                  className="flex w-full items-center justify-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-950/60 px-4 py-2.5 text-xs font-bold text-emerald-300 hover:bg-emerald-900/60 transition"
                >
                  <ExternalLink size={15} />
                  <span>WhatsApp-এ সরাসরি মেসেজ দিন</span>
                </a>
                {resolvedTelegramUrl && (
                  <a
                    href={resolvedTelegramUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-cyan-400/30 bg-cyan-950/40 px-4 py-2 text-xs font-semibold text-cyan-200 hover:bg-cyan-900/50 transition"
                  >
                    <ExternalLink size={14} />
                    <span>টেলিগ্রাম সাপোর্ট হেল্পলাইন</span>
                  </a>
                )}
                {(supportPhone || supportEmail) && (
                  <div className="rounded-xl border border-white/10 bg-black/25 p-2.5 text-[11px] text-slate-300 space-y-1">
                    {supportPhone && (
                      <p className="flex items-center gap-2">
                        <Phone size={12} className="text-cyan-400 shrink-0" />
                        <span>হেল্পলাইন: <strong className="text-white font-mono">{supportPhone}</strong></span>
                      </p>
                    )}
                    {supportEmail && (
                      <p className="flex items-center gap-2">
                        <Mail size={12} className="text-cyan-400 shrink-0" />
                        <span>ইমেইল: <strong className="text-white font-mono">{supportEmail}</strong></span>
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
