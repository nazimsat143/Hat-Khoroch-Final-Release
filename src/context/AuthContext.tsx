import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { isSupabaseConfigured, supabase } from '../lib/supabase'
import {
  clearPendingReferralAttribution,
  normalizeReferralCode,
} from '../lib/referralAttribution'
import { getUserWalletSyncChannel } from '../lib/walletSync'
import type { Profile } from '../types'

interface AuthValue {
  user: User | null
  profile: Profile | null
  loading: boolean
  configured: boolean
  signIn: (phone: string, password: string) => Promise<void>
  signUp: (name: string, phone: string, password: string, backupPin: string, referralCode?: string, attributionToken?: string) => Promise<void>
  resetPasswordWithPin: (phone: string, pin: string, newPassword: string) => Promise<void>
  refreshProfile: () => Promise<void>
  signOut: () => Promise<void>
}
const AuthContext = createContext<AuthValue | undefined>(undefined)

const BN_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
}

export function normalizeBdPhone11(raw: string): string {
  const ascii = raw.replace(/[০-৯]/g, (d) => BN_DIGITS[d] || d)
  let clean = ascii.trim().replace(/\D/g, '')
  if (clean.startsWith('00880')) clean = clean.substring(4)
  else if (clean.startsWith('880')) clean = clean.substring(2)
  return clean
}

export function normalizePin4(raw: string): string {
  const ascii = raw.replace(/[০-৯]/g, (d) => BN_DIGITS[d] || d)
  return ascii.replace(/\D/g, '').slice(0, 4)
}

function authError(message: string) {
  const m = message.toLowerCase()
  if (m.includes('invalid login credentials') || m.includes('invalid credentials')) {
    return new Error('ফোন নম্বর অথবা পাসওয়ার্ড সঠিক নয়। এই নম্বরে অ্যাকাউন্ট না থাকলে আগে "সাইন আপ করুন" থেকে নতুন অ্যাকাউন্ট খুলুন।')
  }
  if (m.includes('user already registered') || m.includes('already been registered') || m.includes('already exists')) return new Error('এই ফোন নম্বর দিয়ে আগে থেকেই অ্যাকাউন্ট খোলা আছে।')
  if (m.includes('password should be') || (m.includes('password') && m.includes('least'))) return new Error('আরও শক্তিশালী পাসওয়ার্ড দিন (কমপক্ষে ৮ অক্ষর)।')
  if (m.includes('phone') && (m.includes('invalid') || m.includes('format'))) return new Error('বাংলাদেশের সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
  if (m.includes('email not confirmed') || m.includes('not confirmed')) return new Error('সুপাবেস (Supabase) সেটিংসে Authentication -> Providers -> Email-এ "Confirm email" বন্ধ (Disabled) করুন।')
  if (m.includes('network') || m.includes('failed to fetch') || m.includes('load failed') || m.includes('fetch')) {
    return new Error('সার্ভারে সংযোগ পাওয়া যায়নি। ইন্টারনেট পরীক্ষা করুন অথবা ব্রাউজারে কোনো VPN/Proxy এক্সটেনশন চালু থাকলে বন্ধ করে আবার চেষ্টা করুন।')
  }
  return new Error(message || 'অনুরোধ সম্পন্ন করা যায়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।')
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  async function loadProfile(currentUser: User) {
    if (!supabase) { setProfile(null); return }
    const { data, error } = await supabase.from('profiles').select('*').eq('id', currentUser.id).maybeSingle()
    if (error) {
      console.error('Profile load failed:', error.message)
      return
    }
    if (!data && currentUser) {
      // Ensure profile and wallet rows exist via SECURITY DEFINER RPC (safe with strict profiles RLS)
      const fullName = currentUser.user_metadata?.full_name || currentUser.user_metadata?.name || currentUser.email?.split('@')[0] || 'ইউজার'
      const phoneDigits = currentUser.user_metadata?.phone || (currentUser.phone ? currentUser.phone.replace('+88', '') : null)
      try {
        await supabase.rpc('ensure_user_profile', {
          p_full_name: fullName,
          p_phone: phoneDigits,
        })
      } catch {
        // ignore if RPC not yet deployed
      }
      const { data: ensured } = await supabase.from('profiles').select('*').eq('id', currentUser.id).maybeSingle()
      if (ensured) {
        setProfile(ensured as Profile)
        return
      }
    }
    setProfile(data as Profile | null)
  }

  useEffect(() => {
    if (!supabase) { setLoading(false); return }
    supabase.auth.getSession()
      .then(async ({ data }: { data: { session: Session | null } }) => {
        try {
          let activeSession = data.session
          if (!activeSession) {
            try {
              const { data: refreshed } = await supabase.auth.refreshSession()
              activeSession = refreshed.session
            } catch {
              // ignore missing refresh token
            }
          }
          setUser(activeSession?.user ?? null)
          if (activeSession?.user) await loadProfile(activeSession.user)
        } finally {
          setLoading(false)
        }
      })
      .catch((err) => {
        console.error('Session initialization failed:', err)
        setLoading(false)
      })
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setUser(null)
        setProfile(null)
        return
      }
      setUser(session?.user ?? null)
      if (session?.user) void loadProfile(session.user)
      else setProfile(null)
    })
    return () => listener.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !user) return
    const client = supabase
    let timer: number | null = null
    let followUpTimer: number | null = null

    const syncProfileNow = (withFollowUp = false) => {
      if (timer !== null) window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        timer = null
        void loadProfile(user)
      }, 120)
      if (withFollowUp) {
        if (followUpTimer !== null) window.clearTimeout(followUpTimer)
        followUpTimer = window.setTimeout(() => {
          followUpTimer = null
          void loadProfile(user)
        }, 700)
      }
    }

    const ch = client
      .channel(`auth-profile-live-${user.id}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` }, () => syncProfileNow(false))
      .subscribe()

    const broadcastCh = client
      .channel(getUserWalletSyncChannel(user.id))
      .on('broadcast', { event: 'wallet-refresh' }, () => syncProfileNow(true))
      .subscribe()

    const onVisible = () => {
      if (document.visibilityState === 'visible') syncProfileNow(false)
    }
    document.addEventListener('visibilitychange', onVisible)

    return () => {
      if (timer !== null) window.clearTimeout(timer)
      if (followUpTimer !== null) window.clearTimeout(followUpTimer)
      document.removeEventListener('visibilitychange', onVisible)
      void client.removeChannel(ch)
      void client.removeChannel(broadcastCh)
    }
  }, [user?.id])

  async function signIn(phone: string, password: string) {
    if (!isSupabaseConfigured || !supabase) throw new Error('অ্যাপের সার্ভার এখনো কনফিগার করা হয়নি। অনুগ্রহ করে পরে চেষ্টা করুন।')
    const std11 = normalizeBdPhone11(phone)
    if (!/^01[3-9]\d{8}$/.test(std11)) {
      throw new Error('বাংলাদেশের সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
    }

    const syntheticEmail = `${std11}@hatkhoroch.app`
    const e164 = `+88${std11}`

    // Attempt 1: Free Phone-as-Email login (Zero SMS cost, instant)
    let { data, error } = await supabase.auth.signInWithPassword({ email: syntheticEmail, password })

    // Attempt 2: If user originally signed up via phone auth, try phone auth directly
    if (error && (error.message.includes('Invalid login credentials') || error.message.includes('User not found'))) {
      const phoneRes = await supabase.auth.signInWithPassword({ phone: e164, password })
      if (!phoneRes.error) {
        data = phoneRes.data
        error = null
      }
    }

    if (error) throw authError(error.message)
    if (data?.user) {
      setUser(data.user)
      await loadProfile(data.user)
    }
  }

  async function signUp(
    name: string,
    phone: string,
    password: string,
    backupPin: string,
    referralCode?: string,
    attributionToken?: string
  ) {
    if (!isSupabaseConfigured || !supabase) throw new Error('অ্যাপের সার্ভার এখনো কনফিগার করা হয়নি। অনুগ্রহ করে পরে চেষ্টা করুন।')
    const fullName = name.trim()
    const std11 = normalizeBdPhone11(phone)
    const cleanPin = normalizePin4(backupPin)
    const normalizedRef = normalizeReferralCode(referralCode)
    const cleanToken = attributionToken?.trim() || null

    if (fullName.length < 2) throw new Error('আপনার পূর্ণ নাম লিখুন।')
    if (!/^01[3-9]\d{8}$/.test(std11)) {
      throw new Error('বাংলাদেশের সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
    }
    if (password.length < 8) throw new Error('পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
    if (!/^\d{4}$/.test(cleanPin)) {
      throw new Error('পাসওয়ার্ড ব্যাকআপের জন্য ৪ ডিজিটের একটি সংখ্যার পিন দিন।')
    }

    const syntheticEmail = `${std11}@hatkhoroch.app`

    // Sign up via Free Email Provider using Phone-as-Email + hashed 4-digit backup PIN
    const { data, error } = await supabase.auth.signUp({
      email: syntheticEmail,
      password,
      options: {
        data: {
          full_name: fullName,
          phone: std11,
          backup_pin: cleanPin,
          referral_code: normalizedRef || null,
          referral_attribution_token: cleanToken,
        }
      }
    })

    if (error) throw authError(error.message)

    let activeUser = data?.user ?? null
    let activeSession = data?.session ?? null

    if (activeUser && !activeSession) {
      const signInRes = await supabase.auth.signInWithPassword({ email: syntheticEmail, password })
      if (!signInRes.error && signInRes.data.session) {
        activeSession = signInRes.data.session
        activeUser = signInRes.data.user
      }
    }

    if (activeUser) {
      setUser(activeUser)
      if (activeSession) {
        try {
          await supabase.rpc('ensure_user_profile', {
            p_full_name: fullName,
            p_phone: std11,
          })
        } catch {
          // handle_new_user() trigger already creates profile & wallet
        }

        try {
          await supabase.rpc('set_account_backup_pin', { p_pin: cleanPin })
        } catch {
          // handle_new_user() trigger already stores hashed pin
        }

        if (normalizedRef) {
          try {
            await supabase.rpc('claim_referral_code', {
              p_referral_code: normalizedRef,
              p_attribution_token: cleanToken,
            })
          } catch {
            // Trigger already attributed referral_relationships; ignore fallback conflict
          }
        }
      }

      clearPendingReferralAttribution()
      await loadProfile(activeUser)
    }
  }

  async function resetPasswordWithPin(phone: string, pin: string, newPassword: string) {
    if (!isSupabaseConfigured || !supabase) {
      throw new Error('অ্যাপের সার্ভার এখনো কনফিগার করা হয়নি। অনুগ্রহ করে পরে চেষ্টা করুন।')
    }
    const std11 = normalizeBdPhone11(phone)
    const cleanPin = normalizePin4(pin)

    if (!/^01[3-9]\d{8}$/.test(std11)) {
      throw new Error('বাংলাদেশের সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
    }
    if (!/^\d{4}$/.test(cleanPin)) {
      throw new Error('সঠিক ৪ ডিজিটের ব্যাকআপ পিন নম্বর দিন।')
    }
    if (newPassword.length < 8) {
      throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
    }

    const { error } = await supabase.rpc('reset_user_password_with_pin', {
      p_phone: std11,
      p_pin: cleanPin,
      p_new_password: newPassword,
    })

    if (error) {
      const m = error.message.toLowerCase()
      if (m.includes('too_many_attempts')) {
        throw new Error('অনেকবার ভুল পিন দেওয়া হয়েছে। নিরাপত্তার জন্য ১৫ মিনিট পর আবার চেষ্টা করুন।')
      }
      if (m.includes('invalid_recovery_credentials')) {
        throw new Error('ফোন নম্বর অথবা ৪ ডিজিটের ব্যাকআপ পিন সঠিক নয়।')
      }
      if (m.includes('invalid_pin_format')) {
        throw new Error('সঠিক ৪ ডিজিটের ব্যাকআপ পিন নম্বর দিন।')
      }
      if (m.includes('password_too_short')) {
        throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
      }
      if (m.includes('invalid_phone_format')) {
        throw new Error('বাংলাদেশের সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 017XXXXXXXX)।')
      }
      throw authError(error.message)
    }
  }

  async function refreshProfile() {
    if (!supabase) return
    const current = user || (await supabase.auth.getUser()).data.user
    if (current) {
      setUser(current)
      await loadProfile(current)
    }
  }

  async function signOut() {
    if (!supabase) { setUser(null); setProfile(null); return }
    const { error } = await supabase.auth.signOut()
    if (error) throw new Error('লগআউট করা যায়নি। আবার চেষ্টা করুন।')
    setUser(null); setProfile(null)
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        configured: isSupabaseConfigured,
        signIn,
        signUp,
        resetPasswordWithPin,
        refreshProfile,
        signOut,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export function useAuth() {
  const value = useContext(AuthContext)
  if (!value) throw new Error('useAuth must be used within AuthProvider')
  return value
}
