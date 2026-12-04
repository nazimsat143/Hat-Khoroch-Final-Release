export interface Profile {
  id: string
  full_name: string
  phone: string | null
  role: 'user' | 'admin'
  avatar_url?: string | null
  bio?: string | null
  referral_code?: string
  share_referral_identity?: boolean
  created_at?: string
  is_activated?: boolean
  is_banned?: boolean
}

export interface PublishedAppSettings {
  project_name: string
  project_version: string
  project_location: string
  project_mission: string
  app_logo_url: string
  app_icon_url: string
  app_tagline: string
  referral_poster_url: string
  referral_share_note: string
  bkash_number: string
  nagad_number: string
  rocket_number: string
  deposit_bkash_number: string
  deposit_nagad_number: string
  deposit_rocket_number: string
  gateway_mode: string
  activation_instruction_text: string
  telegram_url: string
  whatsapp_url: string
  apk_download_url: string
  developer_name: string
  developer_title: string
  developer_bio: string
  developer_email: string
  developer_photo_url: string
  developer_youtube_url: string
  developer_facebook_url: string
  developer_whatsapp_url: string
  developer_telegram_url: string
  developer_tiktok_url: string
  developer_website_url: string
  support_notice_text: string
  support_whatsapp_number: string
  support_telegram_username: string
  support_email: string
  support_phone: string
  footer_text: string
  footer_subtext: string
  pwa_latest_version: string
  pwa_update_title: string
  pwa_update_description: string
  pwa_new_features: string
  pwa_bug_fixes: string
  pwa_update_url: string
  pwa_update_mandatory: boolean
  pwa_update_published: boolean
  pwa_updated_at?: string
  apk_latest_version: string
  apk_version_code: number
  apk_update_title: string
  apk_update_description: string
  apk_update_mandatory: boolean
  apk_update_published: boolean
  apk_updated_at?: string
  admin_latest_version: string
  admin_apk_version_code: number
  admin_update_title: string
  admin_update_description: string
  admin_update_url: string
  admin_apk_download_url: string
  admin_update_mandatory: boolean
  admin_update_published: boolean
  admin_updated_at?: string
  updated_at?: string
}

export interface BusinessSettings {
  activation_fee_paisa: number
  referral_commission_paisa: number
  withdrawal_commission_percent: number
  minimum_withdrawal_paisa: number
  cashout_charge_per_thousand: number
  maintenance_mode: boolean
}

export interface Wallet {
  id?: string
  user_id: string
  available_balance: number
  pending_balance: number
  lifetime_earnings: number
  active_balance?: number // Main Balance from Add Money (used for account activation)
  refer_balance?: number  // Bonus Balance from referrals & approved promotional bonuses (withdrawable)
}

export interface ReferralRelationship {
  id: string
  referrer_id: string
  referred_id: string
  status: string
  created_at: string
}

export interface Transaction {
  id: string
  user_id: string
  amount: number
  balance_type: string
  transaction_type: string
  description: string
  created_at: string
}

export interface PaymentAccount {
  id: string
  user_id: string
  provider: 'bKash' | 'Nagad' | 'Rocket'
  account_number: string
  is_locked?: boolean
  bkash_number?: string | null
  nagad_number?: string | null
  rocket_number?: string | null
  updated_at?: string
}

export interface WithdrawalRequest {
  id: string
  user_id: string
  amount: number
  requested_amount?: number
  platform_commission_paisa?: number
  cashout_charge_paisa?: number
  balance_before_paisa?: number
  balance_after_paisa?: number
  tax_deduction?: number
  net_amount?: number
  provider: string
  account_number?: string
  status: string
  admin_note?: string
  created_at: string
}

export interface ReferralLeaderboardItem {
  rank: number
  user_id: string
  full_name: string
  phone_masked: string
  avatar_url?: string | null
  verified_count: number
  current_level?: number
  total_bonus_paisa: number
  is_current_user: boolean
}

export interface CampaignLeaderboardItem {
  rank: number
  user_id: string
  full_name: string
  avatar_url?: string | null
  verified_count: number
  is_current_user: boolean
  assigned_prize: string
  assigned_prize_paisa?: number
  assigned_gift_image_url?: string | null
  assigned_gift_description?: string | null
}

export interface CampaignPrizeSlot {
  rank: number
  prize: string
  amount_paisa?: number
  gift_name?: string
  gift_image_url?: string
  gift_description?: string
}

export interface ReferralCampaign {
  id: string
  campaign_number?: number
  title: string
  description: string
  campaign_type: 'monthly' | 'yearly' | 'custom' | 'special'
  prize_mode?: 'cash' | 'gift'
  total_prize_pool_paisa?: number
  end_mode?: 'target_only' | 'time_and_target' | 'time_only'
  start_time: string
  end_time: string | null
  status: 'draft' | 'active' | 'paused' | 'completed' | 'ended' | 'cancelled'
  prizes: CampaignPrizeSlot[]
  total_winners: number
  target_referrals?: number
  achieved_referrals?: number
  is_featured: boolean
  created_at: string
  created_by?: string
}

export interface CampaignGiftWinClaim {
  winner_id: string
  campaign_id: string
  campaign_number: number
  campaign_title: string
  rank: number
  referral_count: number
  gift_name: string
  gift_image_url?: string | null
  gift_description?: string
  claim_status: 'unclaimed' | 'claimed' | 'processing' | 'shipped' | 'delivered'
  shipping_note?: string
  won_at?: string
  delivery_full_name?: string | null
  delivery_phone?: string | null
  delivery_address?: string | null
  delivery_note?: string | null
}

export interface CampaignLiveState {
  campaign: ReferralCampaign | null
  community_active_referrals: number
  user_is_activated: boolean
  my_rank: number
  my_active_referrals: number
  leaderboard: CampaignLeaderboardItem[]
  upcoming_campaigns?: ReferralCampaign[]
  my_gift_wins?: CampaignGiftWinClaim[]
}

export interface CampaignWinner {
  id: string
  campaign_id: string
  campaign_number?: number
  campaign_title?: string
  target_referrals?: number
  achieved_referrals?: number
  prize_mode?: 'cash' | 'gift'
  total_prize_pool_paisa?: number
  end_mode?: 'target_only' | 'time_and_target' | 'time_only'
  user_id?: string | null
  rank: number
  winner_name?: string | null
  winner_avatar_url?: string | null
  referral_count: number
  prize_amount_paisa: number
  prize_description: string
  gift_name?: string | null
  gift_image_url?: string | null
  gift_description?: string | null
  claim_status?: 'unclaimed' | 'claimed' | 'processing' | 'shipped' | 'delivered'
  shipping_note?: string | null
  payout_status: 'pending' | 'paid' | 'delivered'
  payout_note?: string
  paid_at?: string
  won_at?: string
  created_at?: string
}

export type MediaPlatform = 'YouTube' | 'Facebook'

export interface PlatformCategory {
  id: string
  platform: MediaPlatform
  slug: string
  name: string
  description: string
  sort_order: number
  is_active: boolean
  created_at?: string
  updated_at?: string
}

export interface PlatformSettings {
  platform: MediaPlatform
  is_enabled: boolean
  auto_play_default: boolean
  countdown_seconds: number
  min_watch_seconds: number
  min_campaign_points: number
  max_campaign_points: number
  allow_campaign_creation: boolean
  require_link_verification: boolean
  placement_options: string[]
  policy_notice: string
  updated_at?: string
}

export interface PointRewardRule {
  id: string
  platform: MediaPlatform | 'Shared'
  rule_slug: string
  title: string
  description: string
  points_per_action: number
  min_watch_seconds: number
  daily_limit: number
  is_compliant: boolean
  is_active: boolean
}

export interface PlatformVideo {
  id: string
  platform: MediaPlatform
  category_id: string | null
  submitted_by?: string | null
  campaign_id?: string | null
  title: string
  description: string
  video_url: string
  video_external_id: string
  thumbnail_url: string
  channel_or_page_name: string
  duration_seconds: number
  min_watch_seconds: number
  points_reward: number
  is_verified: boolean
  verification_method: string
  verification_note?: string
  status: 'active' | 'paused' | 'pending_verification' | 'rejected' | 'removed'
  is_featured: boolean
  report_count: number
  created_at: string
  updated_at?: string
}

export interface VideoWatchSession {
  id: string
  user_id: string
  video_id: string
  platform: MediaPlatform
  watched_seconds: number
  required_seconds: number
  points_awarded: number
  status: 'started' | 'pending_review' | 'approved' | 'rejected' | 'fraud_flagged'
  started_at: string
  completed_at?: string | null
  reviewed_at?: string | null
  review_note?: string | null
  created_at: string
}

export interface UserPointWallet {
  user_id: string
  available_points: number
  pending_points: number
  used_points: number
  purchased_points: number
  lifetime_earned_points: number
  updated_at?: string
}

export interface PointTransaction {
  id: string
  user_id: string
  platform: MediaPlatform | 'Shared'
  tx_type:
    | 'watch_pending'
    | 'watch_approved'
    | 'watch_rejected'
    | 'package_purchase'
    | 'campaign_spend'
    | 'campaign_refund'
    | 'admin_adjustment'
  points_delta: number
  balance_bucket: 'available' | 'pending' | 'used' | 'purchased'
  description: string
  reference_id?: string | null
  created_at: string
}

export interface PointPackage {
  id: string
  name: string
  tagline: string
  points: number
  bonus_points: number
  price_paisa: number
  sort_order: number
  is_popular: boolean
  is_active: boolean
}

export interface CampaignBudget {
  campaign_id: string
  total_points: number
  used_points: number
  remaining_points: number
  refunded_points: number
  updated_at?: string
}

export interface CreatorCampaign {
  id: string
  user_id: string
  platform: MediaPlatform
  category_id: string | null
  campaign_name: string
  description: string
  video_url: string
  video_external_id: string
  verified_title: string
  verified_thumbnail_url: string
  verified_channel_or_page: string
  duration_days: number
  placement: string
  target_audience: string
  total_budget_points: number
  target_views?: number
  watch_duration_seconds?: number
  delivered_views?: number
  status: 'pending_approval' | 'running' | 'paused' | 'completed' | 'rejected' | 'cancelled'
  is_verified_link: boolean
  started_at?: string | null
  ends_at?: string | null
  created_at: string
  updated_at?: string
  campaign_budgets?: CampaignBudget | CampaignBudget[] | null
}

export interface MultiPlatformUserSummary {
  available_points: number
  pending_points: number
  used_points: number
  purchased_points: number
  lifetime_earned_points: number
  active_balance_paisa: number
  bonus_balance_paisa: number
  available_balance_paisa: number
  completed_tasks: number
  completed_watches: number
  total_campaigns: number
  running_campaigns: number
}

export interface ReferralLevelConfig {
  id: string
  level_number: number
  level_name: string
  lifetime_threshold: number
  extra_target: number
  bonus_paisa: number
  levelup_extra_enabled: boolean
  levelup_extra_percent: number
  is_active: boolean
  is_visible: boolean
  created_at?: string
  updated_at?: string
}

export interface ReferralLiveCampaignConfig {
  id?: string
  is_enabled: boolean
  is_active: boolean
  show_in_user_app: boolean
  is_live?: boolean
  title: string
  subtitle: string
  banner_url: string
  description: string
  rules_text: string
  updated_at?: string
}

export interface ReferralLevelTargetProgress {
  id: string
  level_number: number
  level_name: string
  target_required: number
  completed_referrals: number
  remaining_referrals?: number
  completion_percent?: number
  bonus_paisa: number
  levelup_extra_enabled?: boolean
  levelup_extra_percent?: number
  levelup_extra_quota?: number
  levelup_extra_used?: number
  status: 'active' | 'completed' | 'claimed' | 'expired'
  can_claim?: boolean
  started_at?: string | null
  completed_at?: string | null
  claimed_at?: string | null
  expired_at?: string | null
}

export interface ReferralLevelRoadmapNode {
  level_number: number
  level_name: string
  lifetime_threshold: number
  extra_target: number
  bonus_paisa: number
  levelup_extra_enabled: boolean
  levelup_extra_percent: number
  completed_referrals: number
  levelup_extra_used: number
  levelup_extra_quota: number
  progress_status: 'active' | 'completed' | 'claimed' | 'expired' | 'locked'
  roadmap_state: 'locked' | 'current' | 'completed_unclaimed' | 'claimed' | 'expired' | 'unlocked'
  can_claim: boolean
  claimed_at?: string | null
}

export interface ReferralLevelBonusClaim {
  id: string
  level_number: number
  level_name?: string
  amount_paisa: number
  target_required: number
  completed_referrals: number
  claimed_at: string
}

export interface ReferralLevelNextInfo {
  level_number: number
  level_name: string
  lifetime_threshold: number
  remaining_referrals: number
  progress_percent: number
}

export interface ReferralLevelCampaignState {
  overview: {
    total_referrals: number
    active_referrals: number
    inactive_referrals: number
    lifetime_active_referrals: number
    current_level: number
    current_level_name: string
    current_level_threshold: number
    referral_bonus_paisa: number
    next_level: ReferralLevelNextInfo | null
  }
  live_campaign: ReferralLiveCampaignConfig & { is_live: boolean }
  active_target: ReferralLevelTargetProgress | null
  previous_targets: ReferralLevelTargetProgress[]
  claimed_bonuses: ReferralLevelBonusClaim[]
  roadmap: ReferralLevelRoadmapNode[]
}

export interface AdminReferralMetrics {
  total_registered_users: number
  total_referrals: number
  total_active_referrals: number
  total_inactive_referrals: number
  total_referral_bonus_paid_paisa: number
  total_extra_campaign_bonus_paid_paisa: number
  total_campaign_claims: number
}

export interface AdminUserReferralSummary {
  user_id: string
  full_name: string
  phone?: string | null
  avatar_url?: string | null
  referral_code?: string | null
  total_referrals?: number
  active_referrals?: number
  inactive_referrals?: number
  current_level: number
  lifetime_active_referrals: number
  current_target_completed: number
  current_target_required: number
  current_target_status: string
  claimed_bonus_paisa: number
  pending_bonus_paisa: number
}

export interface AdminReferralActivity {
  id: string
  activity_type: 'referral_registered' | 'referral_activated' | 'level_bonus_claimed' | string
  actor_name: string
  target_name: string
  amount_paisa: number
  level_number?: number | null
  status: string
  created_at: string
}

export interface AdminReferralAuditLog {
  id: string
  entity_type: string
  entity_id: string
  action: string
  note: string
  created_at: string
  before_data?: Record<string, any> | null
  after_data?: Record<string, any> | null
}

export interface AdminReferralManagementDashboard {
  metrics: AdminReferralMetrics
  levels: ReferralLevelConfig[]
  live_campaign: ReferralLiveCampaignConfig
  level_distribution: Array<{ level_number: number; user_count: number }>
  top_referrers: AdminUserReferralSummary[]
  user_summaries: AdminUserReferralSummary[]
  recent_claims: Array<{
    id: string
    user_id: string
    full_name: string
    level_number: number
    amount_paisa: number
    target_required: number
    completed_referrals: number
    claimed_at: string
  }>
  recent_activities?: AdminReferralActivity[]
  audit_logs: AdminReferralAuditLog[]
}

export interface AdminUserReferralDetail {
  user: {
    id: string
    full_name: string
    phone?: string | null
    referral_code?: string | null
    is_activated: boolean
    is_banned: boolean
  }
  total_referrals?: number
  active_referrals?: number
  inactive_referrals?: number
  current_level: number
  lifetime_active_referrals: number
  current_target: ReferralLevelTargetProgress | null
  pending_bonus_paisa: number
  claimed_bonus_paisa: number
  targets: ReferralLevelTargetProgress[]
  claims: ReferralLevelBonusClaim[]
  referral_history: Array<{
    id: string
    referred_id: string
    referred_name: string
    is_activated: boolean
    status: string
    allocation_level?: number | null
    allocation_type?: string | null
    normal_bonus_paisa: number
    created_at: string
    activated_at?: string | null
  }>
  bonus_payment_history?: Array<{
    id: string
    payment_type: string
    title: string
    amount_paisa: number
    created_at: string
  }>
}

export interface AppNotification {
  id: string
  user_id: string
  title: string
  body: string
  category?: 'welcome' | 'referral' | 'withdrawal' | 'target' | 'deposit' | 'support' | 'campaign' | 'announcement' | 'direct' | 'system' | string
  is_read: boolean
  read_at?: string | null
  metadata?: Record<string, any> | null
  created_at: string
}

export interface NotificationCampaign {
  id: string
  target_mode: 'all' | 'selected'
  target_user_ids: string[]
  title: string
  body: string
  scheduled_at?: string | null
  status: 'scheduled' | 'sent' | 'cancelled'
  sent_at?: string | null
  sent_count: number
  created_by?: string | null
  created_at: string
}
