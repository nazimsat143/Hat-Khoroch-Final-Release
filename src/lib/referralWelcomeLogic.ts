import { isValidApkDownloadUrl, normalizeReferralCode, resolveUserApkDownloadUrl } from './referralAttribution'

export interface ReferralInvitePreview {
  valid: boolean
  referral_code?: string
  inviter_visible: boolean
  inviter_name?: string | null
  inviter_avatar?: string | null
  bonus_paisa?: number
  app_name?: string
  apk_download_url?: string
  apk_latest_version?: string
  apk_version_code?: number
  reason?: string
}

export interface WelcomeViewState {
  normalizedCode: string
  isSelfReferral: boolean
  canShowInviterIdentity: boolean
  inviterDisplayLabel: string
  showApkOption: boolean
  apkDownloadUrl: string
  showPwaOption: boolean
  canProceedWithAttribution: boolean
}

export function evaluateReferralWelcomeState(params: {
  rawCode: string | null | undefined
  ownReferralCode?: string | null
  preview: ReferralInvitePreview | null
  fallbackApkUrl?: string | null
  isNativePlatform?: boolean
  isPwaBuildReady?: boolean
}): WelcomeViewState {
  const normalizedCode = normalizeReferralCode(params.rawCode)
  const ownCode = normalizeReferralCode(params.ownReferralCode)
  const isSelfReferral = Boolean(normalizedCode && ownCode && normalizedCode === ownCode)

  const isValidPreview = params.preview ? Boolean(params.preview.valid) : Boolean(normalizedCode)
  const canShowInviterIdentity = Boolean(
    isValidPreview &&
      !isSelfReferral &&
      params.preview?.inviter_visible === true &&
      params.preview?.inviter_name?.trim()
  )

  let inviterDisplayLabel = 'একজন Pocket Money সদস্য আপনাকে আমন্ত্রণ জানিয়েছেন'
  if (isSelfReferral) {
    inviterDisplayLabel = 'এটি আপনার নিজের রেফারেল লিংক — নিজেকে রেফার করা যাবে না'
  } else if (!isValidPreview && normalizedCode) {
    inviterDisplayLabel = 'রেফারেল কোডটি যাচাই করা যায়নি বা বর্তমানে নিষ্ক্রিয়'
  } else if (canShowInviterIdentity) {
    inviterDisplayLabel = `${params.preview!.inviter_name!.trim()}`
  } else if (isValidPreview && params.preview?.inviter_visible === false) {
    inviterDisplayLabel = 'একজন নিবন্ধিত সদস্য (গোপনীয়তার কারণে নাম গোপন)'
  }

  const resolvedApk = resolveUserApkDownloadUrl(
    params.preview?.apk_download_url,
    params.fallbackApkUrl
  )
  const showApkOption = !params.isNativePlatform && isValidApkDownloadUrl(resolvedApk)
  const showPwaOption = !params.isNativePlatform && params.isPwaBuildReady !== false

  return {
    normalizedCode,
    isSelfReferral,
    canShowInviterIdentity,
    inviterDisplayLabel,
    showApkOption,
    apkDownloadUrl: showApkOption ? resolvedApk : '',
    showPwaOption,
    canProceedWithAttribution: Boolean(normalizedCode && isValidPreview && !isSelfReferral),
  }
}
