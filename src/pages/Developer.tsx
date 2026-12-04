import { useEffect, useState } from 'react'
import { 
  ArrowLeft, Home, User, Share2, Headphones, Globe, 
  MessageCircle, Send, ChevronRight, Star, Sparkles
} from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

interface DeveloperSettings {
  developer_name: string
  developer_title: string
  developer_bio: string
  developer_email: string
  developer_photo_url: string
  developer_youtube_url: string
  developer_facebook_url: string
  developer_whatsapp_url: string
  developer_telegram_url: string
  developer_website_url: string
  support_notice_text: string
  support_whatsapp_number: string
  support_telegram_username: string
  footer_text: string
}

export default function Developer() {
  const navigate = useNavigate()
  const [data, setData] = useState<DeveloperSettings>(() => {
    // 1. Immediately read cached settings if present
    try {
      const cached = localStorage.getItem('hat_khoroch_support_settings')
      if (cached) {
        const p = JSON.parse(cached)
        return {
          developer_name: p.developer_name || 'মোঃ নাজিম হোসেন',
          developer_title: p.developer_title || 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার',
          developer_bio: p.developer_bio || 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা। আমার লক্ষ্য হলো— সবার জন্য একটি নিরাপদ, সহজ এবং বিশ্বাসযোগ্য আয়ের প্ল্যাটফর্ম তৈরি করা।',
          developer_email: p.developer_email || '',
          developer_photo_url: p.developer_photo_url || '',
          developer_youtube_url: p.developer_youtube_url || p.youtube_url || 'https://youtube.com',
          developer_facebook_url: p.developer_facebook_url || p.facebook_group_url || 'https://facebook.com',
          developer_whatsapp_url: p.developer_whatsapp_url || p.support_whatsapp_number || p.whatsapp_url || '+880 1717 234567',
          developer_telegram_url: p.developer_telegram_url || p.support_telegram_username || p.telegram_url || 'https://t.me/HatKhorochOfficial',
          developer_website_url: p.developer_website_url || 'https://hatkhoroch.netlify.app',
          support_notice_text: p.support_notice_text || 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।',
          support_whatsapp_number: p.support_whatsapp_number || p.developer_whatsapp_url || p.whatsapp_url || '+880 1717 234567',
          support_telegram_username: p.support_telegram_username || p.developer_telegram_url || p.telegram_url || '@HatKhorochSupport',
          footer_text: p.footer_text || 'হাত খরচ • Pocket Money',
        }
      }
    } catch {
      // ignore
    }
    return {
      developer_name: 'মোঃ নাজিম হোসেন',
      developer_title: 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার',
      developer_bio: 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা। আমার লক্ষ্য হলো— সবার জন্য একটি নিরাপদ, সহজ এবং বিশ্বাসযোগ্য আয়ের প্ল্যাটফর্ম তৈরি করা।',
      developer_email: '',
      developer_photo_url: '',
      developer_youtube_url: 'https://youtube.com',
      developer_facebook_url: 'https://facebook.com',
      developer_whatsapp_url: '+880 1717 234567',
      developer_telegram_url: 'https://t.me/HatKhorochOfficial',
      developer_website_url: 'https://hatkhoroch.netlify.app',
      support_notice_text: 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।',
      support_whatsapp_number: '+880 1717 234567',
      support_telegram_username: '@HatKhorochSupport',
      footer_text: 'হাত খরচ • Pocket Money',
    }
  })

  // Load from Supabase support_settings and subscribe to live changes
  useEffect(() => {
    function applyRow(res: any) {
      if (!res) return
      setData(prev => ({
        ...prev,
        developer_name: res.developer_name || prev.developer_name,
        developer_title: res.developer_title || prev.developer_title,
        developer_bio: res.developer_bio || prev.developer_bio,
        developer_email: res.developer_email ?? prev.developer_email,
        developer_photo_url: res.developer_photo_url ?? prev.developer_photo_url,
        developer_youtube_url: res.developer_youtube_url || res.youtube_url || prev.developer_youtube_url,
        developer_facebook_url: res.developer_facebook_url || res.facebook_group_url || prev.developer_facebook_url,
        developer_whatsapp_url: res.developer_whatsapp_url || res.support_whatsapp_number || res.whatsapp_url || prev.developer_whatsapp_url,
        developer_telegram_url: res.developer_telegram_url || res.support_telegram_username || res.telegram_url || prev.developer_telegram_url,
        developer_website_url: res.developer_website_url || prev.developer_website_url,
        support_notice_text: res.support_notice_text || prev.support_notice_text,
        support_whatsapp_number: res.support_whatsapp_number || res.developer_whatsapp_url || res.whatsapp_url || prev.support_whatsapp_number,
        support_telegram_username: res.support_telegram_username || res.developer_telegram_url || res.telegram_url || prev.support_telegram_username,
        footer_text: res.footer_text || prev.footer_text,
      }))
    }

    async function fetchFreshSettings() {
      if (!supabase) return
      try {
        const { data: res } = await supabase
          .from('support_settings')
          .select('*')
          .eq('id', 'primary')
          .maybeSingle()
        if (res) {
          applyRow(res)
          try {
            localStorage.setItem('hat_khoroch_support_settings', JSON.stringify(res))
          } catch {}
        }
      } catch (err) {
        console.warn('Developer settings fetch error:', err)
      }
    }

    void fetchFreshSettings()

    // 2. Cross-tab instant synchronization via BroadcastChannel
    let broadcastChannel: BroadcastChannel | null = null
    try {
      broadcastChannel = new BroadcastChannel('hat_khoroch_settings_sync')
      broadcastChannel.onmessage = (event) => {
        if (event.data?.type === 'SETTINGS_UPDATED' && event.data.payload) {
          applyRow(event.data.payload)
        }
      }
    } catch {
      // ignore if unsupported
    }

    // 3. Auto-refresh when tab gains focus or visibility
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchFreshSettings()
      }
    }
    document.addEventListener('visibilitychange', handleVisibility)
    window.addEventListener('focus', handleVisibility)

    // 4. Supabase Realtime channel subscription
    let channel: any = null
    if (supabase) {
      try {
        channel = supabase
          .channel('developer_settings_sync')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'support_settings', filter: 'id=eq.primary' },
            (payload: any) => {
              if (payload?.new) {
                applyRow(payload.new)
              }
            }
          )
          .subscribe()
      } catch (err) {
        console.warn('Realtime subscription error:', err)
      }
    }

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      window.removeEventListener('focus', handleVisibility)
      if (broadcastChannel) {
        try { broadcastChannel.close() } catch {}
      }
      if (channel && supabase) {
        try { void supabase.removeChannel(channel) } catch {}
      }
    }
  }, [])

  function formatWhatsAppLink(phoneOrUrl: string) {
    if (!phoneOrUrl) return 'https://wa.me/8801717234567'
    if (phoneOrUrl.startsWith('http://') || phoneOrUrl.startsWith('https://')) return phoneOrUrl
    const digits = phoneOrUrl.replace(/\D/g, '')
    const finalNumber = digits.startsWith('88') ? digits : (digits.startsWith('0') ? `88${digits}` : `880${digits}`)
    return `https://wa.me/${finalNumber}`
  }

  function formatTelegramLink(usernameOrUrl: string) {
    if (!usernameOrUrl) return 'https://t.me/HatKhorochOfficial'
    if (usernameOrUrl.startsWith('http://') || usernameOrUrl.startsWith('https://')) return usernameOrUrl
    const cleanUser = usernameOrUrl.replace(/^@/, '')
    return `https://t.me/${cleanUser}`
  }

  return (
    <div className="min-h-screen bg-[#010922] text-[#edf7ff] font-sans antialiased selection:bg-cyan-500 selection:text-slate-950 pb-12">
      {/* Dynamic Background Neon Light Gradients */}
      <div className="fixed inset-0 pointer-events-none overflow-hidden">
        <div className="absolute -top-40 left-1/2 -translate-x-1/2 w-[500px] h-[500px] bg-blue-600/25 rounded-full blur-[120px]" />
        <div className="absolute top-1/3 -left-32 w-96 h-96 bg-cyan-500/20 rounded-full blur-[100px]" />
        <div className="absolute bottom-10 -right-20 w-96 h-96 bg-indigo-600/25 rounded-full blur-[100px]" />
      </div>

      <div className="relative mx-auto max-w-md min-h-[100dvh] flex flex-col gap-3 p-3 sm:p-4 pb-16">
        
        {/* ========================================================= */}
        {/* 1. TOP HEADER (Back, Center Pill "ডেভেলপার সম্পর্কে", Home) */}
        {/* ========================================================= */}
        <header className="flex items-center justify-between gap-2 pt-2 pb-3">
          {/* Back button */}
          <button
            onClick={() => navigate(-1)}
            aria-label="ফিরে যান"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-cyan-400/60 bg-[#081a44]/90 text-white shadow-[0_0_15px_rgba(0,217,255,0.45)] backdrop-blur-md hover:bg-cyan-500/30 active:scale-95 transition"
          >
            <ArrowLeft size={22} className="stroke-[2.5]" />
          </button>

          {/* Center Badge Pill: "ডেভেলপার সম্পর্কে" */}
          <div className="flex-1 max-w-[220px] mx-auto flex items-center justify-center gap-1.5 rounded-full border border-cyan-400/70 bg-[#06183e]/95 px-4 py-2 shadow-[0_0_20px_rgba(0,217,255,0.4)] backdrop-blur-md">
            <span className="text-sm font-black tracking-wide text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.6)]">
              ডেভেলপার সম্পর্কে
            </span>
          </div>

          {/* Home button */}
          <button
            onClick={() => navigate('/dashboard')}
            aria-label="হোমপেজে যান"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-cyan-400/60 bg-[#081a44]/90 text-white shadow-[0_0_15px_rgba(0,217,255,0.45)] backdrop-blur-md hover:bg-cyan-500/30 active:scale-95 transition"
          >
            <Home size={20} className="stroke-[2.5]" />
          </button>
        </header>

        {/* ========================================================= */}
        {/* 2. HERO CARD (Developer Portrait + Hat Khoroch Branding)   */}
        {/* ========================================================= */}
        <section className="relative my-2 rounded-3xl border-2 border-cyan-400/70 bg-[#071942] p-1.5 shadow-[0_0_35px_rgba(0,200,255,0.45)] overflow-hidden">
          <div className="relative rounded-2xl overflow-hidden bg-gradient-to-b from-[#0e2763] to-[#040f2b] min-h-[220px] flex items-center justify-center">
            <img
              src={data.developer_photo_url || '/assets/aistudio/developer_hero_card.png'}
              alt={`${data.developer_name} - ${data.developer_title}`}
              className="w-full h-auto object-cover select-none drop-shadow-md"
              onError={(e) => {
                // Fallback to default asset if custom URL fails to load
                (e.target as HTMLImageElement).src = '/assets/aistudio/developer_hero_card.png'
              }}
            />
          </div>
        </section>

        {/* ========================================================= */}
        {/* 3. CARD: "আমার সম্পর্কে" (About Developer)                 */}
        {/* ========================================================= */}
        <section className="my-2 rounded-2xl border-2 border-cyan-500/50 bg-[#05163b]/90 p-4 shadow-[0_0_25px_rgba(0,180,255,0.25)] backdrop-blur-md">
          {/* Section Header with User Icon */}
          <div className="flex items-center gap-2.5 mb-2.5">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-tr from-cyan-400 to-blue-600 text-white shadow-[0_0_12px_rgba(0,217,255,0.6)]">
              <User size={16} className="stroke-[2.5]" />
            </div>
            <h2 className="text-base font-extrabold text-amber-300 drop-shadow-[0_0_10px_rgba(251,191,36,0.6)]">
              আমার সম্পর্কে
            </h2>
          </div>

          {/* Dynamic Bio text */}
          <p className="text-xs sm:text-[13px] leading-relaxed text-slate-100 font-medium whitespace-pre-line">
            {data.developer_bio || `আমি ${data.developer_name}, এই হাত খরচ (Pocket Money) অ্যাপের ${data.developer_title}। আমার লক্ষ্য হলো— সবার জন্য একটি নিরাপদ, সহজ এবং বিশ্বাসযোগ্য আয়ের প্ল্যাটফর্ম তৈরি করা।`}
          </p>

          {/* Emotional Subtext & Signature */}
          <div className="mt-3 pt-2.5 border-t border-cyan-500/20 text-center">
            <p className="text-xs font-semibold text-amber-300 drop-shadow-[0_0_6px_rgba(251,191,36,0.5)]">
              আপনাদের ভালোবাসাই আমাদের অনুপ্রেরণা!
            </p>
            <p className="mt-1 text-xs font-bold text-cyan-200 tracking-wide flex items-center justify-center gap-1">
              <span>✍️</span>
              <span>— {data.developer_name || 'Md Nazim Hossain'}</span>
            </p>
            {data.developer_email && (
              <p className="mt-1 text-[11px] font-mono text-slate-300">
                ✉️ {data.developer_email}
              </p>
            )}
          </div>
        </section>

        {/* ========================================================= */}
        {/* 4. CARD: "আমার সাথে যুক্ত থাকুন" (Connect with Me)        */}
        {/* ========================================================= */}
        <section className="my-2 rounded-2xl border-2 border-cyan-500/50 bg-[#05163b]/90 p-3.5 shadow-[0_0_25px_rgba(0,180,255,0.25)] backdrop-blur-md">
          {/* Center Pill Header */}
          <div className="flex justify-center -mt-6 mb-3">
            <div className="inline-flex items-center gap-1.5 rounded-full border-2 border-cyan-400/70 bg-[#061942] px-4 py-1.5 shadow-[0_0_18px_rgba(0,217,255,0.5)]">
              <Share2 size={14} className="text-cyan-300 stroke-[2.5]" />
              <span className="text-xs font-extrabold text-white">আমার সাথে যুক্ত থাকুন</span>
            </div>
          </div>

          {/* 5 Distinct Vibrant Neon Social Buttons */}
          <div className="grid grid-cols-5 gap-2 text-center pt-1">
            
            {/* 1. WhatsApp (Vibrant Green) */}
            <a
              href={formatWhatsAppLink(data.developer_whatsapp_url || data.support_whatsapp_number)}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col items-center"
              title="WhatsApp-এ যুক্ত হোন"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#25D366] bg-gradient-to-b from-[#25D366] to-[#128C7E] text-white shadow-[0_0_18px_rgba(37,211,102,0.6)] group-hover:scale-105 group-active:scale-95 transition">
                <MessageCircle size={22} className="stroke-[2.5]" />
              </div>
              <span className="mt-1.5 text-[11px] font-bold text-slate-200 group-hover:text-emerald-400 transition">
                WhatsApp
              </span>
            </a>

            {/* 2. Facebook (Vibrant Blue) */}
            <a
              href={data.developer_facebook_url || 'https://facebook.com'}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col items-center"
              title="Facebook-এ যুক্ত হোন"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#1877F2] bg-gradient-to-b from-[#1877F2] to-[#0D5EC5] text-white shadow-[0_0_18px_rgba(24,119,242,0.6)] group-hover:scale-105 group-active:scale-95 transition">
                <span className="text-2xl font-black font-serif leading-none">f</span>
              </div>
              <span className="mt-1.5 text-[11px] font-bold text-slate-200 group-hover:text-blue-400 transition">
                Facebook
              </span>
            </a>

            {/* 3. YouTube (Vibrant Red) */}
            <a
              href={data.developer_youtube_url || 'https://youtube.com'}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col items-center"
              title="YouTube চ্যানেল সাবস্ক্রাইব করুন"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#FF0000] bg-gradient-to-b from-[#FF0000] to-[#CC0000] text-white shadow-[0_0_18px_rgba(255,0,0,0.6)] group-hover:scale-105 group-active:scale-95 transition">
                <svg className="w-6 h-6 fill-current" viewBox="0 0 24 24">
                  <path d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814zM9.545 15.568V8.432L15.818 12l-6.273 3.568z"/>
                </svg>
              </div>
              <span className="mt-1.5 text-[11px] font-bold text-slate-200 group-hover:text-rose-400 transition">
                YouTube
              </span>
            </a>

            {/* 4. Telegram (Vibrant Sky Blue) */}
            <a
              href={formatTelegramLink(data.developer_telegram_url || data.support_telegram_username)}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col items-center"
              title="Telegram চ্যানেলে জয়েন করুন"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#229ED9] bg-gradient-to-b from-[#229ED9] to-[#1778A8] text-white shadow-[0_0_18px_rgba(34,158,217,0.6)] group-hover:scale-105 group-active:scale-95 transition">
                <Send size={22} className="-translate-x-0.5 stroke-[2.5]" />
              </div>
              <span className="mt-1.5 text-[11px] font-bold text-slate-200 group-hover:text-cyan-400 transition">
                Telegram
              </span>
            </a>

            {/* 5. Website (Vibrant Violet/Purple) */}
            <a
              href={data.developer_website_url || 'https://hatkhoroch.netlify.app'}
              target="_blank"
              rel="noreferrer"
              className="group flex flex-col items-center"
              title="অফিশিয়াল ওয়েবসাইট ভিজিট করুন"
            >
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl border-2 border-[#8B5CF6] bg-gradient-to-b from-[#8B5CF6] to-[#6D28D9] text-white shadow-[0_0_18px_rgba(139,92,246,0.6)] group-hover:scale-105 group-active:scale-95 transition">
                <Globe size={22} className="stroke-[2.5]" />
              </div>
              <span className="mt-1.5 text-[11px] font-bold text-slate-200 group-hover:text-purple-300 transition">
                Website
              </span>
            </a>

          </div>
        </section>

        {/* ========================================================= */}
        {/* 5. CARD: "সাপোর্ট সেন্টার" (Support Center & Live Support)*/}
        {/* ========================================================= */}
        <section className="my-2 rounded-2xl border-2 border-cyan-500/50 bg-[#05163b]/90 p-3 shadow-[0_0_25px_rgba(0,180,255,0.25)] backdrop-blur-md">
          <div className="flex items-center justify-between gap-2.5">
            {/* Left: Headphone Icon + Text Info */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border-2 border-cyan-400/80 bg-[#092258] text-cyan-300 shadow-[0_0_15px_rgba(0,217,255,0.5)]">
                <Headphones size={22} className="stroke-[2.5]" />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-extrabold text-amber-300 drop-shadow-[0_0_8px_rgba(251,191,36,0.6)] leading-tight">
                  সাপোর্ট সেন্টার
                </h3>
                <p className="text-[11px] text-slate-300 font-medium truncate mt-0.5">
                  {data.support_notice_text || 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।'}
                </p>
              </div>
            </div>

            {/* Right: Glowing Green Pill Button "লাইভ সাপোর্ট >" */}
            <button
              onClick={() => navigate('/support')}
              className="shrink-0 flex items-center gap-1 rounded-full border-2 border-emerald-400 bg-gradient-to-r from-emerald-500 to-green-600 px-3.5 py-2 text-xs font-black text-white shadow-[0_0_20px_rgba(16,185,129,0.7)] hover:brightness-110 active:scale-95 transition"
            >
              <Headphones size={13} className="stroke-[2.5]" />
              <span>লাইভ সাপোর্ট</span>
              <ChevronRight size={14} className="stroke-[3]" />
            </button>
          </div>
        </section>

        {/* ========================================================= */}
        {/* 6. FOOTER                                                  */}
        {/* ========================================================= */}
        <footer className="mt-3 mb-1 text-center">
          <div className="flex items-center justify-center gap-2 text-xs font-black text-amber-400 tracking-wider drop-shadow-[0_0_10px_rgba(251,191,36,0.7)]">
            <Star size={13} className="fill-amber-400 text-amber-400" />
            <span>{data.footer_text || 'হাত খরচ • Pocket Money'}</span>
            <Star size={13} className="fill-amber-400 text-amber-400" />
          </div>
        </footer>

      </div>
    </div>
  )
}
