import { useEffect, useState, useCallback } from 'react'
import { 
  ArrowLeft, Home as HomeIcon, CheckCircle2, Phone, Camera, 
  ChevronRight, UserCheck, Gift, ShieldCheck, Settings, Lock, 
  FileText, LogOut, Trophy, Users, Sparkles, X, 
  MessageCircle, Edit3, Upload, Check, AlertCircle, Headset, Code2
} from 'lucide-react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import Layout from '../components/common/Layout'
import NotificationBellButton from '../components/common/NotificationBellButton'
import { useAuth, normalizePin4 } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { supabase } from '../lib/supabase'
import { USER_APP_VERSION, USER_APK_VERSION_CODE, compareVersions, isCapacitorNativePlatform } from '../lib/pwa'
import { CHECK_UPDATES_RESULT_EVENT, dispatchManualUpdateCheck } from '../components/common/PWAUpdateManager'
import type { PaymentAccount } from '../types'
import { openExternalUrlReliably } from '../lib/nativeBridge'

export default function Profile() {
  const { user, profile, loading: authLoading, signOut, refreshProfile } = useAuth()
  const { settings, businessSettings } = useAppSettings()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const [profileSyncAttempted, setProfileSyncAttempted] = useState(false)

  // Real statistics states
  const [referralCount, setReferralCount] = useState(0)
  const [totalRewardsTaka, setTotalRewardsTaka] = useState(0)
  const supportWhatsApp = settings.support_whatsapp_number || settings.whatsapp_url || '01717234567'

  const displayName =
    profile?.full_name ||
    (user?.user_metadata?.full_name as string | undefined) ||
    (user ? 'ব্যবহারকারী' : 'অতিথি ব্যবহারকারী')
  const displayBio =
    profile?.bio ||
    (user?.user_metadata?.bio as string | undefined) ||
    'স্বপ্ন দেখুন, সামনে এগিয়ে যান!'
  const displayAvatar = profile?.avatar_url || (user?.user_metadata?.avatar_url as string | undefined) || '/icons/user-avatar.png'

  useEffect(() => {
    if (!authLoading && user && !profile && !profileSyncAttempted) {
      setProfileSyncAttempted(true)
      void refreshProfile()
    }
  }, [authLoading, user, profile, profileSyncAttempted, refreshProfile])

  // Edit Profile Modal States
  const [showEditModal, setShowEditModal] = useState(false)
  const [editName, setEditName] = useState(displayName)
  const [editBio, setEditBio] = useState(displayBio)
  const [editAvatar, setEditAvatar] = useState(displayAvatar)
  const [avatarUploading, setAvatarUploading] = useState(false)
  const [savingProfile, setSavingProfile] = useState(false)

  // Other Modals
  const [showStatusModal, setShowStatusModal] = useState(false)
  const [showSettingsModal, setShowSettingsModal] = useState(false)
  const [showPasswordModal, setShowPasswordModal] = useState(false)
  const [showTermsModal, setShowTermsModal] = useState(false)

  // Password & Backup PIN change state
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [changingPass, setChangingPass] = useState(false)
  const [newBackupPin, setNewBackupPin] = useState('')
  const [savingPin, setSavingPin] = useState(false)

  // Multi-provider withdrawal payout numbers state (bKash / Nagad / Rocket)
  const [bkashPayNum, setBkashPayNum] = useState('')
  const [nagadPayNum, setNagadPayNum] = useState('')
  const [rocketPayNum, setRocketPayNum] = useState('')
  const [defaultPayProvider, setDefaultPayProvider] = useState<'bKash' | 'Nagad' | 'Rocket'>('bKash')
  const [savingPayout, setSavingPayout] = useState(false)

  // Toast State
  const [showToast, setShowToast] = useState(false)
  const [toastMessage, setToastMessage] = useState('')

  const isActivated = Boolean(profile?.is_activated)
  const displayPhone = profile?.phone || user?.phone || (user ? 'নম্বর যুক্ত নেই' : 'লগইন করা নেই')
  const displayId = profile?.referral_code
    ? `HK-${profile.referral_code.toUpperCase()}`
    : user
      ? `HK-${user.id.slice(0, 6).toUpperCase()}`
      : 'HK-GUEST'
  const referralBonusTaka = Math.round((businessSettings.referral_commission_paisa || 7500) / 100)
  const minWithdrawTaka = Math.round((businessSettings.minimum_withdrawal_paisa || 10000) / 100)

  const triggerToast = (msg: string, ms = 2600) => {
    setToastMessage(msg)
    setShowToast(true)
    setTimeout(() => setShowToast(false), ms)
  }

  const openEditModal = () => {
    if (!user) {
      triggerToast('প্রোফাইল এডিট করতে দয়া করে আগে লগইন করুন।')
      return
    }
    setEditName(displayName)
    setEditBio(displayBio)
    setEditAvatar(displayAvatar)
    setShowEditModal(true)
  }

  const openPasswordModal = () => {
    if (!user) {
      triggerToast('পাসওয়ার্ড পরিবর্তন করতে দয়া করে আগে লগইন করুন।')
      return
    }
    setNewPassword('')
    setConfirmPassword('')
    setNewBackupPin('')
    setShowPasswordModal(true)
  }

  // Load real financial and referral stats
  const loadProfileStats = useCallback(async () => {
    if (!supabase || !user) {
      setReferralCount(0)
      setTotalRewardsTaka(0)
      return
    }

    try {
      // 1. Count referrals (total + qualified)
      const [{ count: refCount }, { count: qualifiedCount }] = await Promise.all([
        supabase
          .from('referral_relationships')
          .select('id', { count: 'exact', head: true })
          .eq('referrer_id', user.id),
        supabase
          .from('referral_relationships')
          .select('id', { count: 'exact', head: true })
          .eq('referrer_id', user.id)
          .in('status', ['qualified', 'rewarded']),
      ])

      if (typeof refCount === 'number') {
        setReferralCount(refCount)
      } else {
        setReferralCount(0)
      }

      // 2. Referral commissions / rewards (credited/paid only)
      const { data: comms } = await supabase
        .from('referral_commissions')
        .select('amount, status')
        .eq('referrer_id', user.id)

      const validComms = (comms || []).filter((c: any) => ['credited', 'paid', 'approved', 'completed'].includes(c.status))
      if (validComms.length > 0) {
        const totalPaisa = validComms.reduce((sum, c) => sum + (Number(c.amount) || 0), 0)
        setTotalRewardsTaka(Math.round(totalPaisa / 100))
      } else if (typeof qualifiedCount === 'number' && qualifiedCount > 0) {
        setTotalRewardsTaka(qualifiedCount * referralBonusTaka)
      } else {
        setTotalRewardsTaka(0)
      }

      // 3. Saved Payout Accounts (bKash, Nagad, Rocket)
      const { data: payoutRow } = await supabase
        .from('payment_accounts')
        .select('*')
        .eq('user_id', user.id)
        .maybeSingle()

      if (payoutRow) {
        const acct = payoutRow as PaymentAccount
        setBkashPayNum(acct.bkash_number || (acct.provider === 'bKash' ? acct.account_number : '') || '')
        setNagadPayNum(acct.nagad_number || (acct.provider === 'Nagad' ? acct.account_number : '') || '')
        setRocketPayNum(acct.rocket_number || (acct.provider === 'Rocket' ? acct.account_number : '') || '')
        if (acct.provider === 'bKash' || acct.provider === 'Nagad' || acct.provider === 'Rocket') {
          setDefaultPayProvider(acct.provider)
        }
      }
    } catch (err) {
      console.error('Failed to load profile stats:', err)
    }
  }, [user, referralBonusTaka])

  useEffect(() => {
    if (searchParams.get('open') === 'payout') {
      setShowSettingsModal(true)
      const next = new URLSearchParams(searchParams)
      next.delete('open')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  useEffect(() => {
    void loadProfileStats()
    setEditName(displayName)
    setEditAvatar(displayAvatar)
    setEditBio(displayBio)
  }, [loadProfileStats, displayName, displayAvatar, displayBio])

  // Handle avatar upload with client-side resize + Supabase Storage upload
  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      setToastMessage('ছবির আকার সর্বোচ্চ ৫ মেগাবাইট পর্যন্ত হতে পারে।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
      return
    }
    setAvatarUploading(true)
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onerror = () => reject(new Error('ফাইল পড়া যায়নি'))
        reader.onload = (ev) => resolve(String(ev.target?.result || ''))
        reader.readAsDataURL(file)
      })

      const compressedBlobAndUrl = await new Promise<{ blob: Blob | null; fallbackUrl: string }>((resolve) => {
        const img = new Image()
        img.onload = () => {
          const maxDim = 512
          let width = img.width
          let height = img.height
          if (width > maxDim || height > maxDim) {
            if (width > height) {
              height = Math.round((height * maxDim) / width)
              width = maxDim
            } else {
              width = Math.round((width * maxDim) / height)
              height = maxDim
            }
          }
          const canvas = document.createElement('canvas')
          canvas.width = width
          canvas.height = height
          const ctx = canvas.getContext('2d')
          if (!ctx) {
            resolve({ blob: null, fallbackUrl: dataUrl })
            return
          }
          ctx.drawImage(img, 0, 0, width, height)
          const fallbackUrl = canvas.toDataURL('image/jpeg', 0.8)
          canvas.toBlob((blob) => resolve({ blob, fallbackUrl }), 'image/jpeg', 0.8)
        }
        img.onerror = () => resolve({ blob: null, fallbackUrl: dataUrl })
        img.src = dataUrl
      })

      let finalUrl = compressedBlobAndUrl.fallbackUrl
      if (supabase && user && compressedBlobAndUrl.blob) {
        const filePath = `avatars/${user.id}/avatar_${Date.now()}.jpg`
        const { data: upData, error: upErr } = await supabase.storage
          .from('app-assets')
          .upload(filePath, compressedBlobAndUrl.blob, { contentType: 'image/jpeg', upsert: true })

        if (!upErr && upData?.path) {
          const { data: pubData } = supabase.storage.from('app-assets').getPublicUrl(upData.path)
          if (pubData?.publicUrl) {
            finalUrl = pubData.publicUrl
          }
        }
      }

      setEditAvatar(finalUrl)
      setToastMessage('ছবি প্রস্তুত হয়েছে! সংরক্ষণ করতে "সেভ করুন" বাটনে ক্লিক করুন।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
    } catch (err: any) {
      setToastMessage('ছবি প্রসেস ব্যর্থ: ' + (err.message || 'অজানা ত্রুটি'))
      setShowToast(true)
      setTimeout(() => setShowToast(false), 3000)
    } finally {
      setAvatarUploading(false)
    }
  }

  // Handle Save Profile (only show success after verified Supabase DB update)
  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabase || !user) {
      setToastMessage('সেশন পাওয়া যায়নি। দয়া করে আগে লগইন করুন।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 3000)
      return
    }
    const cleanName = editName.trim()
    if (!cleanName) {
      setToastMessage('আপনার নাম লিখুন।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
      return
    }

    setSavingProfile(true)
    try {
      const cleanAvatar = editAvatar.startsWith('/icons/user-avatar.png') ? null : editAvatar
      const cleanBio = editBio.trim()

      let saved = false
      const { error: rpc3Err } = await supabase.rpc('update_user_profile', {
        p_full_name: cleanName,
        p_avatar_url: cleanAvatar,
        p_bio: cleanBio,
      })
      if (!rpc3Err) {
        saved = true
      } else {
        const { error: rpc2Err } = await supabase.rpc('update_user_profile', {
          p_full_name: cleanName,
          p_avatar_url: cleanAvatar,
        })
        if (!rpc2Err) {
          saved = true
        }
      }

      if (!saved) {
        const { data: updatedRow, error: updErr } = await supabase
          .from('profiles')
          .update({
            full_name: cleanName,
            avatar_url: cleanAvatar,
          })
          .eq('id', user.id)
          .select('id, full_name, avatar_url')
          .maybeSingle()

        if (updErr) throw updErr
        if (!updatedRow) {
          throw new Error('প্রোফাইল ডাটাবেজে আপডেট করা যায়নি।')
        }
      }

      // Sync bio & metadata best-effort
      await supabase.auth.updateUser({
        data: { full_name: cleanName, bio: cleanBio },
      }).catch(() => {})

      await refreshProfile()
      setToastMessage('প্রোফাইল সফলভাবে আপডেট করা হয়েছে!')
      setShowToast(true)
      setShowEditModal(false)
      setTimeout(() => setShowToast(false), 2500)
    } catch (err: any) {
      setToastMessage('আপডেট ব্যর্থ: ' + (err.message || 'ডাটাবেজে সংরক্ষণ করা যায়নি'))
      setShowToast(true)
      setTimeout(() => setShowToast(false), 3500)
    } finally {
      setSavingProfile(false)
    }
  }

  // Handle Password Change
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !supabase) {
      triggerToast('পাসওয়ার্ড পরিবর্তন করতে আগে লগইন করুন।')
      return
    }
    if (newPassword.length < 8) {
      setToastMessage('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
      return
    }
    if (newPassword !== confirmPassword) {
      setToastMessage('উভয় পাসওয়ার্ড মেলেনি।')
      setShowToast(true)
      setTimeout(() => setShowToast(false), 2500)
      return
    }

    setChangingPass(true)
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword })
      if (error) throw error
      setToastMessage('পাসওয়ার্ড সফলভাবে পরিবর্তন করা হয়েছে!')
      setShowToast(true)
      setShowPasswordModal(false)
      setNewPassword('')
      setConfirmPassword('')
      setTimeout(() => setShowToast(false), 2500)
    } catch (err: any) {
      setToastMessage('পাসওয়ার্ড পরিবর্তন ব্যর্থ: ' + err.message)
      setShowToast(true)
      setTimeout(() => setShowToast(false), 3000)
    } finally {
      setChangingPass(false)
    }
  }

  const handleUpdateBackupPin = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !supabase) {
      triggerToast('ব্যাকআপ পিন সেট করতে আগে লগইন করুন।')
      return
    }
    const cleanPin = normalizePin4(newBackupPin)
    if (!/^\d{4}$/.test(cleanPin)) {
      triggerToast('সঠিক ৪ ডিজিটের সংখ্যার পিন দিন।')
      return
    }
    setSavingPin(true)
    try {
      const { error } = await supabase.rpc('set_account_backup_pin', { p_pin: cleanPin })
      if (error) throw error
      setNewBackupPin('')
      triggerToast('৪ ডিজিটের ব্যাকআপ পিন সফলভাবে সংরক্ষণ করা হয়েছে!')
    } catch (err: any) {
      triggerToast('ব্যাকআপ পিন সেভ হয়নি: ' + (err.message || 'আবার চেষ্টা করুন'))
    } finally {
      setSavingPin(false)
    }
  }

  const handleSavePayoutNumbers = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!user || !supabase) {
      triggerToast('পেমেন্ট নম্বর পরিবর্তন করতে আগে লগইন করুন।')
      return
    }
    const cleanBkash = bkashPayNum.replace(/[\s-]+/g, '').trim()
    const cleanNagad = nagadPayNum.replace(/[\s-]+/g, '').trim()
    const cleanRocket = rocketPayNum.replace(/[\s-]+/g, '').trim()

    if (cleanBkash && !/^01[3-9]\d{8}$/.test(cleanBkash)) {
      triggerToast('সঠিক ১১ সংখ্যার bKash নম্বর দিন (01XXXXXXXXX)।')
      return
    }
    if (cleanNagad && !/^01[3-9]\d{8}$/.test(cleanNagad)) {
      triggerToast('সঠিক ১১ সংখ্যার নগদ (Nagad) নম্বর দিন (01XXXXXXXXX)।')
      return
    }
    if (cleanRocket && !/^01[3-9]\d{8}$/.test(cleanRocket)) {
      triggerToast('সঠিক ১১ সংখ্যার রকেট (Rocket) নম্বর দিন (01XXXXXXXXX)।')
      return
    }
    if (!cleanBkash && !cleanNagad && !cleanRocket) {
      triggerToast('অন্তত একটি পেমেন্ট নম্বর (bKash, Nagad বা Rocket) দিন।')
      return
    }

    setSavingPayout(true)
    try {
      const { data, error } = await supabase.rpc('upsert_user_payout_accounts', {
        p_active_provider: defaultPayProvider,
        p_bkash: cleanBkash,
        p_nagad: cleanNagad,
        p_rocket: cleanRocket,
      })
      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new Error('মাল্টি-প্রোভাইডার পেমেন্ট RPC পাওয়া যায়নি। SQL Editor-এ সর্বশেষ SQL রান করুন।')
        }
        throw error
      }
      if (data) {
        const acct = data as PaymentAccount
        setBkashPayNum(acct.bkash_number || '')
        setNagadPayNum(acct.nagad_number || '')
        setRocketPayNum(acct.rocket_number || '')
        if (acct.provider === 'bKash' || acct.provider === 'Nagad' || acct.provider === 'Rocket') {
          setDefaultPayProvider(acct.provider)
        }
      }
      triggerToast('আপনার bKash, Nagad ও Rocket পেমেন্ট নম্বর সংরক্ষণ হয়েছে!', 3000)
    } catch (err: any) {
      triggerToast('পেমেন্ট নম্বর আপডেট ব্যর্থ: ' + (err?.message || 'আবার চেষ্টা করুন'), 3500)
    } finally {
      setSavingPayout(false)
    }
  }

  // Open WhatsApp
  const openWhatsApp = () => {
    const rawMsg = `আসসালামু আলাইকুম, আমি হাত খরচ অ্যাপ থেকে যোগাযোগ করছি।\n👤 নাম: ${displayName}\n📱 ফোন: ${displayPhone}`
    const trimmed = supportWhatsApp.trim()
    if (trimmed.startsWith('http://') || trimmed.startsWith('https://')) {
      const sep = trimmed.includes('?') ? '&' : '?'
      openExternalUrlReliably(`${trimmed}${sep}text=${encodeURIComponent(rawMsg)}`)
      return
    }
    const digitsOnly = trimmed.replace(/\D/g, '')
    const num = digitsOnly.startsWith('88') ? digitsOnly : (digitsOnly.startsWith('0') ? `88${digitsOnly}` : `880${digitsOnly}`)
    openExternalUrlReliably(`https://wa.me/${num}?text=${encodeURIComponent(rawMsg)}`)
  }

  if (authLoading) {
    return (
      <Layout hideHeader={true}>
        <div className="flex-1 flex flex-col items-center justify-center py-20 gap-3">
          <div className="h-10 w-10 animate-spin rounded-full border-2 border-cyan-300/20 border-t-cyan-300" />
          <p className="text-xs font-bold text-cyan-200">আপনার প্রোফাইল লোড হচ্ছে…</p>
        </div>
      </Layout>
    )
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
        {/* 1. TOP HEADER                                                */}
        {/* ============================================================ */}
        <header className="flex items-center justify-between gap-2 py-1">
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
            <div className="min-w-0 text-center">
              <h1 className="text-base font-black text-white tracking-wide leading-tight drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)] truncate">
                {settings.project_name || 'হাত খরচ'}
              </h1>
              <p className="text-[11px] font-bold text-cyan-400 leading-tight">
                প্রোফাইল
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
        {/* 2. PROFILE HERO CARD                                         */}
        {/* ============================================================ */}
        <section className="relative overflow-hidden rounded-2xl border border-cyan-400/60 bg-gradient-to-b from-[#08224b] via-[#071a3c] to-[#041129] p-4 sm:p-5 shadow-[0_6px_24px_rgba(0,140,255,0.22)]">
          {/* Subtle Top Accent Band */}
          <div className="pointer-events-none absolute inset-x-0 top-0 h-16 bg-gradient-to-b from-cyan-400/10 to-transparent" />

          <div className="relative flex flex-col items-center text-center sm:flex-row sm:items-center sm:justify-between sm:text-left gap-3.5 sm:gap-5">
            {/* Profile Photo + Name/Details Group */}
            <div className="flex flex-col items-center sm:flex-row sm:items-center gap-3 sm:gap-4 min-w-0 w-full sm:w-auto">
              {/* Portrait Frame */}
              <div className="relative shrink-0">
                <button
                  type="button"
                  onClick={openEditModal}
                  className="block w-24 h-24 sm:w-24 sm:h-24 rounded-2xl border-2 border-cyan-400/85 p-1 bg-[#041430] shadow-[0_0_20px_rgba(0,229,255,0.28)] overflow-hidden transition-transform hover:scale-[1.02] active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-300"
                  title="প্রোফাইল ছবি পরিবর্তন করুন"
                >
                  <img
                    src={displayAvatar}
                    alt={displayName}
                    referrerPolicy="no-referrer"
                    onError={(e) => { e.currentTarget.src = '/icons/user-avatar.png' }}
                    className="w-full h-full rounded-xl object-cover"
                  />
                </button>

                <button
                  type="button"
                  onClick={openEditModal}
                  aria-label="ছবি পরিবর্তন করুন"
                  title="ছবি পরিবর্তন করুন"
                  className="absolute -bottom-1.5 -right-1.5 flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 text-slate-950 shadow-lg ring-2 ring-[#041129] hover:brightness-110 active:scale-95 transition"
                >
                  <Camera size={14} className="stroke-[2.5]" />
                </button>
              </div>

              {/* User Identity & Details */}
              <div className="min-w-0 flex flex-col items-center sm:items-start">
                {/* Name + Verified Icon */}
                <div className="flex items-center justify-center sm:justify-start gap-1.5 max-w-full">
                  <h2 className="text-lg sm:text-xl font-black text-white tracking-wide truncate">
                    {displayName}
                  </h2>
                  {user && isActivated && (
                    <CheckCircle2 size={17} className="fill-cyan-400 text-slate-950 shrink-0 stroke-[2.5]" />
                  )}
                </div>

                {/* Phone & User ID (Clean Unboxed Metadata) */}
                <div className="mt-1 flex flex-wrap items-center justify-center sm:justify-start gap-x-2 gap-y-0.5 text-xs font-semibold text-slate-200 tabular-nums">
                  <span className="inline-flex items-center gap-1">
                    <Phone size={12} className="text-cyan-400 shrink-0" />
                    <span>{displayPhone}</span>
                  </span>
                  <span aria-hidden="true" className="text-slate-500">·</span>
                  <span className="font-mono text-[11px] text-cyan-200/90">
                    ID: {displayId}
                  </span>
                </div>

                {/* Bio */}
                {displayBio && (
                  <p className="mt-1 text-xs text-slate-300/90 max-w-xs sm:max-w-md truncate">
                    {displayBio}
                  </p>
                )}

                {/* Account Status */}
                <div className="mt-2 flex items-center justify-center sm:justify-start">
                  {!user ? (
                    <button
                      type="button"
                      onClick={() => navigate('/login')}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/60 bg-cyan-500/15 px-3 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition active:scale-95"
                    >
                      <span>গেস্ট মোড • লগইন করুন</span>
                    </button>
                  ) : isActivated ? (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-emerald-300">
                      <CheckCircle2 size={13} className="text-emerald-400 shrink-0" />
                      <span>অ্যাক্টিভ অ্যাকাউন্ট</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-amber-300">
                      <ShieldCheck size={13} className="text-amber-400 shrink-0" />
                      <span>অ্যাক্টিভেশন প্রয়োজন</span>
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Desktop Quick Edit CTA */}
            <button
              type="button"
              onClick={openEditModal}
              className="hidden sm:inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-cyan-400/50 bg-[#0b2754] px-4 py-2 text-xs font-bold text-cyan-100 hover:border-cyan-300 hover:bg-[#10326b] transition active:scale-95 whitespace-nowrap"
            >
              <Edit3 size={14} className="text-cyan-300" />
              <span>প্রোফাইল এডিট</span>
            </button>
          </div>
        </section>

        {/* ============================================================ */}
        {/* 3. EIGHT ACTION MENU CARDS                                   */}
        {/* ============================================================ */}
        <section className="grid grid-cols-2 md:grid-cols-4 gap-2.5 sm:gap-3">
          
          {/* Card 1: প্রোফাইল এডিট করুন */}
          <button
            onClick={openEditModal}
            className="group flex items-center justify-between rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-[#061f46]/95 to-[#04122e]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/20 text-cyan-300 border border-cyan-400/30">
                <Edit3 size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">প্রোফাইল এডিট করুন</p>
                <p className="text-[8.5px] sm:text-[9.5px] text-cyan-200/80 truncate mt-0.5">নাম, ছবি ও বায়ো পরিবর্তন</p>
              </div>
            </div>
            <ChevronRight size={14} className="text-cyan-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
          </button>

          {/* Card 2: আমার রিওয়ার্ড */}
          <button
            onClick={() => navigate('/wallet')}
            className="group flex items-center justify-between rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-[#061f46]/95 to-[#04122e]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-pink-400/20 text-pink-300 border border-pink-400/30">
                <Gift size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">আমার রিওয়ার্ড</p>
                <p className="text-[8.5px] sm:text-[9.5px] text-pink-200/80 truncate mt-0.5">জেতা পুরস্কার দেখুন</p>
              </div>
            </div>
            <ChevronRight size={14} className="text-cyan-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
          </button>

          {/* Card 3: অ্যাকাউন্ট স্ট্যাটাস */}
          <button
            onClick={() => setShowStatusModal(true)}
            className="group flex items-center justify-between rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-[#061f46]/95 to-[#04122e]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300 border border-emerald-400/30">
                <ShieldCheck size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">অ্যাকাউন্ট স্ট্যাটাস</p>
                <p className="text-[8.5px] sm:text-[9.5px] text-emerald-200/80 truncate mt-0.5">অ্যাক্টিভ ও অ্যাকাউন্ট তথ্য</p>
              </div>
            </div>
            <ChevronRight size={14} className="text-cyan-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
          </button>

          {/* Card 4: অ্যাপ সেটিংস */}
          <button
            onClick={() => setShowSettingsModal(true)}
            className="group flex items-center justify-between rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-[#061f46]/95 to-[#04122e]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/20 text-cyan-300 border border-cyan-400/30">
                <Settings size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">অ্যাপ সেটিংস</p>
                <p className="text-[8.5px] sm:text-[9.5px] text-cyan-200/80 truncate mt-0.5">পেমেন্ট নম্বর ও অ্যাপ সেটিংস</p>
              </div>
            </div>
            <ChevronRight size={14} className="text-cyan-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
          </button>

          {/* Card 5: পাসওয়ার্ড পরিবর্তন */}
          <button
            onClick={openPasswordModal}
            className="group flex items-center justify-between rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-[#061f46]/95 to-[#04122e]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-blue-400/20 text-blue-300 border border-blue-400/30">
                <Lock size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">পাসওয়ার্ড পরিবর্তন</p>
                <p className="text-[8.5px] sm:text-[9.5px] text-blue-200/80 truncate mt-0.5">নিরাপত্তা আরও বাড়ান</p>
              </div>
            </div>
            <ChevronRight size={14} className="text-cyan-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
          </button>

          {/* Card 6: শর্তাবলী ও গোপনীয়তা */}
          <button
            onClick={() => setShowTermsModal(true)}
            className="group flex items-center justify-between rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-[#061f46]/95 to-[#04122e]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/20 text-cyan-300 border border-cyan-400/30">
                <FileText size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">শর্তাবলী ও গোপনীয়তা</p>
                <p className="text-[8.5px] sm:text-[9.5px] text-cyan-200/80 truncate mt-0.5">নিয়ম ও নীতিমালা</p>
              </div>
            </div>
            <ChevronRight size={14} className="text-cyan-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
          </button>

          {/* Card 7: বোনাস ও রেফারেল ইতিহাস */}
          <button
            onClick={() => navigate('/referral')}
            className="group flex items-center justify-between rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-[#061f46]/95 to-[#04122e]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-indigo-400/20 text-indigo-300 border border-indigo-400/30">
                <Gift size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">বোনাস ও রেফারেল ইতিহাস</p>
                <p className="text-[8.5px] sm:text-[9.5px] text-indigo-200/80 truncate mt-0.5">আপনার সব বোনাস বিবরণ</p>
              </div>
            </div>
            <ChevronRight size={14} className="text-cyan-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
          </button>

          {/* Card 8: লগআউট / লগইন */}
          {user ? (
            <button
              onClick={async () => {
                try {
                  await signOut()
                  navigate('/login', { replace: true })
                } catch (err: any) {
                  triggerToast(err?.message || 'লগআউট করা যায়নি।')
                }
              }}
              className="group flex items-center justify-between rounded-2xl border border-rose-500/50 bg-gradient-to-r from-[#380b18]/95 to-[#1c050b]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-rose-400 transition active:scale-98"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-rose-500/20 text-rose-300 border border-rose-400/30">
                  <LogOut size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs font-black text-rose-300 truncate">লগআউট</p>
                  <p className="text-[8.5px] sm:text-[9.5px] text-rose-400/80 truncate mt-0.5">অ্যাপ থেকে বের হন</p>
                </div>
              </div>
              <ChevronRight size={14} className="text-rose-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
            </button>
          ) : (
            <button
              onClick={() => navigate('/login')}
              className="group flex items-center justify-between rounded-2xl border border-emerald-400/60 bg-gradient-to-r from-[#063822]/95 to-[#041d14]/95 p-3 sm:p-3.5 text-left shadow-md hover:border-emerald-300 transition active:scale-98"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                  <UserCheck size={16} />
                </div>
                <div className="min-w-0">
                  <p className="text-[11px] sm:text-xs font-black text-emerald-300 truncate">লগইন / সাইনআপ করুন</p>
                  <p className="text-[8.5px] sm:text-[9.5px] text-emerald-200/80 truncate mt-0.5">অ্যাকাউন্টে প্রবেশ করুন</p>
                </div>
              </div>
              <ChevronRight size={14} className="text-emerald-400 group-hover:translate-x-0.5 transition shrink-0 ml-1" />
            </button>
          )}

        </section>

        {/* ============================================================ */}
        {/* 4. আপনার অর্জন SECTION                                       */}
        {/* ============================================================ */}
        <section className="rounded-2xl border-2 border-cyan-400/75 bg-gradient-to-r from-[#061e46]/95 via-[#031333]/95 to-[#02091f]/98 p-3.5 shadow-[0_0_18px_rgba(0,180,255,0.2)]">
          <div className="flex items-center gap-3">
            {/* Left: 3D Golden Trophy Cup with Star */}
            <div className="shrink-0">
              <div className="w-16 h-16 rounded-2xl overflow-hidden border border-amber-400/50 shadow-[0_0_12px_rgba(251,191,36,0.35)] bg-gradient-to-b from-[#241704] to-[#040f25]">
                <img 
                  src="/icons/trophy-achievement-3d.jpg" 
                  alt="আপনার অর্জন" 
                  className="w-full h-full object-cover"
                />
              </div>
            </div>

            {/* Right: 3 Stats Columns */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-black text-amber-300">
                  <span>⭐</span>
                  <span>আপনার অর্জন</span>
                </div>
                <button
                  type="button"
                  onClick={() => navigate('/referral')}
                  className="text-[10px] font-bold text-cyan-300 hover:text-cyan-200 transition"
                >
                  বিস্তারিত ›
                </button>
              </div>

              <div className="mt-2 grid grid-cols-3 gap-1.5 text-center">
                {/* 1. মোট রেফারেল */}
                <div className="rounded-xl border border-cyan-400/20 bg-[#041433]/80 px-1.5 py-2">
                  <p className="text-[9px] font-bold text-slate-300 truncate">মোট রেফারেল</p>
                  <p className="text-xs sm:text-sm font-black text-cyan-300 mt-0.5 flex items-center justify-center gap-1">
                    <Users size={12} className="text-cyan-400" />
                    <span>{referralCount}</span>
                  </p>
                </div>

                {/* 2. মোট রিওয়ার্ড */}
                <div className="rounded-xl border border-amber-400/20 bg-[#041433]/80 px-1.5 py-2">
                  <p className="text-[9px] font-bold text-slate-300 truncate">মোট রিওয়ার্ড</p>
                  <p className="text-xs sm:text-sm font-black text-amber-300 mt-0.5 flex items-center justify-center gap-1">
                    <Gift size={12} className="text-amber-400" />
                    <span>৳ {totalRewardsTaka}</span>
                  </p>
                </div>

                {/* 3. অ্যাকাউন্ট স্ট্যাটাস */}
                <div className="rounded-xl border border-emerald-400/20 bg-[#041433]/80 px-1.5 py-2">
                  <p className="text-[9px] font-bold text-slate-300 truncate">অ্যাকাউন্ট স্ট্যাটাস</p>
                  <p className="text-xs sm:text-sm font-black text-emerald-300 mt-0.5 flex items-center justify-center gap-1">
                    <ShieldCheck size={12} className="text-emerald-400" />
                    <span>{!user ? 'গেস্ট' : isActivated ? 'সক্রিয়' : 'অপেক্ষমাণ'}</span>
                  </p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* ============================================================ */}
        {/* 5. QUICK SHORTCUTS & HELP / DEVELOPER STRIP                  */}
        {/* ============================================================ */}
        <section className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={() => navigate('/developer')}
            className="flex items-center justify-between rounded-2xl border border-cyan-400/45 bg-gradient-to-r from-[#071f45]/95 to-[#041433]/95 p-3 text-left shadow hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300 border border-amber-400/30">
                <Code2 size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-black text-white truncate">ডেভেলপার পরিচিতি</p>
                <p className="text-[8.5px] text-amber-200/80 truncate">অ্যাপ ও নির্মাতা তথ্য</p>
              </div>
            </div>
            <ChevronRight size={13} className="text-cyan-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate('/support')}
            className="flex items-center justify-between rounded-2xl border border-cyan-400/45 bg-gradient-to-r from-[#071f45]/95 to-[#041433]/95 p-3 text-left shadow hover:border-cyan-400 transition active:scale-98"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300 border border-emerald-400/30">
                <Headset size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-black text-white truncate">সাপোর্ট ও সাহায্য</p>
                <p className="text-[8.5px] text-emerald-200/80 truncate">টিকেট ও লাইভ হেল্প</p>
              </div>
            </div>
            <ChevronRight size={13} className="text-cyan-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate('/media')}
            className="flex items-center justify-between rounded-2xl border border-rose-400/45 bg-gradient-to-r from-[#260b1b]/95 to-[#071433]/95 p-3 text-left shadow hover:border-rose-300 transition active:scale-98"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-rose-400/20 text-rose-300 border border-rose-400/30">
                <Trophy size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-black text-white truncate">YouTube ও Facebook</p>
                <p className="text-[8.5px] text-rose-200/80 truncate">ওয়াচ ও ক্যাম্পেইন</p>
              </div>
            </div>
            <ChevronRight size={13} className="text-cyan-400 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => navigate('/point-store')}
            className="flex items-center justify-between rounded-2xl border border-amber-400/45 bg-gradient-to-r from-[#241a06]/95 to-[#071433]/95 p-3 text-left shadow hover:border-amber-300 transition active:scale-98"
          >
            <div className="flex items-center gap-2 min-w-0">
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300 border border-amber-400/30">
                <Gift size={15} />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] font-black text-white truncate">VIP Point Store</p>
                <p className="text-[8.5px] text-amber-200/80 truncate">পয়েন্ট ও ব্যালেন্স হিস্ট্রি</p>
              </div>
            </div>
            <ChevronRight size={13} className="text-cyan-400 shrink-0" />
          </button>
        </section>

        {/* ============================================================ */}
        {/* 6. CONTACT / HELP STRIP BANNER                               */}
        {/* ============================================================ */}
        <section className="rounded-2xl border-2 border-cyan-400/75 bg-gradient-to-r from-[#071f45]/95 via-[#0b2b60]/95 to-[#041433]/95 p-3 shadow-[0_2px_18px_rgba(0,140,255,0.22)] backdrop-blur-xl">
          <div className="flex items-center justify-between gap-2.5">
            {/* Left: Support agent avatar + text */}
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-10 h-10 rounded-full border border-cyan-400/50 overflow-hidden shrink-0 shadow bg-[#082046]">
                <img 
                  src="/icons/support-agent-hero.jpg" 
                  alt="সাপোর্ট" 
                  className="w-full h-full object-cover"
                />
              </div>
              <div className="min-w-0">
                <p className="text-[11px] sm:text-xs font-black text-white truncate">
                  <span className="text-amber-300">কোনো সমস্যা?</span> আমরা আছি আপনার পাশে!
                </p>
                <p className="text-[9px] sm:text-[10px] font-semibold text-cyan-200/90 truncate">
                  সাপোর্ট সেন্টারে যান অথবা WhatsApp-এ যোগাযোগ করুন
                </p>
              </div>
            </div>

            {/* Right: WhatsApp Button */}
            <button
              onClick={openWhatsApp}
              className="shrink-0 flex items-center gap-1.5 rounded-full bg-gradient-to-r from-[#16a34a] to-[#15803d] px-3 py-1.5 text-[10px] font-black text-white shadow-[0_0_10px_rgba(22,163,74,0.4)] hover:brightness-110 active:scale-95 transition"
            >
              <MessageCircle size={14} className="fill-white text-[#16a34a]" />
              <div className="text-left leading-tight">
                <span className="block text-[8px] font-bold text-emerald-100">WhatsApp</span>
                <span className="block text-[10px] font-black">যোগাযোগ</span>
              </div>
            </button>
          </div>
        </section>

      </div>

      {/* ============================================================ */}
      {/* 6. EDIT PROFILE MODAL (REAL SUPABASE UPDATE)                 */}
      {/* ============================================================ */}
      {showEditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-cyan-400/30">
              <h3 className="text-sm font-black text-white">প্রোফাইল এডিট করুন</h3>
              <button 
                onClick={() => setShowEditModal(false)}
                className="h-6 w-6 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            <form onSubmit={handleSaveProfile} className="space-y-3">
              {/* Avatar Preview & Upload */}
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-full border-2 border-cyan-400 overflow-hidden shrink-0 shadow">
                  <img src={editAvatar} alt="Preview" className="w-full h-full object-cover" />
                </div>
                <label className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-dashed border-cyan-400/50 bg-[#020a1c] py-2 px-3 text-xs font-bold text-cyan-300 hover:border-cyan-400 cursor-pointer transition">
                  <Upload size={14} />
                  <span>নতুন ছবি আপলোড করুন</span>
                  <input type="file" accept="image/*" onChange={handleAvatarUpload} className="hidden" />
                </label>
              </div>

              {/* Name field */}
              <div>
                <label className="block text-[10px] font-bold text-slate-300">পূর্ণ নাম</label>
                <input
                  type="text"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-cyan-400/50 bg-[#020a1c] px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  required
                />
              </div>

              {/* Bio field */}
              <div>
                <label className="block text-[10px] font-bold text-slate-300">বায়ো / নীতিবাক্য</label>
                <input
                  type="text"
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-cyan-400/50 bg-[#020a1c] px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                />
              </div>

              {/* Buttons */}
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowEditModal(false)}
                  className="flex-1 rounded-xl border border-slate-600 py-1.5 text-xs font-bold text-slate-300 hover:bg-white/5"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingProfile}
                  className="flex-1 rounded-xl bg-cyan-500 py-1.5 text-xs font-black text-slate-950 hover:bg-cyan-400 transition disabled:opacity-50"
                >
                  {savingProfile ? 'সংরক্ষণ হচ্ছে...' : 'সংরক্ষণ করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 7. PASSWORD CHANGE MODAL                                     */}
      {/* ============================================================ */}
      {showPasswordModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-cyan-400/30">
              <h3 className="text-sm font-black text-white">পাসওয়ার্ড পরিবর্তন করুন</h3>
              <button 
                onClick={() => setShowPasswordModal(false)}
                className="h-6 w-6 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            <form onSubmit={handleChangePassword} className="space-y-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-300">নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)</label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-cyan-400/50 bg-[#020a1c] px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-300">নতুন পাসওয়ার্ড নিশ্চিত করুন</label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-cyan-400/50 bg-[#020a1c] px-3 py-1.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  required
                />
              </div>

              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setShowPasswordModal(false)}
                  className="flex-1 rounded-xl border border-slate-600 py-1.5 text-xs font-bold text-slate-300"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={changingPass}
                  className="flex-1 rounded-xl bg-cyan-500 py-1.5 text-xs font-black text-slate-950 hover:bg-cyan-400 transition"
                >
                  {changingPass ? 'পরিবর্তন হচ্ছে...' : 'পাসওয়ার্ড পরিবর্তন'}
                </button>
              </div>
            </form>

            <form onSubmit={handleUpdateBackupPin} className="space-y-2.5 border-t border-cyan-400/25 pt-3">
              <div>
                <label className="block text-[10px] font-bold text-amber-300">৪-ডিজিট ব্যাকআপ পিন সেট / আপডেট করুন</label>
                <p className="text-[10px] text-slate-400 mt-0.5">পাসওয়ার্ড ভুলে গেলে এই ৪ সংখ্যার পিন দিয়ে রিসেট করতে পারবেন।</p>
                <div className="mt-1.5 flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={newBackupPin}
                    onChange={(e) => setNewBackupPin(normalizePin4(e.target.value))}
                    placeholder="৪ সংখ্যার পিন"
                    className="flex-1 rounded-xl border border-amber-400/40 bg-[#020a1c] px-3 py-1.5 text-xs font-mono tracking-[0.25em] text-white focus:border-amber-400 focus:outline-none"
                    required
                  />
                  <button
                    type="submit"
                    disabled={savingPin}
                    className="rounded-xl border border-amber-400/60 bg-amber-500/20 px-3 py-1.5 text-xs font-black text-amber-200 hover:bg-amber-500/30 transition disabled:opacity-50"
                  >
                    {savingPin ? 'সেভ হচ্ছে...' : 'পিন সেভ করুন'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 8. ACCOUNT STATUS MODAL                                      */}
      {/* ============================================================ */}
      {showStatusModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-cyan-400/30">
              <h3 className="text-sm font-black text-white">অ্যাকাউন্ট স্ট্যাটাস</h3>
              <button 
                onClick={() => setShowStatusModal(false)}
                className="h-6 w-6 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            <div className="space-y-2 text-xs">
              <div className="rounded-xl border border-cyan-400/30 bg-[#020a1c] p-3 flex items-center justify-between">
                <span className="text-slate-300">অ্যাকাউন্ট অবস্থা:</span>
                <span className="font-black text-emerald-300">
                  {!user ? 'লগইন করা নেই (গেস্ট)' : isActivated ? 'সক্রিয় (Active)' : 'অ্যাক্টিভেশন প্রয়োজন'}
                </span>
              </div>
              <div className="rounded-xl border border-cyan-400/30 bg-[#020a1c] p-3 flex items-center justify-between">
                <span className="text-slate-300">সদস্যতা স্তর:</span>
                <span className="font-black text-amber-300">হাত খরচ পরিবার সদস্য</span>
              </div>
              <div className="rounded-xl border border-cyan-400/30 bg-[#020a1c] p-3 flex items-center justify-between">
                <span className="text-slate-300">রেজিস্ট্রেশন মোবাইল:</span>
                <span className="font-mono font-bold text-white">{displayPhone}</span>
              </div>
            </div>

            <button
              onClick={() => setShowStatusModal(false)}
              className="w-full rounded-xl bg-cyan-500 py-1.5 text-xs font-black text-slate-950 hover:bg-cyan-400 transition"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* 9. SETTINGS & TERMS MODALS                                   */}
      {/* ============================================================ */}

      {showSettingsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-4 shadow-2xl space-y-3">
            <div className="flex items-center justify-between border-b border-cyan-400/25 pb-2">
              <h3 className="text-sm font-black text-white">অ্যাপ সেটিংস, পেমেন্ট নম্বর ও ভার্সন</h3>
              <button
                type="button"
                onClick={() => setShowSettingsModal(false)}
                className="h-6 w-6 rounded-full bg-slate-800 text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X size={14} />
              </button>
            </div>

            {user && (
              <form onSubmit={handleSavePayoutNumbers} className="rounded-xl border border-emerald-400/35 bg-[#020a1c] p-3 space-y-2.5 text-xs">
                <div>
                  <p className="text-xs font-black text-emerald-300">উইথড্র পেমেন্ট নম্বর (bKash / Nagad / Rocket)</p>
                  <p className="text-[10px] text-slate-400 mt-0.5">
                    একবার সেভ রাখলে উইথড্র দেওয়ার সময় যেকোনো একটি মাধ্যমে টাকা তুলতে পারবেন। এখান থেকে যেকোনো সময় নম্বর পরিবর্তন করা যাবে।
                  </p>
                </div>

                <div>
                  <span className="block text-[10px] font-bold text-slate-300 mb-1">ডিফল্ট পেমেন্ট মাধ্যম:</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(['bKash', 'Nagad', 'Rocket'] as const).map((prov) => (
                      <button
                        key={prov}
                        type="button"
                        onClick={() => setDefaultPayProvider(prov)}
                        className={`py-1.5 rounded-lg text-[11px] font-bold transition ${
                          defaultPayProvider === prov
                            ? prov === 'bKash'
                              ? 'bg-[#e2136e] text-white'
                              : prov === 'Nagad'
                              ? 'bg-[#f7931e] text-white'
                              : 'bg-[#9933cc] text-white'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {prov === 'bKash' ? 'bKash' : prov === 'Nagad' ? 'নগদ (Nagad)' : 'রকেট (Rocket)'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div>
                    <label className="block text-[10px] font-bold text-pink-300">বিকাশ (bKash) নম্বর</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={11}
                      value={bkashPayNum}
                      onChange={(e) => setBkashPayNum(e.target.value)}
                      placeholder="017XXXXXXXX"
                      className="mt-0.5 w-full rounded-xl border border-cyan-400/35 bg-[#041129] px-3 py-1.5 text-xs font-mono text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-orange-300">নগদ (Nagad) নম্বর</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={11}
                      value={nagadPayNum}
                      onChange={(e) => setNagadPayNum(e.target.value)}
                      placeholder="018XXXXXXXX"
                      className="mt-0.5 w-full rounded-xl border border-cyan-400/35 bg-[#041129] px-3 py-1.5 text-xs font-mono text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-purple-300">রকেট (Rocket) নম্বর</label>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={11}
                      value={rocketPayNum}
                      onChange={(e) => setRocketPayNum(e.target.value)}
                      placeholder="019XXXXXXXX"
                      className="mt-0.5 w-full rounded-xl border border-cyan-400/35 bg-[#041129] px-3 py-1.5 text-xs font-mono text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={savingPayout}
                  className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 py-2 text-xs font-black text-white hover:brightness-110 transition disabled:opacity-50"
                >
                  {savingPayout ? 'সংরক্ষণ হচ্ছে...' : 'পেমেন্ট নম্বর সংরক্ষণ / আপডেট করুন'}
                </button>
              </form>
            )}

            <div className="space-y-2 text-xs">
              <div className="flex items-center justify-between p-2 rounded-xl bg-[#020a1c] border border-cyan-400/30">
                <span>অ্যাপ ভার্সন</span>
                <span className="font-mono font-bold text-cyan-300">
                  v{USER_APP_VERSION} {isCapacitorNativePlatform() ? `(APK Code ${USER_APK_VERSION_CODE})` : '(PWA / Web)'}
                </span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-[#020a1c] border border-cyan-400/30">
                <span>নোটিফিকেশন অ্যালার্ট</span>
                <span className="font-bold text-emerald-400">চালু</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-[#020a1c] border border-cyan-400/30">
                <span>থিম মোড</span>
                <span className="font-bold text-cyan-400">Neon Crystal Dark</span>
              </div>
              <div className="flex items-center justify-between p-2 rounded-xl bg-[#020a1c] border border-cyan-400/30">
                <span>ভাষা</span>
                <span className="font-bold text-amber-300">বাংলা (Default)</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const onResult = (ev: Event) => {
                    window.removeEventListener(CHECK_UPDATES_RESULT_EVENT, onResult)
                    const d = (ev as CustomEvent).detail || {}
                    if (d.hasUpdate) {
                      setShowSettingsModal(false)
                      triggerToast(`নতুন আপডেট পাওয়া গেছে (v${d.latestVersion})!`, 3200)
                    } else {
                      triggerToast(`আপনার অ্যাপটি সর্বশেষ ভার্সনেই আছে (v${USER_APP_VERSION})।`, 2800)
                    }
                  }
                  window.addEventListener(CHECK_UPDATES_RESULT_EVENT, onResult)
                  dispatchManualUpdateCheck()
                }}
                className="w-full rounded-xl border border-cyan-400/50 bg-cyan-500/15 py-2 text-xs font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
              >
                🔄 নতুন আপডেট চেক করুন
              </button>
              {settings.apk_update_published &&
                settings.apk_download_url &&
                (Number(settings.apk_version_code || 1) > USER_APK_VERSION_CODE ||
                  compareVersions(settings.apk_latest_version || '1.0.0', USER_APP_VERSION) > 0) && (
                  <a
                    href={settings.apk_download_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full text-center rounded-xl border border-amber-400/50 bg-amber-500/15 py-2 text-xs font-bold text-amber-200 hover:bg-amber-500/25 transition"
                  >
                    📱 নতুন Android APK (v{settings.apk_latest_version}) ডাউনলোড
                  </a>
                )}
            </div>
            <button
              onClick={() => setShowSettingsModal(false)}
              className="w-full rounded-xl bg-cyan-500 py-1.5 text-xs font-black text-slate-950"
            >
              বন্ধ করুন
            </button>
          </div>
        </div>
      )}

      {showTermsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-md rounded-2xl border-2 border-cyan-400/70 bg-[#040f25] p-4 shadow-2xl space-y-3 text-xs text-slate-200">
            <h3 className="text-sm font-black text-white">শর্তাবলী ও নীতিমালা</h3>
            <div className="max-h-60 overflow-y-auto space-y-2 pr-1 text-[11px] text-slate-300">
              <p>১. হাত খরচ প্ল্যাটফর্মে প্রতিটি ইউজারের শুধুমাত্র একটি অ্যাকাউন্ট অনুমোদিত। ভুয়া বা ডুপ্লিকেট রেফারেল করলে অ্যাকাউন্ট স্থগিত হতে পারে।</p>
              <p>২. রেফারেল কমিশন প্রতি সফল অ্যাক্টিভেশনে ৳{referralBonusTaka} প্রযোজ্য।</p>
              <p>৩. টাকা উত্তোলনের জন্য সর্বনিম্ন সীমা ৳{minWithdrawTaka}। শুধুমাত্র অনুমোদিত বিকাশ, নগদ বা রকেট নম্বরে পেমেন্ট প্রদান করা হয়।</p>
            </div>
            <button
              onClick={() => setShowTermsModal(false)}
              className="w-full rounded-xl bg-cyan-500 py-1.5 text-xs font-black text-slate-950"
            >
              সম্মত আছি
            </button>
          </div>
        </div>
      )}

    </Layout>
  )
}
