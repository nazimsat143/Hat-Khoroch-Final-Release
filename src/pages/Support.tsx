import { useEffect, useState, useRef, useCallback } from 'react'
import { 
  ArrowLeft, Home as HomeIcon, Headphones, Send, Camera, 
  RotateCw, CheckCircle2, AlertCircle, X, ChevronDown, 
  HelpCircle, Sparkles, MessageSquare, ChevronRight, LayoutGrid, Edit3
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import Layout from '../components/common/Layout'
import NotificationBellButton from '../components/common/NotificationBellButton'
import { useAuth } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { supabase } from '../lib/supabase'
import { openExternalUrlReliably } from '../lib/nativeBridge'

interface Ticket {
  id: string
  subject: string
  message: string
  status: string
  admin_reply?: string
  attachment_url?: string
  created_at: string
}

interface SupportSettings {
  telegram_url: string | null
  whatsapp_url: string | null
}

const CATEGORIES = [
  'লগইন সমস্যা',
  'পাসওয়ার্ড রিসেট / অ্যাকাউন্ট রিকভারি',
  'অ্যাড মানি / ডিপোজিট সমস্যা',
  'টাকা উত্তোলন / উইথড্রয়াল সমস্যা',
  'রেফারেল বোনাস সমস্যা',
  'অ্যাকাউন্ট ভেরিফিকেশন ও অ্যাক্টিভেশন',
  'অন্যান্য প্রযুক্তিগত সমস্যা'
]

export default function Support() {
  const { user, profile } = useAuth()
  const { settings: appSettings, businessSettings } = useAppSettings()
  const navigate = useNavigate()
  const formRef = useRef<HTMLDivElement>(null)
  const activationFeeTaka = Math.round((businessSettings.activation_fee_paisa || 10000) / 100)
  const referralBonusTaka = Math.round((businessSettings.referral_commission_paisa || 7500) / 100)
  const minWithdrawTaka = Math.round((businessSettings.minimum_withdrawal_paisa || 10000) / 100)

  // Form states
  const [selectedCategory, setSelectedCategory] = useState(CATEGORIES[0])
  const [message, setMessage] = useState('')
  const [attachmentBase64, setAttachmentBase64] = useState<string | null>(null)
  const [attachmentName, setAttachmentName] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  // Data states
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [settings, setSettings] = useState<SupportSettings>({ telegram_url: null, whatsapp_url: null })
  
  // UI states
  const [showToast, setShowToast] = useState(false)
  const [toastMessage, setToastMessage] = useState('')
  const [selectedTicket, setSelectedTicket] = useState<Ticket | null>(null)
  const [showAllTicketsModal, setShowAllTicketsModal] = useState(false)
  const [showFaqModal, setShowFaqModal] = useState(false)

  // Load support settings with real-time & inter-tab synchronization
  useEffect(() => {
    function applySupportData(data: any) {
      if (!data) return
      setSettings({
        telegram_url: data.support_telegram_username || data.telegram_url || null,
        whatsapp_url: data.support_whatsapp_number || data.whatsapp_url || null
      })
    }

    try {
      const cached = localStorage.getItem('hat_khoroch_support_settings')
      if (cached) {
        applySupportData(JSON.parse(cached))
      }
    } catch {
      // ignore
    }

    async function fetchSupportSettings() {
      if (!supabase) return
      try {
        const { data } = await supabase
          .from('support_settings')
          .select('telegram_url,whatsapp_url,support_whatsapp_number,support_telegram_username')
          .eq('id', 'primary')
          .maybeSingle()
        if (data) {
          applySupportData(data)
          try {
            localStorage.setItem('hat_khoroch_support_settings', JSON.stringify(data))
          } catch {}
        }
      } catch (err) {
        console.warn('Support settings fetch error:', err)
      }
    }

    void fetchSupportSettings()

    // BroadcastChannel sync
    let bc: BroadcastChannel | null = null
    try {
      bc = new BroadcastChannel('hat_khoroch_settings_sync')
      bc.onmessage = (ev) => {
        if (ev.data?.type === 'SETTINGS_UPDATED' && ev.data.payload) {
          applySupportData(ev.data.payload)
        }
      }
    } catch {}

    // Focus / Visibility refresh
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchSupportSettings()
      }
    }
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onVisibility)

    // Supabase Realtime channel
    let ch: any = null
    if (supabase) {
      try {
        ch = supabase
          .channel('support_page_sync')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'support_settings', filter: 'id=eq.primary' },
            (p: any) => {
              if (p?.new) applySupportData(p.new)
            }
          )
          .subscribe()
      } catch {}
    }

    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onVisibility)
      if (bc) { try { bc.close() } catch {} }
      if (ch && supabase) { try { void supabase.removeChannel(ch) } catch {} }
    }
  }, [])

  // Load real tickets
  const loadTickets = useCallback(async () => {
    if (!supabase || !user) {
      setTickets([])
      return
    }
    try {
      const { data, error } = await supabase
        .from('support_tickets')
        .select('*')
        .eq('user_id', user.id)
        .order('created_at', { ascending: false })

      if (data && Array.isArray(data)) {
        setTickets(data as Ticket[])
      } else if (error) {
        console.error('Failed to load tickets:', error.message)
      }
    } catch (err) {
      console.error('Error fetching tickets:', err)
    }
  }, [user])

  useEffect(() => {
    void loadTickets()
  }, [loadTickets])

  // Handle image attachment
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 2 * 1024 * 1024) {
      setToastMessage('ছবির আকার সর্বোচ্চ ২ মেগাবাইট পর্যন্ত হতে পারে।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
      return
    }
    setAttachmentName(file.name)
    const reader = new FileReader()
    reader.onload = ev => {
      if (ev.target?.result) {
        setAttachmentBase64(ev.target.result as string)
      }
    }
    reader.readAsDataURL(file)
  }

  // Handle ticket submission
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!message.trim()) {
      setToastMessage('দয়া করে আপনার সমস্যার বিবরণ লিখুন।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
      return
    }

    if (!supabase || !user) {
      setToastMessage('টিকেট জমা দিতে দয়া করে আগে লগইন করুন।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
      return
    }

    setSubmitting(true)
    try {
      const payload: Record<string, any> = {
        user_id: user.id,
        subject: selectedCategory,
        message: message.trim(),
        status: 'open',
      }
      if (attachmentBase64) {
        payload.attachment_url = attachmentBase64
      }

      const { error } = await supabase.from('support_tickets').insert(payload)
      if (error) {
        // Retry without attachment_url if remote table doesn't have it yet
        if (error.message?.includes('attachment_url') || error.code === 'PGRST204') {
          const { error: retryErr } = await supabase.from('support_tickets').insert({
            user_id: user.id,
            subject: selectedCategory,
            message: message.trim(),
            status: 'open',
          })
          if (retryErr) throw retryErr
        } else {
          throw error
        }
      }

      setMessage('')
      setAttachmentBase64(null)
      setAttachmentName(null)
      setToastMessage('টিকেট সফলভাবে জমা দেওয়া হয়েছে! দ্রুত পর্যালোচনা করা হবে।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 3000)
      await loadTickets()
    } catch (err: any) {
      setToastMessage('টিকেট জমা ব্যর্থ: ' + err.message)
      setShowToast(true)
      setTimeout(() => setShowToast(false), 3000)
    } finally {
      setSubmitting(false)
    }
  }

  // WhatsApp helper
  const openWhatsApp = () => {
    const rawMsg = `আসসালামু আলাইকুম, আমি হাত খরচ অ্যাপ থেকে সাপোর্ট চাচ্ছি।\n👤 নাম: ${profile?.full_name || 'ইউজার'}\n📱 ফোন: ${profile?.phone || 'অজানা'}\n📌 বিষয়: সাহায্য প্রয়োজন`
    const wa = (settings.whatsapp_url || '01717234567').trim()
    if (wa.startsWith('http://') || wa.startsWith('https://')) {
      const sep = wa.includes('?') ? '&' : '?'
      openExternalUrlReliably(`${wa}${sep}text=${encodeURIComponent(rawMsg)}`)
      return
    }
    const digitsOnly = wa.replace(/\D/g, '')
    const num = digitsOnly.startsWith('88') ? digitsOnly : (digitsOnly.startsWith('0') ? `88${digitsOnly}` : `880${digitsOnly}`)
    openExternalUrlReliably(`https://wa.me/${num}?text=${encodeURIComponent(rawMsg)}`)
  }

  // Telegram helper
  const openTelegram = () => {
    const tg = (settings.telegram_url || 'hatkhoroch_support').trim()
    const cleanTg = tg.startsWith('http') ? tg : `https://t.me/${tg.replace('@', '')}`
    openExternalUrlReliably(cleanTg)
  }

  const scrollToForm = () => {
    formRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  return (
    <Layout hideHeader={true}>
      {/* Toast Notice */}
      {showToast && (
        <div className="fixed top-3 left-1/2 -translate-x-1/2 z-50 rounded-2xl border border-cyan-400/50 bg-[#071329]/95 px-4 py-2 text-xs font-semibold text-cyan-200 shadow-[0_0_20px_rgba(0,229,255,0.4)] backdrop-blur-md animate-fade-in flex items-center gap-2 max-w-[90%]">
          <Sparkles size={15} className="text-cyan-400 shrink-0" />
          <span className="truncate">{toastMessage}</span>
        </div>
      )}

      {/* Main Container */}
      <div className="flex flex-col gap-3 pb-4 select-none">
        
        {/* ============================================================ */}
        {/* 1. TOP HEADER (MATCHING EXACT REFERENCE IMAGE)               */}
        {/* ============================================================ */}
        <header className="flex items-center justify-between gap-2 py-0.5">
          {/* Left: Back Button */}
          <button 
            onClick={() => (window.history.length > 1 ? navigate(-1) : navigate('/dashboard', { replace: true }))} 
            className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/50 bg-gradient-to-b from-[#081f44] to-[#040f25] text-cyan-200 shadow-[0_0_12px_rgba(0,229,255,0.25)] hover:border-cyan-300 transition active:scale-95"
            aria-label="ফিরে যান"
          >
            <ArrowLeft size={18} />
          </button>

          {/* Center: Approved Logo & Title & Subtitle */}
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-cyan-400 bg-[#020a24] p-0.5 shadow-[0_0_12px_rgba(0,229,255,0.45)]">
              <img 
                src={appSettings.app_logo_url || '/icons/hat-khoroch-approved-logo.png'} 
                alt={appSettings.project_name || 'হাত খরচ'}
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
            <div className="min-w-0 text-center">
              <h1 className="text-base font-black text-white tracking-wide leading-tight drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] truncate">
                {appSettings.project_name || 'হাত খরচ'}
              </h1>
              <p className="text-[11px] font-bold text-cyan-400 leading-tight">
                সাপোর্ট সেন্টার
              </p>
            </div>
          </div>

          {/* Right: Notification Bell & Home Button */}
          <div className="flex items-center gap-1.5 shrink-0">
            <NotificationBellButton
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/50 bg-[#06183a]/90 text-cyan-200 shadow-[0_0_12px_rgba(0,229,255,0.25)] hover:border-cyan-400 transition active:scale-95"
              iconSize={17}
              badgeClassName="-top-0.5 -right-0.5 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white shadow ring-1 ring-[#02091f] tabular-nums"
            />

            <button
              onClick={() => navigate('/dashboard')}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/50 bg-[#06183a]/90 text-cyan-200 shadow-[0_0_12px_rgba(0,229,255,0.25)] hover:border-cyan-400 transition active:scale-95"
              aria-label="হোম"
            >
              <HomeIcon size={17} />
            </button>
          </div>
        </header>

        {/* ============================================================ */}
        {/* 2. HERO SUPPORT BANNER (MATCHING REFERENCE IMAGE)            */}
        {/* ============================================================ */}
        <section className="relative overflow-hidden rounded-2xl border-2 border-cyan-400/70 bg-gradient-to-r from-[#071f45]/98 via-[#0b2b60]/98 to-[#041433]/98 p-2.5 sm:p-3.5 shadow-[0_2px_20px_rgba(0,140,255,0.25)] backdrop-blur-xl">
          {/* Ambient Glows */}
          <div className="pointer-events-none absolute -right-6 -bottom-6 h-28 w-28 rounded-full bg-cyan-400/15 blur-2xl" />
          <div className="pointer-events-none absolute left-10 top-0 h-20 w-20 rounded-full bg-amber-400/10 blur-xl" />

          <div className="flex items-center justify-between gap-2">
            {/* Left Visual: Female Support Agent */}
            <div className="shrink-0 relative">
              <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl overflow-hidden border border-cyan-400/40 shadow-[0_0_14px_rgba(0,229,255,0.3)] bg-gradient-to-b from-[#082046] to-[#020d24]">
                <img 
                  src="/icons/support-agent-hero.jpg" 
                  alt="সাপোর্ট এজেন্ট" 
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            {/* Right Info: Headline, Subtitle & Button */}
            <div className="min-w-0 flex-1 pl-1">
              <h2 className="text-sm sm:text-base font-black text-amber-300 tracking-wide drop-shadow-[0_2px_4px_rgba(0,0,0,0.85)] leading-tight">
                কোনো সমস্যা?
              </h2>
              <p className="text-xs sm:text-sm font-bold text-white mt-0.5 leading-tight">
                আমরা আছি আপনার পাশে!
              </p>
              <p className="mt-1 text-[9px] sm:text-[10px] font-semibold text-cyan-200/90 leading-tight">
                সাপোর্ট টিকিট খুলুন বা সরাসরি যোগাযোগ করুন
              </p>

              {/* সাহায্য নিন এখনই → Button */}
              <button
                onClick={scrollToForm}
                className="mt-2 inline-flex items-center gap-1.5 rounded-full bg-gradient-to-r from-amber-400 via-amber-500 to-yellow-500 px-3 py-1 text-[10px] sm:text-xs font-black text-slate-950 shadow-[0_2px_10px_rgba(255,215,0,0.35)] hover:brightness-110 active:scale-95 transition"
              >
                <Headphones size={13} className="text-slate-950 stroke-[2.5]" />
                <span>সাহায্য নিন এখনই</span>
                <span>→</span>
              </button>
            </div>
          </div>
        </section>

        {/* Responsive layout container for Form, History and Contact */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2 sm:gap-2.5">

          {/* ============================================================ */}
          {/* 3. নতুন সাপোর্ট টিকিট FORM (MATCHING REFERENCE IMAGE)         */}
          {/* ============================================================ */}
          <div ref={formRef}>
            <section className="rounded-2xl border-2 border-cyan-400/75 bg-gradient-to-b from-[#061e46]/95 via-[#031333]/95 to-[#02091f]/98 p-2.5 shadow-[0_0_18px_rgba(0,180,255,0.2)] flex flex-col justify-between h-full">
              {/* Header */}
              <div className="flex items-center gap-2">
                <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300 shadow-[0_0_8px_rgba(251,191,36,0.4)]">
                  <span className="text-sm">🎫</span>
                </div>
                <div className="min-w-0">
                  <h3 className="text-xs sm:text-sm font-black text-white leading-tight">
                    নতুন সাপোর্ট টিকিট
                  </h3>
                  <p className="text-[9.5px] text-cyan-200/80 leading-tight">
                    আপনার সমস্যার বিস্তারিত লিখুন, আমরা দ্রুত সমাধান করব!
                  </p>
                </div>
              </div>

              {/* Form elements */}
              <form onSubmit={handleSubmit} className="mt-2.5 space-y-2">
                {/* 1. Category Dropdown */}
                <div className="relative">
                  <div className="pointer-events-none absolute inset-y-0 left-0 flex items-center pl-2.5 text-cyan-400">
                    <LayoutGrid size={15} />
                  </div>
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    className="w-full appearance-none rounded-xl border border-cyan-400/50 bg-[#020a1c] py-2 pl-8 pr-8 text-xs font-bold text-white focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 cursor-pointer"
                  >
                    {CATEGORIES.map((cat) => (
                      <option key={cat} value={cat} className="bg-[#040f25] text-white">
                        {cat}
                      </option>
                    ))}
                  </select>
                  <div className="pointer-events-none absolute inset-y-0 right-0 flex items-center pr-2.5 text-cyan-400">
                    <ChevronDown size={15} />
                  </div>
                </div>

                {/* 2. Problem Description Textarea */}
                <div className="relative">
                  <div className="pointer-events-none absolute top-2.5 left-2.5 text-cyan-400">
                    <Edit3 size={15} />
                  </div>
                  <textarea
                    rows={2}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="সমস্যার বিবরণ লিখুন..."
                    className="w-full rounded-xl border border-cyan-400/50 bg-[#020a1c] py-2 pl-8 pr-2.5 text-xs text-white placeholder-slate-400 focus:border-cyan-400 focus:outline-none focus:ring-1 focus:ring-cyan-400 resize-none"
                  />
                </div>

                {/* 3. Optional Photo Attachment */}
                <label className="flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-cyan-400/50 bg-[#020a1c]/80 py-1.5 px-3 text-[10.5px] font-bold text-cyan-200 hover:border-cyan-400 cursor-pointer transition">
                  <Camera size={14} className="text-cyan-400 shrink-0" />
                  <span className="truncate">
                    {attachmentName ? `সংযুক্ত: ${attachmentName}` : 'প্রয়োজনে ছবি সংযুক্ত করুন (ঐচ্ছিক)'}
                  </span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>

                {/* 4. Submit Button */}
                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full flex items-center justify-center gap-1.5 rounded-full bg-gradient-to-r from-[#00b4d8] to-[#0077b6] py-2 px-3 text-xs font-black text-white shadow-[0_0_14px_rgba(0,180,216,0.6)] hover:brightness-110 active:scale-98 transition disabled:opacity-50"
                >
                  <Send size={13} className="text-white" />
                  <span>{submitting ? 'টিকেট পাঠানো হচ্ছে...' : 'টিকেট জমা দিন'}</span>
                </button>
              </form>
            </section>
          </div>

          {/* Right Column (or stacked on mobile): History & Direct Contact */}
          <div className="space-y-2 sm:space-y-2.5 flex flex-col justify-between">
            
            {/* ============================================================ */}
            {/* 4. আমার সাপোর্ট টিকিটের ইতিহাস (MATCHING REFERENCE IMAGE)     */}
            {/* ============================================================ */}
            <section className="rounded-2xl border-2 border-cyan-400/75 bg-gradient-to-b from-[#061e46]/95 via-[#031333]/95 to-[#02091f]/98 p-2.5 shadow-[0_0_18px_rgba(0,180,255,0.2)]">
              {/* Header */}
              <div className="flex items-center justify-between pb-1.5 border-b border-cyan-400/20">
                <div className="flex items-center gap-1.5">
                  <div className="flex h-5 w-5 items-center justify-center rounded-full bg-cyan-400/20 text-cyan-300">
                    <RotateCw size={12} />
                  </div>
                  <h3 className="text-xs sm:text-sm font-black text-white leading-tight">
                    আমার সাপোর্ট টিকিটের ইতিহাস
                  </h3>
                </div>
                <button
                  onClick={() => setShowAllTicketsModal(true)}
                  className="rounded-full bg-gradient-to-r from-blue-600 to-cyan-500 px-2.5 py-0.5 text-[9.5px] font-black text-white shadow hover:brightness-110 transition flex items-center gap-0.5"
                >
                  <span>সব দেখুন</span>
                  <span>→</span>
                </button>
              </div>

              {/* Table */}
              <div className="mt-1.5 overflow-hidden rounded-xl border border-cyan-400/30">
                {/* Table Header Row */}
                <div className="grid grid-cols-12 bg-[#052254] px-2 py-1 text-[9.5px] font-black text-cyan-200 border-b border-cyan-400/30">
                  <span className="col-span-1">#</span>
                  <span className="col-span-4">বিষয়</span>
                  <span className="col-span-3 text-center">স্ট্যাটাস</span>
                  <span className="col-span-4 text-right">তারিখ</span>
                </div>

                {/* Table Rows */}
                <div className="divide-y divide-cyan-400/15 bg-[#020d24]">
                  {tickets.length === 0 ? (
                    <div className="px-3 py-4 text-center text-[11px] text-slate-400">
                      এখনো কোনো সাপোর্ট টিকিট জমা দেওয়া হয়নি।
                    </div>
                  ) : (
                    tickets.slice(0, 2).map((tk, idx) => {
                      const isResolved = ['resolved', 'replied', 'closed'].includes(tk.status)
                      const dateStr = new Date(tk.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })

                      return (
                        <div 
                          key={tk.id || idx} 
                          onClick={() => setSelectedTicket(tk)}
                          className="grid grid-cols-12 items-center px-2 py-1 text-[9.5px] hover:bg-cyan-500/10 cursor-pointer transition"
                        >
                          <span className="col-span-1 font-bold text-slate-300">{idx + 1}</span>
                          <span className="col-span-4 font-bold text-white truncate">{tk.subject}</span>
                          <div className="col-span-3 text-center">
                            <span className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.2 text-[8px] font-black border ${
                              isResolved 
                                ? 'border-emerald-400/60 bg-emerald-500/20 text-emerald-300' 
                                : 'border-amber-400/60 bg-amber-500/20 text-amber-300'
                            }`}>
                              <span className={`h-1 w-1 rounded-full ${isResolved ? 'bg-emerald-400' : 'bg-amber-400 animate-pulse'}`} />
                              <span>{isResolved ? 'সমাধান হয়েছে' : 'পর্যালোচনাধীন'}</span>
                            </span>
                          </div>
                          <span className="col-span-4 text-right text-[8.5px] text-slate-300 truncate">
                            {dateStr}
                          </span>
                        </div>
                      )
                    })
                  )}
                </div>
              </div>
            </section>

            {/* ============================================================ */}
            {/* 5. সরাসরি যোগাযোগ (MATCHING REFERENCE IMAGE)                 */}
            {/* ============================================================ */}
            <section className="rounded-2xl border-2 border-cyan-400/75 bg-gradient-to-b from-[#061e46]/95 via-[#031333]/95 to-[#02091f]/98 p-2.5 shadow-[0_0_18px_rgba(0,180,255,0.2)]">
              {/* Header */}
              <div className="flex items-center gap-1.5">
                <div className="flex h-5 w-5 items-center justify-center rounded-full bg-amber-400/20 text-amber-300">
                  <span className="text-xs">🤝</span>
                </div>
                <div>
                  <h3 className="text-xs sm:text-sm font-black text-white leading-tight">
                    সরাসরি যোগাযোগ
                  </h3>
                  <p className="text-[9.5px] text-cyan-200/80 leading-tight">
                    দ্রুত সহায়তার জন্য আমাদের সাথে যোগাযোগ করুন
                  </p>
                </div>
              </div>

              {/* 3 Action Buttons Row: [WhatsApp] [Telegram] [সাহায্য কেন্দ্র (FAQ)] */}
              <div className="mt-2 grid grid-cols-3 gap-1.5">
                {/* 1. WhatsApp Button (Green) */}
                <button
                  onClick={openWhatsApp}
                  className="flex flex-col items-center justify-center rounded-xl bg-gradient-to-b from-[#16a34a] to-[#15803d] py-1.5 px-1 text-center shadow-[0_0_10px_rgba(22,163,74,0.4)] hover:brightness-110 active:scale-95 transition"
                >
                  <span className="text-sm">💬</span>
                  <span className="text-[9.5px] font-black text-white mt-0.5 leading-tight">WhatsApp</span>
                  <span className="text-[7.5px] text-emerald-100 font-semibold">(ক্লিক করুন)</span>
                </button>

                {/* 2. Telegram Button (Blue) */}
                <button
                  onClick={openTelegram}
                  className="flex flex-col items-center justify-center rounded-xl bg-gradient-to-b from-[#0284c7] to-[#0369a1] py-1.5 px-1 text-center shadow-[0_0_10px_rgba(2,132,199,0.4)] hover:brightness-110 active:scale-95 transition"
                >
                  <span className="text-sm">✈️</span>
                  <span className="text-[9.5px] font-black text-white mt-0.5 leading-tight">Telegram</span>
                  <span className="text-[7.5px] text-sky-100 font-semibold">(ক্লিক করুন)</span>
                </button>

                {/* 3. FAQ Button (Purple) */}
                <button
                  onClick={() => setShowFaqModal(true)}
                  className="flex flex-col items-center justify-center rounded-xl bg-gradient-to-b from-[#7c3aed] to-[#6d28d9] py-1.5 px-1 text-center shadow-[0_0_10px_rgba(124,58,237,0.4)] hover:brightness-110 active:scale-95 transition"
                >
                  <HelpCircle size={14} className="text-white" />
                  <span className="text-[9.5px] font-black text-white mt-0.5 leading-tight">সাহায্য কেন্দ্র</span>
                  <span className="text-[7.5px] text-purple-100 font-semibold">(FAQ)</span>
                </button>
              </div>
            </section>

          </div>
        </div>

      </div>

      {/* ============================================================ */}
      {/* 6. TICKET DETAILS / ADMIN REPLY MODAL                        */}
      {/* ============================================================ */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-3.5 shadow-2xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-cyan-400/30">
              <h3 className="text-xs font-black text-white">টিকিট বিবরণ #{selectedTicket.id.slice(0, 8)}</h3>
              <button 
                onClick={() => setSelectedTicket(null)}
                className="h-6 w-6 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            <div>
              <p className="text-[10px] text-cyan-300 font-bold">বিষয়:</p>
              <p className="text-xs font-black text-white">{selectedTicket.subject}</p>
            </div>

            <div className="rounded-xl border border-cyan-400/30 bg-[#020a1c] p-2.5">
              <p className="text-[10px] text-cyan-300 font-bold">আপনার বার্তা:</p>
              <p className="text-xs text-slate-200 mt-0.5 whitespace-pre-wrap">{selectedTicket.message}</p>
              {selectedTicket.attachment_url && (
                <img
                  src={selectedTicket.attachment_url}
                  alt="সংযুক্ত ছবি"
                  className="mt-2 max-h-40 rounded-lg border border-cyan-400/30 object-contain"
                />
              )}
            </div>

            <div className="rounded-xl border border-amber-400/40 bg-[#1f1604] p-2.5">
              <p className="text-[10px] text-amber-300 font-bold">অ্যাডমিন উত্তর:</p>
              <p className="text-xs text-amber-100 mt-0.5 whitespace-pre-wrap">
                {selectedTicket.admin_reply || 'আপনার আবেদনটি পর্যালোচনায় রয়েছে। খুব শীঘ্রই আমাদের সাপোর্ট টিম উত্তর দেবে। জরুরি প্রয়োজনে WhatsApp-এ মেসেজ দিন।'}
              </p>
            </div>

            <button
              onClick={() => setSelectedTicket(null)}
              className="w-full rounded-xl bg-cyan-500 py-1.5 text-xs font-black text-slate-950 hover:bg-cyan-400 transition"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 7. ALL TICKETS MODAL                                         */}
      {/* ============================================================ */}
      {showAllTicketsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-lg rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-3.5 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-2 border-b border-cyan-400/30">
              <h3 className="text-sm font-black text-white">আমার সকল সাপোর্ট টিকিট ({tickets.length})</h3>
              <button 
                onClick={() => setShowAllTicketsModal(false)}
                className="h-7 w-7 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={15} />
              </button>
            </div>

            <div className="mt-3 flex-1 overflow-y-auto space-y-2 pr-1">
              {tickets.length === 0 ? (
                <div className="rounded-xl border border-cyan-400/20 bg-cyan-950/20 p-4 text-center">
                  <p className="text-xs font-bold text-slate-200">এখনো কোনো টিকিট জমা দেওয়া হয়নি।</p>
                </div>
              ) : (
                tickets.map((tk, idx) => (
                  <div 
                    key={tk.id || idx}
                    onClick={() => {
                      setSelectedTicket(tk)
                      setShowAllTicketsModal(false)
                    }}
                    className="rounded-xl border border-cyan-400/30 bg-[#06183a] p-2.5 cursor-pointer hover:border-cyan-400 transition"
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-black text-white">{tk.subject}</span>
                      <span className="text-[9px] font-bold text-amber-300">{['resolved', 'replied', 'closed'].includes(tk.status) ? 'সমাধান' : 'পর্যালোচনাধীন'}</span>
                    </div>
                    <p className="text-[10px] text-slate-300 truncate mt-1">{tk.message}</p>
                    <p className="text-[8.5px] text-cyan-300/70 mt-1">{new Date(tk.created_at).toLocaleString('en-GB')}</p>
                  </div>
                ))
              )}
            </div>

            <button
              onClick={() => setShowAllTicketsModal(false)}
              className="mt-3 w-full rounded-xl bg-cyan-500 py-2 text-xs font-black text-slate-950 hover:bg-cyan-400 transition"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 8. FAQ MODAL                                                 */}
      {/* ============================================================ */}
      {showFaqModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-lg rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-3.5 shadow-2xl flex flex-col max-h-[85vh]">
            <div className="flex items-center justify-between pb-2 border-b border-cyan-400/30">
              <div className="flex items-center gap-2">
                <HelpCircle size={18} className="text-cyan-400" />
                <h3 className="text-sm font-black text-white">সাহায্য কেন্দ্র (FAQ)</h3>
              </div>
              <button 
                onClick={() => setShowFaqModal(false)}
                className="h-7 w-7 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={15} />
              </button>
            </div>

            <div className="mt-3 flex-1 overflow-y-auto space-y-2 pr-1 text-xs text-slate-200">
              <div className="rounded-xl border border-cyan-400/30 bg-[#06183a] p-2.5">
                <p className="font-bold text-cyan-300">১. অ্যাকাউন্ট কীভাবে সক্রিয় (Active) করব?</p>
                <p className="text-[10.5px] text-slate-300 mt-1">ওয়ালেটে গিয়ে ৳{activationFeeTaka} বা তার বেশি অ্যাড মানি করুন। মূল ব্যালেন্স থেকে তাৎক্ষণিক অ্যাক্টিভেশন বা ম্যানুয়াল TrxID অনুমোদনের মাধ্যমে অ্যাকাউন্ট সক্রিয় হবে।</p>
              </div>

              <div className="rounded-xl border border-cyan-400/30 bg-[#06183a] p-2.5">
                <p className="font-bold text-cyan-300">২. রেফারেল বোনাস কখন জমা হয়?</p>
                <p className="text-[10.5px] text-slate-300 mt-1">আপনার রেফারেল লিংকে যুক্ত হওয়া বন্ধু অ্যাকাউন্ট অ্যাক্টিভ করলে আপনার রেফার ব্যালেন্সে সাথে সাথে ৳{referralBonusTaka} জমা হয়ে যাবে।</p>
              </div>

              <div className="rounded-xl border border-cyan-400/30 bg-[#06183a] p-2.5">
                <p className="font-bold text-cyan-300">৩. টাকা উত্তোলন (Withdraw) করার নিয়ম কী?</p>
                <p className="text-[10.5px] text-slate-300 mt-1">ওয়ালেট পেজে গিয়ে বিকাশ, নগদ বা রকেট সিলেক্ট করে পরিমাণ লিখুন। সর্বনিম্ন উত্তোলন ৳{minWithdrawTaka}। শুধুমাত্র রেফার/বোনাস ব্যালেন্স উত্তোলন করা যায়।</p>
              </div>
            </div>

            <button
              onClick={() => setShowFaqModal(false)}
              className="mt-3 w-full rounded-xl bg-cyan-500 py-2 text-xs font-black text-slate-950 hover:bg-cyan-400 transition"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      )}
    </Layout>
  )
}
