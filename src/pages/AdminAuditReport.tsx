import React, { useState } from 'react'
import {
  Clipboard,
  Check,
  Shield,
  Smartphone,
  Database,
  Share2,
  RefreshCw,
  PackageCheck,
  AlertTriangle,
  HelpCircle
} from 'lucide-react'

// Verified Final Release Audit Report (for one-click copy or review)
export const AUDIT_SECTIONS = [
  {
    id: 'sec-1',
    number: '১',
    title: 'User App, Profile ও Authentication',
    subtitle: 'Phone+Password অথেনটিকেশন, প্রোফাইল সেভ এবং ড্যাশবোর্ড সিঙ্ক',
    icon: Smartphone,
    badge: 'FIXED & HARDENED',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    content: `## ১. User App, Profile ও Authentication

* **Phone + Password + 4-Digit Backup PIN লগইন/সাইনআপ (\`src/pages/Login.tsx\`, \`src/pages/Register.tsx\`, \`src/pages/ForgotPassword.tsx\`, \`src/context/AuthContext.tsx\`):** **PASS**
  - নাম + 01XXXXXXXXX ফোন নম্বর + পাসওয়ার্ড + ৪-ডিজিট ব্যাকআপ পিন (এবং ঐচ্ছিক রেফারেল কোড) দিয়ে সাইনআপ এবং ফোন + পাসওয়ার্ড দিয়ে সরাসরি লগইন সচল আছে।
  - ভুলে যাওয়া পাসওয়ার্ড রিসেট করার জন্য ব্যাকআপ পিন \`account_recovery_secrets\` টেবিলে bcrypt হ্যাশ ও ৫-বারের লকআউট লিমিটসহ সুরক্ষিত আছে (কোনো OTP বা ডিফল্ট পিন নেই)।
* **Profile সেকশন ও ব্যাকআপ পিন সেটিংস (\`src/pages/Profile.tsx\`):** **PASS (Fixed)**
  - \`authLoading\` গার্ড, \`refreshProfile()\` অটো-সিঙ্ক, প্রোফাইল তথ্য আপডেট ও \`set_account_backup_pin\` সচল আছে।`
  },
  {
    id: 'sec-2',
    number: '২',
    title: 'Dual Wallet, Referral ও Admin Panel',
    subtitle: 'মেইন/বোনাস ব্যালেন্স, রেফারেল কমিশন, নোটিফিকেশন এবং অ্যাডমিন কন্ট্রোল',
    icon: Shield,
    badge: 'FIXED & VERIFIED',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    content: `## ২. Dual Wallet, Referral ও Admin Panel

* **মেইন ব্যালেন্স ও বোনাস ব্যালেন্স পৃথকীকরণ (\`src/pages/Wallet.tsx\`, \`src/pages/Dashboard.tsx\`, \`src/pages/Referral.tsx\`):** **PASS**
  - মেইন ব্যালেন্স (\`active_balance\`) ডিপোজিট ও মেইন-ব্যালেন্স অ্যাক্টিভেশনের জন্য এবং বোনাস ব্যালেন্স (\`refer_balance\`) রেফারেল, টাস্ক ও ক্যাম্পেইন রিওয়ার্ডের জন্য সম্পূর্ণ আলাদা রাখা হয়েছে।
  - ডিপোজিট, উইথড্রয়াল (\`under_review\` ও \`paid\` সহ), এবং রেফারেল কমিশন (\`credited\`, \`paid\`, \`approved\`, \`completed\`) হিসেবগুলো সঠিকভাবে সিঙ্ক করা হয়েছে।
* **Admin Panel (\`src/pages/AdminApp.tsx\`, \`public/admin-app/app.js\`):** **PASS**
  - ড্যাশবোর্ড নেট ব্যালেন্স, ইউজার ওয়ালেট টোটাল, অ্যাক্টিভেশন/উইথড্রয়াল/ডিপোজিট/টাস্ক/সাপোর্ট টিকেট হিস্ট্রি ও ইউজার ইনফো সম্পূর্ণ লাইভ Supabase ডাটাবেজ থেকে কাজ করে।
  - একক **নোটিফিকেশন ম্যানেজমেন্ট (\`public.notifications\` ও \`notification_campaigns\`)** ট্যাব এবং সাপোর্ট টিকেটে **উত্তর পাঠান (\`replied\`) / সমাধান করুন (\`resolved\`)** বাটন যুক্ত করা হয়েছে।
  - অ্যাডমিন লগইন শুধুমাত্র Supabase Email + Password + \`profiles.role === 'admin'\` দ্বারা সুরক্ষিত।`
  },
  {
    id: 'sec-3',
    number: '৩',
    title: 'App Distribution, PWA ও Auto-Update',
    subtitle: 'VitePWA Precache, QR Code, Update Banner এবং ডাউনলোড পেজ',
    icon: Share2,
    badge: 'PRODUCTION READY',
    badgeColor: 'bg-cyan-500/20 text-cyan-300 border-cyan-500/40',
    content: `## ৩. App Distribution, PWA ও Auto-Update

* **VitePWA ও Service Worker (\`vite.config.ts\`, \`src/components/common/PWAUpdateManager.tsx\`, \`src/components/common/PWAInstallBanner.tsx\`):** **PASS**
  - \`registerType: 'prompt'\`, ভার্সন-বেসড আপডেট ব্যানার ও ডিপ্লয়মেন্ট ক্যাশ ক্লিয়ারিং সক্রিয় আছে; \`/download.html\` নেভিগেশন ফলব্যাক ডিনাইলিস্টে যুক্ত করা হয়েছে।
* **QR Code, Native Share ও ডাউনলোড লিংক (\`AdminApp.tsx\`, \`public/download.html\`, \`AppModeSwitcher.tsx\`):** **PASS**
  - সব ডাউনলোড লিংক \`/Hat-Khoroch-Final-Netlify-Production.zip\` এবং \`/Hat-Khoroch-Final-Complete-Source.zip\`-এ আপডেট করা হয়েছে।`
  },
  {
    id: 'sec-4',
    number: '৪',
    title: 'Supabase SQL Migration ও RLS Hardening',
    subtitle: 'কনসলিডেটেড র‍্যা SQL ফাইল ও ইউজার টেবিল যাচাই',
    icon: Database,
    badge: 'READY FOR SQL EDITOR',
    badgeColor: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
    content: `## ৪. Supabase SQL Migration ও RLS Hardening

* **ফাইনাল র‍্যা SQL ফাইল (\`/CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql\` ও \`/Hat-Khoroch-Final-Supabase-Migration.sql\`):** **PASS**
  - কোনো Markdown ব্যাকটিক (\`\`\`) ছাড়াই ক্লিন র‍্যা SQL হিসেবে সংরক্ষিত।
  - পুরোনো \`tasks\`, \`task_categories\`, \`task_types\`, \`task_participations\`, \`task_submissions\` ও গেমিং টেবিল/ফাংশন সম্পূর্ণ অপসারণ করা হয়েছে।
  - \`public.account_recovery_secrets\`-এ হ্যাশকৃত ৪-ডিজিট ব্যাকআপ পিন, \`reset_user_password_with_pin\` ও \`reset_admin_password_with_pin\` সুরক্ষিত করা হয়েছে।`
  },
  {
    id: 'sec-5',
    number: '৫',
    title: 'Final Netlify & Source ZIP Packages',
    subtitle: 'বিল্ড ভেরিফিকেশন, স্ট্যাটিক ভ্যালিডেটর এবং রিলিজ জিপ ফাইল',
    icon: PackageCheck,
    badge: 'RELEASE PACKAGED',
    badgeColor: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
    content: `## ৫. Final Netlify & Source ZIP Packages

* **\`public/Hat-Khoroch-Final-Netlify-Production.zip\`:** সরাসরি \`dist/\` ফাইলগুলো রুট লেভেলে প্যাকেজ করা (Netlify Drop রেডি, \`_redirects\`, \`index.html\`, \`sw.js\`, \`manifest.webmanifest\` সহ; \`node_modules/\`, \`src/\`, বা কোনো পুরনো জিপ ছাড়া)।
* **\`public/Hat-Khoroch-Final-Complete-Source.zip\`:** সম্পূর্ণ ক্লিন এডিটেবল সোর্স কোড ও \`Hat-Khoroch-Final-Supabase-Migration.sql\` সহ।`
  }
]

// Reliable clipboard copy helper for both standard browsers and sandboxed iframes
async function copyTextReliably(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      // Fallback below when Clipboard API is blocked in an iframe
    }
  }

  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.position = 'fixed'
    textarea.style.top = '-9999px'
    textarea.style.left = '-9999px'
    textarea.style.opacity = '0'
    document.body.appendChild(textarea)
    textarea.focus()
    textarea.select()
    textarea.setSelectionRange(0, textarea.value.length)
    const ok = document.execCommand('copy')
    document.body.removeChild(textarea)
    return ok
  } catch {
    return false
  }
}

export default function AuditReport() {
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [copiedAll, setCopiedAll] = useState(false)
  const [copyError, setCopyError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<string>('all')

  const getFullMarkdownReport = () => {
    const header = `# HAT KHOROCH (হাত খরচ) — FINAL PRODUCTION RELEASE AUDIT REPORT
**Live Supabase Endpoint:** https://zeeinbrbljsuaysdotow.supabase.co
**Security & Auth:** Phone + Password + Hashed 4-Digit Backup PIN (User App), Gmail + Password + Hashed 4-Digit Backup PIN + Role Admin Check (Admin App)
**Build & Delivery:** dist/ Netlify Production ZIP & Clean Source ZIP + Hat-Khoroch-Final-Supabase-Migration.sql

---`

    return header + '\n\n' + AUDIT_SECTIONS.map(s => s.content).join('\n\n---\n\n')
  }

  const handleCopySection = async (id: string, content: string) => {
    setCopyError(null)
    const ok = await copyTextReliably(content)
    if (ok) {
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 2500)
    } else {
      setCopyError('ব্রাউজার থেকে অটো-কপি ব্লক হয়েছে। নিচের টেক্সট সিলেক্ট করে Ctrl+C চাপুন।')
    }
  }

  const handleCopyFullReport = async () => {
    setCopyError(null)
    const ok = await copyTextReliably(getFullMarkdownReport())
    if (ok) {
      setCopiedAll(true)
      setTimeout(() => setCopiedAll(false), 3000)
    } else {
      setCopyError('ব্রাউজার থেকে অটো-কপি ব্লক হয়েছে। নিচের বক্স থেকে Ctrl+A ও Ctrl+C দিয়ে কপি করুন।')
    }
  }

  return (
    <div className="min-h-screen bg-[#070d19] text-slate-100 p-4 md:p-8 font-sans pb-28">
      {/* Top Banner & One-Click Copy */}
      <div className="max-w-5xl mx-auto mb-8">
        <div className="rounded-2xl border border-cyan-500/30 bg-gradient-to-r from-blue-950/80 via-slate-900/90 to-cyan-950/80 p-5 md:p-6 shadow-[0_8px_32px_rgba(0,180,255,0.2)] backdrop-blur-xl">
          <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
            <div>
              <div className="flex items-center gap-2 mb-2">
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase tracking-wider bg-cyan-500/20 text-cyan-300 border border-cyan-400/40">
                  Final Release Audit
                </span>
                <span className="px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/40">
                  Production Ready
                </span>
              </div>
              <h1 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight flex items-center gap-2.5">
                <span>📋 Hat Khoroch Final Release Report</span>
              </h1>
              <p className="text-sm text-slate-300 mt-1 max-w-2xl">
                সবগুলো বাগ ফিক্স, সিকিউরিটি হার্ডেনিং ও Netlify ডিপ্লয়মেন্ট প্যাকেজ যাচাইকৃত। এক ক্লিকে রিপোর্ট কপি করুন।
              </p>
            </div>

            {/* BIG ONE-CLICK COPY BUTTON */}
            <button
              type="button"
              onClick={() => void handleCopyFullReport()}
              className={`flex items-center gap-2.5 px-6 py-3.5 rounded-xl font-bold text-base shadow-lg transition-all transform active:scale-95 shrink-0 ${
                copiedAll
                  ? 'bg-emerald-500 text-slate-950 shadow-emerald-500/40 ring-2 ring-emerald-300'
                  : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-cyan-500/30 hover:shadow-cyan-500/50'
              }`}
            >
              {copiedAll ? <Check size={20} className="stroke-[3]" /> : <Clipboard size={20} />}
              <span>{copiedAll ? '✓ সম্পূর্ণ রিপোর্ট কপি হয়েছে!' : '📋 Copy Full Report'}</span>
            </button>
          </div>

          {copyError && (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200 flex items-center gap-2">
              <AlertTriangle size={16} className="shrink-0 text-amber-400" />
              <span>{copyError}</span>
            </div>
          )}

          {/* Quick Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-6 pt-5 border-t border-cyan-500/20">
            <div className="bg-[#0b162c]/80 rounded-xl p-3 border border-slate-800">
              <span className="text-xs text-slate-400 block">অথ ও সিকিউরিটি</span>
              <span className="text-lg font-bold text-emerald-400">Hardened</span>
            </div>
            <div className="bg-[#0b162c]/80 rounded-xl p-3 border border-slate-800">
              <span className="text-xs text-slate-400 block">ওয়ালেট সিস্টেম</span>
              <span className="text-lg font-bold text-cyan-400">Dual Ledger</span>
            </div>
            <div className="bg-[#0b162c]/80 rounded-xl p-3 border border-slate-800">
              <span className="text-xs text-slate-400 block">SQL মাইগ্রেশন</span>
              <span className="text-lg font-bold text-amber-300">Raw SQL Ready</span>
            </div>
            <div className="bg-[#0b162c]/80 rounded-xl p-3 border border-slate-800">
              <span className="text-xs text-slate-400 block">Netlify রিলিজ</span>
              <span className="text-lg font-bold text-emerald-400">dist/ Ready</span>
            </div>
          </div>
        </div>
      </div>

      {/* Navigation Filter Tabs */}
      <div className="max-w-5xl mx-auto mb-6 flex flex-wrap gap-2 items-center">
        <button
          type="button"
          onClick={() => setActiveTab('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
            activeTab === 'all'
              ? 'bg-cyan-500 text-slate-950 shadow-md font-bold'
              : 'bg-slate-800/80 text-slate-300 hover:bg-slate-700'
          }`}
        >
          সবগুলো অংশ ({AUDIT_SECTIONS.length}টি)
        </button>
        {AUDIT_SECTIONS.map(sec => (
          <button
            type="button"
            key={sec.id}
            onClick={() => {
              setActiveTab(sec.id)
              const el = document.getElementById(sec.id)
              if (el) el.scrollIntoView({ behavior: 'smooth' })
            }}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium transition ${
              activeTab === sec.id
                ? 'bg-blue-600 text-white font-bold'
                : 'bg-slate-900/60 text-slate-400 hover:text-slate-200 hover:bg-slate-800 border border-slate-800/80'
            }`}
          >
            {sec.number}. {sec.title.split(' ')[0]}
          </button>
        ))}
      </div>

      {/* Audit Sections Cards List */}
      <div className="max-w-5xl mx-auto space-y-6">
        {AUDIT_SECTIONS.map(sec => {
          const Icon = sec.icon
          const isCopied = copiedId === sec.id

          return (
            <article
              key={sec.id}
              id={sec.id}
              className="rounded-2xl border border-slate-800 bg-[#0a1224]/90 p-5 md:p-6 shadow-md transition-all hover:border-cyan-500/40"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-800">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-cyan-500/10 border border-cyan-500/30 flex items-center justify-center text-cyan-400">
                    <Icon size={20} />
                  </div>
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono font-bold text-cyan-400">
                        SECTION {sec.number}
                      </span>
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${sec.badgeColor}`}>
                        {sec.badge}
                      </span>
                    </div>
                    <h2 className="text-lg md:text-xl font-bold text-white mt-0.5">
                      {sec.title}
                    </h2>
                    <p className="text-xs text-slate-400">{sec.subtitle}</p>
                  </div>
                </div>

                {/* Individual Section Copy Button */}
                <button
                  type="button"
                  onClick={() => void handleCopySection(sec.id, sec.content)}
                  className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition-all shrink-0 ${
                    isCopied
                      ? 'bg-emerald-500 text-slate-950'
                      : 'bg-slate-800 hover:bg-cyan-500/20 text-slate-200 hover:text-cyan-300 border border-slate-700 hover:border-cyan-500/50'
                  }`}
                  title="এই নির্দিষ্ট সেকশনটি কপি করুন"
                >
                  {isCopied ? <Check size={14} className="stroke-[3]" /> : <Clipboard size={14} />}
                  <span>{isCopied ? 'কপি হয়েছে!' : 'Copy Section'}</span>
                </button>
              </div>

              {/* Render Section Markdown Content */}
              <div className="mt-4 text-xs md:text-sm text-slate-300 font-mono leading-relaxed bg-[#060b17] p-4 rounded-xl border border-slate-900 overflow-x-auto whitespace-pre-wrap selection:bg-cyan-500 selection:text-slate-950">
                {sec.content}
              </div>
            </article>
          )
        })}
      </div>

      {/* Bottom Sticky Action Bar with Full Copy */}
      <div className="fixed bottom-3 left-1/2 transform -translate-x-1/2 z-50 w-full max-w-xl px-4">
        <div className="rounded-2xl border border-cyan-400/40 bg-[#071328]/95 p-3 shadow-[0_8px_32px_rgba(0,180,255,0.4)] backdrop-blur-xl flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 pl-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-400 animate-pulse" />
            <span className="text-xs font-semibold text-slate-200">
              সম্পূর্ণ যাচাইকৃত রিপোর্ট কপির জন্য প্রস্তুত
            </span>
          </div>

          <button
            type="button"
            onClick={() => void handleCopyFullReport()}
            className={`flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-bold shadow-lg transition-all transform active:scale-95 ${
              copiedAll
                ? 'bg-emerald-500 text-slate-950'
                : 'bg-gradient-to-r from-cyan-400 to-blue-500 hover:from-cyan-300 hover:to-blue-400 text-slate-950'
            }`}
          >
            {copiedAll ? <Check size={16} className="stroke-[3]" /> : <Clipboard size={16} />}
            <span>{copiedAll ? 'কপি সফল!' : '📋 Copy Full Report'}</span>
          </button>
        </div>
      </div>
    </div>
  )
}
