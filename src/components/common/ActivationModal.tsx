import { useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { ShieldAlert, Copy, Check, X, Send, Sparkles, AlertCircle, Zap, CheckCircle2, ChevronDown, ChevronUp } from 'lucide-react'
import { supabase } from '../../lib/supabase'

interface ActivationModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
  bonusBalancePaisa?: number
  onRequestAddMoney?: () => void
}

export default function ActivationModal({
  isOpen,
  onClose,
  onSuccess,
  bonusBalancePaisa,
  onRequestAddMoney,
}: ActivationModalProps) {
  const navigate = useNavigate()
  const [provider, setProvider] = useState<'bKash' | 'Nagad' | 'Rocket'>('bKash')
  const [senderNumber, setSenderNumber] = useState('')
  const [trxId, setTrxId] = useState('')
  const [feePaisa, setFeePaisa] = useState(10000)
  const [activeBalancePaisa, setActiveBalancePaisa] = useState(0)
  const [walletReferPaisa, setWalletReferPaisa] = useState(0)
  const [gatewayNumbers, setGatewayNumbers] = useState<{ bKash?: string; Nagad?: string; Rocket?: string }>({})
  const [instructionText, setInstructionText] = useState('সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।')
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [instantBusy, setInstantBusy] = useState(false)
  const [showManualTrx, setShowManualTrx] = useState(false)
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null)
  const [existingPending, setExistingPending] = useState<any>(null)

  useEffect(() => {
    if (!isOpen || !supabase) return
    let isMounted = true

    async function loadInfo() {
      try {
        const { data: { user } } = await supabase!.auth.getUser()
        if (!user) return

        const [pRes, bRes, sRes, aRes, wRes] = await Promise.all([
          supabase!.from('profiles').select('is_activated').eq('id', user.id).maybeSingle(),
          supabase!.from('app_business_settings').select('activation_fee_paisa').eq('id', 'primary').maybeSingle(),
          supabase!.from('support_settings').select('bkash_number, nagad_number, rocket_number, activation_instruction_text').eq('id', 'primary').maybeSingle(),
          supabase!.from('activation_requests').select('*').eq('user_id', user.id).eq('status', 'pending').order('created_at', { ascending: false }).limit(1).maybeSingle(),
          supabase!.from('wallets').select('active_balance, refer_balance').eq('user_id', user.id).maybeSingle()
        ])

        if (!isMounted) return
        if (pRes.data?.is_activated) {
          onSuccess?.()
          onClose()
          return
        }
        if (bRes.data?.activation_fee_paisa) setFeePaisa(Number(bRes.data.activation_fee_paisa))
        if (sRes.data) {
          setGatewayNumbers({
            bKash: sRes.data.bkash_number || '',
            Nagad: sRes.data.nagad_number || '',
            Rocket: sRes.data.rocket_number || ''
          })
          if (sRes.data.activation_instruction_text) {
            setInstructionText(sRes.data.activation_instruction_text)
          }
        }
        setExistingPending(aRes.data || null)
        if (wRes.data) {
          setActiveBalancePaisa(Number(wRes.data.active_balance || 0))
          setWalletReferPaisa(Number(wRes.data.refer_balance || 0))
        }
      } catch (e) {
        console.error(e)
      }
    }

    void loadInfo()
    return () => { isMounted = false }
  }, [isOpen])

  if (!isOpen) return null

  const feeTaka = Math.round(feePaisa / 100)
  const activeNumber = gatewayNumbers[provider] || ''
  const displayBonusPaisa = Math.max(Number(bonusBalancePaisa ?? 0), walletReferPaisa)
  const displayBonusTaka = Math.round(displayBonusPaisa / 100)
  const canInstantActivate = activeBalancePaisa >= feePaisa

  const handleGoToAddMoney = () => {
    if (onRequestAddMoney) {
      onRequestAddMoney()
      return
    }
    onClose()
    navigate('/wallet?tab=deposit')
  }

  async function handleCopy(text: string, key: string) {
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      setCopiedKey(key)
      setTimeout(() => setCopiedKey(null), 2500)
    } catch {
      // ignore
    }
  }

  async function handleInstantMainBalanceActivation() {
    if (!supabase || instantBusy || !canInstantActivate) return
    setNotice(null)
    setInstantBusy(true)
    try {
      const { error } = await supabase.rpc('activate_account_with_main_balance')
      if (error) {
        if (error.message?.toLowerCase().includes('already_activated')) {
          setNotice({ text: 'আপনার অ্যাকাউন্টটি ইতিমধ্যে অ্যাক্টিভ হয়ে গেছে!', isError: false })
          setTimeout(() => {
            onSuccess?.()
            onClose()
          }, 900)
          return
        }
        throw error
      }
      setNotice({
        text: `অভিনন্দন! কারেন্ট ব্যালেন্স থেকে ৳${feeTaka} কেটে নিয়ে আপনার অ্যাকাউন্ট অ্যাক্টিভ হয়েছে!`,
        isError: false,
      })
      setTimeout(() => {
        onSuccess?.()
        onClose()
      }, 1100)
    } catch (err: any) {
      setNotice({ text: err?.message || 'অ্যাক্টিভেশন সম্পন্ন হয়নি।', isError: true })
    } finally {
      setInstantBusy(false)
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    setNotice(null)
    const phone = senderNumber.replace(/\s/g, '')

    if (!/^01[3-9]\d{8}$/.test(phone)) {
      setNotice({ text: 'সঠিক ১১ সংখ্যার বাংলাদেশি মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।', isError: true })
      return
    }

    const cleanTrx = trxId.trim()
    if (!/^[A-Za-z0-9-]{6,30}$/.test(cleanTrx)) {
      setNotice({ text: 'সঠিক Transaction ID (TrxID) লিখুন (কমপক্ষে ৬ অক্ষর)।', isError: true })
      return
    }

    setBusy(true)
    try {
      const { error } = await supabase!.rpc('submit_activation_request', {
        p_provider: provider,
        p_sender_number: phone,
        p_trx_id: cleanTrx
      })

      if (error) {
        if (error.code === '23505' || error.message.includes('unique')) {
          setNotice({ text: 'এই TrxID দিয়ে আগে একবার অনুরোধ জমা হয়েছে।', isError: true })
        } else if (error.message.includes('already_activated')) {
          setNotice({ text: 'আপনার অ্যাকাউন্টটি ইতিমধ্যে অ্যাক্টিভ হয়ে গেছে!', isError: false })
          setTimeout(() => {
            onClose()
            onSuccess?.()
          }, 1500)
        } else {
          setNotice({ text: error.message || 'অনুরোধ পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।', isError: true })
        }
      } else {
        setNotice({ text: 'আপনার অ্যাক্টিভেশন ফি যাচাইয়ের অনুরোধ সফলভাবে পাঠানো হয়েছে। অ্যাডমিন শীঘ্রই অনুমোদন করবেন।', isError: false })
        setTrxId('')
        setSenderNumber('')
        setExistingPending({
          provider,
          sender_number: phone,
          trx_id: cleanTrx,
          status: 'pending',
          created_at: new Date().toISOString()
        })
        onSuccess?.()
      }
    } catch (err: any) {
      setNotice({ text: err?.message || 'ত্রুটি ঘটেছে।', isError: true })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-md animate-in fade-in duration-200">
      <div className="relative w-full max-w-md max-h-[92vh] overflow-y-auto rounded-3xl border border-cyan-400/40 bg-[#030b1e] p-5 sm:p-6 text-[#edf7ff] shadow-[0_0_50px_rgba(0,229,255,0.25)]">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-full p-2 text-slate-400 hover:bg-white/10 hover:text-white transition"
          aria-label="বন্ধ করুন"
        >
          <X size={20} />
        </button>

        {/* Modal Header */}
        <div className="text-center pt-2">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/45 bg-gradient-to-br from-amber-400/20 to-orange-600/30 text-amber-200 shadow-[0_0_20px_rgba(245,158,11,0.3)]">
            <ShieldAlert size={32} />
          </div>
          <h2 className="text-xl font-black tracking-tight text-white">আপনার অ্যাকাউন্টটি অ্যাক্টিভ নয়</h2>
          <p className="mt-1.5 text-xs text-slate-200 leading-relaxed">
            ভিডিও দেখে পয়েন্ট আয়, নিজের ভিডিও বুস্ট ও টাকা উত্তোলন চালু করতে কমপক্ষে{' '}
            <span className="font-bold text-amber-300">৳{feeTaka}+ Add Money</span> করুন। অ্যাডমিন আপনার Add Money অ্যাপ্রুভ করে কারেন্ট ব্যালেন্সে টাকা যোগ করলে এককালীন{' '}
            <span className="font-bold text-cyan-300">৳{feeTaka}</span> কেটে অ্যাকাউন্ট অ্যাক্টিভ হয়ে যাবে।
          </p>
        </div>

        {/* Bonus Balance Reminder */}
        {displayBonusPaisa > 0 && (
          <div className="mt-3.5 rounded-2xl border border-amber-400/45 bg-amber-500/10 p-3 text-xs text-amber-100 flex items-start gap-2">
            <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-amber-300" />
            <span>
              আপনার বোনাস ব্যালেন্সে <strong className="text-amber-300">৳{displayBonusTaka.toLocaleString('en-US')}</strong> রয়েছে। তবে <strong className="text-white">বোনাস ব্যালেন্স দিয়ে কখনো অ্যাকাউন্ট অ্যাক্টিভ করা যাবে না</strong> — শুধুমাত্র কারেন্ট ব্যালেন্স থেকেই অ্যাক্টিভ হবে।
            </span>
          </div>
        )}

        {/* Primary Action: Instant Current Balance Activation OR Add Money */}
        <div className="mt-4 rounded-2xl border border-emerald-400/40 bg-emerald-950/30 p-4 space-y-2.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <span className="font-bold text-emerald-200 flex items-center gap-1.5">
              <Zap size={14} className="text-emerald-400" />
              কারেন্ট ব্যালেন্স দিয়ে অ্যাক্টিভেশন
            </span>
            <span className="font-mono text-[11px] font-bold text-cyan-200">
              কারেন্ট ব্যালেন্স: ৳{Math.round(activeBalancePaisa / 100)}
            </span>
          </div>

          {canInstantActivate ? (
            <button
              type="button"
              disabled={instantBusy || busy}
              onClick={() => void handleInstantMainBalanceActivation()}
              className="w-full rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 py-3 px-3 text-xs font-black text-slate-950 shadow-lg hover:brightness-110 active:scale-[0.98] transition disabled:opacity-50"
            >
              {instantBusy ? 'অ্যাক্টিভ করা হচ্ছে…' : `কারেন্ট ব্যালেন্স (৳${feeTaka}) দিয়ে অ্যাকাউন্ট অ্যাক্টিভ করুন`}
            </button>
          ) : (
            <>
              <p className="text-[11px] text-slate-300 leading-relaxed">
                আপনার কারেন্ট ব্যালেন্সে এখনো ৳{feeTaka} নেই (বোনাস ব্যালেন্স গ্রহণযোগ্য নয়)। নিচের বাটনে ক্লিক করে <strong className="text-amber-300">৳{feeTaka}+ Add Money</strong> করুন।
              </p>
              <button
                type="button"
                onClick={handleGoToAddMoney}
                className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-3 px-4 text-xs font-black text-slate-950 shadow-lg hover:brightness-110 active:scale-[0.98] transition"
              >
                Add Money করুন (৳{feeTaka}+) →
              </button>
            </>
          )}
        </div>

        {/* Notice alert */}
        {notice && (
          <div
            className={`mt-4 flex items-start gap-2 rounded-2xl p-3 text-xs leading-5 border ${
              notice.isError
                ? 'border-rose-400/40 bg-rose-500/10 text-rose-200'
                : 'border-emerald-400/40 bg-emerald-500/10 text-emerald-200'
            }`}
          >
            <AlertCircle size={16} className="shrink-0 mt-0.5" />
            <span>{notice.text}</span>
          </div>
        )}

        {/* Existing Pending State */}
        {existingPending && (
          <div className="mt-4 rounded-2xl border border-cyan-400/30 bg-cyan-950/40 p-4 text-xs text-cyan-100">
            <div className="flex items-center gap-2 font-bold text-cyan-200">
              <Sparkles size={16} />
              <span>আপনার অ্যাক্টিভেশন অনুরোধটি যাচাইয়ের অপেক্ষায় রয়েছে</span>
            </div>
            <p className="mt-1 text-slate-300">
              মাধ্যম: {existingPending.provider} • TrxID: <span className="font-mono text-cyan-300">{existingPending.trx_id}</span>
            </p>
            <p className="mt-1 text-[11px] text-slate-400">
              অ্যাডমিন যাচাই করে অনুমোদন করলে আপনার অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে অ্যাক্টিভ হয়ে যাবে।
            </p>
          </div>
        )}

        {/* Collapsible Direct TrxID Activation Submission */}
        <div className="mt-4">
          <button
            type="button"
            onClick={() => setShowManualTrx((v) => !v)}
            className="w-full flex items-center justify-between rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 text-xs font-bold text-slate-300 hover:bg-white/[0.06] transition"
          >
            <span>সরাসরি TrxID দিয়ে ৳{feeTaka} অ্যাক্টিভেশন জমা দিতে চাইলে</span>
            {showManualTrx ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
          </button>

          {showManualTrx && (
            <div className="mt-3 space-y-3">
              <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-left">
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold text-slate-300">সরাসরি পেমেন্ট মাধ্যম বেছে নিন:</span>
                  <span className="rounded-full bg-cyan-400/20 px-2 py-0.5 text-[10px] font-bold text-cyan-200">
                    Send Money / Cash-out
                  </span>
                </div>

                {/* Provider Select Tabs */}
                <div className="grid grid-cols-3 gap-2">
                  {(['bKash', 'Nagad', 'Rocket'] as const).map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setProvider(p)}
                      className={`py-2 px-3 rounded-xl text-xs font-bold transition border ${
                        provider === p
                          ? 'border-cyan-400 bg-cyan-400/20 text-cyan-100 shadow-[0_0_12px_rgba(0,229,255,0.2)]'
                          : 'border-white/10 bg-white/[0.02] text-slate-400 hover:text-white'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>

                {/* Target Number Display with 1-Click Copy */}
                <div className="mt-3 rounded-xl border border-white/10 bg-black/40 p-3">
                  <p className="text-[11px] text-slate-400">অ্যাডমিনের {provider} নম্বর:</p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="font-mono text-base font-bold text-cyan-200 tracking-wider">
                      {activeNumber || 'নম্বর লোড হচ্ছে…'}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(activeNumber, provider)}
                      disabled={!activeNumber}
                      className="flex items-center gap-1.5 rounded-lg border border-cyan-400/30 bg-cyan-400/15 px-2.5 py-1 text-xs font-bold text-cyan-200 hover:bg-cyan-400/25 transition disabled:opacity-50"
                    >
                      {copiedKey === provider ? (
                        <>
                          <Check size={14} className="text-emerald-400" />
                          <span>কপি হয়েছে</span>
                        </>
                      ) : (
                        <>
                          <Copy size={14} />
                          <span>কপি</span>
                        </>
                      )}
                    </button>
                  </div>
                  <p className="mt-2 text-[10px] text-amber-300/90 leading-tight">
                    {instructionText}
                  </p>
                </div>
              </div>

              <form onSubmit={handleSubmit} className="space-y-3 text-left">
                <div>
                  <label className="block text-xs font-semibold text-slate-300">
                    যে নম্বর থেকে টাকা পাঠিয়েছেন (Sender Mobile):
                  </label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    placeholder="01XXXXXXXXX"
                    value={senderNumber}
                    onChange={e => setSenderNumber(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-300">
                    Transaction ID (TrxID):
                  </label>
                  <input
                    type="text"
                    autoCapitalize="characters"
                    placeholder="যেমন: BL87XZ91Q"
                    value={trxId}
                    onChange={e => setTrxId(e.target.value.toUpperCase())}
                    className="mt-1 w-full rounded-xl border border-white/15 bg-white/5 px-3.5 py-2.5 text-sm font-mono text-cyan-200 uppercase placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    required
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy || instantBusy}
                  className="w-full mt-2 flex items-center justify-center gap-2 rounded-xl border border-cyan-400 bg-gradient-to-r from-cyan-400 to-blue-600 px-4 py-3 font-bold text-slate-950 shadow-[0_0_20px_rgba(0,229,255,0.4)] hover:brightness-110 active:scale-[0.98] transition disabled:opacity-50"
                >
                  <Send size={16} />
                  <span>{busy ? 'অনুরোধ পাঠানো হচ্ছে…' : `৳${feeTaka} পরিশোধের তথ্য সাবমিট করুন`}</span>
                </button>
              </form>
            </div>
          )}
        </div>

        <p className="mt-4 text-center text-[11px] text-slate-400">
          একবার অ্যাকাউন্ট অ্যাক্টিভ হয়ে গেলে আর কখনো দ্বিতীয়বার অ্যাক্টিভেশন ফি কাটা হবে না এবং এই পপ-আপ আর আসবে না।
        </p>
      </div>
    </div>
  )
}
