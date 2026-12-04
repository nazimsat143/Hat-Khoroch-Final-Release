import { useEffect } from 'react'
import { Navigate, Route, Routes, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { Wrench } from 'lucide-react'
import { useAuth } from './context/AuthContext'
import { useAppSettings } from './context/AppSettingsContext'
import AdminApp from './pages/AdminApp'
import Splash from './pages/Splash'
import Login from './pages/Login'
import Register from './pages/Register'
import ForgotPassword from './pages/ForgotPassword'
import Dashboard from './pages/Dashboard'
import Wallet from './pages/Wallet'
import Referral from './pages/Referral'
import Support from './pages/Support'
import Profile from './pages/Profile'
import Developer from './pages/Developer'
import AdminAuditReport from './pages/AdminAuditReport'
import InviteWelcome from './pages/InviteWelcome'
import MediaHub from './pages/MediaHub'
import {
  normalizeReferralCode,
  restorePendingReferralFromCache,
  setupCapacitorDeepLinkListener,
} from './lib/referralAttribution'
import { isCapacitorNativePlatform } from './lib/pwa'

import AppModeSwitcher from './components/common/AppModeSwitcher'
import OfflineBanner from './components/common/OfflineBanner'
import PWAInstallBanner from './components/common/PWAInstallBanner'
import PWAUpdateManager from './components/common/PWAUpdateManager'
import { subscribeGlobalRefreshCommands } from './lib/globalRefresh'
import { adminSupabase } from './lib/supabase'

function Protected({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) {
    return (
      <div className="screen-bg">
        <div className="text-center">
          <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-2 border-cyan-300/20 border-t-cyan-300" />
          <p className="muted">লোড হচ্ছে…</p>
        </div>
      </div>
    )
  }
  return user ? <>{children}</> : <Navigate to="/login" replace state={{ from: location.pathname }} />
}

// User Root Entry:
// If ref query exists (e.g. /?ref=XYZ), open Referral Welcome Page.
// If view=admin query exists, redirect to admin app.
// If installed standalone PWA opens unauthenticated with saved pending referral, restore InviteWelcome.
// Otherwise show Dashboard.
function UserRootEntry() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { user, loading } = useAuth()
  const refCode = normalizeReferralCode(params.get('ref'))
  const viewParam = params.get('view') || params.get('mode') || params.get('app')

  useEffect(() => {
    if (loading || user || refCode || viewParam === 'admin') return
    const isStandalone =
      window.matchMedia?.('(display-mode: standalone)')?.matches ||
      Boolean((window.navigator as any)?.standalone) ||
      isCapacitorNativePlatform()
    if (!isStandalone) return

    void restorePendingReferralFromCache().then((pending) => {
      if (pending?.code) {
        navigate(
          `/invite/${encodeURIComponent(pending.code)}${pending.token ? `?att=${encodeURIComponent(pending.token)}` : ''}`,
          { replace: true }
        )
      }
    })
  }, [loading, user, refCode, viewParam, navigate])

  if (viewParam === 'admin') {
    return <Navigate to="/admin" replace />
  }

  if (refCode) {
    return <Navigate to={`/invite/${encodeURIComponent(refCode)}`} replace />
  }

  return <Dashboard />
}

function DeepLinkBridge() {
  const navigate = useNavigate()

  useEffect(() => {
    void restorePendingReferralFromCache()
    return setupCapacitorDeepLinkListener((routePath) => {
      navigate(routePath)
    })
  }, [navigate])

  return null
}

function GlobalRefreshBridge({ forcedTarget }: { forcedTarget?: 'user' | 'admin' }) {
  const { pathname } = useLocation()
  const isAdminRoute =
    forcedTarget === 'admin' ||
    import.meta.env.VITE_APP_FLAVOR === 'admin' ||
    pathname.startsWith('/admin')
  const target: 'user' | 'admin' = isAdminRoute ? 'admin' : 'user'

  useEffect(() => {
    return subscribeGlobalRefreshCommands(
      target,
      target === 'admin' ? adminSupabase : undefined
    )
  }, [target])

  return null
}

function MaintenanceGate({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation()
  const { businessSettings, settings, refreshSettings } = useAppSettings()
  const isExempt = pathname.startsWith('/admin') || pathname === '/audit' || pathname === '/audit-report'

  if (!isExempt && businessSettings.maintenance_mode) {
    return (
      <div className="screen-bg min-h-screen px-5 py-8 flex items-center justify-center">
        <div className="glass-strong w-full max-w-md rounded-3xl border border-amber-400/50 p-6 text-center space-y-4 shadow-2xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl border border-amber-400/60 bg-amber-500/15 text-amber-300">
            <Wrench size={30} />
          </div>
          <h1 className="text-xl font-black text-white">
            {settings.project_name || 'হাত খরচ'} রক্ষণাবেক্ষণ চলছে
          </h1>
          <p className="text-xs text-slate-200 leading-relaxed">
            সিস্টেমের মানোন্নয়ন ও নিরাপত্তা আপডেটের কাজ চলছে। অনুগ্রহ করে কিছুক্ষণ পর আবার চেষ্টা করুন।
          </p>
          <button
            type="button"
            onClick={() => void refreshSettings()}
            className="neon-button w-full text-xs font-black"
          >
            পুনরায় যাচাই করুন
          </button>
        </div>
      </div>
    )
  }

  return <>{children}</>
}

export default function App() {
  const isAdminFlavor = import.meta.env.VITE_APP_FLAVOR === 'admin'

  if (isAdminFlavor) {
    return (
      <>
        <OfflineBanner />
        <GlobalRefreshBridge forcedTarget="admin" />
        <PWAUpdateManager />
        <Routes>
          <Route path="/" element={<AdminApp />} />
          <Route path="/admin" element={<AdminApp />} />
          <Route path="/admin/*" element={<AdminApp />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </>
    )
  }

  return (
    <MaintenanceGate>
      <OfflineBanner />
      <GlobalRefreshBridge />
      <DeepLinkBridge />
      <PWAUpdateManager />
      <PWAInstallBanner />
      {/* Floating AI Studio Preview Switcher between User App and Admin App */}
      <AppModeSwitcher />

      <Routes>
        {/* Root Entry */}
        <Route path="/" element={<UserRootEntry />} />

        {/* Dedicated Referral Welcome & Deep Link Routes */}
        <Route path="/invite/:code" element={<InviteWelcome />} />
        <Route path="/r/:code" element={<InviteWelcome />} />

        {/* Dedicated Standalone Admin App */}
        <Route path="/admin" element={<AdminApp />} />
        <Route path="/admin/*" element={<AdminApp />} />

        {/* User App Public Routes */}
        <Route path="/splash" element={<Splash />} />
        <Route path="/user" element={<Splash />} />
        <Route path="/login" element={<Login />} />
        <Route path="/user/login" element={<Login />} />
        <Route path="/register" element={<Register />} />
        <Route path="/user/register" element={<Register />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/user/forgot-password" element={<ForgotPassword />} />

        {/* User App Routes */}
        <Route path="/dashboard" element={<Dashboard />} />
        <Route path="/user/dashboard" element={<Dashboard />} />
        <Route path="/media" element={<Protected><MediaHub /></Protected>} />
        <Route path="/media/:platform" element={<Protected><MediaHub /></Protected>} />
        <Route path="/youtube" element={<Protected><MediaHub forcedPlatform="YouTube" /></Protected>} />
        <Route path="/facebook" element={<Protected><MediaHub forcedPlatform="Facebook" /></Protected>} />
        <Route path="/point-store" element={<Protected><MediaHub forcedPlatform="YouTube" initialSection="store" /></Protected>} />
        <Route path="/wallet" element={<Wallet />} />
        <Route path="/user/wallet" element={<Wallet />} />
        <Route path="/referral" element={<Referral />} />
        <Route path="/user/referral" element={<Referral />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/user/profile" element={<Profile />} />

        {/* Support & Developer */}
        <Route path="/support" element={<Support />} />
        <Route path="/user/support" element={<Support />} />
        <Route path="/developer" element={<Developer />} />
        <Route path="/user/developer" element={<Developer />} />

        {/* System Audit Report with One-Click Copy */}
        <Route path="/audit" element={<AdminAuditReport />} />
        <Route path="/audit-report" element={<AdminAuditReport />} />

        {/* Catch-all fallback */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </MaintenanceGate>
  )
}
