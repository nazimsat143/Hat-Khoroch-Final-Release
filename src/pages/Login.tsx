import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { ArrowLeft, Eye, EyeOff, LockKeyhole, Phone, AlertCircle } from 'lucide-react'
import { useAuth, normalizeBdPhone11 } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'

export default function Login() {
  const { user, profile, signIn, signOut, configured } = useAuth()
  const { settings } = useAppSettings()
  const brandName = settings.project_name?.trim() || 'হাত খরচ'
  const navigate = useNavigate()
  const [phone, setPhone] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setError('')
    const cleanPhone = normalizeBdPhone11(phone)
    if (!/^01[3-9]\d{8}$/.test(cleanPhone)) {
      setError('সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
      return
    }

    setBusy(true)
    try {
      await signIn(cleanPhone, password)
      navigate('/dashboard')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'লগইন করা যায়নি।')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen-bg">
      <div className="w-full max-w-md">
        <Link to="/" className="mb-6 inline-flex items-center gap-2 text-sm muted hover:text-cyan-300 transition">
          <ArrowLeft size={16} /> ফিরে যান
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
          <h1 className="text-4xl font-black tracking-tight text-white">
            {brandName}
          </h1>
          <p className="-mt-1 text-xs font-light tracking-[0.22em] text-slate-400">Pocket Money</p>
          <p className="mt-3 text-sm text-cyan-100/90 font-medium">আপনার অ্যাকাউন্টে লগইন করুন</p>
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
                  🚪 লগআউট করে নতুন লগইন করুন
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

          <h2 className="text-xl font-bold text-white">আবার স্বাগতম!</h2>
          <p className="mt-1 mb-5 text-xs text-slate-400">কোনো কান্ট্রি কোড ছাড়া 01XXXXXXXXX নম্বর ও পাসওয়ার্ড দিন। লগআউট না করা পর্যন্ত সেশন সেভ থাকবে।</p>

          {!configured && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-amber-300/40 bg-amber-400/10 p-3 text-xs text-amber-200 leading-relaxed">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-amber-300" />
              <span>সার্ভার কনফিগারেশন সম্পন্ন হয়নি। এখনই লগইন করা সম্ভব নয়।</span>
            </div>
          )}

          {error && (
            <div role="alert" className="mb-4 flex items-start gap-2.5 rounded-xl border border-rose-500/40 bg-rose-500/15 p-3 text-xs text-rose-200 leading-relaxed">
              <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-300" />
              <span>{error}</span>
            </div>
          )}

          {/* Phone Number */}
          <div className="mb-4">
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

          {/* Password with Eye Toggle */}
          <div className="mb-2">
            <label className="mb-1.5 block text-xs font-semibold tracking-wide text-slate-300">
              পাসওয়ার্ড
            </label>
            <div className="relative">
              <div className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-cyan-400/80">
                <LockKeyhole size={18} />
              </div>
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                className="field input-with-icons-both"
                placeholder="আপনার পাসওয়ার্ড দিন"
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

          <div className="mb-5 text-right">
            <Link to="/forgot-password" className="text-xs font-semibold text-cyan-300 hover:underline">
              পাসওয়ার্ড ভুলে গেছেন?
            </Link>
          </div>

          {/* Submit Button */}
          <button
            type="submit"
            className="neon-button w-full shadow-[0_0_25px_rgba(0,229,255,0.4)]"
            disabled={busy || !configured}
          >
            {busy ? 'যাচাই করা হচ্ছে…' : 'লগইন করুন'}
          </button>

          <p className="mt-5 text-center text-sm text-slate-300">
            অ্যাকাউন্ট নেই?{' '}
            <Link className="font-bold text-cyan-300 hover:underline" to="/register">
              সাইন আপ করুন
            </Link>
          </p>
        </form>
      </div>
    </div>
  )
}
