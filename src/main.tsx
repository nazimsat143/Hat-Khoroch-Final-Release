import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import { AuthProvider } from './context/AuthContext'
import { AppSettingsProvider } from './context/AppSettingsContext'
import { NotificationProvider } from './context/NotificationContext'
import { captureAppError, initErrorMonitor } from './lib/errorMonitor'
import './index.css'

initErrorMonitor('Shared')

// In dev preview mode, clear any previously installed dev Service Worker so stale
// cached HTML/scripts (e.g. old HMR entrypoints) never block the live preview.
if (import.meta.env.DEV && typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker
    .getRegistrations()
    .then((regs) => Promise.all(regs.map((r) => r.unregister())))
    .catch(() => {})
}

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, message: '' }
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Unexpected render error' }
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    captureAppError({
      error,
      message: error?.message || 'Unexpected React render error',
      stack: error?.stack || '',
      componentInfo: errorInfo?.componentStack?.slice(0, 260) || '',
      errorType: 'react_boundary',
      severity: 'Critical',
    })
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#02091f] text-white flex items-center justify-center p-5">
          <div className="w-full max-w-md rounded-2xl border border-rose-400/50 bg-[#081530] p-5 space-y-3 text-center">
            <h1 className="text-base font-black text-rose-300">অ্যাপ লোড করতে সমস্যা হয়েছে</h1>
            <p className="text-xs text-slate-300 break-words">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="rounded-xl bg-cyan-400 px-5 py-2.5 text-xs font-black text-slate-950"
            >
              পুনরায় লোড করুন
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <AppErrorBoundary>
      <BrowserRouter>
        <AuthProvider>
          <AppSettingsProvider>
            <NotificationProvider>
              <App />
            </NotificationProvider>
          </AppSettingsProvider>
        </AuthProvider>
      </BrowserRouter>
    </AppErrorBoundary>
  </React.StrictMode>,
)
