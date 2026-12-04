import {
  ADMIN_APK_VERSION_CODE,
  ADMIN_APP_VERSION,
  USER_APK_VERSION_CODE,
  USER_APP_VERSION,
  compareVersions,
  normalizeVersion,
  type RemoteVersionManifest,
} from './pwa'
import type { PublishedAppSettings } from '../types'

export type UpdateAppTarget = 'user' | 'admin'
export type UpdateChannel = 'pwa' | 'apk'

export interface UpdateEvaluationInput {
  target: UpdateAppTarget
  isNativeApk: boolean
  installedAppVersion?: string
  installedApkVersion?: string
  installedApkCode?: number
  compiledBuildId?: string
  needSwRefresh?: boolean
  remoteManifest?: RemoteVersionManifest | null
  settings: Partial<PublishedAppSettings>
  dismissedOptionalTag?: string
}

export interface UpdateEvaluationResult {
  target: UpdateAppTarget
  channel: UpdateChannel
  shouldShow: boolean
  isMandatory: boolean
  blocksCoreFeatures: boolean
  canDismiss: boolean
  hasSwUpdate: boolean
  hasBuildManifestUpdate: boolean
  hasAdminPublishedUpdate: boolean
  hasApkNoticeForWeb: boolean
  currentVersion: string
  currentApkCode: number
  latestVersion: string
  latestApkCode: number
  updateTag: string
  title: string
  description: string
  newFeatures: string
  bugFixes: string
  updateUrl: string
  apkDownloadUrl: string
}

export function evaluateAppUpdateState(input: UpdateEvaluationInput): UpdateEvaluationResult {
  const {
    target,
    isNativeApk,
    needSwRefresh = false,
    remoteManifest = null,
    compiledBuildId = '',
    settings,
    dismissedOptionalTag = '',
  } = input

  if (target === 'admin') {
    const currentVersion = normalizeVersion(input.installedAppVersion || ADMIN_APP_VERSION)
    const currentApkCode = Math.max(1, Number(input.installedApkCode || ADMIN_APK_VERSION_CODE) || 1)
    const publishedAdminVersion = normalizeVersion(settings.admin_latest_version || ADMIN_APP_VERSION)
    const publishedAdminCode = Math.max(1, Number(settings.admin_apk_version_code || 1) || 1)

    const remoteAdminManifestNewer = Boolean(
      remoteManifest &&
        !isNativeApk &&
        ((compiledBuildId && remoteManifest.buildId && remoteManifest.buildId !== compiledBuildId) ||
          compareVersions(remoteManifest.adminAppVersion, currentVersion) > 0)
    )

    const adminPublishedNewer = Boolean(
      settings.admin_update_published &&
        (isNativeApk
          ? publishedAdminCode > currentApkCode || compareVersions(publishedAdminVersion, currentVersion) > 0
          : compareVersions(publishedAdminVersion, currentVersion) > 0)
    )

    const latestVersion =
      remoteManifest && compareVersions(remoteManifest.adminAppVersion, publishedAdminVersion) > 0
        ? remoteManifest.adminAppVersion
        : publishedAdminVersion

    const updateTag = `admin:${isNativeApk ? 'apk' : 'pwa'}:${latestVersion}:${publishedAdminCode}:${remoteManifest?.buildId || ''}`
    const isMandatory = Boolean(settings.admin_update_mandatory) && adminPublishedNewer
    const rawShouldShow = Boolean(
      isNativeApk ? adminPublishedNewer : needSwRefresh || remoteAdminManifestNewer || adminPublishedNewer
    )
    const canDismiss = !isMandatory
    const shouldShow = rawShouldShow && (isMandatory || dismissedOptionalTag !== updateTag)

    return {
      target: 'admin',
      channel: isNativeApk ? 'apk' : 'pwa',
      shouldShow,
      isMandatory,
      blocksCoreFeatures: isMandatory,
      canDismiss,
      hasSwUpdate: !isNativeApk && needSwRefresh,
      hasBuildManifestUpdate: remoteAdminManifestNewer,
      hasAdminPublishedUpdate: adminPublishedNewer,
      hasApkNoticeForWeb: false,
      currentVersion,
      currentApkCode,
      latestVersion,
      latestApkCode: publishedAdminCode,
      updateTag,
      title: settings.admin_update_title?.trim() || `Admin App নতুন ভার্সন পাওয়া গেছে (v${latestVersion})`,
      description:
        settings.admin_update_description?.trim() ||
        (isNativeApk
          ? 'নতুন Admin Android APK প্রকাশিত হয়েছে। নিচের লিংক থেকে APK ডাউনলোড করে আপডেট ইনস্টল করুন।'
          : 'Admin Control Center-এর নতুন সংস্করণ প্রস্তুত আছে। এখনই রিফ্রেশ করে আপডেট নিন।'),
      newFeatures: '',
      bugFixes: '',
      updateUrl: isNativeApk
        ? (settings.admin_apk_download_url || settings.admin_update_url || '').trim()
        : (settings.admin_update_url || '').trim(),
      apkDownloadUrl: (settings.admin_apk_download_url || '').trim(),
    }
  }

  // User App evaluation (strictly independent of Admin App)
  const currentWebVersion = normalizeVersion(input.installedAppVersion || USER_APP_VERSION)
  const currentApkVersion = normalizeVersion(input.installedApkVersion || USER_APP_VERSION)
  const currentApkCode = Math.max(1, Number(input.installedApkCode || USER_APK_VERSION_CODE) || 1)

  if (isNativeApk) {
    const publishedApkVersion = normalizeVersion(settings.apk_latest_version || currentApkVersion)
    const publishedApkCode = Math.max(1, Number(settings.apk_version_code || 1) || 1)
    const hasApkUpdate = Boolean(
      settings.apk_update_published &&
        (publishedApkCode > currentApkCode || compareVersions(publishedApkVersion, currentApkVersion) > 0)
    )
    const isMandatory = Boolean(settings.apk_update_mandatory) && hasApkUpdate
    const updateTag = `user:apk:${publishedApkVersion}:${publishedApkCode}`
    const canDismiss = !isMandatory
    const shouldShow = hasApkUpdate && (isMandatory || dismissedOptionalTag !== updateTag)

    return {
      target: 'user',
      channel: 'apk',
      shouldShow,
      isMandatory,
      blocksCoreFeatures: isMandatory,
      canDismiss,
      hasSwUpdate: false,
      hasBuildManifestUpdate: false,
      hasAdminPublishedUpdate: hasApkUpdate,
      hasApkNoticeForWeb: false,
      currentVersion: currentApkVersion,
      currentApkCode,
      latestVersion: publishedApkVersion,
      latestApkCode: publishedApkCode,
      updateTag,
      title: settings.apk_update_title?.trim() || `নতুন Android APK আপডেট (v${publishedApkVersion})`,
      description:
        settings.apk_update_description?.trim() ||
        'গুরুত্বপূর্ণ উন্নতি ও নিরাপত্তার জন্য নতুন APK ডাউনলোড করে ইনস্টল করুন। (শুধু ওয়েবসাইট ডিপ্লয় করলে APK স্বয়ংক্রিয়ভাবে আপডেট হয় না)',
      newFeatures: '',
      bugFixes: '',
      updateUrl: (settings.apk_download_url || '').trim(),
      apkDownloadUrl: (settings.apk_download_url || '').trim(),
    }
  }

  // Web / PWA evaluation
  const publishedPwaVersion = normalizeVersion(settings.pwa_latest_version || currentWebVersion)
  const remoteUserManifestNewer = Boolean(
    remoteManifest &&
      ((compiledBuildId && remoteManifest.buildId && remoteManifest.buildId !== compiledBuildId) ||
        compareVersions(remoteManifest.userAppVersion, currentWebVersion) > 0)
  )
  const hasAdminPwaUpdate = Boolean(
    settings.pwa_update_published && compareVersions(publishedPwaVersion, currentWebVersion) > 0
  )

  const latestVersion =
    remoteManifest && compareVersions(remoteManifest.userAppVersion, publishedPwaVersion) > 0
      ? remoteManifest.userAppVersion
      : publishedPwaVersion

  const hasApkNoticeForWeb = Boolean(
    settings.apk_update_published &&
      settings.apk_download_url?.trim() &&
      (Number(settings.apk_version_code || 1) > USER_APK_VERSION_CODE ||
        compareVersions(settings.apk_latest_version || '1.0.0', USER_APP_VERSION) > 0)
  )

  const updateTag = `user:pwa:${latestVersion}:${remoteManifest?.buildId || ''}`
  const isMandatory = Boolean(settings.pwa_update_mandatory) && hasAdminPwaUpdate
  const rawShouldShow = Boolean(needSwRefresh || remoteUserManifestNewer || hasAdminPwaUpdate)
  const canDismiss = !isMandatory
  const shouldShow = rawShouldShow && (isMandatory || dismissedOptionalTag !== updateTag)

  return {
    target: 'user',
    channel: 'pwa',
    shouldShow,
    isMandatory,
    blocksCoreFeatures: isMandatory,
    canDismiss,
    hasSwUpdate: needSwRefresh,
    hasBuildManifestUpdate: remoteUserManifestNewer,
    hasAdminPublishedUpdate: hasAdminPwaUpdate,
    hasApkNoticeForWeb,
    currentVersion: currentWebVersion,
    currentApkCode: USER_APK_VERSION_CODE,
    latestVersion,
    latestApkCode: Math.max(1, Number(settings.apk_version_code || 1) || 1),
    updateTag,
    title: settings.pwa_update_title?.trim() || `নতুন আপডেট পাওয়া গেছে (v${latestVersion})`,
    description:
      settings.pwa_update_description?.trim() ||
      'হাত খরচ অ্যাপের নতুন ভার্সন প্রকাশিত হয়েছে। নতুন ফিচার ও দ্রুত পারফরম্যান্সের জন্য আপডেট নিন।',
    newFeatures: settings.pwa_new_features?.trim() || '',
    bugFixes: settings.pwa_bug_fixes?.trim() || '',
    updateUrl: (settings.pwa_update_url || '').trim(),
    apkDownloadUrl: (settings.apk_download_url || '').trim(),
  }
}
