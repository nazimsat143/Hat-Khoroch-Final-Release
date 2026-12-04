import { Home, Wallet, UserRound, Users, Headphones } from 'lucide-react'
import { NavLink } from 'react-router-dom'

const items = [
  { to: '/dashboard', label: 'হোম', Icon: Home },
  { to: '/wallet', label: 'ওয়ালেট', Icon: Wallet },
  { to: '/referral', label: 'রেফারেল', Icon: Users },
  { to: '/support', label: 'সাপোর্ট', Icon: Headphones },
  { to: '/profile', label: 'প্রোফাইল', Icon: UserRound },
]

export default function BottomNav() {
  return (
    <nav
      className="fixed bottom-0 left-1/2 -translate-x-1/2 z-40 w-full max-w-[480px] sm:max-w-[680px] md:max-w-[860px] lg:max-w-[980px] border-t border-cyan-400/40 sm:border-x sm:border-cyan-400/30 sm:rounded-t-2xl bg-[#02091f]/95 px-1 sm:px-3 py-1.5 sm:py-2 shadow-[0_-4px_25px_rgba(0,0,0,0.85)] backdrop-blur-2xl grid grid-cols-5 gap-1 items-center"
      aria-label="প্রধান নেভিগেশন"
    >
      {items.map(({ to, label, Icon }) => (
        <NavLink
          key={to}
          to={to}
          className={({ isActive }) =>
            `flex flex-col items-center justify-center min-w-0 w-full py-1.5 px-0.5 rounded-2xl transition-all duration-200 select-none ${
              isActive
                ? 'bg-gradient-to-b from-amber-400 via-amber-500 to-yellow-600 text-slate-950 font-black shadow-[0_0_16px_rgba(245,158,11,0.55)] border border-amber-300/80 scale-[1.02]'
                : 'text-slate-300 hover:text-cyan-200'
            }`
          }
        >
          {({ isActive }) => (
            <>
              <Icon
                size={18}
                strokeWidth={isActive ? 2.6 : 2}
                className={isActive ? 'text-slate-950 shrink-0' : 'text-cyan-300 shrink-0'}
              />
              <span
                className={`mt-0.5 block w-full truncate text-center text-[10px] tracking-tight leading-tight ${
                  isActive ? 'text-slate-950 font-black' : 'text-slate-300 font-semibold'
                }`}
              >
                {label}
              </span>
            </>
          )}
        </NavLink>
      ))}
    </nav>
  )
}
