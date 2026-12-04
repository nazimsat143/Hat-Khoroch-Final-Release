import { Headset, Menu, X } from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import BottomNav from './BottomNav'
import NotificationBellButton from './NotificationBellButton'
import { useAuth } from '../../context/AuthContext'
import { useAppSettings } from '../../context/AppSettingsContext'

const titles: Record<string, string> = {
  '/dashboard': 'ড্যাশবোর্ড',
  '/wallet': 'আমার ওয়ালেট',
  '/referral': 'রেফার সেকশন',
  '/user/referral': 'রেফার সেকশন',
  '/support': 'সাপোর্ট সেন্টার',
  '/profile': 'আমার প্রোফাইল'
}

export default function Layout({
  children,
  hideHeader = false,
  hideBottomNav = false,
}: {
  children: React.ReactNode
  hideHeader?: boolean
  hideBottomNav?: boolean
}) {
  const [menuOpen, setMenuOpen] = useState(false)
  const location = useLocation()
  const { profile, signOut } = useAuth()
  const { settings } = useAppSettings()
  const title = titles[location.pathname] || settings.project_name || 'হাত খরচ'

  const navLinks = [
    ['/dashboard', 'হোম'],
    ['/wallet', 'ওয়ালেট'],
    ['/referral', 'রেফারেল'],
    ['/support', 'সাপোর্ট সেন্টার'],
    ['/developer', '👨‍💻 ডেভেলপার পরিচিতি'],
    ['/profile', 'প্রোফাইল'],
  ]

  return (
    <div className="page-shell relative">
      {!hideHeader && (
        <header className="mb-6 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button className="icon-tile" aria-label="মেনু" onClick={() => setMenuOpen(v => !v)}>
            {menuOpen ? <X size={21} /> : <Menu size={21} />}
          </button>
          <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-cyan-400/50 bg-[#020a24] p-0.5 shadow-[0_0_12px_rgba(0,229,255,0.3)]">
            <img
              src={settings.app_logo_url || '/icons/hat-khoroch-approved-logo.png'}
              alt={settings.project_name || 'হাত খরচ'}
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
          <div>
            <p className="text-xs muted">স্বাগতম, {profile?.full_name || 'বন্ধু'} 👋</p>
            <h1 className="text-lg font-extrabold">{title}</h1>
          </div>
        </div>
        <div className="flex gap-2">
          <Link to="/support" className="icon-tile" aria-label="সাপোর্ট">
            <Headset size={20} />
          </Link>
          <NotificationBellButton
            className="icon-tile relative"
            iconSize={20}
            badgeClassName="top-0.5 right-0.5 bg-rose-500 text-white text-[9px] font-black min-w-[16px] h-4 px-1 rounded-full flex items-center justify-center ring-1 ring-[#02091f] tabular-nums"
          />
        </div>
      </header>
      )}

      {menuOpen && (
        <div className="glass mb-5 rounded-2xl p-3 animate-fade-in">
          {navLinks.map(([to, label]) => (
            <Link
              key={to}
              onClick={() => setMenuOpen(false)}
              className="block rounded-xl px-3 py-3 text-sm hover:bg-white/5 transition"
              to={to}
            >
              {label} <span className="float-right muted">›</span>
            </Link>
          ))}
          <button
            className="w-full rounded-xl px-3 py-3 text-left text-sm text-rose-300 hover:bg-rose-500/10 transition"
            onClick={() => {
              void signOut()
            }}
          >
            লগআউট
          </button>
        </div>
      )}

      <main className="flex-1 flex flex-col min-w-0">{children}</main>
      {!hideBottomNav && <BottomNav />}
    </div>
  )
}
