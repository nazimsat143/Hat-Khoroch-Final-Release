import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import { DEFAULT_REFERRAL_SHARE_NOTE } from '../lib/referralShare'
import { SOFT_DATA_REFRESH_EVENT } from '../lib/globalRefresh'
import type { BusinessSettings, PublishedAppSettings } from '../types'

export const SETTINGS_STORAGE_KEY = 'hat_khoroch_support_settings'
export const BUSINESS_SETTINGS_STORAGE_KEY = 'hat_khoroch_business_settings'
export const SETTINGS_SYNC_CHANNEL = 'hat_khoroch_settings_sync'

export const DEFAULT_APP_SETTINGS: PublishedAppSettings = {
  project_name: 'হাত খরচ',
  project_version: 'v1.0.0',
  project_location: 'Bangladesh',
  project_mission: 'কাজ করুন, শিখুন, আয় করুন',
  app_logo_url: '/icons/header-logo.png',
  app_icon_url: '/icons/icon-192.png',
  app_tagline: 'খেলুন, জিতুন, আয় করুন',
  referral_poster_url: '/icons/referral-banner-hero.jpg',
  referral_share_note: DEFAULT_REFERRAL_SHARE_NOTE,
  bkash_number: '01717234567',
  nagad_number: '01817234567',
  rocket_number: '01917234567',
  deposit_bkash_number: '01717234567',
  deposit_nagad_number: '01817234567',
  deposit_rocket_number: '01917234567',
  gateway_mode: 'personal',
  activation_instruction_text:
    'সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।',
  telegram_url: 'https://t.me/HatKhorochOfficial',
  whatsapp_url: '+880 1717 234567',
  apk_download_url: '',
  developer_name: 'মোঃ নাজিম হোসেন',
  developer_title: 'প্রতিষ্ঠাতা ও প্রধান ডেভেলপার',
  developer_bio:
    'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা। আমার লক্ষ্য হলো— সবার জন্য একটি নিরাপদ, সহজ এবং বিশ্বাসযোগ্য আয়ের প্ল্যাটফর্ম তৈরি করা।',
  developer_email: '',
  developer_photo_url: '/assets/aistudio/developer_hero_card.png',
  developer_youtube_url: 'https://youtube.com',
  developer_facebook_url: 'https://facebook.com',
  developer_whatsapp_url: '+880 1717 234567',
  developer_telegram_url: 'https://t.me/HatKhorochOfficial',
  developer_tiktok_url: 'https://tiktok.com/@hatkhoroch',
  developer_website_url: 'https://pocket-money-pro.netlify.app',
  support_notice_text: 'কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।',
  support_whatsapp_number: '+880 1717 234567',
  support_telegram_username: '@HatKhorochSupport',
  support_email: '',
  support_phone: '',
  footer_text: 'হাত খরচ • Pocket Money',
  footer_subtext: 'স্মার্ট অ্যাপ, স্মার্ট উপার্জন!',
  pwa_latest_version: '1.0.0',
  pwa_update_title: '',
  pwa_update_description: '',
  pwa_new_features: '',
  pwa_bug_fixes: '',
  pwa_update_url: '',
  pwa_update_mandatory: false,
  pwa_update_published: false,
  apk_latest_version: '1.0.0',
  apk_version_code: 1,
  apk_update_title: '',
  apk_update_description: '',
  apk_update_mandatory: false,
  apk_update_published: false,
  admin_latest_version: '1.0.0',
  admin_apk_version_code: 1,
  admin_update_title: '',
  admin_update_description: '',
  admin_update_url: '',
  admin_apk_download_url: '',
  admin_update_mandatory: false,
  admin_update_published: false,
}

export const DEFAULT_BUSINESS_SETTINGS: BusinessSettings = {
  activation_fee_paisa: 10000,
  referral_commission_paisa: 7500,
  withdrawal_commission_percent: 25,
  minimum_withdrawal_paisa: 10000,
  cashout_charge_per_thousand: 18.5,
  maintenance_mode: false,
}

function normalizeSupportPayload(raw: any): Partial<PublishedAppSettings> {
  if (!raw || typeof raw !== 'object') return {}
  return {
    project_name: raw.project_name || DEFAULT_APP_SETTINGS.project_name,
    project_version: raw.project_version || DEFAULT_APP_SETTINGS.project_version,
    project_location: raw.project_location || DEFAULT_APP_SETTINGS.project_location,
    project_mission: raw.project_mission || DEFAULT_APP_SETTINGS.project_mission,
    app_logo_url: raw.app_logo_url || DEFAULT_APP_SETTINGS.app_logo_url,
    app_icon_url: raw.app_icon_url || raw.app_logo_url || DEFAULT_APP_SETTINGS.app_icon_url,
    app_tagline: raw.app_tagline || raw.app_subtitle || DEFAULT_APP_SETTINGS.app_tagline,
    referral_poster_url: raw.referral_poster_url || DEFAULT_APP_SETTINGS.referral_poster_url,
    referral_share_note: raw.referral_share_note || DEFAULT_APP_SETTINGS.referral_share_note,
    bkash_number: raw.bkash_number || DEFAULT_APP_SETTINGS.bkash_number,
    nagad_number: raw.nagad_number || DEFAULT_APP_SETTINGS.nagad_number,
    rocket_number: raw.rocket_number || DEFAULT_APP_SETTINGS.rocket_number,
    deposit_bkash_number: raw.deposit_bkash_number || raw.bkash_number || DEFAULT_APP_SETTINGS.deposit_bkash_number,
    deposit_nagad_number: raw.deposit_nagad_number || raw.nagad_number || DEFAULT_APP_SETTINGS.deposit_nagad_number,
    deposit_rocket_number: raw.deposit_rocket_number || raw.rocket_number || DEFAULT_APP_SETTINGS.deposit_rocket_number,
    gateway_mode: raw.gateway_mode || DEFAULT_APP_SETTINGS.gateway_mode,
    activation_instruction_text: raw.activation_instruction_text || DEFAULT_APP_SETTINGS.activation_instruction_text,
    telegram_url: raw.telegram_url || raw.developer_telegram_url || DEFAULT_APP_SETTINGS.telegram_url,
    whatsapp_url: raw.whatsapp_url || raw.support_whatsapp_number || raw.developer_whatsapp_url || DEFAULT_APP_SETTINGS.whatsapp_url,
    apk_download_url: raw.apk_download_url || '',
    developer_name: raw.developer_name || DEFAULT_APP_SETTINGS.developer_name,
    developer_title: raw.developer_title || DEFAULT_APP_SETTINGS.developer_title,
    developer_bio: raw.developer_bio || DEFAULT_APP_SETTINGS.developer_bio,
    developer_email: raw.developer_email || '',
    developer_photo_url: raw.developer_photo_url || DEFAULT_APP_SETTINGS.developer_photo_url,
    developer_youtube_url: raw.developer_youtube_url || raw.youtube_url || DEFAULT_APP_SETTINGS.developer_youtube_url,
    developer_facebook_url: raw.developer_facebook_url || raw.facebook_group_url || DEFAULT_APP_SETTINGS.developer_facebook_url,
    developer_whatsapp_url: raw.developer_whatsapp_url || raw.support_whatsapp_number || raw.whatsapp_url || DEFAULT_APP_SETTINGS.developer_whatsapp_url,
    developer_telegram_url: raw.developer_telegram_url || raw.support_telegram_username || raw.telegram_url || DEFAULT_APP_SETTINGS.developer_telegram_url,
    developer_tiktok_url: raw.developer_tiktok_url || DEFAULT_APP_SETTINGS.developer_tiktok_url,
    developer_website_url: raw.developer_website_url || DEFAULT_APP_SETTINGS.developer_website_url,
    support_notice_text: raw.support_notice_text || DEFAULT_APP_SETTINGS.support_notice_text,
    support_whatsapp_number: raw.support_whatsapp_number || raw.developer_whatsapp_url || raw.whatsapp_url || DEFAULT_APP_SETTINGS.support_whatsapp_number,
    support_telegram_username: raw.support_telegram_username || raw.developer_telegram_url || raw.telegram_url || DEFAULT_APP_SETTINGS.support_telegram_username,
    support_email: raw.support_email || raw.developer_email || '',
    support_phone: raw.support_phone || raw.support_whatsapp_number || '',
    footer_text: raw.footer_text || DEFAULT_APP_SETTINGS.footer_text,
    footer_subtext: raw.footer_subtext || DEFAULT_APP_SETTINGS.footer_subtext,
    pwa_latest_version: raw.pwa_latest_version || raw.project_version || '1.0.0',
    pwa_update_title: raw.pwa_update_title || '',
    pwa_update_description: raw.pwa_update_description || '',
    pwa_new_features: raw.pwa_new_features || '',
    pwa_bug_fixes: raw.pwa_bug_fixes || '',
    pwa_update_url: raw.pwa_update_url || '',
    pwa_update_mandatory: Boolean(raw.pwa_update_mandatory),
    pwa_update_published: Boolean(raw.pwa_update_published),
    pwa_updated_at: raw.pwa_updated_at,
    apk_latest_version: raw.apk_latest_version || '1.0.0',
    apk_version_code: Math.max(1, Number(raw.apk_version_code || 1) || 1),
    apk_update_title: raw.apk_update_title || '',
    apk_update_description: raw.apk_update_description || '',
    apk_update_mandatory: Boolean(raw.apk_update_mandatory),
    apk_update_published: Boolean(raw.apk_update_published),
    apk_updated_at: raw.apk_updated_at,
    admin_latest_version: raw.admin_latest_version || '1.0.0',
    admin_apk_version_code: Math.max(1, Number(raw.admin_apk_version_code || 1) || 1),
    admin_update_title: raw.admin_update_title || '',
    admin_update_description: raw.admin_update_description || '',
    admin_update_url: raw.admin_update_url || '',
    admin_apk_download_url: raw.admin_apk_download_url || '',
    admin_update_mandatory: Boolean(raw.admin_update_mandatory),
    admin_update_published: Boolean(raw.admin_update_published),
    admin_updated_at: raw.admin_updated_at,
    updated_at: raw.updated_at,
  }
}

interface AppSettingsContextValue {
  settings: PublishedAppSettings
  businessSettings: BusinessSettings
  loading: boolean
  refreshSettings: () => Promise<void>
  applyLocalSettingsPatch: (patch: Record<string, any>) => void
}

const AppSettingsContext = createContext<AppSettingsContextValue | undefined>(undefined)

export function AppSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<PublishedAppSettings>(() => {
    try {
      const cached = localStorage.getItem(SETTINGS_STORAGE_KEY)
      if (cached) {
        return { ...DEFAULT_APP_SETTINGS, ...normalizeSupportPayload(JSON.parse(cached)) }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_APP_SETTINGS
  })

  const [businessSettings, setBusinessSettings] = useState<BusinessSettings>(() => {
    try {
      const cached = localStorage.getItem(BUSINESS_SETTINGS_STORAGE_KEY)
      if (cached) {
        return { ...DEFAULT_BUSINESS_SETTINGS, ...JSON.parse(cached) }
      }
    } catch {
      // ignore storage errors
    }
    return DEFAULT_BUSINESS_SETTINGS
  })

  const [loading, setLoading] = useState(true)

  const applyLocalSettingsPatch = useCallback((patch: Record<string, any>) => {
    if (!patch || typeof patch !== 'object') return
    setSettings((prev) => {
      const merged = { ...prev, ...normalizeSupportPayload(patch) }
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify({ ...patch, ...merged }))
      } catch {
        // ignore quota errors
      }
      return merged
    })
    if (
      patch.activation_fee_paisa !== undefined ||
      patch.referral_commission_paisa !== undefined ||
      patch.withdrawal_commission_percent !== undefined ||
      patch.minimum_withdrawal_paisa !== undefined ||
      patch.cashout_charge_per_thousand !== undefined ||
      patch.maintenance_mode !== undefined
    ) {
      setBusinessSettings((prev) => {
        const mergedBiz: BusinessSettings = {
          activation_fee_paisa: Number(patch.activation_fee_paisa ?? prev.activation_fee_paisa),
          referral_commission_paisa: Number(patch.referral_commission_paisa ?? prev.referral_commission_paisa),
          withdrawal_commission_percent: Number(patch.withdrawal_commission_percent ?? prev.withdrawal_commission_percent),
          minimum_withdrawal_paisa: Number(patch.minimum_withdrawal_paisa ?? prev.minimum_withdrawal_paisa),
          cashout_charge_per_thousand: Number(patch.cashout_charge_per_thousand ?? prev.cashout_charge_per_thousand),
          maintenance_mode: Boolean(patch.maintenance_mode ?? prev.maintenance_mode),
        }
        try {
          localStorage.setItem(BUSINESS_SETTINGS_STORAGE_KEY, JSON.stringify(mergedBiz))
        } catch {
          // ignore
        }
        return mergedBiz
      })
    }
  }, [])

  const refreshSettings = useCallback(async () => {
    if (!supabase) {
      setLoading(false)
      return
    }
    try {
      const [supRes, bizRes] = await Promise.all([
        supabase.from('support_settings').select('*').eq('id', 'primary').maybeSingle(),
        supabase.from('app_business_settings').select('*').eq('id', 'primary').maybeSingle(),
      ])

      if (supRes.data) {
        const next = { ...DEFAULT_APP_SETTINGS, ...normalizeSupportPayload(supRes.data) }
        setSettings(next)
        try {
          localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(supRes.data))
        } catch {
          // ignore
        }
      }

      if (bizRes.data) {
        const nextBiz: BusinessSettings = {
          activation_fee_paisa: Number(bizRes.data.activation_fee_paisa ?? DEFAULT_BUSINESS_SETTINGS.activation_fee_paisa),
          referral_commission_paisa: Number(bizRes.data.referral_commission_paisa ?? DEFAULT_BUSINESS_SETTINGS.referral_commission_paisa),
          withdrawal_commission_percent: Number(bizRes.data.withdrawal_commission_percent ?? DEFAULT_BUSINESS_SETTINGS.withdrawal_commission_percent),
          minimum_withdrawal_paisa: Number(bizRes.data.minimum_withdrawal_paisa ?? DEFAULT_BUSINESS_SETTINGS.minimum_withdrawal_paisa),
          cashout_charge_per_thousand: Number(bizRes.data.cashout_charge_per_thousand ?? DEFAULT_BUSINESS_SETTINGS.cashout_charge_per_thousand),
          maintenance_mode: Boolean(bizRes.data.maintenance_mode ?? false),
        }
        setBusinessSettings(nextBiz)
        try {
          localStorage.setItem(BUSINESS_SETTINGS_STORAGE_KEY, JSON.stringify(nextBiz))
        } catch {
          // ignore
        }
      }
    } catch (err) {
      console.warn('AppSettings refresh failed:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  // Sync document title & dynamic favicon when Admin updates branding
  useEffect(() => {
    const appName = settings.project_name?.trim() || 'হাত খরচ'
    document.title = `${appName} - Earn App`
    if (
      settings.app_logo_url &&
      (settings.app_logo_url.startsWith('http') ||
        settings.app_logo_url.startsWith('/') ||
        settings.app_logo_url.startsWith('data:image/'))
    ) {
      const iconLinks = document.querySelectorAll<HTMLLinkElement>('link[rel="icon"][sizes="32x32"], link[rel="apple-touch-icon"]')
      iconLinks.forEach((link) => {
        link.href = settings.app_logo_url
      })
    }
  }, [settings.project_name, settings.app_logo_url])

  useEffect(() => {
    void refreshSettings()

    let bc: BroadcastChannel | null = null
    try {
      bc = new BroadcastChannel(SETTINGS_SYNC_CHANNEL)
      bc.onmessage = (event) => {
        if (event.data?.type === 'SETTINGS_UPDATED' && event.data.payload) {
          applyLocalSettingsPatch(event.data.payload)
          void refreshSettings()
        }
      }
    } catch {
      // BroadcastChannel not supported
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshSettings()
      }
    }
    const onFocus = () => {
      void refreshSettings()
    }
    const onStorage = (e: StorageEvent) => {
      if (e.key === SETTINGS_STORAGE_KEY && e.newValue) {
        try {
          applyLocalSettingsPatch(JSON.parse(e.newValue))
        } catch {
          // ignore
        }
      }
    }

    const onSoftRefresh = () => {
      void refreshSettings()
    }

    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('focus', onFocus)
    window.addEventListener('storage', onStorage)
    window.addEventListener(SOFT_DATA_REFRESH_EVENT, onSoftRefresh)

    let channel: any = null
    if (supabase) {
      try {
        channel = supabase
          .channel('global_app_settings_sync')
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'support_settings', filter: 'id=eq.primary' },
            (payload: any) => {
              if (payload?.new) {
                applyLocalSettingsPatch(payload.new)
              }
            }
          )
          .on(
            'postgres_changes',
            { event: '*', schema: 'public', table: 'app_business_settings', filter: 'id=eq.primary' },
            (payload: any) => {
              if (payload?.new) {
                applyLocalSettingsPatch(payload.new)
              }
            }
          )
          .subscribe()
      } catch (err) {
        console.warn('Realtime global settings sync failed:', err)
      }
    }

    const syncInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void refreshSettings()
      }
    }, 30000)

    return () => {
      window.clearInterval(syncInterval)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('focus', onFocus)
      window.removeEventListener('storage', onStorage)
      window.removeEventListener(SOFT_DATA_REFRESH_EVENT, onSoftRefresh)
      if (bc) {
        try {
          bc.close()
        } catch {
          // ignore
        }
      }
      if (channel && supabase) {
        try {
          void supabase.removeChannel(channel)
        } catch {
          // ignore
        }
      }
    }
  }, [refreshSettings, applyLocalSettingsPatch])

  return (
    <AppSettingsContext.Provider
      value={{
        settings,
        businessSettings,
        loading,
        refreshSettings,
        applyLocalSettingsPatch,
      }}
    >
      {children}
    </AppSettingsContext.Provider>
  )
}

export function useAppSettings() {
  const ctx = useContext(AppSettingsContext)
  if (!ctx) {
    throw new Error('useAppSettings must be used within AppSettingsProvider')
  }
  return ctx
}
