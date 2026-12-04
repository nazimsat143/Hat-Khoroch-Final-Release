import { useEffect, useState, useMemo } from 'react'
import { 
  TrendingUp, Users, Trophy, BarChart3, MoreHorizontal, Menu, X, Bell, 
  ShieldCheck, CheckCircle2, AlertCircle, Lock, Mail, Eye, EyeOff, 
  ChevronRight, Download, Plus, Edit, Trash2, Play, Pause, RefreshCw, 
  Search, Filter, Phone, ArrowRight, ArrowLeft, Copy, Check, ExternalLink, 
  LogOut, Crown, Gift, Wallet, CreditCard, Banknote, Smartphone, Settings, 
  HelpCircle, Sparkles, Upload, ShieldAlert,
  Send, Award, Clock, PlusCircle, Target, Calendar,
  Home, User, UserCheck, Star, MessageCircle, Globe, Headphones, Share2, KeyRound,
  QrCode, Rocket, Activity, Image as ImageIcon, Tv, Video, Package, Truck, MapPin
} from 'lucide-react'
import QRCode from 'qrcode'
import { Link, useNavigate } from 'react-router-dom'
import { adminSupabase as supabase } from '../lib/supabase'
import { SETTINGS_SYNC_CHANNEL, useAppSettings } from '../context/AppSettingsContext'
import {
  ADMIN_APK_VERSION_CODE,
  ADMIN_APP_VERSION,
  CURRENT_APP_VERSION,
  USER_APK_VERSION_CODE,
  USER_APP_VERSION,
} from '../lib/pwa'
import { dispatchManualUpdateCheck } from '../components/common/PWAUpdateManager'
import { buildReferralDeepLink, isValidApkDownloadUrl } from '../lib/referralAttribution'
import { DEFAULT_REFERRAL_SHARE_NOTE } from '../lib/referralShare'
import { getStoredWithdrawalBreakdown } from '../lib/withdrawalMath'
import { notifyUserWalletSync } from '../lib/walletSync'
import { triggerDirectFileDownload } from '../lib/downloadZip'
import {
  PlatformAdminView,
  SharedPointManagementView,
  UserActivityManagementView,
} from '../components/admin/AdminMultiPlatformViews'
import ReferralGrowthChart from '../components/admin/ReferralGrowthChart'
import AdminReferralManagementHub from '../components/admin/AdminReferralManagementHub'
import AdminLiveFinancialOverview from '../components/admin/AdminLiveFinancialOverview'
import AdminDiagnosticRefreshCenter from '../components/admin/AdminDiagnosticRefreshCenter'
import { SOFT_DATA_REFRESH_EVENT } from '../lib/globalRefresh'
import { formatDepositErrorMessage } from '../lib/depositUtils'
import {
  computeFallbackFinancialOverview,
  mapRpcToFinancialMetrics,
  type AdminLiveFinancialMetrics,
} from '../lib/adminFinancialOverview'
import type {
  CreatorCampaign,
  NotificationCampaign,
  PlatformCategory,
  PlatformSettings,
  PlatformVideo,
  PointPackage,
  PointRewardRule,
  PointTransaction,
  UserPointWallet,
  VideoWatchSession,
} from '../types'

const BN_DIGITS: Record<string, string> = {
  '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4',
  '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9',
}

function normalizePin4(raw: string): string {
  return raw.replace(/[০-৯]/g, d => BN_DIGITS[d] || d).replace(/\D/g, '').slice(0, 4)
}

function toLocalDateTimeInput(val?: string | Date | null): string {
  const d = val ? new Date(val) : new Date()
  if (Number.isNaN(d.getTime())) return new Date().toISOString().slice(0, 16)
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function computeAutoSplitAmounts(poolTakaRaw: number, winnersCountRaw: number, splitType: 'weighted' | 'equal' = 'weighted'): string[] {
  const count = Math.max(1, Math.min(50, Math.floor(winnersCountRaw || 1)))
  const pool = Math.max(0, Math.round(poolTakaRaw || 0))
  if (pool === 0) return Array.from({ length: count }, () => '0')
  if (count === 1) return [String(pool)]

  if (splitType === 'equal') {
    const base = Math.floor(pool / count)
    const remainder = pool - base * count
    return Array.from({ length: count }, (_, idx) => String(idx === 0 ? base + remainder : base))
  }

  // Weighted split: #1 gets highest share, descending cleanly to #N, summing 100% to pool
  const totalWeight = (count * (count + 1)) / 2
  const amounts = new Array<number>(count).fill(0)
  const stepUnit = pool >= count * 200 ? 50 : pool >= count * 40 ? 10 : 1
  let lowerSum = 0
  for (let idx = count - 1; idx >= 1; idx--) {
    const weight = count - idx
    const raw = (pool * weight) / totalWeight
    const rounded = Math.max(0, Math.round(raw / stepUnit) * stepUnit)
    amounts[idx] = rounded
    lowerSum += rounded
  }
  if (lowerSum > pool) {
    // Fallback exact floor if rounding overshoots
    let exactLower = 0
    for (let idx = count - 1; idx >= 1; idx--) {
      const weight = count - idx
      const val = Math.floor((pool * weight) / totalWeight)
      amounts[idx] = val
      exactLower += val
    }
    amounts[0] = Math.max(0, pool - exactLower)
  } else {
    amounts[0] = pool - lowerSum
  }
  return amounts.map(String)
}

const ADMIN_VERIFIED_UID_KEY = 'hat_khoroch_admin_verified_uid'

function writeAdminPref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.setItem(key, value)
  } catch {
    // ignore
  }
}

function clearAdminPref(key: string): void {
  try {
    window.localStorage.removeItem(key)
  } catch {
    // ignore
  }
  try {
    window.sessionStorage.removeItem(key)
  } catch {
    // ignore
  }
}

type Tab = 
  | 'dashboard' 
  | 'users' 
  | 'campaigns' 
  | 'reports' 
  | 'settings' 
  | 'activation' 
  | 'withdrawals' 
  | 'wallets' 
  | 'ledger' 
  | 'support' 
  | 'notifications'
  | 'leaderboard'
  | 'branding'
  | 'about'
  | 'developer'
  | 'social'
  | 'deposits'
  | 'tasks'
  | 'worker_management'
  | 'owner_management'
  | 'task_config'
  | 'youtube_admin'
  | 'facebook_admin'
  | 'point_admin'
  | 'user_activity_admin'
  | 'distribution'
  | 'updates'
  | 'diagnostics'

type Row = Record<string, any>

const money = (paisa: number) => `৳${(Number(paisa || 0) / 100).toLocaleString('bn-BD', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`

function isMissingRpcError(err: any): boolean {
  const msg = String(err?.message || '')
  return (
    err?.code === 'PGRST202' ||
    err?.code === '42883' ||
    /could not find the function/i.test(msg) ||
    /function\s+[^\n]*does not exist/i.test(msg)
  )
}

function isLegacyColumnRpcError(err: any): boolean {
  const msg = String(err?.message || '')
  return (
    err?.code === '42703' ||
    err?.code === 'PGRST204' ||
    /column\s+[^\n]*does not exist/i.test(msg) ||
    /could not find the ['"]?[^'"]+['"]? column/i.test(msg)
  )
}

const DEPOSIT_FIX_SQL = `-- Hat Khoroch Deposit System Security & Approve Fix SQL (Fixes 42703 missing columns)
grant usage on schema public to anon, authenticated;

create table if not exists public.deposit_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_paisa bigint not null check (amount_paisa > 0),
  provider text not null check (provider in ('bKash', 'Nagad', 'Rocket')),
  sender_number text not null,
  trx_id text not null,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  admin_note text,
  reviewed_at timestamptz,
  reviewer_id uuid references public.profiles(id),
  created_at timestamptz not null default now()
);

alter table public.deposit_requests add column if not exists admin_note text;
alter table public.deposit_requests add column if not exists reviewed_at timestamptz;
alter table public.deposit_requests add column if not exists reviewer_id uuid references public.profiles(id);
create unique index if not exists deposit_requests_trx_id_unique on public.deposit_requests (lower(trx_id));
create index if not exists deposit_requests_user_created_idx on public.deposit_requests (user_id, created_at desc);
create index if not exists deposit_requests_status_idx on public.deposit_requests (status, created_at desc);

alter table public.activation_requests add column if not exists admin_note text;
alter table public.activation_requests add column if not exists reviewed_at timestamptz;
alter table public.activation_requests add column if not exists reviewer_id uuid references public.profiles(id);

alter table public.profiles add column if not exists updated_at timestamptz not null default now();
alter table public.referral_relationships add column if not exists activated_at timestamptz;
alter table public.app_business_settings add column if not exists activation_fee_paisa bigint not null default 10000;
alter table public.app_business_settings add column if not exists referral_commission_paisa bigint not null default 7500;

do $$
begin
  if to_regclass('public.referral_commissions') is not null then
    alter table public.referral_commissions add column if not exists credited_at timestamptz default now();
  end if;
  if to_regclass('public.referral_campaigns') is not null then
    alter table public.referral_campaigns add column if not exists end_mode text not null default 'target_only';
    alter table public.referral_campaigns add column if not exists target_referrals integer;
  end if;
end $$;

alter table public.wallets add column if not exists active_balance bigint not null default 0;
alter table public.wallets add column if not exists refer_balance bigint not null default 0;
alter table public.wallets add column if not exists lifetime_earnings bigint not null default 0;
alter table public.wallets add column if not exists updated_at timestamptz not null default now();

alter table public.notifications add column if not exists category text not null default 'system';
alter table public.notifications add column if not exists read_at timestamptz;
alter table public.notifications add column if not exists metadata jsonb not null default '{}'::jsonb;
alter table public.notifications add column if not exists dedup_key text;
create unique index if not exists notifications_user_dedup_key_unique on public.notifications (user_id, dedup_key) where dedup_key is not null;

alter table public.transaction_ledger drop constraint if exists transaction_ledger_transaction_type_check;
alter table public.transaction_ledger add constraint transaction_ledger_transaction_type_check
  check (transaction_type in ('task_reward','task_pending','task_pending_reversal','task_budget_reserve','task_budget_refund','referral_commission','withdrawal','withdrawal_reversal','admin_adjustment','deposit','activation','point_purchase'));

alter table public.deposit_requests enable row level security;
revoke all on table public.deposit_requests from public, anon;
revoke update, delete, truncate on table public.deposit_requests from authenticated;
grant select, insert on table public.deposit_requests to authenticated;

drop policy if exists deposit_select_own on public.deposit_requests;
create policy deposit_select_own on public.deposit_requests for select using (user_id = auth.uid());

drop policy if exists deposit_insert_own on public.deposit_requests;
create policy deposit_insert_own on public.deposit_requests for insert
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and reviewed_at is null
    and reviewer_id is null
    and admin_note is null
    and amount_paisa > 0
  );

drop policy if exists admin_all_deposit_requests on public.deposit_requests;
drop policy if exists admin_select_deposit_requests on public.deposit_requests;
create policy admin_select_deposit_requests on public.deposit_requests for select using (public.is_admin());

create or replace function public.format_taka_from_paisa(p_paisa bigint)
returns text
language sql
immutable
as $$
  select case
    when (coalesce(p_paisa, 0) % 100) = 0 then (coalesce(p_paisa, 0) / 100)::text
    else trim(trailing '0' from trim(trailing '.' from to_char(coalesce(p_paisa, 0)::numeric / 100, 'FM9999999990.00')))
  end;
$$;

create or replace function public.admin_review_deposit_request(
  p_request_id uuid,
  p_approved boolean,
  p_admin_note text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_req public.deposit_requests%rowtype;
  v_prof public.profiles%rowtype;
  v_wallet public.wallets%rowtype;
  v_idem text;
  v_act_idem text;
  v_fee bigint := 10000;
  v_new_active bigint := 0;
  v_new_avail bigint := 0;
  v_auto_activated boolean := false;
  v_note text;
begin
  if not public.is_admin() then raise exception 'admin_required'; end if;
  if p_request_id is null or p_approved is null then raise exception 'request_not_found'; end if;
  select * into v_req from public.deposit_requests where id = p_request_id for update;
  if not found then raise exception 'request_not_found'; end if;
  if v_req.status <> 'pending' then raise exception 'request_already_processed'; end if;
  if coalesce(v_req.amount_paisa, 0) <= 0 then raise exception 'invalid_deposit_amount'; end if;
  v_idem := 'deposit:' || v_req.id::text;
  v_note := nullif(trim(coalesce(p_admin_note, '')), '');
  if p_approved then
    if exists (select 1 from public.transaction_ledger where idempotency_key = v_idem) then
      raise exception 'deposit_already_credited';
    end if;
    insert into public.wallets (user_id, available_balance, active_balance, refer_balance)
    values (v_req.user_id, v_req.amount_paisa, v_req.amount_paisa, 0)
    on conflict (user_id) do update
    set available_balance = coalesce(public.wallets.available_balance, 0) + v_req.amount_paisa,
        active_balance = coalesce(public.wallets.active_balance, 0) + v_req.amount_paisa,
        updated_at = now();
    update public.deposit_requests
    set status = 'approved', reviewed_at = now(), reviewer_id = auth.uid(),
        admin_note = left(coalesce(v_note, 'Approved & Paid by Admin'), 500)
    where id = p_request_id;
    insert into public.transaction_ledger (user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key)
    values (v_req.user_id, v_req.amount_paisa, 'available', 'deposit',
            'ডিপোজিট / অ্যাড মানি ক্রেডিট (' || coalesce(v_req.provider, 'Payment') || ' - ' || coalesce(v_req.trx_id, '') || ')', v_req.id, v_idem);

    select * into v_prof from public.profiles where id = v_req.user_id for update;
    select * into v_wallet from public.wallets where user_id = v_req.user_id for update;
    select coalesce(activation_fee_paisa, 10000) into v_fee from public.app_business_settings where id = 'primary';
    v_fee := coalesce(v_fee, 10000);
    v_act_idem := 'activation:' || v_req.user_id::text;

    if v_prof.id is not null
       and coalesce(v_prof.is_activated, false) = false
       and coalesce(v_prof.is_banned, false) = false
       and coalesce(v_wallet.active_balance, 0) >= v_fee
       and not exists (select 1 from public.transaction_ledger where idempotency_key = v_act_idem) then
      v_new_active := greatest(0, coalesce(v_wallet.active_balance, 0) - v_fee);
      v_new_avail := v_new_active + coalesce(v_wallet.refer_balance, 0);
      update public.wallets set active_balance = v_new_active, available_balance = v_new_avail, updated_at = now() where user_id = v_req.user_id;
      update public.profiles set is_activated = true, updated_at = now() where id = v_req.user_id;
      update public.activation_requests set status = 'approved', reviewed_at = now(), reviewer_id = auth.uid(), admin_note = 'অ্যাড মানি অনুমোদনে স্বয়ংক্রিয়ভাবে সক্রিয় হয়েছে' where user_id = v_req.user_id and status = 'pending';
      insert into public.transaction_ledger (user_id, amount, balance_type, transaction_type, description, reference_id, idempotency_key)
      values (v_req.user_id, -v_fee, 'available', 'activation', 'অ্যাড মানি থেকে স্বয়ংক্রিয় অ্যাকাউন্ট অ্যাক্টিভেশন ফি', v_req.id, v_act_idem)
      on conflict (idempotency_key) do nothing;
      v_auto_activated := true;
    end if;

    if v_auto_activated then
      insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
      values (v_req.user_id, 'স্বাগতম! অ্যাড মানি সফল ও অ্যাকাউন্ট সক্রিয় হয়েছে',
              'আপনার ৳' || public.format_taka_from_paisa(v_req.amount_paisa) || ' অ্যাড মানি সফল হয়েছে এবং ৳' || public.format_taka_from_paisa(v_fee) || ' ফি পরিশোধে আপনার অ্যাকাউন্ট সক্রিয় হয়েছে।',
              'activation', jsonb_build_object('deposit_id', v_req.id, 'amount_paisa', v_req.amount_paisa, 'fee_paisa', v_fee),
              'welcome-activation:' || v_req.user_id::text)
      on conflict (user_id, dedup_key) where dedup_key is not null do update
      set title = excluded.title, body = excluded.body, created_at = now();
    else
      insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
      values (v_req.user_id, 'ডিপোজিট সফল হয়েছে',
              'আপনার ৳' || public.format_taka_from_paisa(v_req.amount_paisa) || ' ডিপোজিট সফলভাবে মূল ব্যালেন্সে যুক্ত করা হয়েছে।',
              'deposit', jsonb_build_object('deposit_id', v_req.id, 'amount_paisa', v_req.amount_paisa),
              'deposit-approved:' || v_req.id::text)
      on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
    end if;
  else
    update public.deposit_requests
    set status = 'rejected', reviewed_at = now(), reviewer_id = auth.uid(),
        admin_note = left(coalesce(v_note, 'Rejected by Admin'), 500)
    where id = p_request_id;
    insert into public.notifications (user_id, title, body, category, metadata, dedup_key)
    values (v_req.user_id, 'ডিপোজিট বাতিল হয়েছে',
            'আপনার ৳' || public.format_taka_from_paisa(v_req.amount_paisa) || ' ডিপোজিট অনুরোধ বাতিল করা হয়েছে। কারণ: ' || coalesce(v_note, 'যাচাই করা যায়নি বা ভুল TrxID'),
            'deposit', jsonb_build_object('deposit_id', v_req.id, 'amount_paisa', v_req.amount_paisa),
            'deposit-rejected:' || v_req.id::text)
    on conflict (user_id, dedup_key) where dedup_key is not null do nothing;
  end if;
end;
$$;

revoke all on function public.admin_review_deposit_request(uuid, boolean, text) from public, anon;
grant execute on function public.admin_review_deposit_request(uuid, boolean, text) to authenticated;
notify pgrst, 'reload schema';`

// Official High-Resolution App Crest Logo Component (matching official branding)
function AppCrestLogo({ size = 88, className = "", logoUrl }: { size?: number; className?: string; logoUrl?: string }) {
  return (
    <div
      className={`relative flex items-center justify-center shrink-0 overflow-hidden rounded-[26%] p-1 border-2 border-cyan-400/80 bg-[#020a24] shadow-[0_0_30px_rgba(0,229,255,0.45)] ${className}`}
      style={{ width: size, height: size }}
    >
      <div className="absolute inset-0 rounded-[26%] bg-cyan-400/15 blur-lg animate-pulse pointer-events-none" />
      <img
        src={logoUrl || '/icons/hat-khoroch-approved-logo.png'}
        alt="হাত খরচ"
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
        className="relative z-10 h-full w-full rounded-[20%] object-contain drop-shadow-[0_4px_10px_rgba(0,0,0,0.6)]"
      />
    </div>
  )
}

export default function AdminApp() {
  const navigate = useNavigate()
  const { settings, businessSettings, refreshSettings, applyLocalSettingsPatch } = useAppSettings()
  const isAdminApkFlavor = import.meta.env.VITE_APP_FLAVOR === 'admin'
  const openUserApp = () => {
    if (isAdminApkFlavor) {
      const targetUrl = /^https?:\/\//i.test(settings?.developer_website_url || '')
        ? settings.developer_website_url
        : 'https://hatkhoroch.netlify.app'
      const anchor = document.createElement('a')
      anchor.href = targetUrl
      anchor.target = '_blank'
      anchor.rel = 'noopener noreferrer'
      document.body.appendChild(anchor)
      anchor.click()
      document.body.removeChild(anchor)
      return
    }
    navigate('/')
  }
  const [tab, setTab] = useState<Tab>('dashboard')
  const [adminUser, setAdminUser] = useState<any>(null)
  const [adminProfile, setAdminProfile] = useState<Row | null>(null)
  const [authLoading, setAuthLoading] = useState(true)
  const [drawerOpen, setDrawerOpen] = useState(false)

  // Admin Auth form state (Login / Sign Up / Reset with 4-Digit Backup PIN)
  const [adminAuthMode, setAdminAuthMode] = useState<'login' | 'signup' | 'forgot'>('login')
  const [loginIdentifier, setLoginIdentifier] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [adminConfirmPassword, setAdminConfirmPassword] = useState('')
  const [adminBackupPin, setAdminBackupPin] = useState('')
  const [adminNewPassword, setAdminNewPassword] = useState('')
  const [adminNewPasswordConfirm, setAdminNewPasswordConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [showAdminPin, setShowAdminPin] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [authSuccessNotice, setAuthSuccessNotice] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [showAdminRecoveryHelp, setShowAdminRecoveryHelp] = useState(false)
  const [resetBusy, setResetBusy] = useState(false)
  const [resetNotice, setResetNotice] = useState('')
  const [copiedAdminSql, setCopiedAdminSql] = useState(false)
  const [settingsBackupPin, setSettingsBackupPin] = useState('')
  const [savingSettingsPin, setSavingSettingsPin] = useState(false)

  // Centralized Notification Management state
  const [notifMode, setNotifMode] = useState<'all' | 'selected'>('all')
  const [notifSendTiming, setNotifSendTiming] = useState<'now' | 'scheduled'>('now')
  const [notifScheduledAt, setNotifScheduledAt] = useState(() => {
    const d = new Date(Date.now() + 30 * 60 * 1000)
    return toLocalDateTimeInput(d)
  })
  const [notifSelectedUserIds, setNotifSelectedUserIds] = useState<string[]>([])
  const [notifUserSearch, setNotifUserSearch] = useState('')
  const [notifTitle, setNotifTitle] = useState('')
  const [notifBody, setNotifBody] = useState('')
  const [notifBusy, setNotifBusy] = useState(false)
  const [notifCampaigns, setNotifCampaigns] = useState<NotificationCampaign[]>([])

  // Data state
  const [users, setUsers] = useState<Row[]>([])
  const [withdrawals, setWithdrawals] = useState<Row[]>([])
  const [activations, setActivations] = useState<Row[]>([])
  const [referrals, setReferrals] = useState<Row[]>([])
  const [refHubRefreshTick, setRefHubRefreshTick] = useState(0)
  const [referralAttributions, setReferralAttributions] = useState<Row[]>([])
  const [copiedRefUserId, setCopiedRefUserId] = useState('')
  const [commissions, setCommissions] = useState<Row[]>([])
  const [tickets, setTickets] = useState<Row[]>([])
  const [campaigns, setCampaigns] = useState<Row[]>([])
  const [campaignWinners, setCampaignWinners] = useState<Row[]>([])
  const [giftClaims, setGiftClaims] = useState<Row[]>([])
  const [giftClaimShippingNotes, setGiftClaimShippingNotes] = useState<Record<string, string>>({})
  const [platformCategories, setPlatformCategories] = useState<PlatformCategory[]>([])
  const [platformSettingsList, setPlatformSettingsList] = useState<PlatformSettings[]>([])
  const [pointRewardRules, setPointRewardRules] = useState<PointRewardRule[]>([])
  const [platformVideos, setPlatformVideos] = useState<PlatformVideo[]>([])
  const [videoWatchSessions, setVideoWatchSessions] = useState<VideoWatchSession[]>([])
  const [userPointWallets, setUserPointWallets] = useState<UserPointWallet[]>([])
  const [pointTransactions, setPointTransactions] = useState<PointTransaction[]>([])
  const [pointPackages, setPointPackages] = useState<PointPackage[]>([])
  const [creatorCampaigns, setCreatorCampaigns] = useState<CreatorCampaign[]>([])
  const [videoReports, setVideoReports] = useState<Row[]>([])
  const [multiPlatformAuditLogs, setMultiPlatformAuditLogs] = useState<Row[]>([])
  const [walletsList, setWalletsList] = useState<Row[]>([])
  const [paymentAccountsList, setPaymentAccountsList] = useState<Row[]>([])
  const [copiedWithdrawNumber, setCopiedWithdrawNumber] = useState('')
  const [copiedWithdrawAmount, setCopiedWithdrawAmount] = useState('')
  const [ledgerList, setLedgerList] = useState<Row[]>([])
  const [walletSearch, setWalletSearch] = useState('')
  const [ticketReplies, setTicketReplies] = useState<Record<string, string>>({})
  const [qrDataUrl, setQrDataUrl] = useState('')

  // Settings state
  const [telegram, setTelegram] = useState('')
  const [whatsapp, setWhatsapp] = useState('')
  const [apkUrl, setApkUrl] = useState('')
  const [bkashNumber, setBkashNumber] = useState('')
  const [nagadNumber, setNagadNumber] = useState('')
  const [rocketNumber, setRocketNumber] = useState('')
  const [depositBkashNumber, setDepositBkashNumber] = useState('')
  const [depositNagadNumber, setDepositNagadNumber] = useState('')
  const [depositRocketNumber, setDepositRocketNumber] = useState('')
  const [deposits, setDeposits] = useState<Row[]>([])
  const [depositStatusFilter, setDepositStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all')
  const [gatewayMode, setGatewayMode] = useState('personal')
  const [activationFee, setActivationFee] = useState('100')
  const [referralCommission, setReferralCommission] = useState('75')
  const [withdrawalPercent, setWithdrawalPercent] = useState('25')
  const [minimumWithdrawal, setMinimumWithdrawal] = useState('100')
  const [cashoutCharge, setCashoutCharge] = useState('18.50')
  const [instructionText, setInstructionText] = useState('সতর্কতা: এই নম্বরে কেবল Send Money অথবা Cash-out করুন। পেমেন্ট শেষে TrxID সংরক্ষণ করুন ও নিচে লিখুন।')
  
  // Developer profile & branding state
  const [devName, setDevName] = useState('মোঃ নাজিম হোসেন')
  const [devTitle, setDevTitle] = useState('প্রতিষ্ঠাতা ও প্রধান ডেভেলপার')
  const [devBio, setDevBio] = useState('আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা। আমার লক্ষ্য হলো— সবার জন্য একটি নিরাপদ, সহজ এবং বিশ্বাসযোগ্য আয়ের প্ল্যাটফর্ম তৈরি করা।\n\nআপনাদের ভালোবাসাই আমাদের অনুপ্রেরণা!\n✍️ — Md Nazim Hossain')
  const [devEmail, setDevEmail] = useState('')
  const [devPhoto, setDevPhoto] = useState('/assets/aistudio/developer_hero_card.png')
  const [devPhotoUploading, setDevPhotoUploading] = useState(false)
  const [devYoutube, setDevYoutube] = useState('https://youtube.com')
  const [devFacebook, setDevFacebook] = useState('https://facebook.com')
  const [devWhatsapp, setDevWhatsapp] = useState('+880 1717 234567')
  const [devTelegram, setDevTelegram] = useState('https://t.me/HatKhorochOfficial')
  const [devTiktok, setDevTiktok] = useState('https://tiktok.com/@hatkhoroch')
  const [devWebsite, setDevWebsite] = useState('https://pocket-money-pro.netlify.app')
  const [projectName, setProjectName] = useState('হাত খরচ')
  const [projectVersion, setProjectVersion] = useState('v1.0.0')
  const [projectLocation, setProjectLocation] = useState('Bangladesh')
  const [projectMission, setProjectMission] = useState('কাজ করুন, শিখুন, আয় করুন')
  const [supportNotice, setSupportNotice] = useState('কোনো সমস্যা? এখানে ক্লিক করে সরাসরি সাহায্য নিন।')
  const [supportWhatsapp, setSupportWhatsapp] = useState('+880 1717 234567')
  const [supportTelegram, setSupportTelegram] = useState('@HatKhorochSupport')
  const [supportEmail, setSupportEmail] = useState('')
  const [supportPhone, setSupportPhone] = useState('')
  const [footerText, setFooterText] = useState('হাত খরচ • Pocket Money')
  const [footerSubtext, setFooterSubtext] = useState('স্মার্ট অ্যাপ, স্মার্ট উপার্জন!')
  const [appLogoUrl, setAppLogoUrl] = useState('')
  const [appIconUrl, setAppIconUrl] = useState('')
  const [appTagline, setAppTagline] = useState('কাজ করুন, শিখুন, আয় করুন')
  const [appLogoUploading, setAppLogoUploading] = useState(false)
  const [referralPosterUrl, setReferralPosterUrl] = useState('/icons/referral-banner-hero.jpg')
  const [referralPosterUploading, setReferralPosterUploading] = useState(false)
  const [referralShareNote, setReferralShareNote] = useState(DEFAULT_REFERRAL_SHARE_NOTE)

  // User PWA Release & Update Publisher state
  const [pwaLatestVersion, setPwaLatestVersion] = useState(USER_APP_VERSION)
  const [pwaUpdateTitle, setPwaUpdateTitle] = useState('')
  const [pwaUpdateDesc, setPwaUpdateDesc] = useState('')
  const [pwaNewFeatures, setPwaNewFeatures] = useState('')
  const [pwaBugFixes, setPwaBugFixes] = useState('')
  const [pwaUpdateUrl, setPwaUpdateUrl] = useState('')
  const [pwaUpdateMandatory, setPwaUpdateMandatory] = useState(false)
  const [pwaUpdatePublished, setPwaUpdatePublished] = useState(false)

  // User Native APK Release & Update Publisher state
  const [apkLatestVersion, setApkLatestVersion] = useState(USER_APP_VERSION)
  const [apkVersionCode, setApkVersionCode] = useState(String(USER_APK_VERSION_CODE))
  const [apkUpdateTitle, setApkUpdateTitle] = useState('')
  const [apkUpdateDesc, setApkUpdateDesc] = useState('')
  const [apkUpdateMandatory, setApkUpdateMandatory] = useState(false)
  const [apkUpdatePublished, setApkUpdatePublished] = useState(false)

  // Separate Admin App Release & Update Publisher state
  const [adminLatestVersion, setAdminLatestVersion] = useState(ADMIN_APP_VERSION)
  const [adminApkVersionCode, setAdminApkVersionCode] = useState(String(ADMIN_APK_VERSION_CODE))
  const [adminUpdateTitle, setAdminUpdateTitle] = useState('')
  const [adminUpdateDesc, setAdminUpdateDesc] = useState('')
  const [adminUpdateUrl, setAdminUpdateUrl] = useState('')
  const [adminApkDownloadUrl, setAdminApkDownloadUrl] = useState('')
  const [adminUpdateMandatory, setAdminUpdateMandatory] = useState(false)
  const [adminUpdatePublished, setAdminUpdatePublished] = useState(false)

  // Toggles for App Settings (Screen 8)
  const [maintenanceMode, setMaintenanceMode] = useState(false)
  const [showCampaignToggle, setShowCampaignToggle] = useState(true)

  // Campaigns & Modals state
  const [activeCampaignFilter, setActiveCampaignFilter] = useState<'active' | 'upcoming' | 'history'>('active')
  const [campaignModeFilter, setCampaignModeFilter] = useState<'all' | 'cash' | 'gift'>('all')
  const [editingCampaign, setEditingCampaign] = useState<Row | null>(null)
  const [campaignToDelete, setCampaignToDelete] = useState<Row | null>(null)
  const [campLifecycle, setCampLifecycle] = useState<'live' | 'past'>('live')
  const [campPrizeMode, setCampPrizeMode] = useState<'cash' | 'gift'>('cash')
  const [campTotalPoolTaka, setCampTotalPoolTaka] = useState('10000')
  const [campEndMode, setCampEndMode] = useState<'target_only' | 'time_and_target' | 'time_only'>('target_only')
  const [campNumber, setCampNumber] = useState('1')
  const [campTitle, setCampTitle] = useState('')
  const [campDesc, setCampDesc] = useState('')
  const [campType, setCampType] = useState<'monthly' | 'yearly' | 'custom' | 'special'>('monthly')
  const [campTargetRefs, setCampTargetRefs] = useState('1000')
  const [campAchievedRefs, setCampAchievedRefs] = useState('0')
  const [campWinnersCount, setCampWinnersCount] = useState<number>(3)
  const [campStart, setCampStart] = useState(() => toLocalDateTimeInput())
  const [campEnd, setCampEnd] = useState(() => {
    const d = new Date()
    d.setMonth(d.getMonth() + 1)
    return toLocalDateTimeInput(d)
  })
  const [campGiftUploadingRank, setCampGiftUploadingRank] = useState<number | null>(null)
  const [campPrizes, setCampPrizes] = useState<
    Array<{
      rank: number
      amount: string
      label: string
      giftName: string
      giftImageUrl: string
      giftDescription: string
    }>
  >([
    { rank: 1, amount: '5000', label: '', giftName: '', giftImageUrl: '', giftDescription: '' },
    { rank: 2, amount: '3350', label: '', giftName: '', giftImageUrl: '', giftDescription: '' },
    { rank: 3, amount: '1650', label: '', giftName: '', giftImageUrl: '', giftDescription: '' },
  ])
  const [campLiveState, setCampLiveState] = useState<{
    campaignId: string | null
    communityActiveReferrals: number
    leaderboard: Array<{
      rank: number
      user_id: string
      full_name: string
      avatar_url?: string | null
      verified_count: number
      assigned_prize?: string
      assigned_prize_paisa?: number
    }>
  }>({ campaignId: null, communityActiveReferrals: 0, leaderboard: [] })

  // Campaign Winner Add/Edit Modal state
  const [editingWinner, setEditingWinner] = useState<Row | null>(null)
  const [winnerCampaignId, setWinnerCampaignId] = useState('')
  const [winnerUserId, setWinnerUserId] = useState('')
  const [winnerName, setWinnerName] = useState('')
  const [winnerAvatarUrl, setWinnerAvatarUrl] = useState('')
  const [winnerRank, setWinnerRank] = useState('1')
  const [winnerRefCount, setWinnerRefCount] = useState('0')
  const [winnerPrizeMode, setWinnerPrizeMode] = useState<'cash' | 'gift'>('cash')
  const [winnerPrizeTaka, setWinnerPrizeTaka] = useState('5000')
  const [winnerPrizeDesc, setWinnerPrizeDesc] = useState('')
  const [winnerGiftName, setWinnerGiftName] = useState('')
  const [winnerGiftImageUrl, setWinnerGiftImageUrl] = useState('')
  const [winnerGiftDescription, setWinnerGiftDescription] = useState('')
  const [winnerClaimStatus, setWinnerClaimStatus] = useState<'unclaimed' | 'claimed' | 'processing' | 'shipped' | 'delivered'>('unclaimed')
  const [winnerGiftUploading, setWinnerGiftUploading] = useState(false)
  const [winnerWonAt, setWinnerWonAt] = useState(() => toLocalDateTimeInput())
  const [winnerPayoutStatus, setWinnerPayoutStatus] = useState<'pending' | 'paid' | 'delivered'>('delivered')
  const [winnerTargetRefs, setWinnerTargetRefs] = useState('1000')
  const [winnerAchievedRefs, setWinnerAchievedRefs] = useState('0')
  const [winnerCampNumber, setWinnerCampNumber] = useState('1')

  // User management state
  const [userSearch, setUserSearch] = useState('')
  const [userFilter, setUserFilter] = useState<'all' | 'active' | 'pending' | 'banned'>('all')
  const [editingUser, setEditingUser] = useState<Row | null>(null)
  const [editUserName, setEditUserName] = useState('')
  const [editUserPhone, setEditUserPhone] = useState('')
  const [editUserActivated, setEditUserActivated] = useState(false)
  const [editUserBanned, setEditUserBanned] = useState(false)
  const [editUserProvider, setEditUserProvider] = useState<'bKash' | 'Nagad' | 'Rocket'>('bKash')
  const [editUserPayNumber, setEditUserPayNumber] = useState('')
  const [editUserActiveBal, setEditUserActiveBal] = useState('0')
  const [editUserReferBal, setEditUserReferBal] = useState('0')
  const [editUserReferrerInput, setEditUserReferrerInput] = useState('')
  const [resolveReferralBusy, setResolveReferralBusy] = useState(false)
  const [editPointAmount, setEditPointAmount] = useState('')
  const [editPointNote, setEditPointNote] = useState('অ্যাডমিন পয়েন্ট সমন্বয়')
  const [pointAdjustBusy, setPointAdjustBusy] = useState(false)
  const [inlineRecPassword, setInlineRecPassword] = useState('')
  const [inlineRecPin, setInlineRecPin] = useState('')
  const [inlineRecUnlock, setInlineRecUnlock] = useState(true)
  const [inlineRecConfirmAuth, setInlineRecConfirmAuth] = useState(true)
  const [inlineRecBusy, setInlineRecBusy] = useState(false)

  // Account Recovery (Login / Password / 4-digit Backup PIN) Modal state
  const [recoveringUser, setRecoveringUser] = useState<Row | null>(null)
  const [recoverNewPassword, setRecoverNewPassword] = useState('')
  const [recoverNewPin, setRecoverNewPin] = useState('')
  const [recoverUnlockLockout, setRecoverUnlockLockout] = useState(true)
  const [recoverConfirmAuth, setRecoverConfirmAuth] = useState(true)
  const [recoverNote, setRecoverNote] = useState('')
  const [recoverBusy, setRecoverBusy] = useState(false)

  // Support Center filters & image preview
  const [ticketStatusFilter, setTicketStatusFilter] = useState<'all' | 'open' | 'resolved'>('all')
  const [ticketCategoryFilter, setTicketCategoryFilter] = useState<string>('all')
  const [ticketSearch, setTicketSearch] = useState('')
  const [ticketImagePreview, setTicketImagePreview] = useState<string | null>(null)

  // Reports state
  const [reportsTimeframe, setReportsTimeframe] = useState<'7D' | '30D' | '90D' | '1Y'>('30D')
  const [reportsMetric, setReportsMetric] = useState<'users' | 'referrals'>('users')

  // Review Modals
  const [reviewingActivation, setReviewingActivation] = useState<Row | null>(null)
  const [activationRejectNote, setActivationRejectNote] = useState('')
  const [reviewingWithdrawal, setReviewingWithdrawal] = useState<Row | null>(null)
  const [depositReviewError, setDepositReviewError] = useState('')
  const [depositFixRequired, setDepositFixRequired] = useState(false)
  const [withdrawalRejectNote, setWithdrawalRejectNote] = useState('')
  const [reviewingDeposit, setReviewingDeposit] = useState<Row | null>(null)
  const [depositRejectNote, setDepositRejectNote] = useState('')

  // UI state
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [liveFinancialRpc, setLiveFinancialRpc] = useState<AdminLiveFinancialMetrics | null>(null)
  const [liveFinancialLoading, setLiveFinancialLoading] = useState(true)
  const [liveFinancialRefreshing, setLiveFinancialRefreshing] = useState(false)
  const [liveFinancialError, setLiveFinancialError] = useState('')
  const [campActionBusyId, setCampActionBusyId] = useState<string | null>(null)
  const [zipDownloadState, setZipDownloadState] = useState<{ file: string; percent: number } | null>(null)

  const handleAdminZipDownload = async (filePath: string, filename: string) => {
    if (zipDownloadState) return
    setZipDownloadState({ file: filename, percent: 1 })
    setNotice(`${filename} ডাউনলোড শুরু হচ্ছে…`)
    try {
      const res = await triggerDirectFileDownload(filePath, filename, (pct) => {
        setZipDownloadState({ file: filename, percent: pct })
      })
      if (res.ok) {
        setNotice(`${filename} সফলভাবে ডাউনলোড সম্পন্ন হয়েছে! ফোনের Downloads ফোল্ডার চেক করুন।`)
      } else {
        setNotice(`${filename} সরাসরি ডাউনলোডের জন্য নতুন ট্যাবে খোলা হয়েছে।`)
      }
    } finally {
      window.setTimeout(() => setZipDownloadState(null), 1500)
    }
  }

  // Real-time Countdown timer derived from active campaign end_time
  const [timeLeft, setTimeLeft] = useState({ days: 0, hours: 0, min: 0, sec: 0 })

  useEffect(() => {
    const activeCamp = campaigns.find(c => c.status === 'active') || campaigns[0]
    const targetIso = activeCamp?.end_time
    if (!targetIso) {
      setTimeLeft({ days: 0, hours: 0, min: 0, sec: 0 })
      return
    }
    const updateCountdown = () => {
      const diffMs = Math.max(0, new Date(targetIso).getTime() - Date.now())
      const totalSec = Math.floor(diffMs / 1000)
      setTimeLeft({
        days: Math.floor(totalSec / 86400),
        hours: Math.floor((totalSec % 86400) / 3600),
        min: Math.floor((totalSec % 3600) / 60),
        sec: totalSec % 60
      })
    }
    updateCountdown()
    const timer = setInterval(updateCountdown, 1000)
    return () => clearInterval(timer)
  }, [campaigns])

  // Generate QR code for Distribution view
  useEffect(() => {
    if (tab !== 'distribution') return
    const targetUrl = typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://hatkhoroch.netlify.app/'
    void QRCode.toDataURL(targetUrl, {
      width: 240,
      margin: 2,
      color: { dark: '#061021', light: '#ffffff' }
    }).then(setQrDataUrl).catch(() => setQrDataUrl(''))
  }, [tab])

  // Check and preserve persistent Admin auth session across reloads & User App switches
  useEffect(() => {
    clearAdminPref('hat_khoroch_admin_last_email')
    if (!supabase) {
      setAuthLoading(false)
      return
    }

    let mounted = true

    async function resolveAdminUser(sessionUser: any | null) {
      if (!mounted) return
      if (!sessionUser) {
        setAdminUser(null)
        setAdminProfile(null)
        return
      }

      setAdminUser(sessionUser)
      const { data: p, error: pErr } = await supabase!
        .from('profiles')
        .select('*')
        .eq('id', sessionUser.id)
        .maybeSingle()

      if (!mounted) return
      if (pErr) {
        // Keep current session on transient network errors rather than forcing re-login
        console.warn('Admin profile check delayed:', pErr.message)
        return
      }

      if (p?.role === 'admin') {
        setAdminProfile(p)
        writeAdminPref(ADMIN_VERIFIED_UID_KEY, sessionUser.id)
      } else {
        clearAdminPref(ADMIN_VERIFIED_UID_KEY)
        setAdminProfile(null)
      }
    }

    async function checkSession() {
      try {
        let { data } = await supabase!.auth.getSession()
        if (!data.session) {
          const refreshed = await supabase!.auth.refreshSession().catch(() => null)
          if (refreshed?.data?.session) {
            data = { session: refreshed.data.session }
          }
        }
        await resolveAdminUser(data.session?.user ?? null)
      } catch (err) {
        console.warn('Admin session restore failed:', err)
      } finally {
        if (mounted) setAuthLoading(false)
      }
    }

    void checkSession()

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return
      if (event === 'SIGNED_OUT') {
        clearAdminPref(ADMIN_VERIFIED_UID_KEY)
        clearAdminPref('hat_khoroch_admin_last_email')
        setAdminUser(null)
        setAdminProfile(null)
        return
      }
      if (session?.user) {
        void resolveAdminUser(session.user)
      }
    })

    return () => {
      mounted = false
      listener.subscription.unsubscribe()
    }
  }, [])

  // Load admin data
  async function loadData(silent = false) {
    if (!supabase) return
    if (!silent) setBusy(true)
    try {
      const [u, w, a, r, cm, s, settings, business, camps, cWinners, gClaimsRes, depRes, wals, ledgers, attRes, payRes, liveStateRes, finOverviewRes] = await Promise.all([
        supabase.from('profiles').select('id,full_name,phone,role,is_activated,is_banned,referral_code,avatar_url,created_at').order('created_at', { ascending: false }).limit(500),
        supabase.from('withdrawal_requests').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('activation_requests').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('referral_relationships').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('referral_commissions').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('support_settings').select('*').eq('id', 'primary').maybeSingle(),
        supabase.from('app_business_settings').select('*').eq('id', 'primary').maybeSingle(),
        supabase.from('referral_campaigns').select('*').order('created_at', { ascending: false }),
        supabase.from('campaign_winners').select('*').order('won_at', { ascending: false }).limit(120),
        supabase.from('campaign_gift_claims').select('*').order('updated_at', { ascending: false }).limit(200),
        supabase.from('deposit_requests').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('wallets').select('*').order('updated_at', { ascending: false }).limit(300),
        supabase.from('transaction_ledger').select('*').order('created_at', { ascending: false }).limit(150),
        supabase.from('referral_attributions').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('payment_accounts').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.rpc('get_campaign_live_state', { p_campaign_id: null }),
        supabase.rpc('get_admin_live_financial_overview'),
      ])

      if (finOverviewRes && !finOverviewRes.error && finOverviewRes.data && typeof finOverviewRes.data === 'object') {
        setLiveFinancialRpc(mapRpcToFinancialMetrics(finOverviewRes.data as Record<string, any>))
        setLiveFinancialError('')
      } else if (finOverviewRes?.error && !isMissingRpcError(finOverviewRes.error)) {
        setLiveFinancialError('লাইভ ফাইন্যান্সিয়াল ডাটা সিঙ্ক সমস্যা: ' + finOverviewRes.error.message)
      }
      setLiveFinancialLoading(false)

      if (depRes.error) {
        console.error('[AdminDepositLoad]', { code: depRes.error.code })
        const formatted = formatDepositErrorMessage(depRes.error, 'admin_load')
        setDepositReviewError(formatted.message)
        if (formatted.fixSqlRequired) setDepositFixRequired(true)
        if (!silent) setNotice(formatted.message)
      } else {
        setDepositReviewError('')
        setDepositFixRequired(false)
      }

      setUsers(u.data || [])
      setWithdrawals(w.data || [])
      setActivations(a.data || [])
      setReferrals(r.data || [])
      setReferralAttributions(attRes.data || [])
      setCommissions(cm.data || [])
      setTickets(s.data || [])
      setCampaigns(camps.data || [])
      if (cWinners.error) {
        const fallbackWinners = await supabase.from('campaign_winners').select('*').order('created_at', { ascending: false }).limit(120)
        setCampaignWinners(fallbackWinners.data || [])
      } else {
        setCampaignWinners(cWinners.data || [])
      }
      if (!gClaimsRes.error && gClaimsRes.data) {
        setGiftClaims(gClaimsRes.data || [])
      }
      if (!liveStateRes.error && liveStateRes.data && typeof liveStateRes.data === 'object') {
        const ls = liveStateRes.data as any
        setCampLiveState({
          campaignId: ls.campaign?.id || null,
          communityActiveReferrals: Number(ls.community_active_referrals || 0),
          leaderboard: Array.isArray(ls.leaderboard) ? ls.leaderboard : [],
        })
      }
      setDeposits(depRes.data || [])
      setWalletsList(wals.data || [])
      setLedgerList(ledgers.data || [])
      setPaymentAccountsList(payRes.data || [])

      const [
        pCatRes,
        pSetRes,
        pRuleRes,
        pVidRes,
        pSessRes,
        pWalRes,
        pTxRes,
        pPkgRes,
        pCampRes,
        pRepRes,
        pAuditRes,
      ] = await Promise.all([
        supabase.from('platform_categories').select('*').order('sort_order', { ascending: true }),
        supabase.from('platform_settings').select('*'),
        supabase.from('point_reward_rules').select('*').order('created_at', { ascending: true }),
        supabase.from('platform_videos').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('video_watch_sessions').select('*').order('created_at', { ascending: false }).limit(300),
        supabase.from('user_point_wallets').select('*').limit(500),
        supabase.from('point_transactions').select('*').order('created_at', { ascending: false }).limit(250),
        supabase.from('point_packages').select('*').order('sort_order', { ascending: true }),
        supabase.from('creator_campaigns').select('*, campaign_budgets(*)').order('created_at', { ascending: false }).limit(300),
        supabase.from('video_reports').select('*').order('created_at', { ascending: false }).limit(200),
        supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(150),
      ])
      if (pCatRes.data) setPlatformCategories(pCatRes.data as PlatformCategory[])
      if (pSetRes.data) setPlatformSettingsList(pSetRes.data as PlatformSettings[])
      if (pRuleRes.data) setPointRewardRules(pRuleRes.data as PointRewardRule[])
      if (pVidRes.data) setPlatformVideos(pVidRes.data as PlatformVideo[])
      if (pSessRes.data) setVideoWatchSessions(pSessRes.data as VideoWatchSession[])
      if (pWalRes.data) setUserPointWallets(pWalRes.data as UserPointWallet[])
      if (pTxRes.data) setPointTransactions(pTxRes.data as PointTransaction[])
      if (pPkgRes.data) setPointPackages(pPkgRes.data as PointPackage[])
      if (pCampRes.data) setCreatorCampaigns(pCampRes.data as CreatorCampaign[])
      if (pRepRes.data) setVideoReports(pRepRes.data || [])
      if (pAuditRes.data) setMultiPlatformAuditLogs(pAuditRes.data || [])

      // Dispatch any due scheduled notifications and load centralized campaign history
      try {
        await supabase.rpc('dispatch_due_scheduled_notifications')
      } catch {
        // ignore if migration not yet executed
      }
      try {
        const ncRes = await supabase
          .from('notification_campaigns')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50)
        if (!ncRes.error && Array.isArray(ncRes.data)) {
          setNotifCampaigns(ncRes.data as NotificationCampaign[])
        }
      } catch {
        // ignore if migration not yet executed
      }

      if (settings.data) {
        const sd = settings.data as Record<string, any>
        setTelegram(sd.telegram_url || '')
        setWhatsapp(sd.whatsapp_url || '')
        setApkUrl(sd.apk_download_url || '')
        setBkashNumber(sd.bkash_number || '')
        setNagadNumber(sd.nagad_number || '')
        setRocketNumber(sd.rocket_number || '')
        setDepositBkashNumber(sd.deposit_bkash_number || sd.bkash_number || '')
        setDepositNagadNumber(sd.deposit_nagad_number || sd.nagad_number || '')
        setDepositRocketNumber(sd.deposit_rocket_number || sd.rocket_number || '')
        setGatewayMode(sd.gateway_mode || 'personal')
        if (sd.activation_instruction_text) setInstructionText(sd.activation_instruction_text)
        if (sd.developer_name) setDevName(sd.developer_name)
        if (sd.developer_title) setDevTitle(sd.developer_title)
        if (sd.developer_bio) setDevBio(sd.developer_bio)
        setDevEmail(sd.developer_email || '')
        if (sd.developer_photo_url) setDevPhoto(sd.developer_photo_url)
        if (sd.developer_youtube_url) setDevYoutube(sd.developer_youtube_url)
        if (sd.developer_facebook_url) setDevFacebook(sd.developer_facebook_url)
        if (sd.developer_whatsapp_url) setDevWhatsapp(sd.developer_whatsapp_url)
        if (sd.developer_telegram_url) setDevTelegram(sd.developer_telegram_url)
        if (sd.developer_tiktok_url) setDevTiktok(sd.developer_tiktok_url)
        if (sd.developer_website_url) setDevWebsite(sd.developer_website_url)
        if (sd.project_name) setProjectName(sd.project_name)
        if (sd.project_version) setProjectVersion(sd.project_version)
        if (sd.project_location) setProjectLocation(sd.project_location)
        if (sd.project_mission) setProjectMission(sd.project_mission)
        if (sd.support_notice_text) setSupportNotice(sd.support_notice_text)
        if (sd.support_whatsapp_number) setSupportWhatsapp(sd.support_whatsapp_number)
        if (sd.support_telegram_username) setSupportTelegram(sd.support_telegram_username)
        setSupportEmail(sd.support_email || '')
        setSupportPhone(sd.support_phone || '')
        if (sd.footer_text) setFooterText(sd.footer_text)
        if (sd.footer_subtext) setFooterSubtext(sd.footer_subtext)
        setAppLogoUrl(sd.app_logo_url || '')
        setAppIconUrl(sd.app_icon_url || '')
        if (sd.app_tagline) setAppTagline(sd.app_tagline)
        setReferralPosterUrl(sd.referral_poster_url || '/icons/referral-banner-hero.jpg')
        setReferralShareNote(sd.referral_share_note || DEFAULT_REFERRAL_SHARE_NOTE)
        if (sd.pwa_latest_version) setPwaLatestVersion(sd.pwa_latest_version)
        setPwaUpdateTitle(sd.pwa_update_title || '')
        setPwaUpdateDesc(sd.pwa_update_description || '')
        setPwaNewFeatures(sd.pwa_new_features || '')
        setPwaBugFixes(sd.pwa_bug_fixes || '')
        setPwaUpdateUrl(sd.pwa_update_url || '')
        setPwaUpdateMandatory(Boolean(sd.pwa_update_mandatory))
        setPwaUpdatePublished(Boolean(sd.pwa_update_published))
        if (sd.apk_latest_version) setApkLatestVersion(sd.apk_latest_version)
        if (sd.apk_version_code !== undefined && sd.apk_version_code !== null) {
          setApkVersionCode(String(Math.max(1, Number(sd.apk_version_code) || 1)))
        }
        setApkUpdateTitle(sd.apk_update_title || '')
        setApkUpdateDesc(sd.apk_update_description || '')
        setApkUpdateMandatory(Boolean(sd.apk_update_mandatory))
        setApkUpdatePublished(Boolean(sd.apk_update_published))
        if (sd.admin_latest_version) setAdminLatestVersion(sd.admin_latest_version)
        if (sd.admin_apk_version_code !== undefined && sd.admin_apk_version_code !== null) {
          setAdminApkVersionCode(String(Math.max(1, Number(sd.admin_apk_version_code) || 1)))
        }
        setAdminUpdateTitle(sd.admin_update_title || '')
        setAdminUpdateDesc(sd.admin_update_description || '')
        setAdminUpdateUrl(sd.admin_update_url || '')
        setAdminApkDownloadUrl(sd.admin_apk_download_url || '')
        setAdminUpdateMandatory(Boolean(sd.admin_update_mandatory))
        setAdminUpdatePublished(Boolean(sd.admin_update_published))
      }

      if (business.data) {
        setActivationFee(String(Number(business.data.activation_fee_paisa ?? 10000) / 100))
        setReferralCommission(String(Number(business.data.referral_commission_paisa ?? 7500) / 100))
        setWithdrawalPercent(String(Number(business.data.withdrawal_commission_percent ?? 25)))
        setMinimumWithdrawal(String(Number(business.data.minimum_withdrawal_paisa ?? 10000) / 100))
        setMaintenanceMode(Boolean(business.data.maintenance_mode))
        if (business.data.cashout_charge_per_thousand !== undefined && business.data.cashout_charge_per_thousand !== null) {
          setCashoutCharge(String(business.data.cashout_charge_per_thousand))
        }
      }
      setRefHubRefreshTick((v) => v + 1)
    } catch (err: any) {
      if (!silent) {
        setNotice('ডাটা লোড ত্রুটি: ' + err.message)
      }
    } finally {
      if (!silent) setBusy(false)
    }
  }

  useEffect(() => {
    if (!adminProfile || !supabase) return
    void loadData()
    const client = supabase
    let syncTimer: number | null = null
    const scheduleRealtimeSync = () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer)
      syncTimer = window.setTimeout(() => {
        syncTimer = null
        void loadData(true)
      }, 250)
    }

    const ch = client
      .channel(`admin-live-sync-${adminProfile.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deposit_requests' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawal_requests' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'activation_requests' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_campaigns' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campaign_winners' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campaign_gift_claims' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_relationships' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_commissions' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_level_configs' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_live_campaign_config' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_referral_level_states' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_level_target_progress' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_level_bonus_claims' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_videos' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'creator_campaigns' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'campaign_budgets' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_categories' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'point_reward_rules' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_watch_sessions' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'point_packages' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'point_transactions' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_point_wallets' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'video_reports' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_tickets' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transaction_ledger' }, scheduleRealtimeSync)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, scheduleRealtimeSync)
      .subscribe()

    const periodicTimer = window.setInterval(() => {
      void refreshLiveFinancialOverview(true)
    }, 30000)

    const onSoftRefresh = () => {
      void loadData(true)
      void refreshLiveFinancialOverview(true)
    }
    window.addEventListener(SOFT_DATA_REFRESH_EVENT, onSoftRefresh)

    return () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer)
      window.clearInterval(periodicTimer)
      window.removeEventListener(SOFT_DATA_REFRESH_EVENT, onSoftRefresh)
      void client.removeChannel(ch)
    }
  }, [adminProfile])

  async function refreshLiveFinancialOverview(silent = false) {
    if (!supabase || !adminProfile) return
    if (!silent) setLiveFinancialRefreshing(true)
    try {
      const { data, error } = await supabase.rpc('get_admin_live_financial_overview')
      if (!error && data && typeof data === 'object') {
        setLiveFinancialRpc(mapRpcToFinancialMetrics(data as Record<string, any>))
        setLiveFinancialError('')
      } else if (error && !isMissingRpcError(error)) {
        setLiveFinancialError('লাইভ ফাইন্যান্সিয়াল ডাটা সিঙ্ক সমস্যা: ' + error.message)
      }
    } catch (err: any) {
      if (!silent) {
        setLiveFinancialError('লাইভ ফাইন্যান্সিয়াল রিফ্রেশ ত্রুটি: ' + (err?.message || 'Unknown error'))
      }
    } finally {
      setLiveFinancialLoading(false)
      if (!silent) setLiveFinancialRefreshing(false)
    }
  }

  // Login handler (Supabase Email + Password + Server Role Verification)
  async function handleAdminLogin(e: React.FormEvent) {
    e.preventDefault()
    setLoginError('')
    setAuthSuccessNotice('')
    setLoginBusy(true)
    try {
      if (!supabase) throw new Error('Supabase ক্লায়েন্ট পাওয়া যায়নি')
      const email = loginIdentifier.trim().toLowerCase()

      if (!email || !email.includes('@')) {
        throw new Error('সঠিক অ্যাডমিন জিমেইল/ইমেইল লিখুন।')
      }
      if (!loginPassword) {
        throw new Error('অ্যাডমিন পাসওয়ার্ড লিখুন।')
      }

      const { data, error } = await supabase.auth.signInWithPassword({
        email,
        password: loginPassword
      })

      if (error) {
        const msg = String(error.message || '').toLowerCase()
        if (msg.includes('invalid login credentials') || msg.includes('invalid credentials')) {
          throw new Error('অ্যাডমিন জিমেইল অথবা পাসওয়ার্ড সঠিক নয়। পাসওয়ার্ড ভুলে গেলে "রিসেট (PIN)" ট্যাব থেকে ৪-ডিজিট পিন দিয়ে নতুন পাসওয়ার্ড সেট করুন।')
        }
        if (msg.includes('email not confirmed') || msg.includes('not confirmed')) {
          throw new Error('এই অ্যাডমিন ইমেইলটি Supabase-এ Confirm করা হয়নি। CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql রান করুন।')
        }
        if (msg.includes('failed to fetch') || msg.includes('load failed') || msg.includes('network') || msg.includes('fetch')) {
          throw new Error('Supabase সার্ভারে সংযোগ করা যাচ্ছে না। ব্রাউজারে কোনো VPN/Proxy এক্সটেনশন চালু থাকলে বন্ধ করে আবার চেষ্টা করুন।')
        }
        throw error
      }
      if (!data.user) throw new Error('ইউজার তথ্য পাওয়া যায়নি।')

      const { data: p, error: pErr } = await supabase.from('profiles').select('*').eq('id', data.user.id).maybeSingle()
      if (pErr) {
        throw new Error(`প্রোফাইল যাচাই করতে ডেটাবেজ ত্রুটি: ${pErr.message}`)
      }

      if (!p) {
        await supabase.auth.signOut()
        throw new Error('লগইন হয়েছে কিন্তু profiles টেবিলে আপনার প্রোফাইল পাওয়া যায়নি। Supabase SQL Editor-এ CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql রান করুন।')
      }

      if (p.role !== 'admin') {
        await supabase.auth.signOut()
        throw new Error(`অননুমোদিত প্রবেশাধিকার: এই অ্যাকাউন্টের role এখন "${p.role || 'user'}" আছে ("admin" নয়)। Supabase SQL Editor-এ CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql রান করুন।`)
      }

      setAdminUser(data.user)
      setAdminProfile(p)
      writeAdminPref(ADMIN_VERIFIED_UID_KEY, data.user.id)
      setNotice('সফলভাবে সুপার অ্যাডমিন প্যানেলে লগইন হয়েছে!')
    } catch (err: any) {
      const raw = String(err?.message || '')
      if (/failed to fetch|load failed|networkerror/i.test(raw)) {
        setLoginError('Supabase সার্ভারে সংযোগ করা যাচ্ছে না। ব্রাউজারে কোনো VPN/Proxy এক্সটেনশন চালু থাকলে বন্ধ করে আবার চেষ্টা করুন।')
      } else {
        setLoginError(raw || 'লগইন ব্যর্থ হয়েছে।')
      }
    } finally {
      setLoginBusy(false)
    }
  }

  // Admin Sign Up with Gmail + Password + 4-Digit Backup PIN
  async function handleAdminSignup(e: React.FormEvent) {
    e.preventDefault()
    setLoginError('')
    setAuthSuccessNotice('')
    setLoginBusy(true)
    try {
      if (!supabase) throw new Error('Supabase ক্লায়েন্ট পাওয়া যায়নি')
      const email = loginIdentifier.trim().toLowerCase()
      const cleanPin = normalizePin4(adminBackupPin)

      if (!email || !email.includes('@')) {
        throw new Error('সঠিক অ্যাডমিন জিমেইল লিখুন।')
      }
      if (loginPassword.length < 8) {
        throw new Error('অ্যাডমিন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
      }
      if (loginPassword !== adminConfirmPassword) {
        throw new Error('পাসওয়ার্ড এবং নিশ্চিত পাসওয়ার্ড মেলেনি।')
      }
      if (!/^\d{4}$/.test(cleanPin)) {
        throw new Error('পাসওয়ার্ড রিকভারির জন্য ৪ ডিজিটের সংখ্যার পিন দিন (যেমন: 4829)।')
      }

      const { data, error } = await supabase.auth.signUp({
        email,
        password: loginPassword,
        options: {
          data: {
            requested_role: 'admin',
            full_name: 'Super Admin',
            backup_pin: cleanPin,
          },
        },
      })

      if (error) {
        const msg = String(error.message || '').toLowerCase()
        if (msg.includes('user already registered') || msg.includes('already been registered') || msg.includes('already exists')) {
          throw new Error('এই জিমেইল দিয়ে আগে থেকেই অ্যাকাউন্ট তৈরি করা আছে। "লগইন" ট্যাব থেকে প্রবেশ করুন অথবা পাসওয়ার্ড ভুলে গেলে "রিসেট (PIN)" ট্যাব ব্যবহার করুন।')
        }
        throw error
      }

      let activeUser = data.user
      let activeSession = data.session

      if (activeUser && !activeSession) {
        const signInRes = await supabase.auth.signInWithPassword({ email, password: loginPassword })
        if (!signInRes.error && signInRes.data.session) {
          activeUser = signInRes.data.user
          activeSession = signInRes.data.session
        }
      }

      if (activeSession && activeUser) {
        await supabase.rpc('set_account_backup_pin', { p_pin: cleanPin }).catch(() => {})
        const { data: p } = await supabase.from('profiles').select('*').eq('id', activeUser.id).maybeSingle()
        if (p?.role === 'admin') {
          setAdminUser(activeUser)
          setAdminProfile(p)
          writeAdminPref(ADMIN_VERIFIED_UID_KEY, activeUser.id)
          setNotice('অ্যাডমিন অ্যাকাউন্ট তৈরি ও লগইন সফল হয়েছে!')
          return
        }
        await supabase.auth.signOut()
        throw new Error('অ্যাকাউন্ট তৈরি হয়েছে এবং পিন সেভ হয়েছে, কিন্তু এই জিমেইলটি অনুমোদিত অ্যাডমিন তালিকায় নেই। Supabase SQL Editor-এ CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql রান করুন।')
      }

      setAdminAuthMode('login')
      setLoginPassword('')
      setAuthSuccessNotice('সাইন আপ সম্পন্ন হয়েছে! আপনার জিমেইল ও পাসওয়ার্ড দিয়ে এখনই লগইন করুন।')
    } catch (err: any) {
      setLoginError(err?.message || 'অ্যাডমিন সাইন আপ ব্যর্থ হয়েছে।')
    } finally {
      setLoginBusy(false)
    }
  }

  // Admin Forgot Password with Gmail + 4-Digit Backup PIN (Zero data loss)
  async function handleAdminPinReset(e: React.FormEvent) {
    e.preventDefault()
    setLoginError('')
    setAuthSuccessNotice('')
    setLoginBusy(true)
    try {
      if (!supabase) throw new Error('Supabase ক্লায়েন্ট পাওয়া যায়নি')
      const email = loginIdentifier.trim().toLowerCase()
      const cleanPin = normalizePin4(adminBackupPin)

      if (!email || !email.includes('@')) {
        throw new Error('আপনার অনুমোদিত অ্যাডমিন জিমেইল লিখুন।')
      }
      if (!/^\d{4}$/.test(cleanPin)) {
        throw new Error('সাইন আপের সময় দেওয়া ৪ ডিজিটের ব্যাকআপ পিন দিন।')
      }
      if (adminNewPassword.length < 8) {
        throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
      }
      if (adminNewPassword !== adminNewPasswordConfirm) {
        throw new Error('নতুন পাসওয়ার্ড এবং নিশ্চিত পাসওয়ার্ড মেলেনি।')
      }

      const { error } = await supabase.rpc('reset_admin_password_with_pin', {
        p_email: email,
        p_pin: cleanPin,
        p_new_password: adminNewPassword,
      })

      if (error) {
        const m = String(error.message || '').toLowerCase()
        if (m.includes('too_many_attempts')) {
          throw new Error('অনেকবার ভুল পিন দেওয়া হয়েছে। নিরাপত্তার জন্য ১৫ মিনিট পর আবার চেষ্টা করুন।')
        }
        if (m.includes('invalid_recovery_credentials')) {
          throw new Error('অ্যাডমিন জিমেইল অথবা ৪ ডিজিটের ব্যাকআপ পিন সঠিক নয় (অথবা এই অ্যাকাউন্টে এখনো ব্যাকআপ পিন সেট করা হয়নি)।')
        }
        if (m.includes('invalid_pin_format')) {
          throw new Error('সঠিক ৪ ডিজিটের সংখ্যার পিন দিন।')
        }
        if (m.includes('password_too_short')) {
          throw new Error('নতুন পাসওয়ার্ড কমপক্ষে ৮ অক্ষরের হতে হবে।')
        }
        throw error
      }

      setLoginPassword('')
      setAdminBackupPin('')
      setAdminNewPassword('')
      setAdminNewPasswordConfirm('')
      setAdminAuthMode('login')
      setAuthSuccessNotice('পাসওয়ার্ড রিসেট সফল হয়েছে! এখন আপনার জিমেইল এবং নতুন পাসওয়ার্ড দিয়ে লগইন করুন।')
    } catch (err: any) {
      setLoginError(err?.message || 'পাসওয়ার্ড রিসেট ব্যর্থ হয়েছে।')
    } finally {
      setLoginBusy(false)
    }
  }

  async function handleSaveAdminBackupPin(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    const cleanPin = normalizePin4(settingsBackupPin)
    if (!/^\d{4}$/.test(cleanPin)) {
      setNotice('সঠিক ৪ ডিজিটের সংখ্যার ব্যাকআপ পিন দিন।')
      return
    }
    setSavingSettingsPin(true)
    try {
      const { error } = await supabase.rpc('set_account_backup_pin', { p_pin: cleanPin })
      if (error) throw error
      setSettingsBackupPin('')
      setNotice('অ্যাডমিন ৪ ডিজিটের ব্যাকআপ পিন সফলভাবে সংরক্ষণ করা হয়েছে!')
    } catch (err: any) {
      setNotice('ব্যাকআপ পিন সংরক্ষণ ব্যর্থ: ' + (err?.message || 'আবার চেষ্টা করুন'))
    } finally {
      setSavingSettingsPin(false)
    }
  }

  // Logout handler (clears only isolated Admin session and returns to Admin Login screen)
  async function handleLogout() {
    clearAdminPref(ADMIN_VERIFIED_UID_KEY)
    clearAdminPref('hat_khoroch_admin_last_email')
    if (supabase) {
      await supabase.auth.signOut()
    }
    setLoginIdentifier('')
    setLoginPassword('')
    setAdminConfirmPassword('')
    setAdminBackupPin('')
    setAdminNewPassword('')
    setAdminNewPasswordConfirm('')
    setShowPassword(false)
    setShowAdminPin(false)
    setLoginError('')
    setAuthSuccessNotice('')
    setAdminUser(null)
    setAdminProfile(null)
    setDrawerOpen(false)
  }

  async function handleSendAdminResetEmail() {
    setResetNotice('')
    const email = loginIdentifier.trim().toLowerCase()
    if (!email || !email.includes('@')) {
      setResetNotice('উপরে আগে আপনার অ্যাডমিন Gmail লিখুন, তারপর রিসেট লিংক পাঠান।')
      return
    }
    if (!supabase) return
    setResetBusy(true)
    try {
      const { error } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: `${window.location.origin}/admin`,
      })
      if (error) throw error
      setResetNotice(`${email}-এ পাসওয়ার্ড রিসেট লিংক পাঠানো হয়েছে (Spam ফোল্ডারও দেখুন)।`)
    } catch (err: any) {
      setResetNotice(err?.message || 'রিসেট ইমেইল পাঠানো যায়নি। Supabase Dashboard থেকে পাসওয়ার্ড সেট করুন।')
    } finally {
      setResetBusy(false)
    }
  }

  async function handleCopyAdminRoleSql() {
    const rawEmail = loginIdentifier.trim().toLowerCase()
    if (!rawEmail || !rawEmail.includes('@')) {
      setResetNotice('উপরে আগে আপনার অ্যাডমিন Gmail লিখুন, তারপর SQL কপি করুন।')
      return
    }
    const email = rawEmail.replace(/'/g, '')
    const sqlSnippet = `update auth.users set email_confirmed_at = coalesce(email_confirmed_at, now()) where lower(email) = lower('${email}');\ninsert into public.profiles (id, full_name, role, is_activated, is_banned)\nselect id, 'Super Admin', 'admin', true, false\nfrom auth.users\nwhere lower(email) = lower('${email}')\non conflict (id) do update set role = 'admin', is_activated = true, is_banned = false, updated_at = now();`
    try {
      await navigator.clipboard.writeText(sqlSnippet)
      setCopiedAdminSql(true)
      setTimeout(() => setCopiedAdminSql(false), 2500)
    } catch {
      setResetNotice('SQL কপি করা যায়নি; ম্যানুয়ালি ADMIN-ROLE-SETUP.sql কপি করুন।')
    }
  }

  // Activation review handler (matches DB signature: p_request_id, p_approve, p_note)
  async function handleReviewActivation(requestId: string, approve: boolean, note?: string) {
    if (!supabase) return
    setBusy(true)
    try {
      const targetUserId = activations.find((a) => a.id === requestId)?.user_id || null
      const { error } = await supabase.rpc('admin_review_activation_request', {
        p_request_id: requestId,
        p_approve: approve,
        p_note: note || (approve ? 'Approved by Admin' : 'Rejected by Admin')
      })
      if (error) throw error
      setNotice(approve ? 'অ্যাক্টিভেশন অনুমোদন করা হয়েছে এবং ইউজার সক্রিয় হয়েছে!' : 'অ্যাক্টিভেশন বাতিল করা হয়েছে।')
      setReviewingActivation(null)
      await Promise.allSettled([
        loadData(),
        notifyUserWalletSync(targetUserId, 'activation', approve ? 'approved' : 'rejected'),
      ])
    } catch (err: any) {
      setNotice('অ্যাক্টিভেশন প্রক্রিয়া ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  // Withdrawal review handler (matches DB signature: p_request_id, p_action, p_note)
  async function handleReviewWithdrawal(withdrawalId: string, status: 'paid' | 'rejected', note?: string) {
    if (!supabase) return
    setBusy(true)
    try {
      let targetUserId = withdrawals.find((w) => w.id === withdrawalId)?.user_id || null
      if (!targetUserId) {
        const { data: wLookup } = await supabase
          .from('withdrawal_requests')
          .select('user_id')
          .eq('id', withdrawalId)
          .maybeSingle()
        targetUserId = wLookup?.user_id || null
      }
      const finalNote = note || (status === 'paid' ? 'Payment sent' : 'Request rejected by admin')
      const { error } = await supabase.rpc('admin_review_withdrawal', {
        p_request_id: withdrawalId,
        p_action: status,
        p_note: finalNote
      })
      if (error) throw error
      setWithdrawals((prev) =>
        prev.map((w) =>
          w.id === withdrawalId
            ? {
                ...w,
                status,
                reviewed_at: new Date().toISOString(),
                admin_note: finalNote,
              }
            : w
        )
      )
      setNotice(status === 'paid' ? 'উইথড্রয়াল পরিশোধ নিশ্চিত করা হয়েছে!' : 'উইথড্রয়াল বাতিল ও রিফান্ড করা হয়েছে।')
      setReviewingWithdrawal(null)
      await Promise.allSettled([
        loadData(),
        notifyUserWalletSync(targetUserId, 'withdrawal', status),
      ])
    } catch (err: any) {
      setNotice('উইথড্রয়াল আপডেট ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  // Deposit review handler (server-side SECURITY DEFINER RPC only — never client-side table update)
  async function handleReviewDeposit(depositId: string, approve: boolean, note?: string) {
    if (!supabase || busy) return
    setBusy(true)
    setDepositReviewError('')
    setDepositFixRequired(false)
    const finalNote = (note || '').trim() || (approve ? 'Approved & Paid by Admin' : 'Rejected by Admin')
    let targetUserId: string | null = deposits.find((d) => d.id === depositId)?.user_id || null
    try {
      if (!targetUserId) {
        const { data: dLookup } = await supabase
          .from('deposit_requests')
          .select('user_id')
          .eq('id', depositId)
          .maybeSingle()
        targetUserId = dLookup?.user_id || null
      }
      const { error } = await supabase.rpc('admin_review_deposit_request', {
        p_request_id: depositId,
        p_approved: approve,
        p_admin_note: finalNote
      })

      if (error) {
        console.error('[AdminDepositReview]', { code: error.code })
        const formatted = formatDepositErrorMessage(error, 'admin_review')
        setDepositFixRequired(formatted.fixSqlRequired)
        setDepositReviewError(formatted.message)
        setNotice(formatted.message)
        if (
          String(error.message || '').toLowerCase().includes('request_already_processed') ||
          String(error.message || '').toLowerCase().includes('deposit_already_credited')
        ) {
          void loadData(true)
        }
        return
      }

      setDeposits((prev) =>
        prev.map((d) =>
          d.id === depositId
            ? {
                ...d,
                status: approve ? 'approved' : 'rejected',
                reviewed_at: new Date().toISOString(),
                admin_note: finalNote,
              }
            : d
        )
      )
      setNotice(approve ? 'ডিপোজিট পেইড / সফল (Paid) হয়েছে এবং ইউজার ওয়ালেটে ব্যালেন্স যুক্ত হয়েছে!' : 'ডিপোজিট অনুরোধ বাতিল করা হয়েছে।')
      setReviewingDeposit(null)
      await Promise.allSettled([
        loadData(true),
        notifyUserWalletSync(targetUserId, 'deposit', approve ? 'approved' : 'rejected'),
      ])
    } catch (err: any) {
      console.error('[AdminDepositReviewException]', { code: err?.code })
      const formatted = formatDepositErrorMessage(err, 'admin_review')
      setDepositFixRequired(formatted.fixSqlRequired)
      setDepositReviewError(formatted.message)
      setNotice(formatted.message)
    } finally {
      setBusy(false)
    }
  }

  // Save User Override (uses audited server-side RPCs)
  async function handleSaveUserOverride(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase || !editingUser) return
    setBusy(true)
    try {
      const { error: rpcErr } = await supabase.rpc('admin_update_user_profile', {
        p_user_id: editingUser.id,
        p_full_name: editUserName.trim(),
        p_phone: editUserPhone.trim(),
        p_is_activated: editUserActivated,
        p_is_banned: editUserBanned,
        p_payment_provider: editUserPayNumber.trim() ? editUserProvider : null,
        p_payment_number: editUserPayNumber.trim() || null
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          throw new Error('ডাটাবেজে admin_update_user_profile ফাংশন পাওয়া যায়নি। Supabase SQL Editor-এ 20261113_complete_final_sync_and_features.sql রান করুন।')
        }
        throw rpcErr
      }

      // Update user wallet balances via audited admin_adjust_user_wallet RPC
      const actP = Math.max(0, Math.round((Number(editUserActiveBal) || 0) * 100))
      const refP = Math.max(0, Math.round((Number(editUserReferBal) || 0) * 100))

      const { error: walRpcErr } = await supabase.rpc('admin_adjust_user_wallet', {
        p_user_id: editingUser.id,
        p_active_balance: actP,
        p_refer_balance: refP,
        p_note: 'Admin user profile override'
      })

      if (walRpcErr) {
        if (isMissingRpcError(walRpcErr)) {
          throw new Error('প্রোফাইল আপডেট হয়েছে, কিন্তু ওয়ালেট সমন্বয়ের জন্য Supabase SQL Editor-এ 20261113_complete_final_sync_and_features.sql রান করা প্রয়োজন।')
        }
        throw walRpcErr
      }

      const updatedUserId = editingUser.id
      setNotice('ইউজার প্রোফাইল ও ওয়ালেট ব্যালেন্স সফলভাবে সংশোধন করা হয়েছে!')
      setEditingUser(null)
      await Promise.allSettled([
        loadData(),
        notifyUserWalletSync(updatedUserId, 'wallet', 'updated'),
      ])
    } catch (err: any) {
      setNotice('ইউজার আপডেট ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  function openUserEditModal(u: Row, presetActiveBal?: number, presetReferBal?: number) {
    setEditingUser(u)
    setEditUserName(u.full_name || '')
    setEditUserPhone(u.phone || '')
    setEditUserActivated(Boolean(u.is_activated))
    setEditUserBanned(Boolean(u.is_banned))
    setEditUserActiveBal(presetActiveBal !== undefined ? (presetActiveBal / 100).toString() : '0')
    setEditUserReferBal(presetReferBal !== undefined ? (presetReferBal / 100).toString() : '0')

    const pa = paymentAccountsList.find(p => p.user_id === u.id)
    const prov = (pa?.provider === 'Nagad' || pa?.provider === 'Rocket') ? pa.provider : 'bKash'
    setEditUserProvider(prov)
    const numForProv =
      prov === 'bKash'
        ? (pa?.bkash_number || (pa?.provider === 'bKash' ? pa?.account_number : '') || '')
        : prov === 'Nagad'
        ? (pa?.nagad_number || (pa?.provider === 'Nagad' ? pa?.account_number : '') || '')
        : (pa?.rocket_number || (pa?.provider === 'Rocket' ? pa?.account_number : '') || '')
    setEditUserPayNumber(numForProv || pa?.account_number || '')

    const rel = referrals.find(r => r.referred_id === u.id && r.status !== 'rejected')
    const referrerProf = rel ? users.find(x => x.id === rel.referrer_id) : null
    setEditUserReferrerInput(referrerProf?.referral_code || referrerProf?.phone || '')
    setEditPointAmount('')
    setEditPointNote('অ্যাডমিন থেকে পয়েন্ট সমন্বয়')
    setInlineRecPassword('')
    setInlineRecPin('')
    setInlineRecUnlock(true)
    setInlineRecConfirmAuth(true)

    if (supabase && presetActiveBal === undefined) {
      void supabase.from('wallets').select('*').eq('user_id', u.id).maybeSingle().then(({ data: w }) => {
        if (w) {
          const act = ((w as any).active_balance || 0) / 100
          const ref = ((w as any).refer_balance ?? w.available_balance ?? 0) / 100
          setEditUserActiveBal(act.toString())
          setEditUserReferBal(ref.toString())
        }
      })
    }
  }

  async function handleAdjustUserPointsInInspector(sign: 1 | -1) {
    if (!supabase || !editingUser) return
    const qty = Math.floor(Number(editPointAmount) || 0)
    if (qty <= 0) {
      setNotice('সঠিক পয়েন্ট সংখ্যা লিখুন (১ বা তার বেশি)।')
      return
    }
    const delta = sign * qty
    setPointAdjustBusy(true)
    try {
      const { data, error } = await supabase.rpc('admin_manage_user_points', {
        p_user_id: editingUser.id,
        p_delta: delta,
        p_note: editPointNote.trim() || (sign > 0 ? 'অ্যাডমিন পয়েন্ট যোগ করেছেন' : 'অ্যাডমিন পয়েন্ট সমন্বয় করেছেন'),
      })
      if (error) {
        if (String(error.message || '').includes('resulting_points_negative')) {
          throw new Error('ইউজারের বর্তমান পয়েন্টের চেয়ে বেশি পয়েন্ট বিয়োগ করা যাবে না।')
        }
        throw error
      }
      if (data) {
        setUserPointWallets(prev => {
          const exists = prev.some(p => p.user_id === editingUser.id)
          return exists ? prev.map(p => (p.user_id === editingUser.id ? (data as UserPointWallet) : p)) : [...prev, data as UserPointWallet]
        })
      }
      setEditPointAmount('')
      setNotice(`${editingUser.full_name || editingUser.phone}: ${delta > 0 ? `+${delta}` : delta} পয়েন্ট লাইভ আপডেট হয়েছে!`)
      await loadData(true)
    } catch (err: any) {
      setNotice('পয়েন্ট আপডেট ব্যর্থ: ' + (err?.message || 'অজানা ত্রুটি'))
    } finally {
      setPointAdjustBusy(false)
    }
  }

  async function handleInlineRecoverInInspector() {
    if (!supabase || !editingUser) return
    const cleanPass = inlineRecPassword.trim()
    const cleanPin = normalizePin4(inlineRecPin)
    if (cleanPass && cleanPass.length < 8) {
      setNotice('নতুন পাসওয়ার্ড দিলে কমপক্ষে ৮ অক্ষরের হতে হবে।')
      return
    }
    if (inlineRecPin.trim() && !/^\d{4}$/.test(cleanPin)) {
      setNotice('ব্যাকআপ পিন দিলে অবশ্যই ৪ সংখ্যার পিন হতে হবে।')
      return
    }
    setInlineRecBusy(true)
    try {
      const { error } = await supabase.rpc('admin_recover_user_account', {
        p_user_id: editingUser.id,
        p_new_password: cleanPass || null,
        p_new_pin: cleanPin || null,
        p_unlock_lockout: inlineRecUnlock,
        p_confirm_auth: inlineRecConfirmAuth,
        p_note: 'Admin 360 User Inspector recovery',
      })
      if (error) throw error
      setInlineRecPassword('')
      setInlineRecPin('')
      setNotice(`${editingUser.full_name || editingUser.phone}: লগইন/পাসওয়ার্ড/PIN রিকভারি সম্পন্ন হয়েছে!`)
      await loadData(true)
    } catch (err: any) {
      setNotice('রিকভারি ব্যর্থ: ' + (err?.message || 'Hat-Khoroch-Final-Supabase-Migration.sql রান করুন।'))
    } finally {
      setInlineRecBusy(false)
    }
  }

  function openRecoveryModal(u: Row) {
    setRecoveringUser(u)
    setRecoverNewPassword('')
    setRecoverNewPin('')
    setRecoverUnlockLockout(true)
    setRecoverConfirmAuth(true)
    setRecoverNote('অ্যাডমিন সাপোর্ট থেকে অ্যাকাউন্ট রিকভারি')
  }

  async function handleRecoverUserAccount(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase || !recoveringUser) return
    const cleanPass = recoverNewPassword.trim()
    const cleanPin = normalizePin4(recoverNewPin)

    if (cleanPass && cleanPass.length < 8) {
      setNotice('নতুন পাসওয়ার্ড দিলে কমপক্ষে ৮ অক্ষরের হতে হবে।')
      return
    }
    if (recoverNewPin.trim() && !/^\d{4}$/.test(cleanPin)) {
      setNotice('ব্যাকআপ পিন দিলে অবশ্যই সঠিক ৪ সংখ্যার পিন হতে হবে।')
      return
    }
    if (!cleanPass && !cleanPin && !recoverUnlockLockout && !recoverConfirmAuth) {
      setNotice('কমপক্ষে একটি রিকভারি অপশন নির্বাচন বা পূরণ করুন।')
      return
    }

    setRecoverBusy(true)
    try {
      const { data, error } = await supabase.rpc('admin_recover_user_account', {
        p_user_id: recoveringUser.id,
        p_new_password: cleanPass || null,
        p_new_pin: cleanPin || null,
        p_unlock_lockout: recoverUnlockLockout,
        p_confirm_auth: recoverConfirmAuth,
        p_note: recoverNote.trim() || 'Admin support account recovery',
      })
      if (error) {
        if (isMissingRpcError(error)) {
          throw new Error('ডাটাবেজে admin_recover_user_account RPC পাওয়া যায়নি। Supabase SQL Editor-এ 20261129_admin_support_full_resolution.sql রান করুন।')
        }
        throw error
      }
      const res = (data || {}) as Record<string, any>
      const doneParts: string[] = []
      if (res.password_updated) doneParts.push('পাসওয়ার্ড রিসেট')
      if (res.pin_updated) doneParts.push('৪-ডিজিট PIN রিসেট')
      if (res.lockout_cleared) doneParts.push('লগইন/রিকভারি লক আনলক')
      setNotice(`${recoveringUser.full_name || recoveringUser.phone}: ${doneParts.join(', ') || 'লগইন স্ট্যাটাস ঠিক'} সম্পন্ন হয়েছে!`)
      setRecoveringUser(null)
      await loadData(true)
    } catch (err: any) {
      setNotice('অ্যাকাউন্ট রিকভারি ব্যর্থ: ' + (err?.message || 'অজানা ত্রুটি'))
    } finally {
      setRecoverBusy(false)
    }
  }

  async function handleResolveUserReferral(referredUserId: string, referrerCodeOrPhone?: string) {
    if (!supabase) return
    setResolveReferralBusy(true)
    try {
      const { data, error } = await supabase.rpc('admin_resolve_user_referral', {
        p_referred_user_id: referredUserId,
        p_referrer_code_or_phone: (referrerCodeOrPhone || '').trim() || null,
        p_credit_bonus: true,
        p_note: 'Admin support referral resolution',
      })
      if (error) {
        if (isMissingRpcError(error)) {
          throw new Error('ডাটাবেজে admin_resolve_user_referral RPC পাওয়া যায়নি। Supabase SQL Editor-এ Hat-Khoroch-Final-Supabase-Migration.sql রান করুন।')
        }
        throw error
      }
      setNotice((data as any)?.message || 'রেফারেল বোনাস যাচাই ও সমাধান সম্পন্ন হয়েছে!')
      setRefHubRefreshTick((v) => v + 1)
      await loadData(true)
    } catch (err: any) {
      const m = String(err?.message || '')
      if (m.includes('no_referrer_linked_provide_code_or_phone')) {
        setNotice('এই ইউজারের কোনো রেফারার যুক্ত নেই। ইউজার এডিট মডালে রেফারারের কোড বা ফোন নম্বর লিখে সমাধান করুন।')
      } else if (m.includes('referrer_not_found')) {
        setNotice('প্রদত্ত রেফারেল কোড বা ফোন নম্বর দিয়ে কোনো রেফারার পাওয়া যায়নি।')
      } else {
        setNotice('রেফারেল সমাধান ব্যর্থ: ' + m)
      }
    } finally {
      setResolveReferralBusy(false)
    }
  }

  // Toggle user ban
  async function handleToggleBan(userId: string, currentBanned: boolean) {
    if (!supabase) return
    setBusy(true)
    const { error } = await supabase.rpc('admin_set_user_banned', {
      p_user_id: userId,
      p_banned: !currentBanned,
      p_note: !currentBanned ? 'Admin quick ban' : 'Admin quick unban'
    })
    if (error) {
      setNotice('স্ট্যাটাস পরিবর্তন ব্যর্থ: ' + error.message)
    } else {
      setNotice(!currentBanned ? 'ইউজার স্থগিত করা হয়েছে।' : 'ইউজার সক্রিয় করা হয়েছে।')
      await loadData()
    }
    setBusy(false)
  }

  // Helper to compress and resize image client-side & upload to app-assets bucket
  async function processAndUploadImage(file: File, folder = 'developer', maxDim = 900): Promise<{ url: string; storageUploaded: boolean }> {
    return new Promise((resolve) => {
      const reader = new FileReader()
      reader.onload = async (e) => {
        const img = new Image()
        img.onload = async () => {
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
            resolve({ url: typeof e.target?.result === 'string' ? e.target.result : '', storageUploaded: false })
            return
          }
          ctx.drawImage(img, 0, 0, width, height)

          const isTransparentBrandAsset = folder === 'branding'
          const mimeType = isTransparentBrandAsset ? 'image/png' : 'image/jpeg'
          const fileExt = isTransparentBrandAsset ? 'png' : 'jpg'

          if (supabase) {
            try {
              const blob = await new Promise<Blob | null>((resBlob) =>
                canvas.toBlob(resBlob, mimeType, isTransparentBrandAsset ? 0.92 : 0.85)
              )
              if (blob) {
                const fileName = `${folder}/${folder}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}.${fileExt}`
                const { data: uploadRes, error: uploadErr } = await supabase.storage
                  .from('app-assets')
                  .upload(fileName, blob, { contentType: mimeType, upsert: true })

                if (!uploadErr && uploadRes?.path) {
                  const { data: pubData } = supabase.storage.from('app-assets').getPublicUrl(uploadRes.path)
                  if (pubData?.publicUrl) {
                    resolve({ url: pubData.publicUrl, storageUploaded: true })
                    return
                  }
                }
              }
            } catch (err) {
              console.warn('Storage upload fallback to compressed data URL:', err)
            }
          }

          const compressedDataUrl = canvas.toDataURL(mimeType, isTransparentBrandAsset ? 0.92 : 0.82)
          resolve({ url: compressedDataUrl, storageUploaded: false })
        }
        img.src = e.target?.result as string
      }
      reader.readAsDataURL(file)
    })
  }

  // Save Settings (Full Sync + Graceful Column Fallback if remote migration not yet executed)
  async function handleSaveSettings(e?: React.FormEvent, overrides?: Record<string, any>) {
    if (e) e.preventDefault()
    if (!supabase) return
    const nextApkUrl = String(overrides?.apk_download_url ?? apkUrl).trim()
    if (nextApkUrl && !isValidApkDownloadUrl(nextApkUrl)) {
      setNotice('ত্রুটি: User App APK লিংকে Admin APK অথবা অস্থায়ী GitHub Actions artifact লিংক দেওয়া যাবে না। স্থায়ী User APK লিংক দিন (যেমন GitHub Releases বা Supabase Storage)।')
      return
    }
    const nextAdminApkUrl = String(overrides?.admin_apk_download_url ?? adminApkDownloadUrl).trim()
    if (
      nextAdminApkUrl &&
      (!/^https?:\/\//i.test(nextAdminApkUrl) || /github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+\/artifacts/i.test(nextAdminApkUrl))
    ) {
      setNotice('ত্রুটি: Admin APK লিংকে অস্থায়ী GitHub Actions artifact URL দেওয়া যাবে না। স্থায়ী HTTPS Release/Storage .apk লিংক দিন।')
      return
    }
    const parsedRefComm = Number(referralCommission)
    if (!Number.isFinite(parsedRefComm) || parsedRefComm < 0) {
      setNotice('ত্রুটি: রেফারেল বোনাসের পরিমাণ ০ বা তার বেশি বৈধ সংখ্যা হতে হবে।')
      return
    }
    setBusy(true)
    try {
      const activeSupportWa = (supportWhatsapp || devWhatsapp || whatsapp).trim()
      const activeDevWa = (devWhatsapp || supportWhatsapp || whatsapp).trim()
      const activeWa = (whatsapp || supportWhatsapp || devWhatsapp).trim()

      const activeSupportTg = (supportTelegram || devTelegram || telegram).trim()
      const activeDevTg = (devTelegram || supportTelegram || telegram).trim()
      const activeTg = (telegram || supportTelegram || devTelegram).trim()

      const payload: Record<string, any> = {
        activation_fee_paisa: Math.round(Number(activationFee) * 100),
        referral_commission_paisa: Math.round(Number(referralCommission) * 100),
        withdrawal_commission_percent: Number(withdrawalPercent),
        minimum_withdrawal_paisa: Math.round(Number(minimumWithdrawal) * 100),
        cashout_charge_per_thousand: Number.isFinite(Number(cashoutCharge)) ? Number(cashoutCharge) : 18.50,
        maintenance_mode: maintenanceMode,
        bkash_number: bkashNumber.trim(),
        nagad_number: nagadNumber.trim(),
        rocket_number: rocketNumber.trim(),
        deposit_bkash_number: (depositBkashNumber || bkashNumber).trim(),
        deposit_nagad_number: (depositNagadNumber || nagadNumber).trim(),
        deposit_rocket_number: (depositRocketNumber || rocketNumber).trim(),
        gateway_mode: gatewayMode,
        activation_instruction_text: instructionText.trim(),
        telegram_url: activeTg,
        whatsapp_url: activeWa,
        apk_download_url: apkUrl.trim(),
        developer_name: devName.trim(),
        developer_title: devTitle.trim(),
        developer_bio: devBio.trim(),
        developer_email: devEmail.trim(),
        developer_photo_url: devPhoto.trim(),
        developer_youtube_url: devYoutube.trim(),
        developer_facebook_url: devFacebook.trim(),
        developer_whatsapp_url: activeDevWa,
        developer_telegram_url: activeDevTg,
        developer_tiktok_url: devTiktok.trim(),
        developer_website_url: devWebsite.trim(),
        project_name: projectName.trim() || 'হাত খরচ',
        project_version: projectVersion.trim() || 'v1.0.0',
        project_location: projectLocation.trim() || 'Bangladesh',
        project_mission: projectMission.trim(),
        support_notice_text: supportNotice.trim(),
        support_whatsapp_number: activeSupportWa,
        support_telegram_username: activeSupportTg,
        support_email: supportEmail.trim(),
        support_phone: supportPhone.trim(),
        footer_text: footerText.trim(),
        footer_subtext: footerSubtext.trim(),
        app_logo_url: appLogoUrl.trim(),
        app_icon_url: (appIconUrl || appLogoUrl).trim(),
        app_tagline: appTagline.trim(),
        referral_poster_url: referralPosterUrl.trim() || '/icons/referral-banner-hero.jpg',
        referral_share_note: referralShareNote.trim() || DEFAULT_REFERRAL_SHARE_NOTE,
        pwa_latest_version: pwaLatestVersion.trim() || USER_APP_VERSION,
        pwa_update_title: pwaUpdateTitle.trim(),
        pwa_update_description: pwaUpdateDesc.trim(),
        pwa_new_features: pwaNewFeatures.trim(),
        pwa_bug_fixes: pwaBugFixes.trim(),
        pwa_update_url: pwaUpdateUrl.trim(),
        pwa_update_mandatory: Boolean(pwaUpdateMandatory),
        pwa_update_published: Boolean(pwaUpdatePublished),
        pwa_updated_at: new Date().toISOString(),
        apk_latest_version: apkLatestVersion.trim() || USER_APP_VERSION,
        apk_version_code: Math.max(1, Math.round(Number(apkVersionCode) || 1)),
        apk_update_title: apkUpdateTitle.trim(),
        apk_update_description: apkUpdateDesc.trim(),
        apk_update_mandatory: Boolean(apkUpdateMandatory),
        apk_update_published: Boolean(apkUpdatePublished),
        apk_updated_at: new Date().toISOString(),
        admin_latest_version: adminLatestVersion.trim() || ADMIN_APP_VERSION,
        admin_apk_version_code: Math.max(1, Math.round(Number(adminApkVersionCode) || 1)),
        admin_update_title: adminUpdateTitle.trim(),
        admin_update_description: adminUpdateDesc.trim(),
        admin_update_url: adminUpdateUrl.trim(),
        admin_apk_download_url: adminApkDownloadUrl.trim(),
        admin_update_mandatory: Boolean(adminUpdateMandatory),
        admin_update_published: Boolean(adminUpdatePublished),
        admin_updated_at: new Date().toISOString(),
        ...(overrides || {}),
      }

      // 1. Update local provider & cache immediately
      applyLocalSettingsPatch(payload)

      // 2. Persist to Supabase
      let saveError: any = null
      let partialSchemaFallback = false

      const { error: rpcErr } = await supabase.rpc('admin_save_all_settings', { p_payload: payload })
      if (!rpcErr) {
        const brandSyncPayload = {
          project_name: payload.project_name,
          app_logo_url: payload.app_logo_url,
          app_icon_url: payload.app_icon_url,
          app_tagline: payload.app_tagline,
          referral_share_note: payload.referral_share_note,
          updated_at: new Date().toISOString(),
        }
        const { error: shareNoteErr } = await supabase
          .from('support_settings')
          .update(brandSyncPayload)
          .eq('id', 'primary')
        if (
          shareNoteErr &&
          (shareNoteErr.code === 'PGRST204' ||
            shareNoteErr.code === '42703' ||
            /column|schema cache/i.test(shareNoteErr.message || ''))
        ) {
          await supabase
            .from('support_settings')
            .update({
              project_name: payload.project_name,
              app_logo_url: payload.app_logo_url,
              updated_at: new Date().toISOString(),
            })
            .eq('id', 'primary')
        } else if (shareNoteErr) {
          console.warn('brand/share_note sync warning:', shareNoteErr.message)
        }
      }
      if (rpcErr) {
        const { error: bizErr } = await supabase.from('app_business_settings').upsert({
          id: 'primary',
          activation_fee_paisa: payload.activation_fee_paisa,
          referral_commission_paisa: payload.referral_commission_paisa,
          withdrawal_commission_percent: payload.withdrawal_commission_percent,
          minimum_withdrawal_paisa: payload.minimum_withdrawal_paisa,
          cashout_charge_per_thousand: payload.cashout_charge_per_thousand,
          maintenance_mode: payload.maintenance_mode
        })

        const fullSupportRow = {
          id: 'primary',
          bkash_number: payload.bkash_number,
          nagad_number: payload.nagad_number,
          rocket_number: payload.rocket_number,
          deposit_bkash_number: payload.deposit_bkash_number,
          deposit_nagad_number: payload.deposit_nagad_number,
          deposit_rocket_number: payload.deposit_rocket_number,
          gateway_mode: payload.gateway_mode,
          activation_instruction_text: payload.activation_instruction_text,
          telegram_url: payload.telegram_url,
          whatsapp_url: payload.whatsapp_url,
          apk_download_url: payload.apk_download_url,
          developer_name: payload.developer_name,
          developer_title: payload.developer_title,
          developer_bio: payload.developer_bio,
          developer_email: payload.developer_email,
          developer_photo_url: payload.developer_photo_url,
          developer_youtube_url: payload.developer_youtube_url,
          developer_facebook_url: payload.developer_facebook_url,
          developer_whatsapp_url: payload.developer_whatsapp_url,
          developer_telegram_url: payload.developer_telegram_url,
          developer_tiktok_url: payload.developer_tiktok_url,
          developer_website_url: payload.developer_website_url,
          project_name: payload.project_name,
          project_version: payload.project_version,
          project_location: payload.project_location,
          project_mission: payload.project_mission,
          support_notice_text: payload.support_notice_text,
          support_whatsapp_number: payload.support_whatsapp_number,
          support_telegram_username: payload.support_telegram_username,
          support_email: payload.support_email,
          support_phone: payload.support_phone,
          footer_text: payload.footer_text,
          footer_subtext: payload.footer_subtext,
          app_logo_url: payload.app_logo_url,
          app_icon_url: payload.app_icon_url,
          app_tagline: payload.app_tagline,
          referral_poster_url: payload.referral_poster_url,
          referral_share_note: payload.referral_share_note,
          pwa_latest_version: payload.pwa_latest_version,
          pwa_update_title: payload.pwa_update_title,
          pwa_update_description: payload.pwa_update_description,
          pwa_new_features: payload.pwa_new_features,
          pwa_bug_fixes: payload.pwa_bug_fixes,
          pwa_update_url: payload.pwa_update_url,
          pwa_update_mandatory: payload.pwa_update_mandatory,
          pwa_update_published: payload.pwa_update_published,
          pwa_updated_at: payload.pwa_updated_at,
          apk_latest_version: payload.apk_latest_version,
          apk_version_code: payload.apk_version_code,
          apk_update_title: payload.apk_update_title,
          apk_update_description: payload.apk_update_description,
          apk_update_mandatory: payload.apk_update_mandatory,
          apk_update_published: payload.apk_update_published,
          apk_updated_at: payload.apk_updated_at,
          admin_latest_version: payload.admin_latest_version,
          admin_apk_version_code: payload.admin_apk_version_code,
          admin_update_title: payload.admin_update_title,
          admin_update_description: payload.admin_update_description,
          admin_update_url: payload.admin_update_url,
          admin_apk_download_url: payload.admin_apk_download_url,
          admin_update_mandatory: payload.admin_update_mandatory,
          admin_update_published: payload.admin_update_published,
          admin_updated_at: payload.admin_updated_at
        }

        const { error: suppErr } = await supabase.from('support_settings').upsert(fullSupportRow)
        if (suppErr) {
          // If remote DB hasn't run 20261113 SQL migration yet, save baseline columns cleanly
          const isMissingCol =
            suppErr.code === 'PGRST204' ||
            suppErr.code === '42703' ||
            /column|schema cache/i.test(suppErr.message || '')
          if (isMissingCol) {
            partialSchemaFallback = true
            const { error: baseErr } = await supabase.from('support_settings').upsert({
              id: 'primary',
              bkash_number: payload.bkash_number,
              nagad_number: payload.nagad_number,
              rocket_number: payload.rocket_number,
              deposit_bkash_number: payload.deposit_bkash_number,
              deposit_nagad_number: payload.deposit_nagad_number,
              deposit_rocket_number: payload.deposit_rocket_number,
              gateway_mode: payload.gateway_mode,
              activation_instruction_text: payload.activation_instruction_text,
              telegram_url: payload.telegram_url,
              whatsapp_url: payload.whatsapp_url,
              apk_download_url: payload.apk_download_url,
              developer_name: payload.developer_name,
              developer_title: payload.developer_title,
              developer_bio: payload.developer_bio,
              developer_photo_url: payload.developer_photo_url,
              developer_youtube_url: payload.developer_youtube_url,
              developer_facebook_url: payload.developer_facebook_url,
              developer_whatsapp_url: payload.developer_whatsapp_url,
              developer_telegram_url: payload.developer_telegram_url,
              developer_tiktok_url: payload.developer_tiktok_url,
              developer_website_url: payload.developer_website_url,
              project_name: payload.project_name,
              project_version: payload.project_version,
              project_location: payload.project_location,
              project_mission: payload.project_mission,
              support_notice_text: payload.support_notice_text,
              support_whatsapp_number: payload.support_whatsapp_number,
              support_telegram_username: payload.support_telegram_username,
              footer_text: payload.footer_text,
              footer_subtext: payload.footer_subtext,
              app_logo_url: payload.app_logo_url
            })
            if (baseErr || bizErr) saveError = baseErr || bizErr
          } else {
            saveError = suppErr || bizErr
          }
        } else if (bizErr) {
          saveError = bizErr
        }
      }

      if (saveError) {
        throw new Error(saveError.message || 'ডাটাবেজে সেটিংস সংরক্ষণ করা সম্ভব হয়নি।')
      }

      // 3. Broadcast & refresh central settings
      try {
        const syncChannel = new BroadcastChannel(SETTINGS_SYNC_CHANNEL)
        syncChannel.postMessage({ type: 'SETTINGS_UPDATED', payload })
        syncChannel.close()
      } catch {
        // ignore
      }

      if (partialSchemaFallback) {
        setNotice('মূল সেটিংস Supabase-এ সংরক্ষিত হয়েছে। নতুন PWA/Email/Logo কলাম সিঙ্ক করতে Supabase SQL Editor-এ 20261113_complete_final_sync_and_features.sql রান করুন।')
      } else {
        setNotice('সকল অ্যাপ, ব্র্যান্ডিং ও ডেভেলপার সেটিংস সফলভাবে Supabase ডাটাবেজে সংরক্ষিত ও ইউজার অ্যাপে প্রকাশিত হয়েছে!')
      }

      await refreshSettings()
      await loadData()
    } catch (err: any) {
      setNotice('সেটিংস সংরক্ষণ ব্যর্থ: ' + (err.message || 'অজানা ত্রুটি'))
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateTicket(ticketId: string, nextStatus: 'replied' | 'resolved', overrideReply?: string) {
    if (!supabase) return
    const existingTicket = tickets.find(x => x.id === ticketId)
    const replyText = (overrideReply !== undefined ? overrideReply : (ticketReplies[ticketId] ?? existingTicket?.admin_reply ?? '')).trim()
    if (nextStatus === 'replied' && !replyText) {
      setNotice('উত্তর পাঠাতে আগে টেক্সট বক্সে উত্তর লিখুন।')
      return
    }
    setBusy(true)
    try {
      const { error: rpcErr } = await supabase.rpc('admin_reply_support_ticket', {
        p_ticket_id: ticketId,
        p_status: nextStatus,
        p_admin_reply: replyText || null,
        p_notify_user: true,
      })
      if (rpcErr) {
        if (!isMissingRpcError(rpcErr)) throw rpcErr
        const updatePayload: Record<string, any> = { status: nextStatus, updated_at: new Date().toISOString() }
        if (replyText) updatePayload.admin_reply = replyText
        const { error } = await supabase.from('support_tickets').update(updatePayload).eq('id', ticketId)
        if (error) throw error
        if (existingTicket?.user_id) {
          try {
            await supabase.from('notifications').insert({
              user_id: existingTicket.user_id,
              category: 'support',
              title: nextStatus === 'resolved' ? 'সাপোর্ট টিকেট সমাধান হয়েছে' : 'সাপোর্ট টিকেটে অ্যাডমিনের উত্তর এসেছে',
              body: replyText || `আপনার "${existingTicket.subject || 'সাপোর্ট'}" টিকেটটি সমাধান করা হয়েছে।`,
            })
          } catch {
            // ignore non-critical notification failure
          }
        }
      }
      setNotice(nextStatus === 'resolved' ? 'সাপোর্ট টিকেট সমাধানকৃত হয়েছে এবং ইউজারকে নোটিফিকেশন পাঠানো হয়েছে!' : 'ইউজারের টিকেটে উত্তর ও নোটিফিকেশন পাঠানো হয়েছে!')
      await loadData(true)
    } catch (err: any) {
      setNotice('সাপোর্ট টিকেট আপডেট ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleSendCentralizedNotification(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase) return
    const title = notifTitle.trim()
    const body = notifBody.trim()
    if (!title || !body) {
      setNotice('নোটিফিকেশনের শিরোনাম এবং বিস্তারিত বার্তা উভয়ই লিখুন।')
      return
    }
    if (notifMode === 'selected' && notifSelectedUserIds.length === 0) {
      setNotice('কমপক্ষে ১ জন ইউজার নির্বাচন করুন।')
      return
    }

    let scheduledIso: string | null = null
    if (notifSendTiming === 'scheduled') {
      const parsed = new Date(notifScheduledAt)
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now() + 15_000) {
        setNotice('শিডিউলের জন্য ভবিষ্যতের সঠিক তারিখ ও সময় নির্বাচন করুন।')
        return
      }
      scheduledIso = parsed.toISOString()
    }

    setNotifBusy(true)
    try {
      const { data, error } = await supabase.rpc('admin_send_notification', {
        p_mode: notifMode,
        p_user_ids: notifMode === 'selected' ? notifSelectedUserIds : [],
        p_title: title,
        p_body: body,
        p_scheduled_at: scheduledIso,
      })
      if (error) throw error

      const res = (data || {}) as Record<string, any>
      setNotifTitle('')
      setNotifBody('')
      if (notifMode === 'selected') {
        setNotifSelectedUserIds([])
      }
      setNotifSendTiming('now')
      if (res.status === 'scheduled') {
        setNotice(`নোটিফিকেশন শিডিউল করা হয়েছে (${new Date(res.scheduled_at).toLocaleString('bn-BD')})।`)
      } else {
        setNotice(
          notifMode === 'all'
            ? `সকল ইউজারের (${res.sent_count || 0} জন) কাছে নোটিফিকেশন পাঠানো হয়েছে!`
            : `নির্বাচিত ${res.sent_count || 0} জন ইউজারের কাছে নোটিফিকেশন পাঠানো হয়েছে!`,
        )
      }
      await loadData(true)
    } catch (err: any) {
      setNotice('নোটিফিকেশন পাঠানো ব্যর্থ: ' + (err?.message || 'SQL মাইগ্রেশন রান করা আছে কিনা যাচাই করুন।'))
    } finally {
      setNotifBusy(false)
    }
  }

  async function handleCancelScheduledNotification(campaignId: string) {
    if (!supabase || !campaignId) return
    setNotifBusy(true)
    try {
      const { error } = await supabase.rpc('admin_cancel_scheduled_notification', {
        p_campaign_id: campaignId,
      })
      if (error) throw error
      setNotice('শিডিউল করা নোটিফিকেশন বাতিল করা হয়েছে।')
      await loadData(true)
    } catch (err: any) {
      setNotice('শিডিউল বাতিল ব্যর্থ: ' + (err?.message || 'অজানা ত্রুটি'))
    } finally {
      setNotifBusy(false)
    }
  }

  async function handleDeleteNotificationCampaign(campaignId: string) {
    if (!supabase || !campaignId) return
    setNotifBusy(true)
    try {
      const rpcRes = await supabase.rpc('admin_delete_notification_campaign', {
        p_campaign_id: campaignId,
      })
      if (rpcRes.error) {
        const direct = await supabase
          .from('notification_campaigns')
          .delete()
          .eq('id', campaignId)
          .select('id')
        if (direct.error) throw direct.error
        if (!direct.data || direct.data.length === 0) {
          throw new Error('ডাটাবেজ থেকে ডিলিট হয়নি। অনুগ্রহ করে নতুন SQL কোড রান করুন।')
        }
      }
      setNotifCampaigns((prev) => prev.filter((c) => c.id !== campaignId))
      setNotice('নোটিফিকেশনটি স্থায়ীভাবে ডিলিট করা হয়েছে।')
      await loadData(true)
    } catch (err: any) {
      setNotice('নোটিফিকেশন ডিলিট ব্যর্থ: ' + (err?.message || 'অজানা ত্রুটি'))
    } finally {
      setNotifBusy(false)
    }
  }

  function syncPrizeSlots(
    targetCount: number,
    existingList?: Array<{
      rank?: number
      amount_paisa?: number
      prize?: string
      amount?: string
      label?: string
      gift_name?: string
      giftName?: string
      gift_image_url?: string
      giftImageUrl?: string
      gift_description?: string
      giftDescription?: string
    }>
  ) {
    const count = Math.max(1, Math.min(50, Math.floor(targetCount || 3)))
    const fallbackAmounts = ['5000', '3350', '1650', '1000', '500']
    const source = existingList && existingList.length > 0 ? existingList : campPrizes
    return Array.from({ length: count }, (_, idx) => {
      const rank = idx + 1
      const found = source.find((p) => Number(p.rank || 0) === rank) || source[idx]
      const amt =
        found?.amount !== undefined
          ? String(found.amount)
          : found?.amount_paisa !== undefined
          ? String(Math.round(Number(found.amount_paisa || 0) / 100))
          : fallbackAmounts[idx] || '500'
      const gName = found?.giftName ?? found?.gift_name ?? ''
      const gImg = found?.giftImageUrl ?? found?.gift_image_url ?? ''
      const gDesc = found?.giftDescription ?? found?.gift_description ?? ''
      return {
        rank,
        amount: amt,
        label: found?.label || (found?.prize && !/^৳[\d,.\s]+নগদ$/u.test(String(found.prize).trim()) ? String(found.prize) : ''),
        giftName: String(gName || ''),
        giftImageUrl: String(gImg || ''),
        giftDescription: String(gDesc || ''),
      }
    })
  }

  function applyAutoSplitToPool(poolStr: string, winnersCountRaw: number, splitType: 'weighted' | 'equal' = 'weighted') {
    const pool = Math.max(0, Number(poolStr || 0))
    const count = Math.max(1, Math.min(50, Math.floor(winnersCountRaw || 1)))
    const amounts = computeAutoSplitAmounts(pool, count, splitType)
    setCampPrizes((prev) => {
      const synced = syncPrizeSlots(count, prev)
      return synced.map((slot, idx) => ({
        ...slot,
        amount: amounts[idx] ?? slot.amount,
      }))
    })
  }

  function handleWinnerCountChange(nextCountRaw: number) {
    const clamped = Math.max(1, Math.min(50, Math.floor(nextCountRaw || 1)))
    setCampWinnersCount(clamped)
    if (campPrizeMode === 'cash' && Number(campTotalPoolTaka || 0) > 0) {
      applyAutoSplitToPool(campTotalPoolTaka, clamped, 'weighted')
    } else {
      setCampPrizes((prev) => syncPrizeSlots(clamped, prev))
    }
  }

  function openCampaignEditor(camp: Row | null, defaultLifecycle: 'live' | 'past' = 'live') {
    if (camp && camp.id) {
      const isHist = ['completed', 'ended'].includes(String(camp.status || '').toLowerCase())
      const rawPrizes = Array.isArray(camp.prizes) ? camp.prizes : []
      const count = Math.max(1, Number(camp.total_winners || rawPrizes.length || 3))
      const mode: 'cash' | 'gift' = camp.prize_mode === 'gift' ? 'gift' : 'cash'
      const sumFromPrizes = Math.round(
        rawPrizes.reduce((acc: number, p: any) => acc + Number(p.amount_paisa || 0), 0) / 100
      )
      const poolTaka = camp.total_prize_pool_paisa ? Math.round(Number(camp.total_prize_pool_paisa) / 100) : sumFromPrizes
      const inferredEndMode: 'target_only' | 'time_and_target' | 'time_only' =
        camp.end_mode === 'target_only' || camp.end_mode === 'time_and_target' || camp.end_mode === 'time_only'
          ? camp.end_mode
          : camp.end_time
            ? 'time_and_target'
            : 'target_only'

      setEditingCampaign(camp)
      setCampLifecycle(isHist ? 'past' : 'live')
      setCampPrizeMode(mode)
      setCampTotalPoolTaka(String(poolTaka || 0))
      setCampEndMode(inferredEndMode)
      setCampNumber(String(camp.campaign_number || 1))
      setCampTitle(camp.title || '')
      setCampDesc(camp.description || '')
      setCampType((camp.campaign_type as any) || 'monthly')
      setCampTargetRefs(String(camp.target_referrals ?? 1000))
      setCampAchievedRefs(String(camp.achieved_referrals ?? 0))
      setCampWinnersCount(count)
      setCampPrizes(syncPrizeSlots(count, rawPrizes))
      if (camp.start_time) setCampStart(toLocalDateTimeInput(camp.start_time))
      if (camp.end_time) {
        setCampEnd(toLocalDateTimeInput(camp.end_time))
      } else {
        const d = new Date()
        d.setMonth(d.getMonth() + 1)
        setCampEnd(toLocalDateTimeInput(d))
      }
    } else {
      const nextNum =
        campaigns.reduce((mx, c) => Math.max(mx, Number(c.campaign_number || 0)), 0) + 1
      const now = new Date()
      const pastStart = new Date(now.getTime() - 30 * 86400 * 1000)
      const nextMonth = new Date()
      nextMonth.setMonth(nextMonth.getMonth() + 1)
      const defaultPool = '10000'
      const splitAmounts = computeAutoSplitAmounts(Number(defaultPool), 3, 'weighted')

      setEditingCampaign({} as any)
      setCampLifecycle(defaultLifecycle)
      setCampPrizeMode('cash')
      setCampTotalPoolTaka(defaultPool)
      setCampEndMode('target_only')
      setCampNumber(String(nextNum))
      setCampTitle('')
      setCampDesc('')
      setCampType('monthly')
      setCampTargetRefs('1000')
      setCampAchievedRefs(defaultLifecycle === 'past' ? '1000' : '0')
      setCampWinnersCount(3)
      setCampStart(toLocalDateTimeInput(defaultLifecycle === 'past' ? pastStart : now))
      setCampEnd(toLocalDateTimeInput(defaultLifecycle === 'past' ? now : nextMonth))
      setCampPrizes([
        { rank: 1, amount: splitAmounts[0], label: '', giftName: '', giftImageUrl: '', giftDescription: '' },
        { rank: 2, amount: splitAmounts[1], label: '', giftName: '', giftImageUrl: '', giftDescription: '' },
        { rank: 3, amount: splitAmounts[2], label: '', giftName: '', giftImageUrl: '', giftDescription: '' },
      ])
    }
  }

  function openWinnerEditor(camp: Row | null, winner: Row | null) {
    const targetCamp =
      camp ||
      campaigns.find((c) => c.id === winner?.campaign_id) ||
      activeCampaign ||
      campaigns[0] ||
      null
    if (!targetCamp && !winner) {
      setNotice('প্রথমে একটি রেফারেল ক্যাম্পেইন তৈরি করুন।')
      return
    }
    const existingForCamp = campaignWinners.filter((w) => w.campaign_id === targetCamp?.id)
    const defaultRank = winner
      ? Number(winner.rank || 1)
      : existingForCamp.reduce((mx, w) => Math.max(mx, Number(w.rank || 0)), 0) + 1
    const matchedPrize = Array.isArray(targetCamp?.prizes)
      ? targetCamp.prizes.find((p: any) => Number(p.rank) === defaultRank)
      : null
    const inferredMode: 'cash' | 'gift' =
      winner?.prize_mode === 'gift' || winner?.gift_image_url || winner?.gift_name
        ? 'gift'
        : targetCamp?.prize_mode === 'gift'
          ? 'gift'
          : 'cash'

    setEditingWinner(winner || ({} as any))
    setWinnerCampaignId(winner?.campaign_id || targetCamp?.id || '')
    setWinnerUserId(winner?.user_id || '')
    setWinnerName(winner?.winner_name || winner?.profiles?.full_name || userById.get(winner?.user_id)?.full_name || '')
    setWinnerAvatarUrl(winner?.winner_avatar_url || winner?.profiles?.avatar_url || userById.get(winner?.user_id)?.avatar_url || '')
    setWinnerRank(String(defaultRank))
    setWinnerRefCount(String(winner?.referral_count ?? 0))
    setWinnerPrizeMode(inferredMode)
    setWinnerPrizeTaka(
      winner
        ? String(Math.round(Number(winner.prize_amount_paisa ?? winner.prize_amount ?? 0) / 100))
        : matchedPrize?.amount_paisa
        ? String(Math.round(Number(matchedPrize.amount_paisa) / 100))
        : '1000'
    )
    setWinnerPrizeDesc(winner?.prize_description || winner?.prize_text || matchedPrize?.prize || '')
    setWinnerGiftName(winner?.gift_name || matchedPrize?.gift_name || '')
    setWinnerGiftImageUrl(winner?.gift_image_url || matchedPrize?.gift_image_url || '')
    setWinnerGiftDescription(winner?.gift_description || matchedPrize?.gift_description || '')
    setWinnerClaimStatus((winner?.claim_status as any) || 'unclaimed')
    setWinnerWonAt(
      winner?.won_at || winner?.created_at
        ? toLocalDateTimeInput(winner.won_at || winner.created_at)
        : toLocalDateTimeInput()
    )
    setWinnerPayoutStatus((winner?.payout_status as any) || 'delivered')
    setWinnerCampNumber(String(winner?.campaign_number ?? targetCamp?.campaign_number ?? 1))
    setWinnerTargetRefs(String(winner?.target_referrals ?? targetCamp?.target_referrals ?? 1000))
    setWinnerAchievedRefs(
      String(
        winner?.achieved_referrals ??
          targetCamp?.achieved_referrals ??
          (targetCamp?.id === activeCampaignStats.campaign?.id ? activeCampaignStats.achieved : 0)
      )
    )
  }

  async function handleToggleCampaignStatus(campId: string, nextStatus: 'active' | 'paused' | 'completed') {
    if (!supabase) return
    setBusy(true)
    setCampActionBusyId(`toggle:${campId}`)
    try {
      const { error } = await supabase.from('referral_campaigns').update({ status: nextStatus }).eq('id', campId)
      if (error) throw error
      setNotice(nextStatus === 'paused' ? 'ক্যাম্পেইন স্থগিত করা হয়েছে।' : nextStatus === 'active' ? 'ক্যাম্পেইন চালু করা হয়েছে!' : 'ক্যাম্পেইন সম্পন্ন হিসেবে মার্ক করা হয়েছে।')
      await loadData()
    } catch (err: any) {
      setNotice('ক্যাম্পেইন স্ট্যাটাস আপডেট ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
      setCampActionBusyId(null)
    }
  }

  // Campaign create / edit (Dual Mode: Cash Auto-Split Pool + Gift Mode + Optional End Date + Past Campaign Record)
  async function handleSaveCampaign(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase || !campTitle.trim()) return
    const totalWinners = Math.max(1, Math.min(50, Math.floor(Number(campWinnersCount) || 3)))
    const targetReferrals = Math.max(0, Math.floor(Number(campTargetRefs) || 0))
    const parsedCampNumber = Math.max(1, Math.floor(Number(campNumber) || 1))
    const syncedSlots = syncPrizeSlots(totalWinners, campPrizes)

    setBusy(true)
    try {
      const prizes = syncedSlots.map((slot) => {
        if (campPrizeMode === 'gift') {
          const gName = (slot.giftName || slot.label || '').trim() || `গিফট পুরস্কার #${slot.rank}`
          return {
            rank: slot.rank,
            prize: gName,
            amount_paisa: 0,
            gift_name: gName,
            gift_image_url: (slot.giftImageUrl || '').trim(),
            gift_description: (slot.giftDescription || '').trim(),
          }
        }
        const taka = Math.max(0, Number(slot.amount || 0))
        const paisa = Math.round(taka * 100)
        const textLabel = (slot.label || '').trim() || `৳${taka.toLocaleString('bn-BD')} নগদ`
        return {
          rank: slot.rank,
          prize: textLabel,
          amount_paisa: paisa,
        }
      })

      const poolPaisa =
        campPrizeMode === 'gift'
          ? 0
          : Math.round(
              (Number(campTotalPoolTaka || 0) ||
                prizes.reduce((acc, p) => acc + Number(p.amount_paisa || 0), 0) / 100) * 100
            )
      const startIso = new Date(campStart).toISOString()
      const endIso =
        campLifecycle === 'live' && campEndMode === 'target_only'
          ? null
          : campEnd
            ? new Date(campEnd).toISOString()
            : null
      const nextStatus =
        campLifecycle === 'past'
          ? 'completed'
          : editingCampaign?.id
            ? editingCampaign.status === 'completed'
              ? 'active'
              : editingCampaign.status || 'active'
            : 'active'
      const achievedVal = campLifecycle === 'past' ? Math.max(0, Math.floor(Number(campAchievedRefs) || 0)) : null

      const { error: rpcErr } = await supabase.rpc('admin_upsert_referral_campaign', {
        p_id: editingCampaign?.id || null,
        p_campaign_number: parsedCampNumber,
        p_title: campTitle.trim(),
        p_description: campDesc.trim(),
        p_campaign_type: campType,
        p_start_time: startIso,
        p_end_time: endIso,
        p_total_winners: totalWinners,
        p_target_referrals: targetReferrals,
        p_prizes: prizes,
        p_status: nextStatus,
        p_prize_mode: campPrizeMode,
        p_total_prize_pool_paisa: poolPaisa,
        p_end_mode: campEndMode,
        p_achieved_referrals: achievedVal,
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const payload: Record<string, any> = {
            title: campTitle.trim(),
            description: campDesc.trim(),
            campaign_type: campType,
            prize_mode: campPrizeMode,
            total_prize_pool_paisa: poolPaisa,
            end_mode: campEndMode,
            start_time: startIso,
            end_time: endIso,
            total_winners: totalWinners,
            target_referrals: targetReferrals,
            campaign_number: parsedCampNumber,
            prizes,
            status: nextStatus,
          }
          if (achievedVal !== null) payload.achieved_referrals = achievedVal
          if (editingCampaign?.id) {
            const { error: upErr } = await supabase.from('referral_campaigns').update(payload).eq('id', editingCampaign.id)
            if (upErr) throw upErr
          } else {
            const { error: insErr } = await supabase.from('referral_campaigns').insert(payload)
            if (insErr) throw insErr
          }
        } else {
          throw rpcErr
        }
      }

      setNotice(
        editingCampaign?.id
          ? 'ক্যাম্পেইন সফলভাবে আপডেট হয়েছে!'
          : campLifecycle === 'past'
            ? 'পূর্বের সম্পন্ন ক্যাম্পেইন সংরক্ষণ হয়েছে! এখন এতে বিজয়ী যোগ করতে পারবেন।'
            : 'নতুন মেগা ক্যাম্পেইন সফলভাবে তৈরি হয়েছে!'
      )
      setEditingCampaign(null)
      await loadData()
    } catch (err: any) {
      setNotice('ক্যাম্পেইন সংরক্ষণ ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleDeclareCampaignWinners(campId: string) {
    if (!supabase) return
    setBusy(true)
    setCampActionBusyId(`declare:${campId}`)
    try {
      const { error } = await supabase.rpc('admin_declare_campaign_winners', { p_campaign_id: campId })
      if (error) throw error
      setNotice('লাইভ লিডারবোর্ড অনুযায়ী ক্যাম্পেইনের বিজয়ীরা সফলভাবে ঘোষিত ও সংরক্ষিত হয়েছেন!')
      await loadData()
    } catch (err: any) {
      setNotice('বিজয়ী ঘোষণা ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
      setCampActionBusyId(null)
    }
  }

  async function handleSaveWinner(e: React.FormEvent) {
    e.preventDefault()
    if (!supabase || !winnerCampaignId) return
    const trimmedName = winnerName.trim()
    if (!trimmedName) {
      setNotice('বিজয়ীর নাম লিখুন অথবা ইউজার সিলেক্ট করুন।')
      return
    }
    setBusy(true)
    try {
      const rankNum = Math.max(1, Math.floor(Number(winnerRank) || 1))
      const refNum = Math.max(0, Math.floor(Number(winnerRefCount) || 0))
      const isGift = winnerPrizeMode === 'gift'
      const taka = isGift ? 0 : Math.max(0, Number(winnerPrizeTaka) || 0)
      const paisa = Math.round(taka * 100)
      const gName = winnerGiftName.trim()
      const descText = isGift
        ? winnerPrizeDesc.trim() || gName || 'গিফট পুরস্কার'
        : winnerPrizeDesc.trim() || `৳${taka.toLocaleString('bn-BD')} নগদ`
      const wonIso = winnerWonAt ? new Date(winnerWonAt).toISOString() : new Date().toISOString()
      const campNum = Math.max(1, Math.floor(Number(winnerCampNumber) || 1))
      const targetNum = Math.max(0, Math.floor(Number(winnerTargetRefs) || 0))
      const achievedNum = Math.max(0, Math.floor(Number(winnerAchievedRefs) || 0))

      const { error: rpcErr } = await supabase.rpc('admin_upsert_campaign_winner', {
        p_winner_id: editingWinner?.id || null,
        p_campaign_id: winnerCampaignId,
        p_user_id: winnerUserId || null,
        p_winner_name: trimmedName,
        p_winner_avatar_url: winnerAvatarUrl.trim() || null,
        p_rank: rankNum,
        p_referral_count: refNum,
        p_prize_amount_paisa: paisa,
        p_prize_description: descText,
        p_won_at: wonIso,
        p_payout_status: winnerPayoutStatus,
        p_target_referrals: targetNum,
        p_achieved_referrals: achievedNum,
        p_campaign_number: campNum,
        p_prize_mode: winnerPrizeMode,
        p_gift_name: isGift ? gName || descText : null,
        p_gift_image_url: isGift ? winnerGiftImageUrl.trim() || null : null,
        p_gift_description: isGift ? winnerGiftDescription.trim() || null : null,
        p_claim_status: winnerClaimStatus,
      })

      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const payload: Record<string, any> = {
            campaign_id: winnerCampaignId,
            user_id: winnerUserId || null,
            winner_name: trimmedName,
            winner_avatar_url: winnerAvatarUrl.trim() || null,
            rank: rankNum,
            referral_count: refNum,
            prize_amount_paisa: paisa,
            prize_description: descText,
            payout_status: winnerPayoutStatus,
            won_at: wonIso,
            campaign_number: campNum,
            target_referrals: targetNum,
            achieved_referrals: achievedNum,
            prize_mode: winnerPrizeMode,
            gift_name: isGift ? gName || descText : null,
            gift_image_url: isGift ? winnerGiftImageUrl.trim() || null : null,
            gift_description: isGift ? winnerGiftDescription.trim() || null : null,
            claim_status: winnerClaimStatus,
          }
          if (editingWinner?.id) {
            const { error: upErr } = await supabase.from('campaign_winners').update(payload).eq('id', editingWinner.id)
            if (upErr) throw upErr
          } else {
            const { error: insErr } = await supabase.from('campaign_winners').insert(payload)
            if (insErr) throw insErr
          }
        } else {
          throw rpcErr
        }
      }

      setNotice(editingWinner?.id ? 'বিজয়ীর তথ্য আপডেট করা হয়েছে!' : 'নতুন ক্যাম্পেইন বিজয়ী যুক্ত করা হয়েছে!')
      setEditingWinner(null)
      await loadData()
    } catch (err: any) {
      setNotice('বিজয়ী সংরক্ষণ ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
    }
  }

  async function handleUpdateGiftClaimStatus(winnerId: string, nextStatus: 'processing' | 'shipped' | 'delivered') {
    if (!supabase) return
    setBusy(true)
    setCampActionBusyId(`claim:${winnerId}`)
    try {
      const note = (giftClaimShippingNotes[winnerId] || '').trim() || null
      const { error } = await supabase.rpc('admin_update_gift_claim_status', {
        p_winner_id: winnerId,
        p_claim_status: nextStatus,
        p_shipping_note: note,
      })
      if (error) throw error
      setNotice('গিফট ডেলিভারি স্ট্যাটাস সফলভাবে আপডেট হয়েছে!')
      await loadData()
    } catch (err: any) {
      setNotice('ডেলিভারি স্ট্যাটাস আপডেট ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
      setCampActionBusyId(null)
    }
  }

  async function handleDeleteWinner(winnerId: string) {
    if (!supabase) return
    setBusy(true)
    setCampActionBusyId(`del-win:${winnerId}`)
    try {
      const { error: rpcErr } = await supabase.rpc('admin_delete_campaign_winner', { p_winner_id: winnerId })
      if (rpcErr) {
        if (isMissingRpcError(rpcErr)) {
          const { error: delErr } = await supabase.from('campaign_winners').delete().eq('id', winnerId)
          if (delErr) throw delErr
        } else {
          throw rpcErr
        }
      }
      setNotice('বিজয়ী তালিকা থেকে মুছে ফেলা হয়েছে।')
      await loadData()
    } catch (err: any) {
      setNotice('বিজয়ী মুছতে ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
      setCampActionBusyId(null)
    }
  }

  async function handlePayoutWinner(winnerId: string) {
    if (!supabase) return
    setBusy(true)
    setCampActionBusyId(`pay-win:${winnerId}`)
    try {
      const { error } = await supabase.rpc('admin_payout_campaign_winner', { p_winner_id: winnerId })
      if (error) throw error
      setNotice('বিজয়ীর পুরস্কার ওয়ালেটে প্রদান করা হয়েছে!')
      await loadData()
    } catch (err: any) {
      setNotice('পুরস্কার প্রদান ব্যর্থ: ' + err.message)
    } finally {
      setBusy(false)
      setCampActionBusyId(null)
    }
  }

  // Delete Campaign
  async function handleDeleteCampaign(campaignId: string) {
    if (!supabase) return
    setBusy(true)
    setCampActionBusyId(`delete:${campaignId}`)
    try {
      const { error: rpcErr } = await supabase.rpc('admin_delete_campaign', { p_campaign_id: campaignId })
      if (rpcErr) {
        if (/could not find the function|does not exist/i.test(String(rpcErr.message || ''))) {
          const { error: delErr } = await supabase.from('referral_campaigns').delete().eq('id', campaignId)
          if (delErr) throw delErr
        } else {
          throw rpcErr
        }
      }
      setCampaigns((prev) => prev.filter((c) => c.id !== campaignId))
      setNotice('ক্যাম্পেইনটি সফলভাবে মুছে ফেলা হয়েছে!')
      setCampaignToDelete(null)
      await loadData()
    } catch (err: any) {
      setNotice('ক্যাম্পেইন মুছে ফেলা যায়নি: ' + err.message)
    } finally {
      setBusy(false)
      setCampActionBusyId(null)
    }
  }

  // CSV Exporter
  function exportUsersCSV() {
    if (!users.length) return
    const headers = ['User ID', 'Full Name', 'Phone', 'Role', 'Status', 'Joined Date']
    const rows = users.map(u => [
      u.id,
      `"${(u.full_name || '').replace(/"/g, '""')}"`,
      u.phone || '',
      u.role || 'user',
      u.is_banned ? 'Banned' : u.is_activated ? 'Active' : 'Pending',
      new Date(u.created_at).toLocaleDateString('bn-BD')
    ])
    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n')
    const encodedUri = encodeURI(csvContent)
    const link = document.createElement('a')
    link.setAttribute('href', encodedUri)
    link.setAttribute('download', `Hat-Khoroch-Users-${new Date().toISOString().slice(0, 10)}.csv`)
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    setNotice('ইউজার রিপোর্ট CSV ডাউনলোড সম্পন্ন হয়েছে!')
  }

  // Pending counts
  const pendingActivationsCount = activations.filter(a => a.status === 'pending').length
  const pendingWithdrawalsCount = withdrawals.filter(w => ['requested', 'under_review'].includes(w.status)).length
  const pendingDepositsCount = deposits.filter(d => d.status === 'pending').length
  const pendingYtCampCount = creatorCampaigns.filter(c => c.platform === 'YouTube' && c.status === 'pending_approval').length
  const pendingFbCampCount = creatorCampaigns.filter(c => c.platform === 'Facebook' && c.status === 'pending_approval').length
  const openTicketsCount = tickets.filter(t => ['open', 'pending', 'in_progress'].includes(t.status)).length
  const activeCampaignsCount = campaigns.filter(c => c.status === 'active').length
  const totalPendingAlerts = pendingActivationsCount + pendingWithdrawalsCount + pendingDepositsCount + pendingYtCampCount + pendingFbCampCount

  // Filtered Users List
  const filteredUsers = useMemo(() => {
    return users.filter(u => {
      const matchSearch = !userSearch.trim() || 
        (u.full_name || '').toLowerCase().includes(userSearch.toLowerCase()) ||
        (u.phone || '').includes(userSearch.trim()) ||
        (u.id || '').toLowerCase().includes(userSearch.toLowerCase())
      
      if (!matchSearch) return false

      if (userFilter === 'active') return u.is_activated && !u.is_banned
      if (userFilter === 'pending') return !u.is_activated && !u.is_banned
      if (userFilter === 'banned') return Boolean(u.is_banned)
      return true
    })
  }, [users, userSearch, userFilter])

  const userById = useMemo(() => new Map(users.map(u => [u.id, u])), [users])

  // Real Total Balance Calculation (approved deposits minus paid withdrawals)
  const totalBalancePaisa = useMemo(() => {
    const totalDeposits = deposits.filter(d => d.status === 'approved').reduce((acc, curr) => acc + Number(curr.amount_paisa || 0), 0)
    const totalWithdrawn = withdrawals.filter(w => w.status === 'paid').reduce((acc, curr) => acc + Number(curr.net_amount ?? curr.amount ?? 0), 0)
    return Math.max(0, totalDeposits - totalWithdrawn)
  }, [deposits, withdrawals])

  const totalUserWalletsPaisa = useMemo(() => {
    return walletsList.reduce((acc, w) => {
      const activeBal = Number((w as any).active_balance ?? 0)
      const referBal = Number((w as any).refer_balance ?? w.available_balance ?? 0)
      return acc + activeBal + referBal
    }, 0)
  }, [walletsList])

  // Total Withdrawal Commission Earned (accumulated across non-rejected withdrawals)
  const totalWithdrawalCommissionPaisa = useMemo(() => {
    return withdrawals.reduce((sum, w) => {
      const st = String(w.status || '').toLowerCase()
      if (['rejected', 'failed', 'cancelled'].includes(st)) return sum
      const wb = getStoredWithdrawalBreakdown(w)
      return sum + wb.platformCommissionPaisa
    }, 0)
  }, [withdrawals])

  const paidWithdrawalCommissionPaisa = useMemo(() => {
    return withdrawals.reduce((sum, w) => {
      const st = String(w.status || '').toLowerCase()
      if (!['paid', 'completed'].includes(st)) return sum
      const wb = getStoredWithdrawalBreakdown(w)
      return sum + wb.platformCommissionPaisa
    }, 0)
  }, [withdrawals])

  // Total Active User Balance (1 active user = ৳25, 2 active users = ৳50, etc. from Activation Fee - Referral Commission)
  const activeUsersCount = useMemo(() => {
    return users.filter(u => u.is_activated && !u.is_banned).length
  }, [users])

  const perActiveUserSharePaisa = useMemo(() => {
    const actFee = Number.isFinite(Number(activationFee)) ? Number(activationFee) : 100
    const refFee = Number.isFinite(Number(referralCommission)) ? Number(referralCommission) : 75
    return Math.max(0, Math.round((actFee - refFee) * 100))
  }, [activationFee, referralCommission])

  const totalActiveUserBalancePaisa = activeUsersCount * perActiveUserSharePaisa

  const effectiveLiveFinancialMetrics = useMemo<AdminLiveFinancialMetrics>(() => {
    if (liveFinancialRpc) return liveFinancialRpc
    return computeFallbackFinancialOverview({
      deposits,
      withdrawals,
      wallets: walletsList,
      users,
      activations,
      commissions,
      ledger: ledgerList,
    })
  }, [liveFinancialRpc, deposits, withdrawals, walletsList, users, activations, commissions, ledgerList])

  // Live Active campaign from Supabase (prioritize currently running, then paused/any)
  const activeCampaign = useMemo(() => {
    const nowMs = Date.now()
    return (
      campaigns.find((c) => c.status === 'active' && new Date(c.start_time || 0).getTime() <= nowMs) ||
      campaigns.find((c) => c.status === 'active') ||
      campaigns.find((c) => c.status === 'paused') ||
      campaigns[0] ||
      null
    )
  }, [campaigns])

  // Real Leaderboard computed from Supabase referral_relationships, commissions & profiles (Names only — zero phone exposure)
  const { registeredReferralsList, activeReferralsList, rejectedReferralsList, leaderboardRankings } = useMemo(() => {
    const userMap = new Map(users.map(u => [u.id, u]))
    const byReferrer = new Map<string, { id: string; count: number; qualified: number; earnedPaisa: number }>()
    const regList: Array<{ id: string; referrerName: string; referredName: string; code: string; createdAt: string; status: string }> = []
    const actList: Array<{ id: string; referrerName: string; referredName: string; code: string; createdAt: string; status: string; bonusPaisa: number }> = []
    const rejList: Array<{ id: string; referrerName: string; referredName: string; code: string; createdAt: string; status: string }> = []

    const commByRelId = new Map<string, number>()
    for (const c of commissions) {
      if (['credited', 'paid', 'approved', 'completed'].includes(String(c.status || '').toLowerCase()) && c.referral_relationship_id) {
        commByRelId.set(c.referral_relationship_id, Number(c.amount || 0))
      }
    }

    const dynamicBonusPaisa = Math.max(0, Math.round((Number(referralCommission) || 75) * 100))

    for (const rel of referrals) {
      const rid = rel.referrer_id
      const nid = rel.referred_id
      const st = String(rel.status || 'registered').toLowerCase()
      if (!rid) continue
      const refProf = userMap.get(rid)
      const newProf = userMap.get(nid)
      const refName = (refProf?.full_name || '').trim() || 'সদস্য'
      const newName = (newProf?.full_name || '').trim() || 'সদস্য'
      if (st === 'rejected') {
        rejList.push({
          id: rel.id,
          referrerName: refName,
          referredName: newName,
          code: refProf?.referral_code || '—',
          createdAt: rel.created_at || '',
          status: 'rejected',
        })
        continue
      }
      const isAct = st === 'qualified' || st === 'rewarded' || Boolean(newProf?.is_activated) || commByRelId.has(rel.id)

      const entry = byReferrer.get(rid) || { id: rid, count: 0, qualified: 0, earnedPaisa: 0 }
      entry.count += 1
      if (isAct) entry.qualified += 1
      byReferrer.set(rid, entry)

      const actNewName = (newProf?.full_name || '').trim() || (isAct ? 'সক্রিয় সদস্য' : 'নতুন সদস্য')
      if (isAct) {
        actList.push({
          id: rel.id,
          referrerName: refName,
          referredName: actNewName,
          code: refProf?.referral_code || '—',
          createdAt: rel.created_at || '',
          status: st === 'rewarded' ? 'rewarded' : 'qualified',
          bonusPaisa: commByRelId.get(rel.id) ?? dynamicBonusPaisa,
        })
      } else {
        regList.push({
          id: rel.id,
          referrerName: refName,
          referredName: actNewName,
          code: refProf?.referral_code || '—',
          createdAt: rel.created_at || '',
          status: st,
        })
      }
    }
    for (const c of commissions) {
      if (!['credited', 'paid', 'approved', 'completed'].includes(String(c.status || '').toLowerCase()) || !c.referrer_id) continue
      const entry = byReferrer.get(c.referrer_id) || { id: c.referrer_id, count: 0, qualified: 0, earnedPaisa: 0 }
      entry.earnedPaisa += Number(c.amount || 0)
      byReferrer.set(c.referrer_id, entry)
    }
    const rankings = Array.from(byReferrer.values())
      .map((item) => {
        const prof = userMap.get(item.id)
        return {
          ...item,
          name: (prof?.full_name || '').trim() || 'সদস্য',
          avatar_url: prof?.avatar_url || '',
        }
      })
      .sort((a, b) => b.qualified - a.qualified || b.count - a.count || b.earnedPaisa - a.earnedPaisa)

    return {
      registeredReferralsList: regList,
      activeReferralsList: actList,
      rejectedReferralsList: rejList,
      leaderboardRankings: rankings,
    }
  }, [referrals, commissions, users, referralCommission])

  // Live Active Campaign Progress & Overtake Leaderboard
  const activeCampaignStats = useMemo(() => {
    if (!activeCampaign) {
      return {
        campaign: null,
        target: 1000,
        achieved: 0,
        percent: 0,
        leaderboard: [] as Array<{ rank: number; user_id: string; full_name: string; avatar_url?: string | null; verified_count: number; assigned_prize?: string }>,
      }
    }

    const startMs = new Date(activeCampaign.start_time || 0).getTime()
    const endMs = new Date(activeCampaign.end_time || 0).getTime()
    const userMap = new Map(users.map(u => [u.id, u]))
    const commTimeByRel = new Map<string, string>()
    for (const c of commissions) {
      if (c.referral_relationship_id && c.credited_at) {
        commTimeByRel.set(c.referral_relationship_id, c.credited_at)
      }
    }

    const useServerState = campLiveState.campaignId === activeCampaign.id
    let achieved = 0
    let lb: Array<{ rank: number; user_id: string; full_name: string; avatar_url?: string | null; verified_count: number; assigned_prize?: string }> = []

    if (useServerState) {
      achieved = Math.max(Number(activeCampaign.achieved_referrals || 0), Number(campLiveState.communityActiveReferrals || 0))
      lb = campLiveState.leaderboard
    } else {
      const byRef = new Map<string, { user_id: string; full_name: string; avatar_url?: string | null; count: number; reachedMs: number }>()
      for (const rel of referrals) {
        const st = String(rel.status || '').toLowerCase()
        if (!rel.referrer_id || st === 'rejected') continue
        const refProf = userMap.get(rel.referrer_id)
        const newProf = userMap.get(rel.referred_id)
        if (!refProf?.is_activated || refProf?.is_banned) continue
        const isAct = st === 'qualified' || st === 'rewarded' || Boolean(newProf?.is_activated)
        if (!isAct || newProf?.is_banned) continue
        const actTs = new Date(rel.activated_at || commTimeByRel.get(rel.id) || rel.created_at || 0).getTime()
        if ((startMs && actTs < startMs) || (endMs && actTs > endMs)) continue
        achieved += 1
        const prev = byRef.get(rel.referrer_id) || {
          user_id: rel.referrer_id,
          full_name: (refProf.full_name || '').trim() || 'সদস্য',
          avatar_url: refProf.avatar_url || null,
          count: 0,
          reachedMs: actTs,
        }
        prev.count += 1
        prev.reachedMs = Math.max(prev.reachedMs, actTs)
        byRef.set(rel.referrer_id, prev)
      }
      achieved = Math.max(achieved, Number(activeCampaign.achieved_referrals || 0))
      const prizesArr = Array.isArray(activeCampaign.prizes) ? activeCampaign.prizes : []
      lb = Array.from(byRef.values())
        .sort((a, b) => b.count - a.count || a.reachedMs - b.reachedMs)
        .map((item, idx) => {
          const rank = idx + 1
          const pr = prizesArr.find((p: any) => Number(p.rank) === rank)
          return {
            rank,
            user_id: item.user_id,
            full_name: item.full_name,
            avatar_url: item.avatar_url,
            verified_count: item.count,
            assigned_prize: pr?.prize || (rank <= Number(activeCampaign.total_winners || 3) ? 'বিশেষ পুরস্কার' : ''),
          }
        })
    }

    const target = Math.max(0, Number(activeCampaign.target_referrals ?? 1000))
    const percent = target > 0 ? Math.min(100, Math.round((achieved / target) * 100)) : 100
    return { campaign: activeCampaign, target, achieved, percent, leaderboard: lb }
  }, [activeCampaign, campLiveState, referrals, commissions, users])

  // Real Reports & Analytics computed from Supabase records (zero hardcoded values)
  const reportStats = useMemo(() => {
    const daysMap: Record<'7D' | '30D' | '90D' | '1Y', number> = { '7D': 7, '30D': 30, '90D': 90, '1Y': 365 }
    const days = daysMap[reportsTimeframe]
    const now = Date.now()
    const windowMs = days * 86400 * 1000
    const startMs = now - windowMs
    const prevStartMs = startMs - windowMs

    const usersInWindow = users.filter(u => new Date(u.created_at).getTime() >= startMs)
    const usersInPrev = users.filter(u => {
      const t = new Date(u.created_at).getTime()
      return t >= prevStartMs && t < startMs
    })

    const refsInWindow = referrals.filter(r => new Date(r.created_at).getTime() >= startMs)
    const refsInPrev = referrals.filter(r => {
      const t = new Date(r.created_at).getTime()
      return t >= prevStartMs && t < startMs
    })

    const calcGrowth = (curr: number, prev: number) => {
      if (prev === 0) return curr > 0 ? `+${curr} নতুন` : '০%'
      const pct = ((curr - prev) / prev) * 100
      return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`
    }

    const bucketCount = 7
    const bucketSize = windowMs / bucketCount
    const sourceItems = reportsMetric === 'users' ? usersInWindow : refsInWindow
    const buckets = Array.from({ length: bucketCount }, (_, i) => {
      const bStart = startMs + i * bucketSize
      const bEnd = bStart + bucketSize
      return sourceItems.filter(it => {
        const t = new Date(it.created_at).getTime()
        return t >= bStart && t <= bEnd
      }).length
    })

    const maxBucket = Math.max(1, ...buckets)
    const pts = buckets.map((val, idx) => {
      const x = 10 + Math.round((idx / (bucketCount - 1)) * 320)
      const y = 105 - Math.round((val / maxBucket) * 80)
      return { x, y }
    })
    const svgLinePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`).join(' ')
    const svgAreaPath = `${svgLinePath} L 330 115 L 10 115 Z`

    const totalU = users.length
    const referredIds = new Set(referrals.map(r => r.referred_id))
    const referralJoinedCount = users.filter(u => referredIds.has(u.id)).length
    const directJoinedCount = Math.max(0, totalU - referralJoinedCount)
    const activatedCount = users.filter(u => u.is_activated && !u.is_banned).length

    const directPct = totalU > 0 ? Math.round((directJoinedCount / totalU) * 100) : 0
    const referralPct = totalU > 0 ? Math.max(0, 100 - directPct) : 0
    const activeRatePct = totalU > 0 ? Math.round((activatedCount / totalU) * 100) : 0

    const approvedDepTotal = deposits.filter(d => d.status === 'approved').reduce((acc, d) => acc + Number(d.amount_paisa || 0), 0)
    const paidWithTotal = withdrawals.filter(w => w.status === 'paid').reduce((acc, w) => acc + Number(w.net_amount ?? w.amount ?? 0), 0)

    return {
      newUsers: usersInWindow.length,
      userGrowthLabel: calcGrowth(usersInWindow.length, usersInPrev.length),
      newReferrals: refsInWindow.length,
      referralGrowthLabel: calcGrowth(refsInWindow.length, refsInPrev.length),
      svgLinePath,
      svgAreaPath,
      buckets,
      directJoinedCount,
      referralJoinedCount,
      activatedCount,
      directPct,
      referralPct,
      activeRatePct,
      approvedDepTotal,
      paidWithTotal,
    }
  }, [users, referrals, deposits, withdrawals, reportsTimeframe, reportsMetric])

  // 1. Loading State
  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#071225] text-cyan-200">
        <div className="text-center">
          <div className="mx-auto mb-4 h-12 w-12 animate-spin rounded-full border-2 border-cyan-400/20 border-t-cyan-400 shadow-[0_0_20px_rgba(0,210,255,0.4)]" />
          <p className="text-sm font-semibold tracking-wide">অ্যাডমিন কন্ট্রোল লোড হচ্ছে…</p>
        </div>
      </div>
    )
  }

  // 2. Premium Login Screen (matches Screen 1 in attachment)
  if (!adminProfile) {
    return (
      <div className="min-h-[100dvh] bg-[#040916] flex items-center justify-center p-0 sm:p-4 selection:bg-cyan-500/30 font-sans">
        <div className="w-full max-w-[460px] min-h-[100dvh] sm:min-h-0 sm:rounded-[32px] bg-[#071225] border-x sm:border border-blue-500/30 sm:shadow-[0_0_50px_rgba(0,162,255,0.2)] flex flex-col justify-between p-5 sm:p-8 relative overflow-hidden text-[#edf7ff]">
          
          {/* Ambient Background Wave & Glow */}
          <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[340px] h-[340px] rounded-full bg-blue-600/15 blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-[300px] h-[260px] rounded-full bg-cyan-500/15 blur-3xl pointer-events-none" />

          {/* Top Crest & Branding */}
          <div className="relative z-10 pt-2 sm:pt-3 text-center">
            {/* Quick Switch to User App */}
            <div className="flex items-center justify-between mb-4 sm:mb-5">
              {isAdminApkFlavor ? (
                <span className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-[#0d1b3e] px-3 py-1.5 text-xs font-semibold text-cyan-300">
                  <ShieldCheck size={14} />
                  <span>অফিশিয়াল অ্যাডমিন APK</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate('/')}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-blue-400/30 bg-[#0d1b3e] px-3 py-1.5 text-xs font-semibold text-cyan-300 hover:text-white hover:bg-blue-600/30 transition shadow-sm active:scale-95"
                >
                  <ArrowLeft size={14} />
                  <span>ইউজার অ্যাপ</span>
                </button>
              )}
              <span className="inline-flex items-center gap-1 rounded-full border border-amber-400/30 bg-amber-400/10 px-2.5 py-0.5 text-[10px] font-bold text-amber-300">
                <Crown size={11} /> Admin Mode
              </span>
            </div>

            <div className="flex flex-col items-center justify-center text-center">
              <div className="relative mx-auto mb-3.5 flex h-20 w-20 sm:h-24 sm:w-24 aspect-square items-center justify-center shrink-0 overflow-hidden rounded-[22px] sm:rounded-[26px] p-1 border-2 border-cyan-400/80 bg-[#020a24] shadow-[0_0_28px_rgba(0,229,255,0.4)]">
                <div className="absolute inset-0 rounded-[22px] sm:rounded-[26px] bg-cyan-400/15 blur-lg pointer-events-none" />
                <img
                  src={settings.app_logo_url || appLogoUrl || '/icons/hat-khoroch-approved-logo.png'}
                  alt={settings.project_name || projectName || 'হাত খরচ'}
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
                  className="relative z-10 block h-full w-full aspect-square rounded-[16px] sm:rounded-[20px] object-contain select-none"
                />
              </div>

              <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white leading-tight drop-shadow-[0_2px_10px_rgba(0,0,0,0.8)]">
                {settings.project_name || projectName || 'হাত খরচ'}
              </h1>
              <p className="mt-1.5 text-xs sm:text-sm font-bold text-amber-400 tracking-wider leading-snug">
                Admin Panel
              </p>
            </div>

            <div className="mt-4 sm:mt-5 space-y-1">
              <h2 className="text-xl font-extrabold text-white">
                {adminAuthMode === 'login'
                  ? 'Welcome Back, Admin!'
                  : adminAuthMode === 'signup'
                    ? 'Admin Account Sign Up'
                    : 'Admin Password Reset (PIN)'}
              </h2>
              <p className="text-xs text-slate-400">
                {adminAuthMode === 'login'
                  ? 'একবার লগইন করলে Logout না করা পর্যন্ত লগইন থাকবে'
                  : adminAuthMode === 'signup'
                    ? 'জিমেইল, পাসওয়ার্ড ও ৪ ডিজিটের ব্যাকআপ পিন দিয়ে অ্যাডমিন অ্যাকাউন্ট তৈরি করুন'
                    : 'অ্যাডমিন জিমেইল ও সাইন আপের ৪ ডিজিটের পিন দিয়ে নতুন পাসওয়ার্ড সেট করুন'}
              </p>
            </div>
          </div>

          {/* Auth Mode Switcher */}
          <div className="relative z-10 mt-4 grid grid-cols-3 gap-1.5 rounded-2xl border border-blue-500/25 bg-[#0a1734] p-1 text-xs">
            {[
              { id: 'login', label: 'লগইন' },
              { id: 'signup', label: 'সাইন আপ' },
              { id: 'forgot', label: 'রিসেট (PIN)' },
            ].map(m => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  setAdminAuthMode(m.id as 'login' | 'signup' | 'forgot')
                  setLoginPassword('')
                  setLoginError('')
                  setAuthSuccessNotice('')
                }}
                className={`rounded-xl py-2 font-bold transition ${
                  adminAuthMode === m.id
                    ? 'bg-gradient-to-r from-[#0091ff] to-[#00c0ff] text-white shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          {/* Form: Login / Sign Up / Reset with 4-Digit Backup PIN */}
          <form
            autoComplete="off"
            onSubmit={
              adminAuthMode === 'login'
                ? handleAdminLogin
                : adminAuthMode === 'signup'
                  ? handleAdminSignup
                  : handleAdminPinReset
            }
            className="relative z-10 my-auto space-y-3 pt-3"
          >
            {loginError && (
              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/15 p-3.5 text-xs text-rose-200 flex items-start gap-2.5">
                <AlertCircle size={16} className="shrink-0 mt-0.5 text-rose-400" />
                <span className="leading-relaxed">{loginError}</span>
              </div>
            )}

            {authSuccessNotice && (
              <div className="rounded-2xl border border-emerald-400/40 bg-emerald-500/15 p-3.5 text-xs text-emerald-200 flex items-start gap-2.5">
                <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-300" />
                <span className="leading-relaxed">{authSuccessNotice}</span>
              </div>
            )}

            {/* Email Field */}
            <div>
              <label className="block text-[11px] font-semibold text-slate-300 mb-1 ml-1">Admin Gmail / Email</label>
              <div className="relative">
                <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                  <Mail size={18} />
                </div>
                <input
                  type="email"
                  name="admin_gmail"
                  autoComplete="off"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={loginIdentifier}
                  onChange={e => setLoginIdentifier(e.target.value)}
                  placeholder="Gmail"
                  required
                  className="w-full rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/80 pl-11 pr-4 py-3 text-sm text-white placeholder-slate-400 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 focus:outline-none transition shadow-inner"
                />
              </div>
            </div>

            {/* Password (Login or Sign Up) */}
            {adminAuthMode !== 'forgot' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1 ml-1">Password</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock size={18} />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    name="admin_password"
                    autoComplete="new-password"
                    value={loginPassword}
                    onChange={e => setLoginPassword(e.target.value)}
                    placeholder="Password"
                    required
                    className="w-full rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/80 pl-11 pr-11 py-3 text-sm text-white placeholder-slate-400 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 focus:outline-none transition shadow-inner"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-cyan-300"
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}

            {/* Confirm Password (Sign Up only) */}
            {adminAuthMode === 'signup' && (
              <div>
                <label className="block text-[11px] font-semibold text-slate-300 mb-1 ml-1">Confirm Password</label>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                    <Lock size={18} />
                  </div>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={adminConfirmPassword}
                    onChange={e => setAdminConfirmPassword(e.target.value)}
                    placeholder="আবার পাসওয়ার্ড লিখুন"
                    required
                    className="w-full rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/80 pl-11 pr-4 py-3 text-sm text-white placeholder-slate-400 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 focus:outline-none transition shadow-inner"
                  />
                </div>
              </div>
            )}

            {/* 4-Digit Backup PIN (Sign Up or Forgot Password) */}
            {adminAuthMode !== 'login' && (
              <div>
                <div className="flex items-center justify-between mb-1 ml-1">
                  <label className="block text-[11px] font-semibold text-slate-300">৪ ডিজিটের ব্যাকআপ পিন</label>
                  <span className="text-[10px] font-bold text-amber-300">পাসওয়ার্ড রিকভারি পিন</span>
                </div>
                <div className="relative">
                  <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-amber-400">
                    <KeyRound size={18} />
                  </div>
                  <input
                    type={showAdminPin ? 'text' : 'password'}
                    inputMode="numeric"
                    maxLength={4}
                    autoComplete="off"
                    value={adminBackupPin}
                    onChange={e => setAdminBackupPin(normalizePin4(e.target.value))}
                    placeholder="৪ সংখ্যার পিন (যেমন: 4829)"
                    required
                    className="w-full rounded-2xl border border-amber-400/35 bg-[#0d1b3e]/80 pl-11 pr-11 py-3 text-sm font-mono tracking-[0.25em] text-white placeholder-slate-400 focus:border-amber-400 focus:ring-1 focus:ring-amber-400 focus:outline-none transition shadow-inner"
                  />
                  <button
                    type="button"
                    onClick={() => setShowAdminPin(v => !v)}
                    className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-cyan-300"
                  >
                    {showAdminPin ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </div>
            )}

            {/* New Password Fields (Forgot mode only) */}
            {adminAuthMode === 'forgot' && (
              <>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1 ml-1">নতুন পাসওয়ার্ড (কমপক্ষে ৮ অক্ষর)</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock size={18} />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={adminNewPassword}
                      onChange={e => setAdminNewPassword(e.target.value)}
                      placeholder="নতুন পাসওয়ার্ড লিখুন"
                      required
                      className="w-full rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/80 pl-11 pr-11 py-3 text-sm text-white placeholder-slate-400 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 focus:outline-none transition shadow-inner"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-slate-400 hover:text-cyan-300"
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-slate-300 mb-1 ml-1">নতুন পাসওয়ার্ড নিশ্চিত করুন</label>
                  <div className="relative">
                    <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-slate-400">
                      <Lock size={18} />
                    </div>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      value={adminNewPasswordConfirm}
                      onChange={e => setAdminNewPasswordConfirm(e.target.value)}
                      placeholder="আবার নতুন পাসওয়ার্ড দিন"
                      required
                      className="w-full rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/80 pl-11 pr-4 py-3 text-sm text-white placeholder-slate-400 focus:border-cyan-400 focus:ring-1 focus:ring-cyan-400 focus:outline-none transition shadow-inner"
                    />
                  </div>
                </div>
              </>
            )}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={loginBusy}
              className="w-full mt-2 flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-[#0091ff] via-[#00c0ff] to-[#0077ff] py-3.5 px-6 font-bold text-white shadow-[0_0_25px_rgba(0,162,255,0.45)] hover:brightness-110 active:scale-[0.98] transition disabled:opacity-50"
            >
              <span>
                {loginBusy
                  ? 'যাচাই করা হচ্ছে…'
                  : adminAuthMode === 'login'
                    ? 'Login'
                    : adminAuthMode === 'signup'
                      ? 'Create Admin Account'
                      : 'Reset Password with PIN'}
              </span>
              <ArrowRight size={18} />
            </button>

            {adminAuthMode === 'login' && (
              <div className="text-center pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setAdminAuthMode('forgot')
                    setLoginError('')
                    setAuthSuccessNotice('')
                  }}
                  className="text-xs text-amber-300 hover:text-white font-semibold transition inline-flex items-center gap-1.5 py-1 px-3 rounded-full hover:bg-white/5"
                >
                  <span>পাসওয়ার্ড ভুলে গেছেন? ৪-ডিজিট PIN দিয়ে রিসেট করুন</span>
                </button>
              </div>
            )}

            {/* Collapsible Email Reset / SQL Setup Helper */}
            <div className="text-center pt-1">
              <button
                type="button"
                onClick={() => setShowAdminRecoveryHelp(prev => !prev)}
                className="text-[11px] text-cyan-300 hover:text-white font-semibold transition inline-flex items-center gap-1.5 py-1 px-3 rounded-full hover:bg-white/5"
              >
                <span>ইমেইল রিসেট বা SQL রোল সেটআপ সহায়তা</span>
              </button>
            </div>

            {showAdminRecoveryHelp && (
              <div className="rounded-2xl border border-cyan-400/30 bg-[#0b1b3f]/90 p-3.5 text-xs leading-relaxed text-slate-200 space-y-2.5">
                <div className="flex items-center gap-1.5 font-bold text-cyan-300">
                  <ShieldCheck size={15} />
                  <span>অ্যাডমিন পাসওয়ার্ড ও রোল সেটআপ</span>
                </div>
                <p>
                  ১. <strong className="text-white">ব্যাকআপ পিন সেট না থাকলে:</strong> ইমেইলে রিসেট লিংক পাঠান অথবা Supabase SQL Editor-এ <code className="text-cyan-300">CLEANUP-TASKS-AND-SETUP-AUTH-PIN.sql</code> রান করুন।
                </p>
                <p>
                  ২. লগইন হয়েও <strong className="text-amber-300">role admin নয়</strong> দেখালে নিচের SQL কপি করে Supabase SQL Editor-এ Run করুন।
                </p>
                {resetNotice && (
                  <p className="rounded-xl border border-cyan-400/30 bg-cyan-950/50 px-2.5 py-1.5 text-[11px] text-cyan-200">
                    {resetNotice}
                  </p>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={resetBusy}
                    onClick={() => void handleSendAdminResetEmail()}
                    className="rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-2 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition disabled:opacity-50"
                  >
                    {resetBusy ? 'পাঠানো হচ্ছে…' : 'ইমেইলে রিসেট লিংক পাঠান'}
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleCopyAdminRoleSql()}
                    className="rounded-xl border border-amber-400/40 bg-amber-500/15 px-3 py-2 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25 transition"
                  >
                    {copiedAdminSql ? '✓ Admin SQL কপি হয়েছে' : 'Admin Role SQL কপি করুন'}
                  </button>
                </div>
              </div>
            )}

          </form>

          {/* Bottom Version Pill */}
          <div className="relative z-10 pt-4 text-center">
            <div className="inline-flex items-center gap-2 rounded-full border border-blue-500/30 bg-[#0b1736] px-4 py-1.5 text-xs font-semibold text-slate-300 shadow-sm">
              <Sparkles size={14} className="text-cyan-400" />
              <span>{projectName || 'হাত খরচ'} Admin v{adminLatestVersion || ADMIN_APP_VERSION}</span>
            </div>
          </div>
        </div>
      </div>
    )
  }

  // 3. Authenticated Super Admin Responsive Layout (Full Desktop Sidebar View + Mobile App View)
  const adminNavItems = [
    { id: 'dashboard', label: 'Dashboard', icon: TrendingUp },
    { id: 'youtube_admin', label: 'YouTube Management', icon: Tv, badge: pendingYtCampCount },
    { id: 'facebook_admin', label: 'Facebook Management', icon: Video, badge: pendingFbCampCount },
    { id: 'point_admin', label: 'Shared Point Management', icon: Crown },
    { id: 'user_activity_admin', label: 'User Activity Management', icon: Activity },
    { id: 'users', label: 'User Management', icon: Users },
    { id: 'activation', label: 'Activation Management', icon: ShieldAlert, badge: pendingActivationsCount },
    { id: 'wallets', label: 'Wallet Management', icon: Wallet },
    { id: 'ledger', label: 'Transaction Ledger', icon: Activity },
    { id: 'withdrawals', label: 'Withdrawal Management', icon: CreditCard, badge: pendingWithdrawalsCount },
    { id: 'deposits', label: 'Add Money / ডিপোজিট', icon: PlusCircle, badge: pendingDepositsCount },
    { id: 'campaigns', label: 'Referral Management', icon: Trophy },
    { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
    { id: 'support', label: 'Support Center', icon: Phone, badge: openTicketsCount },
    { id: 'notifications', label: 'নোটিফিকেশন ম্যানেজমেন্ট', icon: Bell, badge: notifCampaigns.filter(c => c.status === 'scheduled').length },
    { id: 'branding', label: 'App Branding & Logo', icon: ImageIcon },
    { id: 'distribution', label: 'App Distribution & QR', icon: QrCode },
    { id: 'updates', label: 'PWA App Updates', icon: Rocket },
    { id: 'diagnostics', label: 'Diagnostics & Global Refresh', icon: ShieldCheck },
    { id: 'settings', label: 'App Settings', icon: Settings },
    { id: 'about', label: 'About Section', icon: HelpCircle },
    { id: 'developer', label: 'Developer Profile', icon: Sparkles },
    { id: 'social', label: 'Social Media Links', icon: ExternalLink },
  ]

  return (
    <div className="min-h-[100dvh] bg-[#040916] flex justify-center selection:bg-cyan-500/30 font-sans overflow-x-clip">
      {/* Responsive Admin Shell: Seamless fit across Mobile, Tablet, and Desktop */}
      <div className="w-full sm:max-w-[740px] md:max-w-[920px] lg:max-w-none min-h-[100dvh] lg:h-[100dvh] lg:max-h-[100dvh] bg-[#071225] sm:border-x lg:border-0 border-blue-500/25 flex flex-col lg:flex-row relative overflow-x-clip lg:overflow-hidden text-[#edf7ff]">

        {/* PERMANENT DESKTOP SIDEBAR (Computer Full View >= 1024px) */}
        <aside className="hidden lg:flex lg:w-72 lg:shrink-0 lg:flex-col border-r border-blue-500/20 bg-[#061021]">
          <div className="p-4 border-b border-blue-500/20 bg-gradient-to-b from-[#0d1f47] to-[#061021]">
            <div className="flex items-center gap-3">
              <div className="h-12 w-12 rounded-2xl border-2 border-cyan-400 bg-[#020a24] p-0.5 flex items-center justify-center text-white font-bold text-lg shadow-md overflow-hidden shrink-0">
                <img
                  src={adminProfile?.avatar_url || appLogoUrl || '/icons/hat-khoroch-approved-logo.png'}
                  alt="Super Admin"
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-xl object-contain"
                />
              </div>
              <div className="min-w-0">
                <h3 className="text-sm font-black text-white">Super Admin</h3>
                <p className="text-[11px] text-slate-300 font-mono truncate">
                  {adminUser?.email || 'Admin'}
                </p>
                <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 mt-0.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  <span>Desktop Full View • Online</span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex-1 overflow-y-auto no-scrollbar py-3 px-3 space-y-1 text-xs">
            {adminNavItems.map(item => {
              const Icon = item.icon
              const active = tab === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as Tab)}
                  className={`w-full flex items-center justify-between rounded-2xl px-3.5 py-2.5 font-bold transition ${
                    active
                      ? 'bg-blue-600 text-white shadow-md'
                      : 'text-slate-300 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Icon size={16} className={`shrink-0 ${active ? 'text-white' : 'text-cyan-400'}`} />
                    <span className="truncate">{item.label}</span>
                  </div>
                  {Boolean(item.badge) && (
                    <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[9px] font-black text-white shrink-0">
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </div>

          <div className="p-3 border-t border-blue-500/20 space-y-2">
            <button
              onClick={openUserApp}
              className="w-full flex items-center justify-center gap-2 rounded-2xl border border-blue-400/40 bg-[#0d1b3e] py-2.5 text-xs font-bold text-cyan-300 hover:text-white hover:bg-blue-600/30 transition"
            >
              <ArrowLeft size={15} />
              <span>{isAdminApkFlavor ? 'ইউজার ওয়েব খুলুন' : 'ইউজার অ্যাপে যান'}</span>
            </button>
            <button
              onClick={handleLogout}
              className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-red-700 py-2.5 text-xs font-bold text-white shadow-[0_0_15px_rgba(225,29,72,0.4)] hover:brightness-110 transition"
            >
              <LogOut size={16} />
              <span>Logout</span>
            </button>
          </div>
        </aside>

        {/* WORKSPACE COLUMN */}
        <div className="flex-1 flex flex-col min-w-0 lg:h-full lg:overflow-hidden relative">

        {/* Top App Bar (Header) */}
        <header className="sticky top-0 z-30 flex items-center justify-between gap-1.5 border-b border-blue-500/20 bg-[#061021]/95 px-3 lg:px-6 py-2.5 backdrop-blur-md">
          {/* Left: Mobile Drawer Hamburger / Back button + Title on mobile */}
          <div className="flex items-center gap-2 min-w-0 flex-1">
            {['dashboard', 'users', 'campaigns', 'reports', 'settings'].includes(tab) ? (
              <button
                onClick={() => setDrawerOpen(true)}
                className="lg:hidden flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-[#0d1b3e] text-cyan-300 hover:bg-blue-600/20 transition active:scale-95"
                aria-label="Open side menu"
              >
                <Menu size={18} />
              </button>
            ) : (
              <button
                onClick={() => setTab('dashboard')}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-[#0d1b3e] text-cyan-300 hover:bg-blue-600/20 transition active:scale-95"
                aria-label="Back to dashboard"
              >
                <ArrowLeft size={18} />
              </button>
            )}

            <div className="flex items-center gap-2 min-w-0 lg:hidden">
              <div className="relative h-8 w-8 shrink-0 rounded-xl p-0.5 border border-cyan-400/60 bg-[#020a24] shadow-[0_0_10px_rgba(0,229,255,0.28)]">
                <img
                  src={appLogoUrl || '/icons/hat-khoroch-approved-logo.png'}
                  alt={projectName || 'হাত খরচ'}
                  referrerPolicy="no-referrer"
                  onError={(e) => {
                    (e.target as HTMLImageElement).src = '/icons/hat-khoroch-approved-logo.png'
                  }}
                  className="h-full w-full rounded-[9px] object-contain"
                />
                <div className="absolute -top-1 -right-1 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-amber-400 text-slate-950 font-black text-[8px] shadow">
                  👑
                </div>
              </div>
              <div className="min-w-0">
                <p className="text-xs font-black tracking-tight text-white whitespace-nowrap truncate">
                  {projectName || 'হাত খরচ'} অ্যাডমিন
                </p>
                <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 whitespace-nowrap">
                  <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-400 animate-pulse" />
                  <span className="truncate">Super Admin • Online</span>
                </div>
              </div>
            </div>

            <span className="hidden lg:inline-block text-sm font-black text-cyan-200 whitespace-nowrap">
              {adminNavItems.find(x => x.id === tab)?.label || 'Admin Control Center'}
            </span>
          </div>

          {/* Right: User App Toggle, Notifications Bell & Refresh */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={openUserApp}
              className="flex h-9 items-center gap-1 rounded-xl border border-blue-500/30 bg-[#0d1b3e] px-2.5 text-[11px] font-bold text-cyan-300 hover:text-white hover:bg-blue-600/30 transition active:scale-95 whitespace-nowrap shrink-0"
              title="ইউজার অ্যাপে যান"
            >
              <span>ইউজার অ্যাপ</span>
              <ExternalLink size={12} className="shrink-0" />
            </button>

            <button
              onClick={() => setTab(pendingWithdrawalsCount > 0 ? 'withdrawals' : 'activation')}
              className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-[#0d1b3e] text-slate-300 hover:text-cyan-300 transition active:scale-95"
              title="পেন্ডিং অনুমোদন অ্যালার্ট"
            >
              <Bell size={16} />
              {totalPendingAlerts > 0 && (
                <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white shadow-[0_0_8px_rgba(244,63,94,0.7)]">
                  {totalPendingAlerts}
                </span>
              )}
            </button>

            <button
              onClick={() => void loadData()}
              disabled={busy}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-500/30 bg-[#0d1b3e] text-cyan-300 hover:bg-blue-600/20 transition active:scale-95"
              title="রিফ্রেশ"
            >
              <RefreshCw size={15} className={busy ? 'animate-spin' : ''} />
            </button>
          </div>
        </header>

        {/* Global Floating Notice Toast (always visible on scroll) */}
        {notice && (
          <div className="fixed top-16 left-1/2 -translate-x-1/2 w-[92%] max-w-md z-50 pointer-events-auto">
            <div className="flex items-center justify-between gap-2 rounded-2xl border border-cyan-400/60 bg-[#091a38]/95 backdrop-blur-md p-3 text-xs font-bold text-cyan-100 shadow-[0_8px_30px_rgba(0,180,255,0.35)]">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 size={16} className="text-emerald-400 shrink-0" />
                <span className="break-words">{notice}</span>
              </div>
              <button onClick={() => setNotice('')} className="p-1 text-slate-400 hover:text-white shrink-0 cursor-pointer">
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {/* Scrollable Main View Container */}
        <main className="flex-1 lg:overflow-y-auto p-4 lg:p-6 pb-28 lg:pb-12">
          
          {/* =================================================== */}
          {/* 1. DASHBOARD VIEW (REDESIGNED MOBILE-FIRST HOME)    */}
          {/* =================================================== */}
          {tab === 'dashboard' && (() => {
            const recentOpenTickets = tickets.filter(t => ['open', 'pending', 'in_progress', 'replied'].includes(String(t.status || '').toLowerCase()))
            const previewTickets = (recentOpenTickets.length > 0 ? recentOpenTickets : tickets).slice(0, 3)
            const scheduledNotifsCount = notifCampaigns.filter(c => c.status === 'scheduled').length

            return (
            <div className="space-y-4">
              {/* SECTION A: LIVE FINANCIAL OVERVIEW HERO & INCOME SOURCES */}
              <AdminLiveFinancialOverview
                metrics={effectiveLiveFinancialMetrics}
                loading={liveFinancialLoading && !liveFinancialRpc && users.length === 0 && deposits.length === 0}
                refreshing={liveFinancialRefreshing}
                error={liveFinancialError}
                onRefresh={() => {
                  void refreshLiveFinancialOverview(false)
                  void loadData(true)
                }}
              />

              {/* SECTION B: REFERRAL 3-CARD STRIP */}
              <section aria-label="রেফারেল সারসংক্ষেপ" className="rounded-3xl border border-blue-400/30 bg-[#081633]/90 p-3.5 sm:p-4 space-y-2.5 shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-cyan-500/20 text-cyan-300">
                      <Users size={15} />
                    </div>
                    <h3 className="text-xs sm:text-sm font-black text-white truncate">রেফারেল</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('campaigns')}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition whitespace-nowrap shrink-0"
                  >
                    <span>দেখুন</span>
                    <ChevronRight size={13} />
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:gap-3">
                  <button
                    type="button"
                    onClick={() => setTab('campaigns')}
                    className="rounded-2xl border border-cyan-400/45 bg-gradient-to-br from-[#0e4a92] to-[#082252] p-2.5 sm:p-3.5 text-center hover:brightness-110 transition active:scale-[0.99]"
                  >
                    <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-xl bg-cyan-400/20 text-cyan-200">
                      <Users size={15} />
                    </div>
                    <p className="mt-1.5 text-[10.5px] sm:text-xs font-extrabold text-cyan-100 truncate">ডাইরেক্ট রেফার</p>
                    <p className="mt-0.5 text-xs sm:text-base font-black text-white tabular-nums">
                      {(registeredReferralsList.length + activeReferralsList.length).toLocaleString('en-US')} জন
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('campaigns')}
                    className="rounded-2xl border border-emerald-400/45 bg-gradient-to-br from-[#066946] to-[#043624] p-2.5 sm:p-3.5 text-center hover:brightness-110 transition active:scale-[0.99]"
                  >
                    <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-xl bg-amber-400/20 text-amber-300">
                      <Trophy size={15} />
                    </div>
                    <p className="mt-1.5 text-[10.5px] sm:text-xs font-extrabold text-emerald-100 truncate">অ্যাক্টিভ রেফার</p>
                    <p className="mt-0.5 text-xs sm:text-base font-black text-white tabular-nums">
                      {activeReferralsList.length.toLocaleString('en-US')} জন
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('campaigns')}
                    className="rounded-2xl border border-amber-400/45 bg-gradient-to-br from-[#8a510c] to-[#412405] p-2.5 sm:p-3.5 text-center hover:brightness-110 transition active:scale-[0.99]"
                  >
                    <div className="mx-auto flex h-7 w-7 items-center justify-center rounded-xl bg-amber-300/20 text-amber-200">
                      <Sparkles size={15} />
                    </div>
                    <p className="mt-1.5 text-[10.5px] sm:text-xs font-extrabold text-amber-100 truncate">প্রতি রেফারে</p>
                    <p className="mt-0.5 text-xs sm:text-base font-black text-white tabular-nums">
                      ৳{referralCommission || '75'} বোনাস
                    </p>
                  </button>
                </div>
              </section>

              {/* SECTION C: ADMIN COMMAND SHORTCUTS (MULTI-PLATFORM) */}
              <section aria-label="অ্যাডমিন কমান্ড" className="rounded-3xl border border-cyan-400/35 bg-[#081633]/90 p-3.5 sm:p-4 space-y-2.5 shadow-md">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-xl bg-blue-500/20 text-cyan-300">
                      <Rocket size={15} />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-xs sm:text-sm font-black text-white truncate">অ্যাডমিন কমান্ড</h3>
                      <p className="text-[10px] text-slate-400 truncate">দ্রুত শর্টকাট ও মাল্টি-প্ল্যাটফর্ম</p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('reports')}
                    className="inline-flex items-center gap-1 rounded-full border border-cyan-400/40 bg-cyan-500/15 px-3 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition whitespace-nowrap shrink-0"
                  >
                    <span>সব রিপোর্ট</span>
                    <ChevronRight size={13} />
                  </button>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('youtube_admin')}
                    className="relative min-h-[54px] rounded-2xl border border-rose-400/50 bg-gradient-to-br from-[#4f1125] to-[#1a0814] p-2.5 text-center hover:brightness-110 transition active:scale-[0.98]"
                  >
                    {pendingYtCampCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-slate-950 tabular-nums">
                        {pendingYtCampCount}
                      </span>
                    )}
                    <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-rose-500 text-white shadow">
                      <Tv size={16} />
                    </div>
                    <p className="mt-1.5 text-[11px] font-black text-white truncate">YouTube Management</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('facebook_admin')}
                    className="relative min-h-[54px] rounded-2xl border border-sky-400/50 bg-gradient-to-br from-[#0e397a] to-[#08173b] p-2.5 text-center hover:brightness-110 transition active:scale-[0.98]"
                  >
                    {pendingFbCampCount > 0 && (
                      <span className="absolute top-1.5 right-1.5 rounded-full bg-amber-400 px-1.5 py-0.5 text-[9px] font-black text-slate-950 tabular-nums">
                        {pendingFbCampCount}
                      </span>
                    )}
                    <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-sky-500 text-white shadow">
                      <Video size={16} />
                    </div>
                    <p className="mt-1.5 text-[11px] font-black text-white truncate">Facebook Management</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('point_admin')}
                    className="min-h-[54px] rounded-2xl border border-amber-400/50 bg-gradient-to-br from-[#4d3408] to-[#1a1306] p-2.5 text-center hover:brightness-110 transition active:scale-[0.98]"
                  >
                    <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/25 text-amber-300 border border-amber-400/40">
                      <Crown size={16} />
                    </div>
                    <p className="mt-1.5 text-[11px] font-black text-white truncate">Shared Point Management</p>
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('user_activity_admin')}
                    className="min-h-[54px] rounded-2xl border border-emerald-400/50 bg-gradient-to-br from-[#064d36] to-[#061b18] p-2.5 text-center hover:brightness-110 transition active:scale-[0.98]"
                  >
                    <div className="mx-auto flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/25 text-emerald-300 border border-emerald-400/40">
                      <Activity size={16} />
                    </div>
                    <p className="mt-1.5 text-[11px] font-black text-white truncate">User Activity Management</p>
                  </button>
                </div>
              </section>

              {/* SECTION D: CLEAN STACKED OPERATIONS ROWS */}
              <section aria-label="প্রধান কন্ট্রোল ও অ্যাকশন" className="space-y-2">
                {/* ১. সাপোর্ট সেন্টার */}
                <button
                  type="button"
                  onClick={() => setTab('support')}
                  className="w-full min-h-[58px] rounded-2xl border border-indigo-400/35 bg-gradient-to-r from-[#131f49] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-indigo-300/60 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/40 bg-indigo-500/20 text-indigo-300">
                      <Headphones size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">সাপোর্ট সেন্টার</p>
                      <p className="text-[11px] text-slate-300 truncate">সাপোর্ট টিকেট ও উত্তর · মোট {tickets.length}টি</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {openTicketsCount > 0 && (
                      <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-black text-white tabular-nums">
                        {openTicketsCount}
                      </span>
                    )}
                    <ChevronRight size={17} className="text-slate-400" />
                  </div>
                </button>

                {/* ২. অ্যাক্টিভেশন */}
                <button
                  type="button"
                  onClick={() => setTab('activation')}
                  className="w-full min-h-[58px] rounded-2xl border border-emerald-400/35 bg-gradient-to-r from-[#092935] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-emerald-300/60 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/20 text-emerald-300">
                      <CheckCircle2 size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">অ্যাক্টিভেশন</p>
                      <p className="text-[11px] text-slate-300 truncate">অ্যাকাউন্ট অনুরোধ অনুমোদন ও TrxID যাচাই</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {pendingActivationsCount > 0 && (
                      <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-black text-white tabular-nums">
                        {pendingActivationsCount}
                      </span>
                    )}
                    <ChevronRight size={17} className="text-slate-400" />
                  </div>
                </button>

                {/* ৩. উইথড্রয়াল */}
                <button
                  type="button"
                  onClick={() => setTab('withdrawals')}
                  className="w-full min-h-[58px] rounded-2xl border border-amber-400/35 bg-gradient-to-r from-[#2c2212] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-amber-300/60 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-amber-400/40 bg-amber-500/20 text-amber-300">
                      <CreditCard size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">উইথড্রয়াল</p>
                      <p className="text-[11px] text-slate-300 truncate tabular-nums">
                        অনুরোধ যাচাই · মোট কমিশন {money(totalWithdrawalCommissionPaisa)} (পেইড: {money(paidWithdrawalCommissionPaisa)})
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {pendingWithdrawalsCount > 0 && (
                      <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-black text-white tabular-nums">
                        {pendingWithdrawalsCount}
                      </span>
                    )}
                    <ChevronRight size={17} className="text-slate-400" />
                  </div>
                </button>

                {/* ৪. ডিপোজিট / অ্যাড মানি */}
                <button
                  type="button"
                  onClick={() => setTab('deposits')}
                  className="w-full min-h-[58px] rounded-2xl border border-cyan-400/35 bg-gradient-to-r from-[#0b2747] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-cyan-300/60 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/40 bg-cyan-500/20 text-cyan-300">
                      <PlusCircle size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">ডিপোজিট</p>
                      <p className="text-[11px] text-slate-300 truncate">ইউজারদের টাকা যোগ ও অ্যাড মানি অনুমোদন</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {pendingDepositsCount > 0 && (
                      <span className="flex h-6 min-w-[24px] items-center justify-center rounded-full bg-rose-500 px-1.5 text-[11px] font-black text-white tabular-nums">
                        {pendingDepositsCount}
                      </span>
                    )}
                    <ChevronRight size={17} className="text-slate-400" />
                  </div>
                </button>

                {/* ৫. ইউজার ম্যানেজমেন্ট ও অ্যাক্টিভ ব্যালেন্স */}
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className="w-full min-h-[58px] rounded-2xl border border-blue-400/35 bg-gradient-to-r from-[#0c214d] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-blue-300/60 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-blue-400/40 bg-blue-500/20 text-blue-300">
                      <Users size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">ইউজার ম্যানেজমেন্ট</p>
                      <p className="text-[11px] text-slate-300 truncate tabular-nums">
                        ৩৬০° প্রোফাইল · অ্যাক্টিভ ব্যালেন্স {money(totalActiveUserBalancePaisa)} ({money(perActiveUserSharePaisa)} × {activeUsersCount})
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-xs font-black text-cyan-300 tabular-nums">{users.length}</span>
                    <ChevronRight size={17} className="text-slate-400" />
                  </div>
                </button>

                {/* ৬. ওয়ালেট ও লেজার */}
                <div className="rounded-2xl border border-teal-400/35 bg-gradient-to-r from-[#072a36] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => setTab('wallets')}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-teal-400/40 bg-teal-500/20 text-teal-300">
                      <Wallet size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">ওয়ালেট ও লেজার</p>
                      <p className="text-[11px] text-slate-300 truncate tabular-nums">
                        নেট: {money(totalBalancePaisa)} · ওয়ালেট: {money(totalUserWalletsPaisa)}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('ledger')}
                    className="min-h-[34px] shrink-0 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition whitespace-nowrap"
                  >
                    লেজার
                  </button>
                </div>

                {/* ৭. অ্যাপ ও APK */}
                <div className="rounded-2xl border border-purple-400/35 bg-gradient-to-r from-[#1d1447] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-2.5">
                  <button
                    type="button"
                    onClick={() => setTab('updates')}
                    className="flex-1 min-w-0 flex items-center gap-3 text-left"
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-purple-400/40 bg-purple-500/20 text-purple-300">
                      <Rocket size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">অ্যাপ ও APK</p>
                      <p className="text-[11px] text-slate-300 truncate tabular-nums">আপডেট করুন · PWA v{pwaLatestVersion}</p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setTab('distribution')}
                    className="min-h-[34px] shrink-0 rounded-xl border border-purple-400/40 bg-purple-500/15 px-2.5 py-1 text-[11px] font-bold text-purple-200 hover:bg-purple-500/25 transition whitespace-nowrap"
                  >
                    QR / লিংক
                  </button>
                </div>

                {/* ৮. নোটিফিকেশন */}
                <button
                  type="button"
                  onClick={() => setTab('notifications')}
                  className="w-full min-h-[58px] rounded-2xl border border-emerald-400/35 bg-gradient-to-r from-[#092e24] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-emerald-300/60 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/20 text-emerald-300">
                      <Bell size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">নোটিফিকেশন</p>
                      <p className="text-[11px] text-slate-300 truncate">সবাইকে বা নির্দিষ্ট ইউজারকে পাঠান</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] font-bold text-emerald-200 tabular-nums">
                      {scheduledNotifsCount > 0 ? `${scheduledNotifsCount} শিডিউল` : 'লাইভ'}
                    </span>
                    <ChevronRight size={17} className="text-slate-400" />
                  </div>
                </button>

                {/* ৯. অ্যাপ সেটিংস */}
                <button
                  type="button"
                  onClick={() => setTab('settings')}
                  className="w-full min-h-[58px] rounded-2xl border border-slate-400/30 bg-[#0b1838]/90 px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-cyan-300/50 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-slate-400/35 bg-slate-500/20 text-slate-200">
                      <Settings size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">অ্যাপ সেটিংস</p>
                      <p className="text-[11px] text-slate-300 truncate">পেমেন্ট নম্বর, ফি, রেফারেল ও সিস্টেম নিয়ম</p>
                    </div>
                  </div>
                  <ChevronRight size={17} className="text-slate-400 shrink-0" />
                </button>

                {/* ১০. ডায়াগনস্টিক, এরর মনিটর ও গ্লোবাল রিফ্রেশ */}
                <button
                  type="button"
                  onClick={() => setTab('diagnostics')}
                  className="w-full min-h-[58px] rounded-2xl border border-cyan-400/45 bg-gradient-to-r from-[#0a2a4a] to-[#081533] px-3.5 py-2.5 flex items-center justify-between gap-3 text-left hover:border-cyan-300/75 transition active:scale-[0.99]"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/50 bg-cyan-500/20 text-cyan-300">
                      <ShieldCheck size={18} />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black text-white truncate">সিস্টেম ডায়াগনস্টিক ও গ্লোবাল রিফ্রেশ</p>
                      <p className="text-[11px] text-slate-300 truncate">স্বাস্থ্য যাচাই, এরর বাংলা ব্যাখ্যা, গ্লোবাল রিফ্রেশ ও ৭ রিলিজ ZIP</p>
                    </div>
                  </div>
                  <ChevronRight size={17} className="text-cyan-300 shrink-0" />
                </button>
              </section>

              {/* SECTION E: LIVE SUPPORT TICKET QUICK QUEUE (IF ANY) */}
              {previewTickets.length > 0 && (
                <section aria-label="সাম্প্রতিক সাপোর্ট টিকেট" className="rounded-3xl border border-indigo-400/35 bg-[#081633]/90 p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-black text-cyan-200">সাম্প্রতিক সাপোর্ট টিকেট ({previewTickets.length})</p>
                    <button
                      type="button"
                      onClick={() => setTab('support')}
                      className="text-[11px] font-bold text-cyan-300 hover:underline"
                    >
                      সব দেখুন
                    </button>
                  </div>
                  <div className="space-y-2">
                    {previewTickets.map(t => {
                      const uObj = users.find(u => u.id === t.user_id)
                      const wObj = walletsList.find(w => w.user_id === t.user_id)
                      const actB = Number((wObj as any)?.active_balance ?? 0)
                      const refB = Number((wObj as any)?.refer_balance ?? wObj?.available_balance ?? 0)
                      const isOpen = ['open', 'pending', 'in_progress', 'replied'].includes(String(t.status || '').toLowerCase())
                      return (
                        <div
                          key={t.id}
                          className="rounded-2xl border border-blue-400/25 bg-[#061026]/90 p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`text-[10px] font-black ${isOpen ? 'text-amber-300' : 'text-emerald-300'}`}>
                                {isOpen ? `● ${t.status || 'Open'}` : '✓ Solved'}
                              </span>
                              <span className="text-slate-500">·</span>
                              <p className="font-black text-white truncate">{t.subject}</p>
                            </div>
                            <p className="text-[11px] text-cyan-200 mt-0.5 truncate">
                              {uObj?.full_name || 'সদস্য'} • {uObj?.phone || t.user_id?.slice(0, 8)}
                            </p>
                          </div>
                          <div className="flex items-center gap-1.5 shrink-0">
                            {uObj && (
                              <button
                                type="button"
                                onClick={() => openUserEditModal(uObj, actB, refB)}
                                className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-gradient-to-r from-amber-300 to-cyan-300 px-2.5 py-1 text-[11px] font-black text-slate-950 shadow hover:brightness-110 transition whitespace-nowrap"
                              >
                                <UserCheck size={13} />
                                <span>আইডিতে ঢুকুন (360°)</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setTab('support')}
                              className="min-h-[34px] inline-flex items-center rounded-xl border border-white/15 bg-white/5 px-2.5 py-1 text-[11px] font-bold text-slate-200 hover:border-cyan-400/40 whitespace-nowrap"
                            >
                              উত্তর
                            </button>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </section>
              )}

              {/* SECTION F: PROJECT FILE DOWNLOAD (FINAL DELIVERABLES HUB ON ADMIN HOMEPAGE) */}
              {(() => {
                const userApkPermanentUrl =
                  isValidApkDownloadUrl(apkUrl.trim()) &&
                  !/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+\/artifacts/i.test(apkUrl.trim())
                    ? apkUrl.trim()
                    : ''
                const adminApkPermanentUrl =
                  isValidApkDownloadUrl(adminApkDownloadUrl.trim()) &&
                  !/github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+\/artifacts/i.test(adminApkDownloadUrl.trim())
                    ? adminApkDownloadUrl.trim()
                    : ''

                return (
                  <section aria-label="Project File Download" className="rounded-3xl border border-emerald-400/35 bg-[#08192e]/95 p-4 space-y-3 text-xs">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-emerald-400/40 bg-emerald-500/20 text-emerald-300">
                          <Download size={18} />
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <p className="font-black text-white text-xs sm:text-sm">Final Project Deliverables &amp; Downloads</p>
                            <span className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200">
                              2026-11-30 • Production Ready
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 truncate">
                            Complete Source, User/Admin APK, SQL, Build Report, Testing Report, Guide ও Backup
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('diagnostics')}
                        className="min-h-[36px] shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/45 bg-indigo-500/15 px-3 py-1.5 text-[11px] font-bold text-indigo-200 hover:bg-indigo-500/25 transition whitespace-nowrap"
                      >
                        <ShieldCheck size={13} />
                        <span>সব ৭টি ZIP ও ডায়াগনস্টিক</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                      {/* 1. Final Complete Source ZIP */}
                      <div className="rounded-2xl border border-emerald-400/30 bg-[#051024]/90 p-3 flex flex-col justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-black text-white">১. Final Complete Source ZIP</p>
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[10px] font-bold text-emerald-200 shrink-0">
                              v{USER_APP_VERSION} · 2026-11-30
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            User App, Admin App, Android Overlay, Workflows, SQL ও Docs-সহ পূর্ণাঙ্গ সোর্স প্যাকেজ।
                          </p>
                        </div>
                        <button
                          type="button"
                          disabled={Boolean(zipDownloadState)}
                          onClick={() => void handleAdminZipDownload('/Hat-Khoroch-Final-Complete-Source.zip', 'Hat-Khoroch-Final-Complete-Source.zip')}
                          className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:bg-emerald-400 transition disabled:opacity-70"
                        >
                          <Download size={13} />
                          <span>
                            {zipDownloadState?.file === 'Hat-Khoroch-Final-Complete-Source.zip'
                              ? `ডাউনলোড হচ্ছে (${zipDownloadState.percent}%)`
                              : 'Complete Source ZIP ডাউনলোড'}
                          </span>
                        </button>
                      </div>

                      {/* 2. GitHub Upload + Netlify Build + Database Backup */}
                      <div className="rounded-2xl border border-cyan-400/30 bg-[#051024]/90 p-3 flex flex-col justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-black text-white">২. Backup, GitHub ও Netlify ZIP</p>
                            <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200 shrink-0">
                              v2026.11.30
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            GitHub Upload প্যাকেজ, রেডি Netlify ডিপ্লয় বিল্ড (dist/) এবং Schema/Migrations ব্যাকআপ।
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            disabled={Boolean(zipDownloadState)}
                            onClick={() => void handleAdminZipDownload('/Hat-Khoroch-Final-GitHub-Upload-Package.zip', 'Hat-Khoroch-Final-GitHub-Upload-Package.zip')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl border border-cyan-400/45 bg-cyan-500/15 px-2 py-1 text-[10.5px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition disabled:opacity-70"
                          >
                            <Download size={12} />
                            <span>GitHub ZIP</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(zipDownloadState)}
                            onClick={() => void handleAdminZipDownload('/Hat-Khoroch-Final-Netlify-Build.zip', 'Hat-Khoroch-Final-Netlify-Build.zip')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-2 py-1 text-[10.5px] font-bold text-emerald-200 hover:bg-emerald-500/25 transition disabled:opacity-70"
                          >
                            <Download size={12} />
                            <span>Netlify ZIP</span>
                          </button>
                          <button
                            type="button"
                            disabled={Boolean(zipDownloadState)}
                            onClick={() => void handleAdminZipDownload('/Hat-Khoroch-Final-Database-Backup.zip', 'Hat-Khoroch-Final-Database-Backup.zip')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl border border-indigo-400/45 bg-indigo-500/15 px-2 py-1 text-[10.5px] font-bold text-indigo-200 hover:bg-indigo-500/25 transition disabled:opacity-70"
                          >
                            <Download size={12} />
                            <span>Backup ZIP</span>
                          </button>
                        </div>
                      </div>

                      {/* 3. User Android APK */}
                      <div className="rounded-2xl border border-amber-400/30 bg-[#051024]/90 p-3 flex flex-col justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-black text-white">৩. User Android APK</p>
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 shrink-0">
                              v{settings.apk_latest_version || USER_APP_VERSION} ({settings.apk_version_code || USER_APK_VERSION_CODE})
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            Package: <code className="text-cyan-300">com.hatkhoroch.app</code> · YouTube/FB Native Overlay সহ।
                          </p>
                        </div>
                        {userApkPermanentUrl ? (
                          <a
                            href={userApkPermanentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:bg-amber-300 transition"
                          >
                            <Download size={13} />
                            <span>User APK ডাউনলোড</span>
                          </a>
                        ) : (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 px-2.5 py-1.5 text-[10.5px] text-amber-200">
                            <span>স্থায়ী APK লিংক এখনো সেট হয়নি</span>
                            <button
                              type="button"
                              onClick={() => setTab('updates')}
                              className="font-black text-cyan-300 underline shrink-0"
                            >
                              লিংক সেট করুন
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 4. Admin Android APK */}
                      <div className="rounded-2xl border border-purple-400/30 bg-[#051024]/90 p-3 flex flex-col justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-black text-white">৪. Admin Android APK</p>
                            <span className="rounded bg-purple-500/20 px-1.5 py-0.5 text-[10px] font-bold text-purple-200 shrink-0">
                              v{settings.admin_latest_version || ADMIN_APP_VERSION} ({settings.admin_apk_version_code || ADMIN_APK_VERSION_CODE})
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            Package: <code className="text-purple-300">com.hatkhoroch.admin</code> · GitHub Actions build।
                          </p>
                        </div>
                        {adminApkPermanentUrl ? (
                          <a
                            href={adminApkPermanentUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="w-full min-h-[36px] inline-flex items-center justify-center gap-1.5 rounded-xl bg-purple-400 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:bg-purple-300 transition"
                          >
                            <Download size={13} />
                            <span>Admin APK ডাউনলোড</span>
                          </a>
                        ) : (
                          <div className="flex items-center justify-between gap-2 rounded-xl border border-purple-400/30 bg-purple-500/10 px-2.5 py-1.5 text-[10.5px] text-purple-200">
                            <span>স্থায়ী Admin APK লিংক এখনো সেট হয়নি</span>
                            <button
                              type="button"
                              onClick={() => setTab('updates')}
                              className="font-black text-cyan-300 underline shrink-0"
                            >
                              লিংক সেট করুন
                            </button>
                          </div>
                        )}
                      </div>

                      {/* 5. Supabase SQL & RLS Security Package */}
                      <div className="rounded-2xl border border-amber-400/30 bg-[#051024]/90 p-3 flex flex-col justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-black text-white">৫. Supabase SQL &amp; Migration Package</p>
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 shrink-0">
                              v2026.11.30
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            Idempotent SQL Setup, RLS Hardening এবং Verify স্ক্রিপ্ট (শূন্য ডেটা ক্ষতি)।
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => void triggerDirectFileDownload('/HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql', 'HAT-KHOROCH-FINAL-SUPABASE-SQL-SETUP.sql')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl bg-amber-400 px-2.5 py-1 text-[10.5px] font-black text-slate-950 hover:bg-amber-300 transition"
                          >
                            <Download size={12} />
                            <span>Final SQL</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void triggerDirectFileDownload('/HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql', 'HAT-KHOROCH-RLS-SECURITY-HARDENING-AND-VERIFY.sql')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1 text-[10.5px] font-bold text-emerald-200 hover:bg-emerald-500/25 transition"
                          >
                            <Download size={12} />
                            <span>RLS Hardening SQL</span>
                          </button>
                        </div>
                      </div>

                      {/* 6. Build Report, Testing Report & Deployment Guide */}
                      <div className="rounded-2xl border border-blue-400/30 bg-[#051024]/90 p-3 flex flex-col justify-between gap-2">
                        <div className="space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-black text-white">৬. Build, Testing &amp; Setup Reports</p>
                            <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-bold text-blue-200 shrink-0">
                              2026-11-30
                            </span>
                          </div>
                          <p className="text-[11px] text-slate-300 leading-snug">
                            Build Report, Testing &amp; Limitations Report এবং Setup &amp; Deployment Guide।
                          </p>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => void triggerDirectFileDownload('/BUILD-REPORT-BN.md', 'BUILD-REPORT-BN.md')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl border border-cyan-400/45 bg-cyan-500/15 px-2 py-1 text-[10.5px] font-bold text-cyan-200 hover:bg-cyan-500/25 transition"
                          >
                            <Download size={12} />
                            <span>Build Report</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void triggerDirectFileDownload('/TESTING-AND-LIMITATIONS-REPORT.md', 'TESTING-AND-LIMITATIONS-REPORT.md')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl border border-amber-400/45 bg-amber-500/15 px-2 py-1 text-[10.5px] font-bold text-amber-200 hover:bg-amber-500/25 transition"
                          >
                            <Download size={12} />
                            <span>Testing Report</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void triggerDirectFileDownload('/PROJECT-SETUP-DEPLOYMENT-GUIDE.md', 'PROJECT-SETUP-DEPLOYMENT-GUIDE.md')}
                            className="flex-1 min-h-[34px] inline-flex items-center justify-center gap-1 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-2 py-1 text-[10.5px] font-bold text-emerald-200 hover:bg-emerald-500/25 transition"
                          >
                            <Download size={12} />
                            <span>Setup Guide</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </section>
                )
              })()}
            </div>
            )
          })()}

          {/* =================================================== */}
          {/* 2. USER MANAGEMENT VIEW                             */}
          {/* =================================================== */}
          {tab === 'users' && (
            <div className="space-y-4">
              {/* Header Title */}
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white">User Management</h2>
                <button 
                  onClick={exportUsersCSV}
                  className="flex items-center gap-1.5 rounded-xl border border-blue-400/30 bg-blue-500/20 px-3 py-1 text-xs font-bold text-cyan-300 hover:bg-blue-500/30 transition"
                >
                  <Download size={14} />
                  <span>Export</span>
                </button>
              </div>

              {/* 2 Stat Cards: Real Total Users & Active Users */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-3xl border border-blue-500/40 bg-[#0d1b3e]/90 p-4 shadow-md">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-500/20 text-cyan-300 mb-1">
                    <Users size={16} />
                  </div>
                  <p className="text-xl font-black text-white">
                    {users.length.toLocaleString('en-US')}
                  </p>
                  <p className="text-xs text-slate-300">Total Users</p>
                </div>

                <div className="rounded-3xl border border-emerald-500/40 bg-[#0d1b3e]/90 p-4 shadow-md">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300 mb-1">
                    <CheckCircle2 size={16} />
                  </div>
                  <p className="text-xl font-black text-white">
                    {users.filter(u => u.is_activated && !u.is_banned).length.toLocaleString('en-US')}
                  </p>
                  <p className="text-xs text-slate-300">Active Users</p>
                </div>
              </div>

              {/* Search Bar */}
              <div className="relative">
                <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={userSearch}
                  onChange={e => setUserSearch(e.target.value)}
                  placeholder="Search by phone or user ID..."
                  className="w-full rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/90 pl-11 pr-4 py-3 text-xs text-white placeholder-slate-400 focus:border-cyan-400 focus:outline-none transition shadow-inner"
                />
              </div>

              {/* Status Filter Tabs */}
              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {(['all', 'active', 'pending', 'banned'] as const).map(f => (
                  <button
                    key={f}
                    onClick={() => setUserFilter(f)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition capitalize ${
                      userFilter === f
                        ? 'bg-cyan-500 text-slate-950 shadow-md'
                        : 'bg-[#0d1b3e] text-slate-400 border border-white/5 hover:text-white'
                    }`}
                  >
                    {f === 'all' ? 'All Users' : f}
                  </button>
                ))}
              </div>

              {/* User List Cards */}
              <div className="space-y-2.5">
                {filteredUsers.length === 0 ? (
                  <div className="rounded-3xl border border-white/5 bg-[#0d1b3e]/60 p-8 text-center text-xs text-slate-400">
                    কোনো ইউজার তথ্য পাওয়া যায়নি।
                  </div>
                ) : (
                  filteredUsers.map((u) => {
                    const isAct = u.is_activated && !u.is_banned
                    const isBan = Boolean(u.is_banned)
                    const wObj = walletsList.find(w => w.user_id === u.id)
                    const pwObj = userPointWallets.find(p => p.user_id === u.id)
                    const activeBalP = Number((wObj as any)?.active_balance ?? 0)
                    const referBalP = Number((wObj as any)?.refer_balance ?? wObj?.available_balance ?? 0)
                    const availPts = Number(pwObj?.available_points ?? 0)
                    return (
                      <div
                        key={u.id}
                        className="rounded-3xl border border-blue-500/20 bg-[#0d1b3e]/85 p-3.5 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:border-cyan-400/45 transition"
                      >
                        {/* User Avatar & Clickable 360 Info */}
                        <div
                          onClick={() => openUserEditModal(u, activeBalP, referBalP)}
                          className="flex items-center gap-3 min-w-0 flex-1 cursor-pointer"
                        >
                          <div className="h-11 w-11 rounded-full border border-cyan-400/40 bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center text-white font-bold text-sm shrink-0 shadow-sm overflow-hidden">
                            {u.avatar_url ? (
                              <img src={u.avatar_url} alt={u.full_name} className="h-full w-full object-cover" />
                            ) : (
                              (u.full_name || 'U').charAt(0).toUpperCase()
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-2 flex-wrap">
                              <h4 className="text-sm font-bold text-white truncate">
                                {u.full_name || 'Anonymous User'}
                              </h4>
                              <span
                                className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                  isBan
                                    ? 'bg-rose-500/20 border border-rose-500/40 text-rose-300'
                                    : isAct
                                    ? 'bg-emerald-500/20 border border-emerald-500/40 text-emerald-300'
                                    : 'bg-amber-500/20 border border-amber-500/40 text-amber-300'
                                }`}
                              >
                                {isBan ? 'Banned' : isAct ? 'Active' : 'Pending'}
                              </span>
                            </div>
                            <p className="text-xs text-slate-300 font-mono truncate">{u.phone || 'No Phone'}</p>
                            <div className="mt-1 flex flex-wrap items-center gap-2 text-[10.5px]">
                              <span className="text-cyan-300 font-bold">মূল: {money(activeBalP)}</span>
                              <span className="text-amber-300 font-bold">বোনাস: {money(referBalP)}</span>
                              <span className="text-emerald-300 font-bold">পয়েন্ট: {availPts.toLocaleString('en-US')}</span>
                            </div>
                            {u.referral_code && (
                              <div className="mt-1 flex items-center gap-1.5" onClick={e => e.stopPropagation()}>
                                <span className="rounded bg-cyan-500/15 border border-cyan-400/25 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                                  {u.referral_code}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const origin = typeof window !== 'undefined' && /^https?:/i.test(window.location.origin) && !/localhost$/i.test(window.location.hostname)
                                      ? window.location.origin
                                      : (devWebsite || 'https://pocket-money-pro.netlify.app').replace(/\/+$/, '')
                                    const link = buildReferralDeepLink(u.referral_code, origin)
                                    void navigator.clipboard?.writeText(link).catch(() => {})
                                    setCopiedRefUserId(u.id)
                                    setTimeout(() => setCopiedRefUserId(''), 1800)
                                    setNotice(`${u.full_name || 'User'}-এর ইনভাইট লিংক কপি হয়েছে`)
                                  }}
                                  className="inline-flex items-center gap-1 rounded bg-white/5 border border-white/10 px-1.5 py-0.5 text-[10px] text-slate-200 hover:border-cyan-400/40 hover:text-cyan-300"
                                >
                                  {copiedRefUserId === u.id ? <Check size={10} className="text-emerald-300" /> : <Copy size={10} />}
                                  <span>ইনভাইট লিংক</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Direct 360 Inspector & Recovery Actions */}
                        <div className="flex items-center gap-2 shrink-0">
                          {u.role !== 'admin' && (
                            <button
                              type="button"
                              onClick={() => openRecoveryModal(u)}
                              className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500/15 border border-amber-400/35 text-amber-300 hover:bg-amber-500/25 transition"
                              title="লগইন, পাসওয়ার্ড ও PIN রিকভারি"
                            >
                              <KeyRound size={15} />
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => openUserEditModal(u, activeBalP, referBalP)}
                            className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-400/15 border border-cyan-400/40 px-3 py-2 text-[11px] font-black text-cyan-200 hover:bg-cyan-400/25 transition"
                            title="৩৬০° ইউজার কন্ট্রোল খুলুন"
                          >
                            <Edit size={13} />
                            <span>360° কন্ট্রোল</span>
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 3. CENTRALIZED REFERRAL MANAGEMENT HUB               */}
          {/* =================================================== */}
          {(tab === 'campaigns' || tab === 'leaderboard') && (
            <AdminReferralManagementHub
              supabaseClient={supabase}
              onNotice={setNotice}
              referralCommission={referralCommission}
              setReferralCommission={setReferralCommission}
              onSaveDirectCommission={async () => {
                await handleSaveSettings()
              }}
              referralShareNote={referralShareNote}
              setReferralShareNote={setReferralShareNote}
              onSaveReferralShareNote={async () => {
                await handleSaveSettings()
              }}
              processAndUploadImage={processAndUploadImage}
              busy={busy}
              initialSubTab={tab === 'leaderboard' ? 'leaderboard' : 'overview'}
              refreshTrigger={refHubRefreshTick}
              fallbackStats={{
                totalUsers: users.length,
                totalReferrals: referrals.filter((r) => r.status !== 'rejected').length,
                activeReferrals: activeReferralsList.length,
                inactiveReferrals: registeredReferralsList.length,
                normalBonusPaidPaisa: commissions.reduce(
                  (acc, c) =>
                    ['credited', 'paid', 'approved', 'completed'].includes(String(c.status || '').toLowerCase())
                      ? acc + Number(c.amount || 0)
                      : acc,
                  0
                ),
              }}
              leaderboardChildren={
                <div className="space-y-4">
                  <div className="rounded-3xl border border-blue-500/30 bg-gradient-to-r from-blue-900/60 to-purple-900/60 p-4 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-300 shrink-0">
                        <Gift size={26} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-black text-white">লাইফটাইম রেফারেল লিডারবোর্ড</h4>
                        <p className="text-[11px] text-slate-300">লাইফটাইম ডিরেক্ট অ্যাক্টিভ রেফার অনুযায়ী র‍্যাংকিং (শুধু নাম ও ছবি)</p>
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full border border-cyan-400/30 bg-cyan-500/15 px-3 py-1 text-xs font-black text-cyan-200">
                      মোট {leaderboardRankings.length} জন
                    </span>
                  </div>

                  {/* 4-Card Synced Referral Summary (Registered, Active, Total, Dynamic Bonus) */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-center">
                    <div className="rounded-2xl border border-cyan-400/35 bg-[#0d1b3e]/90 p-3">
                      <p className="text-xl font-black text-cyan-300 tabular-nums">{registeredReferralsList.length}</p>
                      <p className="mt-1 text-[10px] font-bold text-slate-300">রেজিস্ট্রেশনকৃত (অ্যাক্টিভ বাকি)</p>
                    </div>
                    <div className="rounded-2xl border border-emerald-400/35 bg-[#0d1b3e]/90 p-3">
                      <p className="text-xl font-black text-emerald-300 tabular-nums">{activeReferralsList.length}</p>
                      <p className="mt-1 text-[10px] font-bold text-slate-300">অ্যাক্টিভ ইউজার</p>
                    </div>
                    <div className="rounded-2xl border border-indigo-400/35 bg-[#0d1b3e]/90 p-3">
                      <p className="text-xl font-black text-white tabular-nums">
                        {registeredReferralsList.length + activeReferralsList.length}
                      </p>
                      <p className="mt-1 text-[10px] font-bold text-slate-300">টোটাল রেফার</p>
                    </div>
                    <div className="rounded-2xl border border-amber-400/35 bg-[#0d1b3e]/90 p-3">
                      <p className="text-xl font-black text-amber-300 tabular-nums">৳{referralCommission || '75'}</p>
                      <p className="mt-1 text-[10px] font-bold text-slate-300">প্রতি সফল রেফার বোনাস</p>
                    </div>
                  </div>

                  {/* Last 30 Days Referral Growth Chart (Recharts) */}
                  <ReferralGrowthChart referrals={referrals} />

                  {leaderboardRankings.length === 0 ? (
                    <div className="rounded-3xl border border-white/10 bg-[#0d1b3e]/70 p-8 text-center text-xs text-slate-400">
                      এখনো কোনো রেফারেল কার্যক্রম সম্পন্ন হয়নি। ইউজাররা রেফার করলে এখানে লাইফটাইম র‍্যাংকিং দেখাবে।
                    </div>
                  ) : (
                    <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-5 pt-7 text-center shadow-lg space-y-4">
                      {/* Top 3 Podium (real users only) */}
                      <div className="flex items-end justify-center gap-3">
                        {[1, 0, 2].map((rankIdx) => {
                          const entry = leaderboardRankings[rankIdx]
                          if (!entry) return <div key={rankIdx} className="flex-1" />
                          const isFirst = rankIdx === 0
                          const rankNum = rankIdx + 1
                          return (
                            <div key={entry.id} className="flex-1 flex flex-col items-center">
                              <div className="relative mb-2">
                                {isFirst && (
                                  <Crown size={22} className="text-amber-400 absolute -top-5 left-1/2 -translate-x-1/2 drop-shadow-[0_0_8px_rgba(251,191,36,0.8)]" />
                                )}
                                <div className={`${isFirst ? 'h-16 w-16 border-amber-400' : 'h-13 w-13 border-slate-400'} rounded-full border-2 bg-[#071225] overflow-hidden shadow-md flex items-center justify-center font-black text-white`}>
                                  {entry.avatar_url ? (
                                    <img src={entry.avatar_url} alt={entry.name} className="w-full h-full object-cover" />
                                  ) : (
                                    entry.name.charAt(0).toUpperCase()
                                  )}
                                </div>
                                <span className={`absolute -bottom-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full font-black text-xs shadow-md ${
                                  isFirst ? 'bg-amber-400 text-slate-950' : rankNum === 2 ? 'bg-slate-300 text-slate-900' : 'bg-amber-700 text-white'
                                }`}>
                                  {rankNum}
                                </span>
                              </div>
                              <p className="text-xs font-bold text-white truncate max-w-[85px]">{entry.name}</p>
                              <p className="text-[11px] font-extrabold text-cyan-300">{entry.qualified}/{entry.count} রেফার</p>
                              <p className="text-[10px] text-amber-300">{money(entry.earnedPaisa)}</p>
                              <div className={`w-full ${isFirst ? 'h-20 from-amber-600/80 to-amber-400/50 text-amber-200' : rankNum === 2 ? 'h-14 from-slate-700/80 to-slate-500/50 text-slate-300' : 'h-12 from-amber-900/80 to-amber-700/50 text-amber-300'} rounded-t-2xl bg-gradient-to-t mt-2 flex items-center justify-center font-black text-xs`}>
                                #{rankNum}
                              </div>
                            </div>
                          )
                        })}
                      </div>

                      {/* Remaining Leaderboard List */}
                      {leaderboardRankings.length > 3 && (
                        <div className="pt-3 border-t border-white/5 space-y-2 text-left">
                          {leaderboardRankings.slice(3, 25).map((item, idx) => (
                            <div key={item.id} className="flex items-center justify-between rounded-2xl bg-white/5 px-3 py-2 text-xs">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <span className="font-bold text-slate-400 w-5">{idx + 4}</span>
                                <div className="min-w-0">
                                  <p className="font-semibold text-white truncate">{item.name}</p>
                                  <p className="text-[10px] text-slate-400">{item.qualified} সক্রিয় / {item.count} মোট রেফার</p>
                                </div>
                              </div>
                              <span className="font-bold text-cyan-300 shrink-0">{money(item.earnedPaisa)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Deep Link & Deferred Referral Attribution Analytics + Two Separated Lists (Names Only) */}
                  <div className="rounded-3xl border border-cyan-500/30 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-sm font-black text-cyan-300">Referral Deep Link &amp; Attribution ট্র্যাকিং</h4>
                        <p className="text-[10px] text-slate-400">/invite/:code ভিজিট, PWA/APK ইনস্টল পরবর্তী সাইনআপ ও ১-স্তরের সম্পর্ক</p>
                      </div>
                      <span className="rounded-full bg-cyan-500/15 border border-cyan-400/30 px-2.5 py-0.5 text-[10px] font-bold text-cyan-200">
                        {referralAttributions.length} ভিজিট
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-2 text-center">
                      <div className="rounded-2xl bg-black/30 border border-white/5 p-2">
                        <p className="text-base font-black text-white">{referralAttributions.length}</p>
                        <p className="text-[10px] text-slate-400">মোট ক্লিক</p>
                      </div>
                      <div className="rounded-2xl bg-black/30 border border-white/5 p-2">
                        <p className="text-base font-black text-emerald-300">{referralAttributions.filter(a => a.claimed_by).length}</p>
                        <p className="text-[10px] text-slate-400">Claimed</p>
                      </div>
                      <div className="rounded-2xl bg-black/30 border border-white/5 p-2">
                        <p className="text-base font-black text-cyan-300">{referralAttributions.filter(a => a.install_channel === 'pwa').length}</p>
                        <p className="text-[10px] text-slate-400">PWA</p>
                      </div>
                      <div className="rounded-2xl bg-black/30 border border-white/5 p-2">
                        <p className="text-base font-black text-amber-300">{referralAttributions.filter(a => a.install_channel === 'apk' || a.install_channel === 'deep_link').length}</p>
                        <p className="text-[10px] text-slate-400">APK/Link</p>
                      </div>
                    </div>

                    {/* List 1: Registered Referrals (Not yet activated) */}
                    <div className="space-y-1.5 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-cyan-300">
                          ১. রেজিস্ট্রেশনকৃত ইউজার (অ্যাক্টিভেশন বাকি: {registeredReferralsList.length})
                        </p>
                      </div>
                      {registeredReferralsList.length === 0 ? (
                        <p className="text-[11px] text-slate-400 py-1">বর্তমানে কোনো অ্যাক্টিভেশন-বাকি রেফারেল নেই।</p>
                      ) : (
                        registeredReferralsList.slice(0, 15).map((rel) => (
                          <div key={rel.id} className="flex items-center justify-between rounded-xl bg-white/5 px-3 py-2 text-[11px]">
                            <div className="min-w-0 pr-2">
                              <p className="font-semibold text-white truncate">
                                {rel.referrerName} → {rel.referredName}
                              </p>
                              <p className="text-[10px] text-slate-400 font-mono">
                                কোড: {rel.code} • {rel.createdAt ? new Date(rel.createdAt).toLocaleDateString('bn-BD') : ''}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold bg-cyan-500/20 text-cyan-200 border border-cyan-400/30">
                              রেজিস্ট্রেশনকৃত
                            </span>
                          </div>
                        ))
                      )}
                    </div>

                    {/* List 2: Active Referrals (Bonus credited) */}
                    <div className="space-y-1.5 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-emerald-300">
                          ২. অ্যাক্টিভ রেফারড ইউজার (বোনাস প্রাপ্ত: {activeReferralsList.length})
                        </p>
                      </div>
                      {activeReferralsList.length === 0 ? (
                        <p className="text-[11px] text-slate-400 py-1">এখনো কোনো রেফার করা ইউজার অ্যাক্টিভ হয়নি।</p>
                      ) : (
                        activeReferralsList.slice(0, 15).map((rel) => (
                          <div key={rel.id} className="flex items-center justify-between rounded-xl bg-emerald-500/10 border border-emerald-400/20 px-3 py-2 text-[11px]">
                            <div className="min-w-0 pr-2">
                              <p className="font-semibold text-white truncate">
                                {rel.referrerName} → {rel.referredName}
                              </p>
                              <p className="text-[10px] text-emerald-200/80 font-mono">
                                কোড: {rel.code} • {rel.createdAt ? new Date(rel.createdAt).toLocaleDateString('bn-BD') : ''}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30 tabular-nums">
                              অ্যাক্টিভ · +{money(rel.bonusPaisa)}
                            </span>
                          </div>
                        ))
                      )}
                    </div>

                    {/* List 3: Rejected Referrals */}
                    <div className="space-y-1.5 pt-2 border-t border-white/10">
                      <div className="flex items-center justify-between">
                        <p className="text-[11px] font-bold text-rose-300">
                          ৩. বাতিলকৃত / Rejected রেফারেল ({rejectedReferralsList.length})
                        </p>
                      </div>
                      {rejectedReferralsList.length === 0 ? (
                        <p className="text-[11px] text-slate-400 py-1">বর্তমানে কোনো Rejected রেফারেল নেই।</p>
                      ) : (
                        rejectedReferralsList.slice(0, 15).map((rel) => (
                          <div key={rel.id} className="flex items-center justify-between rounded-xl bg-rose-500/10 border border-rose-400/20 px-3 py-2 text-[11px]">
                            <div className="min-w-0 pr-2">
                              <p className="font-semibold text-white truncate">
                                {rel.referrerName} → {rel.referredName}
                              </p>
                              <p className="text-[10px] text-rose-200/80 font-mono">
                                কোড: {rel.code} • {rel.createdAt ? new Date(rel.createdAt).toLocaleDateString('bn-BD') : ''}
                              </p>
                            </div>
                            <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-400/30">
                              Rejected
                            </span>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </div>
              }
            />
          )}


          {/* =================================================== */}
          {/* 5. REPORTS & ANALYTICS VIEW (100% Live DB Metrics)  */}
          {/* =================================================== */}
          {tab === 'reports' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <BarChart3 size={20} className="text-cyan-300" />
                  <h2 className="text-lg font-black text-white">Reports & Analytics</h2>
                </div>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-400/30">
                  Live DB
                </span>
              </div>

              {/* Timeframe Filter (7D, 30D, 90D, 1Y) */}
              <div className="flex gap-2">
                {(['7D', '30D', '90D', '1Y'] as const).map(tf => (
                  <button
                    key={tf}
                    onClick={() => setReportsTimeframe(tf)}
                    className={`flex-1 rounded-2xl py-2 text-xs font-bold transition ${
                      reportsTimeframe === tf
                        ? 'bg-blue-600 text-white shadow-md'
                        : 'bg-[#0d1b3e] text-slate-400 border border-white/5 hover:text-white'
                    }`}
                  >
                    {tf}
                  </button>
                ))}
              </div>

              {/* Toggle Legend: Users / Referrals */}
              <div className="flex justify-end gap-3 text-xs font-bold">
                <button
                  onClick={() => setReportsMetric('users')}
                  className={`flex items-center gap-1.5 transition ${reportsMetric === 'users' ? 'text-cyan-300' : 'text-slate-500'}`}
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" />
                  <span>Users ({reportStats.newUsers})</span>
                </button>
                <button
                  onClick={() => setReportsMetric('referrals')}
                  className={`flex items-center gap-1.5 transition ${reportsMetric === 'referrals' ? 'text-purple-400' : 'text-slate-500'}`}
                >
                  <span className="h-2.5 w-2.5 rounded-full bg-purple-500" />
                  <span>Referrals ({reportStats.newReferrals})</span>
                </button>
              </div>

              {/* Dynamic Area Chart computed from Supabase records */}
              <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/85 p-4 shadow-lg">
                <div className="relative w-full h-36">
                  <svg viewBox="0 0 340 120" className="w-full h-full overflow-visible">
                    <defs>
                      <linearGradient id="reportGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor={reportsMetric === 'users' ? '#00d2ff' : '#9333ea'} stopOpacity="0.4" />
                        <stop offset="100%" stopColor="#000000" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>
                    <path d={reportStats.svgAreaPath} fill="url(#reportGrad)" />
                    <path
                      d={reportStats.svgLinePath}
                      fill="none"
                      stroke={reportsMetric === 'users' ? '#00d2ff' : '#c084fc'}
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </div>
                <div className="flex justify-between text-[10px] text-slate-400 pt-1 border-t border-white/5">
                  {reportStats.buckets.map((val, i) => (
                    <span key={i}>{val}</span>
                  ))}
                </div>
              </div>

              {/* Stat Tiles: Real New Users & Real New Referrals */}
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4">
                  <p className="text-xl font-black text-white">{reportStats.newUsers.toLocaleString('en-US')}</p>
                  <p className="text-xs text-slate-300">New Users ({reportsTimeframe})</p>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-cyan-300 mt-1">
                    <TrendingUp size={12} />
                    <span>{reportStats.userGrowthLabel}</span>
                  </span>
                </div>

                <div className="rounded-3xl border border-purple-500/30 bg-[#0d1b3e]/90 p-4">
                  <p className="text-xl font-black text-white">{reportStats.newReferrals.toLocaleString('en-US')}</p>
                  <p className="text-xs text-slate-300">New Referrals ({reportsTimeframe})</p>
                  <span className="inline-flex items-center gap-1 text-[11px] font-bold text-purple-300 mt-1">
                    <TrendingUp size={12} />
                    <span>{reportStats.referralGrowthLabel}</span>
                  </span>
                </div>
              </div>

              {/* Financial Summary */}
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-3xl border border-emerald-500/30 bg-[#0d1b3e]/90 p-3.5">
                  <p className="text-slate-400">অনুমোদিত ডিপোজিট</p>
                  <p className="text-base font-black text-emerald-300 mt-1">{money(reportStats.approvedDepTotal)}</p>
                </div>
                <div className="rounded-3xl border border-rose-500/30 bg-[#0d1b3e]/90 p-3.5">
                  <p className="text-slate-400">পরিশোধিত উইথড্রয়াল</p>
                  <p className="text-base font-black text-rose-300 mt-1">{money(reportStats.paidWithTotal)}</p>
                </div>
              </div>

              {/* Real User Acquisition Breakdown Donut */}
              <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-5 shadow-lg">
                <h4 className="text-xs font-bold text-white mb-3">User Acquisition & Activation</h4>
                <div className="flex items-center justify-between">
                  <div className="relative w-28 h-28 shrink-0">
                    <svg viewBox="0 0 100 100" className="w-full h-full -rotate-90">
                      <circle cx="50" cy="50" r="38" fill="transparent" stroke="#1e293b" strokeWidth="16" />
                      {users.length > 0 && (
                        <>
                          <circle
                            cx="50" cy="50" r="38" fill="transparent" stroke="#f59e0b" strokeWidth="16"
                            strokeDasharray={`${Math.round((reportStats.directPct / 100) * 238)} 238`}
                            strokeDashoffset="0"
                          />
                          <circle
                            cx="50" cy="50" r="38" fill="transparent" stroke="#9333ea" strokeWidth="16"
                            strokeDasharray={`${Math.round((reportStats.referralPct / 100) * 238)} 238`}
                            strokeDashoffset={`-${Math.round((reportStats.directPct / 100) * 238)}`}
                          />
                        </>
                      )}
                    </svg>
                    <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                      <span className="text-sm font-black text-white">{users.length}</span>
                      <span className="text-[9px] text-slate-400">Users</span>
                    </div>
                  </div>

                  <div className="space-y-2 text-xs flex-1 pl-4">
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span className="h-2.5 w-2.5 rounded-full bg-amber-500" />
                        <span>Direct Signup ({reportStats.directJoinedCount})</span>
                      </span>
                      <span className="font-bold text-white">{reportStats.directPct}%</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span className="h-2.5 w-2.5 rounded-full bg-purple-500" />
                        <span>Referral Joined ({reportStats.referralJoinedCount})</span>
                      </span>
                      <span className="font-bold text-white">{reportStats.referralPct}%</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
                        <span>Activated ({reportStats.activatedCount})</span>
                      </span>
                      <span className="font-bold text-emerald-300">{reportStats.activeRatePct}%</span>
                    </div>
                  </div>
                </div>

                <button
                  onClick={exportUsersCSV}
                  className="mt-4 w-full flex items-center justify-center gap-2 rounded-2xl bg-blue-600 py-3 text-xs font-bold text-white hover:bg-blue-500 transition shadow-md"
                >
                  <Download size={16} />
                  <span>Download Report (CSV)</span>
                </button>
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 6. APP SETTINGS VIEW (Screen 8 in attachment)       */}
          {/* =================================================== */}
          {tab === 'settings' && (
            <div className="space-y-4">
              <h2 className="text-lg font-black text-white">App Settings</h2>

              {/* App Crest Card */}
              <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-5 text-center shadow-lg relative overflow-hidden">
                <div className="flex justify-center mb-2">
                  <AppCrestLogo size={80} logoUrl={appLogoUrl} />
                </div>
                <h3 className="text-lg font-black text-white">{projectName || 'হাত খরচ'}</h3>
                <p className="text-xs font-bold text-amber-400">Admin Control Panel</p>
                <p className="text-[10px] text-slate-400 mt-0.5">{projectVersion || 'v1.0.0'} • Connected & Secure</p>
              </div>


              {/* Settings Nav Menu Items */}
              <div className="rounded-3xl border border-blue-500/25 bg-[#0d1b3e]/85 divide-y divide-white/5 overflow-hidden shadow-sm">
                <button 
                  onClick={() => setTab('branding')}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-white/5 transition text-left"
                >
                  <div className="flex items-center gap-3 text-xs font-bold text-white">
                    <Sparkles size={16} className="text-cyan-300" />
                    <span>App Branding, Logo ও Referral Poster</span>
                  </div>
                  <ChevronRight size={16} className="text-slate-400" />
                </button>

                <button 
                  onClick={() => setTab('about')}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-white/5 transition text-left"
                >
                  <div className="flex items-center gap-3 text-xs font-bold text-white">
                    <HelpCircle size={16} className="text-cyan-300" />
                    <span>About Section</span>
                  </div>
                  <ChevronRight size={16} className="text-slate-400" />
                </button>

                <button 
                  onClick={() => setTab('support')}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-white/5 transition text-left"
                >
                  <div className="flex items-center gap-3 text-xs font-bold text-white">
                    <Phone size={16} className="text-cyan-300" />
                    <span>Contact Settings (WhatsApp / Telegram)</span>
                  </div>
                  <ChevronRight size={16} className="text-slate-400" />
                </button>

                <button 
                  onClick={() => setTab('social')}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-white/5 transition text-left"
                >
                  <div className="flex items-center gap-3 text-xs font-bold text-white">
                    <ExternalLink size={16} className="text-cyan-300" />
                    <span>Social Media Links</span>
                  </div>
                  <ChevronRight size={16} className="text-slate-400" />
                </button>

                <button 
                  onClick={() => setTab('distribution')}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-white/5 transition text-left"
                >
                  <div className="flex items-center gap-3 text-xs font-bold text-white">
                    <QrCode size={16} className="text-cyan-300" />
                    <span>App Distribution & QR Code</span>
                  </div>
                  <ChevronRight size={16} className="text-slate-400" />
                </button>

                <button 
                  onClick={() => setTab('updates')}
                  className="w-full flex items-center justify-between p-3.5 hover:bg-white/5 transition text-left"
                >
                  <div className="flex items-center gap-3 text-xs font-bold text-white">
                    <Rocket size={16} className="text-purple-300" />
                    <span>PWA App Update Publisher</span>
                  </div>
                  <ChevronRight size={16} className="text-slate-400" />
                </button>
              </div>

              {/* Direct Toggles (Maintenance, Campaign, Notifications) */}
              <div className="rounded-3xl border border-blue-500/25 bg-[#0d1b3e]/85 p-4 space-y-3.5 shadow-sm">
                {/* 1. Maintenance Mode */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5 text-xs font-bold text-white">
                    <Lock size={16} className="text-amber-400" />
                    <span>Maintenance Mode</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMaintenanceMode(!maintenanceMode)}
                    className={`w-11 h-6 flex items-center rounded-full p-1 transition ${maintenanceMode ? 'bg-cyan-500 justify-end' : 'bg-slate-700 justify-start'}`}
                  >
                    <div className="bg-white w-4 h-4 rounded-full shadow-md" />
                  </button>
                </div>

                {/* 2. Centralized Referral Controls Link (Removed duplicate Referral Bonus & Campaign Toggle from General Settings) */}
                <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/5">
                  <div className="flex items-center gap-2.5 text-xs font-bold text-white">
                    <Trophy size={16} className="text-amber-300" />
                    <div>
                      <span>Referral Bonus (৳{referralCommission || '75'}) ও লাইভ ক্যাম্পেইন</span>
                      <p className="text-[10px] font-normal text-slate-400">
                        সব রেফারেল কনফিগ এখন Centralized Referral Management-এ নিয়ন্ত্রিত
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setTab('campaigns')}
                    className="shrink-0 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-3 py-1.5 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25"
                  >
                    খুলুন →
                  </button>
                </div>

                {/* 3. Activation Fee Input */}
                <div className="flex items-center justify-between pt-1 border-t border-white/5">
                  <div className="flex items-center gap-2.5 text-xs font-bold text-white">
                    <Award size={16} className="text-amber-400" />
                    <span>Activation Fee</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-amber-300 font-bold">৳</span>
                    <input
                      type="number"
                      value={activationFee}
                      onChange={e => setActivationFee(e.target.value)}
                      className="w-20 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-xs text-right font-bold text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* 6. Withdrawal Commission (%) Input */}
                <div className="flex items-center justify-between pt-1 border-t border-white/5">
                  <div className="flex items-center gap-2.5 text-xs font-bold text-white">
                    <TrendingUp size={16} className="text-emerald-400" />
                    <span>Withdrawal Commission</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      step="0.5"
                      value={withdrawalPercent}
                      onChange={e => setWithdrawalPercent(e.target.value)}
                      className="w-16 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-xs text-right font-bold text-white focus:border-cyan-400 focus:outline-none"
                    />
                    <span className="text-xs text-slate-300 font-bold">%</span>
                  </div>
                </div>

                {/* 7. Cashout Charge per thousand */}
                <div className="flex items-center justify-between pt-1 border-t border-white/5">
                  <div className="flex items-center gap-2.5 text-xs font-bold text-white">
                    <CreditCard size={16} className="text-purple-400" />
                    <span>Cashout Charge (প্রতি হাজারে)</span>
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-xs text-purple-300 font-bold">৳</span>
                    <input
                      type="number"
                      step="0.1"
                      value={cashoutCharge}
                      onChange={e => setCashoutCharge(e.target.value)}
                      className="w-20 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-xs text-right font-bold text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* 8. User App Download & Distribution Control Hub */}
                <div className="pt-3 border-t border-white/5 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <label className="block text-xs font-bold text-white flex items-center gap-1.5">
                      <Download size={14} className="text-cyan-400" />
                      <span>User App Download Link (APK / PWA URL)</span>
                    </label>
                    <span className="text-[10px] text-cyan-300 font-mono">Public URL</span>
                  </div>
                  <input
                    type="url"
                    value={apkUrl}
                    onChange={e => setApkUrl(e.target.value)}
                    placeholder="https://example.com/download.apk বা Netlify PWA URL"
                    className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const targetUrl = apkUrl.trim() || `${window.location.origin}/`
                        navigator.clipboard.writeText(targetUrl)
                        setNotice('ইউজার অ্যাপের ডাউনলোড লিংক কপি করা হয়েছে!')
                      }}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-950/40 py-2 text-xs font-bold text-cyan-300 hover:bg-cyan-900/40 transition"
                    >
                      <Copy size={13} />
                      <span>শেয়ার লিংক কপি</span>
                    </button>
                    <a
                      href={apkUrl.trim() || '/Hat-Khoroch-Final-Netlify-Production.zip'}
                      target="_blank"
                      rel="noreferrer"
                      download={apkUrl.trim() ? undefined : 'Hat-Khoroch-Final-Netlify-Production.zip'}
                      className="flex-1 flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/30 bg-emerald-950/40 py-2 text-xs font-bold text-emerald-300 hover:bg-emerald-900/40 transition"
                    >
                      <Download size={13} />
                      <span>ডাউনলোড / পরীক্ষা</span>
                    </a>
                  </div>
                </div>

                {/* 9. bKash / Nagad / Rocket Receive Numbers */}
                <div className="pt-2 border-t border-white/5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-pink-400">bKash নম্বর:</span>
                    <input
                      type="text"
                      value={bkashNumber}
                      onChange={e => setBkashNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-32 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-xs text-right font-mono text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-orange-400">Nagad নম্বর:</span>
                    <input
                      type="text"
                      value={nagadNumber}
                      onChange={e => setNagadNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-32 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-xs text-right font-mono text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-purple-400">Rocket নম্বর:</span>
                    <input
                      type="text"
                      value={rocketNumber}
                      onChange={e => setRocketNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-32 rounded-xl border border-white/10 bg-white/5 px-2 py-1 text-xs text-right font-mono text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                {/* 10. Custom Activation Instruction */}
                <div className="pt-2 border-t border-white/5 space-y-1">
                  <label className="block text-xs font-bold text-white">অ্যাক্টিভেশন নির্দেশিকা (User App-এ দেখাবে)</label>
                  <textarea
                    rows={2}
                    value={instructionText}
                    onChange={e => setInstructionText(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>
              </div>

              {/* Save Settings Button */}
              <button
                onClick={() => void handleSaveSettings()}
                disabled={busy}
                className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 via-cyan-500 to-blue-600 py-3.5 text-xs font-bold text-slate-950 shadow-[0_0_20px_rgba(0,180,255,0.4)] hover:brightness-110 active:scale-[0.98] transition disabled:opacity-50"
              >
                <Check size={16} />
                <span>{busy ? 'সংরক্ষণ হচ্ছে…' : 'Save Settings'}</span>
              </button>

              {/* Admin 4-Digit Backup PIN Setup */}
              <form
                onSubmit={handleSaveAdminBackupPin}
                className="rounded-3xl border border-amber-400/35 bg-[#0d1b3e]/90 p-4 space-y-2.5 text-xs"
              >
                <div className="flex items-center gap-2 font-black text-amber-300">
                  <KeyRound size={16} />
                  <span>অ্যাডমিন ৪-ডিজিট ব্যাকআপ পিন সেট / আপডেট</span>
                </div>
                <p className="text-[11px] text-slate-300">
                  অ্যাডমিন পাসওয়ার্ড ভুলে গেলে জিমেইল ও এই ৪ সংখ্যার পিন দিয়ে রিসেট করতে পারবেন।
                </p>
                <div className="flex gap-2">
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={settingsBackupPin}
                    onChange={e => setSettingsBackupPin(normalizePin4(e.target.value))}
                    placeholder="৪ সংখ্যার পিন"
                    className="flex-1 rounded-xl border border-amber-400/35 bg-white/5 px-3 py-2 font-mono tracking-[0.25em] text-white focus:border-amber-400 focus:outline-none"
                    required
                  />
                  <button
                    type="submit"
                    disabled={savingSettingsPin}
                    className="rounded-xl border border-amber-400/50 bg-amber-500/20 px-4 py-2 font-black text-amber-200 hover:bg-amber-500/30 transition disabled:opacity-50"
                  >
                    {savingSettingsPin ? 'সেভ হচ্ছে…' : 'পিন সেভ করুন'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* =================================================== */}
          {/* 7. ACTIVATION MANAGEMENT (Review TrxID)              */}
          {/* =================================================== */}
          {tab === 'activation' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white">অ্যাক্টিভেশন রিকোয়েস্ট</h2>
                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-300 border border-amber-500/30">
                  {pendingActivationsCount} পেন্ডিং
                </span>
              </div>

              <div className="space-y-3">
                {activations.filter(a => a.status === 'pending').length === 0 ? (
                  <div className="rounded-3xl border border-white/5 bg-[#0d1b3e]/60 p-8 text-center text-xs text-slate-400">
                    কোনো অপেক্ষমাণ অ্যাক্টিভেশন রিকোয়েস্ট নেই।
                  </div>
                ) : (
                  activations.filter(a => a.status === 'pending').map(act => {
                    const uObj = users.find(u => u.id === act.user_id)
                    const feePaisa = Number(act.fee_amount ?? act.amount_paisa ?? 10000)
                    const trxCode = act.trx_id || act.transaction_id || '—'
                    return (
                      <div key={act.id} className="rounded-3xl border border-amber-500/30 bg-[#0d1b3e]/90 p-4 shadow-md space-y-2.5">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-white text-sm">{act.provider || act.payment_method || 'পেমেন্ট'}</span>
                          <span className="font-bold text-amber-300 text-xs">{money(feePaisa)}</span>
                        </div>
                        <div className="rounded-2xl bg-black/30 p-2.5 border border-white/5 space-y-1 text-xs">
                          <div className="flex justify-between text-slate-300">
                            <span>ইউজার:</span>
                            <span className="font-semibold text-white truncate max-w-[190px]">
                              {uObj?.full_name || act.user_id?.slice(0, 8)} ({uObj?.phone || 'ফোন নেই'})
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-300">
                            <span>প্রেরক নম্বর:</span>
                            <span className="font-mono text-cyan-200">{act.sender_number || '—'}</span>
                          </div>
                          <div className="flex justify-between text-slate-300">
                            <span>TrxID:</span>
                            <span className="font-mono font-bold text-amber-400">{trxCode}</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            onClick={() => handleReviewActivation(act.id, true)}
                            disabled={busy}
                            className="rounded-xl bg-emerald-500 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 transition"
                          >
                            অনুমোদন করুন
                          </button>
                          <button
                            onClick={() => handleReviewActivation(act.id, false, 'ভুল ট্রানজেকশন আইডি')}
                            disabled={busy}
                            className="rounded-xl bg-rose-500/20 border border-rose-500/40 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/30 transition"
                          >
                            বাতিল
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}

                {activations.filter(a => a.status !== 'pending').length > 0 && (
                  <div className="pt-2 space-y-2">
                    <p className="text-xs font-bold text-slate-300 px-1">পূর্ববর্তী অ্যাক্টিভেশন হিস্ট্রি ({activations.filter(a => a.status !== 'pending').length})</p>
                    {activations.filter(a => a.status !== 'pending').slice(0, 20).map(act => {
                      const uObj = users.find(u => u.id === act.user_id)
                      const feePaisa = Number(act.fee_amount ?? act.amount_paisa ?? 10000)
                      const trxCode = act.trx_id || act.transaction_id || '—'
                      return (
                        <div key={act.id} className="rounded-2xl border border-white/5 bg-[#0a1532]/75 p-3 text-xs flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-white truncate">{uObj?.full_name || act.user_id?.slice(0, 8)} • {act.provider || 'পেমেন্ট'}</p>
                            <p className="text-[11px] font-mono text-slate-400 truncate">Trx: {trxCode} • {money(feePaisa)}</p>
                          </div>
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold shrink-0 ${
                            act.status === 'approved' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          }`}>
                            {act.status}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 8. WITHDRAWAL MANAGEMENT (Review Cashout)            */}
          {/* =================================================== */}
          {tab === 'withdrawals' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white">উইথড্রয়াল রিকোয়েস্ট</h2>
                <span className="rounded-full bg-rose-500/20 px-2.5 py-0.5 text-xs font-bold text-rose-300 border border-rose-500/30">
                  {pendingWithdrawalsCount} পেন্ডিং
                </span>
              </div>

              <div className="space-y-3 lg:grid lg:grid-cols-2 lg:gap-4 lg:space-y-0">
                {withdrawals.filter(w => ['requested', 'under_review'].includes(w.status)).length === 0 ? (
                  <div className="lg:col-span-2 rounded-3xl border border-white/5 bg-[#0d1b3e]/60 p-8 text-center text-xs text-slate-400">
                    কোনো অপেক্ষমাণ উইথড্রয়াল নেই।
                  </div>
                ) : (
                  withdrawals.filter(w => ['requested', 'under_review'].includes(w.status)).map(w => {
                    const uObj = users.find(u => u.id === w.user_id)
                    const paObj = paymentAccountsList.find(p => p.user_id === w.user_id)
                    const wWallet = walletsList.find(wl => wl.user_id === w.user_id)
                    const wb = getStoredWithdrawalBreakdown(w)
                    const effectiveProvider = w.provider || w.payment_provider || paObj?.provider || 'bKash'
                    const effectiveNumber = w.account_number || paObj?.account_number || 'নম্বর পাওয়া যায়নি'
                    const currentReferBalance = wWallet
                      ? Number(wWallet.refer_balance ?? Math.max(0, Number(wWallet.available_balance || 0) - Number(wWallet.active_balance || 0)))
                      : null
                    const beforeBalance =
                      w.balance_before_paisa !== undefined && w.balance_before_paisa !== null
                        ? Number(w.balance_before_paisa)
                        : currentReferBalance !== null
                        ? currentReferBalance + wb.requestedPaisa
                        : null
                    const afterBalance =
                      w.balance_after_paisa !== undefined && w.balance_after_paisa !== null
                        ? Number(w.balance_after_paisa)
                        : currentReferBalance
                    const providerStyle =
                      effectiveProvider === 'Nagad'
                        ? 'bg-[#d9381e]/20 text-orange-300 border-orange-400/50'
                        : effectiveProvider === 'Rocket'
                        ? 'bg-[#7a1b8c]/25 text-purple-300 border-purple-400/50'
                        : 'bg-[#e2136e]/20 text-pink-300 border-pink-400/50'

                    const rawPayAmount = Number.isInteger(wb.netReceivablePaisa / 100)
                      ? String(wb.netReceivablePaisa / 100)
                      : (wb.netReceivablePaisa / 100).toFixed(2)

                    return (
                      <div key={w.id} className="rounded-3xl border border-rose-500/30 bg-[#0d1b3e]/90 p-4 shadow-md space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className={`rounded-lg border px-2.5 py-0.5 text-xs font-black ${providerStyle}`}>
                              {effectiveProvider}
                            </span>
                            {(paObj?.account_number || effectiveNumber !== 'নম্বর পাওয়া যায়নি') && (
                              <span className="rounded-full bg-emerald-500/15 border border-emerald-400/30 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                সংরক্ষিত নম্বর
                              </span>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(rawPayAmount)
                                setCopiedWithdrawAmount(w.id)
                                setNotice(`পাঠানোর টাকা (${rawPayAmount}) কপি হয়েছে! এখন ${effectiveProvider}-এ পেস্ট করুন।`)
                                setTimeout(() => setCopiedWithdrawAmount(''), 2000)
                              } catch {
                                setNotice(rawPayAmount)
                              }
                            }}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-400/45 bg-emerald-500/15 px-2.5 py-1 text-xs font-black text-emerald-300 hover:bg-emerald-500/25 active:scale-95 transition"
                            title="এক ক্লিকে পরিমাণ কপি করুন"
                          >
                            <span>পাঠাতে হবে: {money(wb.netReceivablePaisa)}</span>
                            {copiedWithdrawAmount === w.id ? (
                              <Check size={13} className="text-emerald-200 shrink-0" />
                            ) : (
                              <Copy size={13} className="text-emerald-300 shrink-0" />
                            )}
                          </button>
                        </div>

                        {/* Prominent Recipient Payment Account Box */}
                        <div className="rounded-2xl border border-cyan-400/40 bg-cyan-950/40 p-2.5 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[10px] font-bold text-cyan-200/80">
                              টাকা পাঠানোর {effectiveProvider} নম্বর:
                            </p>
                            <p className="text-base font-black font-mono text-amber-300 tracking-wide truncate">
                              {effectiveNumber}
                            </p>
                          </div>
                          {effectiveNumber !== 'নম্বর পাওয়া যায়নি' && (
                            <button
                              type="button"
                              onClick={async () => {
                                try {
                                  await navigator.clipboard.writeText(effectiveNumber)
                                  setCopiedWithdrawNumber(w.id)
                                  setNotice(`${effectiveProvider} নম্বর (${effectiveNumber}) কপি হয়েছে!`)
                                  setTimeout(() => setCopiedWithdrawNumber(''), 2000)
                                } catch {
                                  setNotice(effectiveNumber)
                                }
                              }}
                              className="shrink-0 flex items-center gap-1 rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-2.5 py-1.5 text-[11px] font-bold text-cyan-100 hover:bg-cyan-500/30 transition"
                            >
                              {copiedWithdrawNumber === w.id ? <Check size={12} className="text-emerald-300" /> : <Copy size={12} />}
                              <span>{copiedWithdrawNumber === w.id ? 'কপিড' : 'নম্বর কপি'}</span>
                            </button>
                          )}
                        </div>

                        <div className="rounded-2xl bg-black/30 p-2.5 border border-white/5 space-y-1 text-xs">
                          <div className="flex justify-between text-slate-300">
                            <span>ইউজার:</span>
                            <span className="font-semibold text-white truncate max-w-[190px]">
                              {uObj?.full_name || w.user_id?.slice(0, 8)} ({uObj?.phone || 'ফোন নেই'})
                            </span>
                          </div>
                          {beforeBalance !== null && (
                            <div className="flex justify-between text-cyan-200 text-[11px]">
                              <span>আবেদনের আগে বোনাস ব্যালেন্স ছিল:</span>
                              <span className="font-bold">{money(beforeBalance)}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-slate-300 text-[11px]">
                            <span>ব্যালেন্স থেকে কাটা হয়েছে (আবেদন):</span>
                            <span className="font-bold text-white">-{money(wb.requestedPaisa)}</span>
                          </div>
                          {afterBalance !== null && (
                            <div className="flex justify-between text-slate-300 text-[11px]">
                              <span>কাটার পর বোনাস ব্যালেন্স:</span>
                              <span className="font-bold text-amber-200">{money(afterBalance)}</span>
                            </div>
                          )}
                          <div className="flex justify-between text-rose-300 text-[11px] pt-1 border-t border-white/5">
                            <span>অ্যাডমিন কমিশন:</span>
                            <span>-{money(wb.platformCommissionPaisa)}</span>
                          </div>
                          <div className="flex justify-between text-amber-300 text-[11px]">
                            <span>{effectiveProvider} ক্যাশআউট চার্জ:</span>
                            <span>-{money(wb.cashoutChargePaisa)}</span>
                          </div>
                          <div className="flex justify-between text-emerald-300 text-xs font-black pt-1 border-t border-white/10">
                            <span>নিট প্রাপ্য (সেন্ড মানি):</span>
                            <span>{money(wb.netReceivablePaisa)}</span>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2 pt-1">
                          <button
                            onClick={() => handleReviewWithdrawal(w.id, 'paid')}
                            disabled={busy}
                            className="rounded-xl bg-cyan-400 py-2 text-xs font-bold text-slate-950 hover:bg-cyan-300 transition"
                          >
                            পরিশোধ নিশ্চিত
                          </button>
                          <button
                            onClick={() => handleReviewWithdrawal(w.id, 'rejected', 'তথ্য সঠিক নয়')}
                            disabled={busy}
                            className="rounded-xl bg-rose-500/20 border border-rose-500/40 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/30 transition"
                          >
                            বাতিল ও রিফান্ড
                          </button>
                        </div>
                      </div>
                    )
                  })
                )}

                {withdrawals.filter(w => !['requested', 'under_review'].includes(w.status)).length > 0 && (
                  <div className="lg:col-span-2 pt-2 space-y-2">
                    <p className="text-xs font-bold text-slate-300 px-1">পূর্ববর্তী উইথড্রয়াল হিস্ট্রি ({withdrawals.filter(w => !['requested', 'under_review'].includes(w.status)).length})</p>
                    {withdrawals.filter(w => !['requested', 'under_review'].includes(w.status)).slice(0, 25).map(w => {
                      const uObj = users.find(u => u.id === w.user_id)
                      const paObj = paymentAccountsList.find(p => p.user_id === w.user_id)
                      const effectiveProvider = w.provider || w.payment_provider || paObj?.provider || 'bKash'
                      const effectiveNumber = w.account_number || paObj?.account_number || '—'
                      const wb = getStoredWithdrawalBreakdown(w)
                      return (
                        <div key={w.id} className="rounded-2xl border border-white/5 bg-[#0a1532]/75 p-3 text-xs flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-semibold text-white truncate">{uObj?.full_name || w.user_id?.slice(0, 8)} • {effectiveProvider} ({effectiveNumber})</p>
                            <p className="text-[11px] font-mono text-slate-400 truncate">কাটা {money(wb.requestedPaisa)} • নিট {money(wb.netReceivablePaisa)}</p>
                          </div>
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold shrink-0 ${
                            w.status === 'paid' ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                          }`}>
                            {w.status}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* DEPOSITS MANAGEMENT (Add Money / ডিপোজিট রিকোয়েস্ট) */}
          {/* =================================================== */}
          {tab === 'deposits' && (() => {
            const approvedDepositsCount = deposits.filter(d => d.status === 'approved').length
            const rejectedDepositsCount = deposits.filter(d => d.status === 'rejected').length
            const filteredDeposits = deposits.filter(d =>
              depositStatusFilter === 'all' ? true : d.status === depositStatusFilter
            )
            return (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-black text-white">অ্যাড মানি / ডিপোজিট</h2>
                  <p className="text-xs text-slate-400">ইউজারদের ডিপোজিট যাচাই ও অনুমোদন করুন</p>
                </div>
                <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-xs font-bold text-emerald-300 border border-emerald-500/30">
                  {pendingDepositsCount} অপেক্ষমাণ
                </span>
              </div>

              {/* CARD: Deposit Receiving Numbers Settings */}
              <div className="rounded-3xl border border-emerald-500/30 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs shadow-md">
                <div className="flex items-center justify-between border-b border-white/5 pb-2">
                  <div className="flex items-center gap-2 font-bold text-emerald-300">
                    <PlusCircle size={16} />
                    <span>ডিপোজিট গ্রহণকারী নম্বরসমূহ (Add Money Numbers)</span>
                  </div>
                  <span className="text-[10px] text-slate-400">User App-এ দেখাবে</span>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-pink-400">bKash ডিপোজিট নম্বর:</span>
                    <input
                      type="text"
                      value={depositBkashNumber || bkashNumber}
                      onChange={e => setDepositBkashNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-36 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-right font-mono text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-orange-400">Nagad ডিপোজিট নম্বর:</span>
                    <input
                      type="text"
                      value={depositNagadNumber || nagadNumber}
                      onChange={e => setDepositNagadNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-36 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-right font-mono text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-purple-400">Rocket ডিপোজিট নম্বর:</span>
                    <input
                      type="text"
                      value={depositRocketNumber || rocketNumber}
                      onChange={e => setDepositRocketNumber(e.target.value)}
                      placeholder="01XXXXXXXXX"
                      className="w-36 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-right font-mono text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleSaveSettings()}
                  disabled={busy}
                  className="w-full flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 py-2.5 font-bold text-slate-950 hover:brightness-110 active:scale-98 transition text-xs shadow-md"
                >
                  <Check size={14} />
                  <span>{busy ? 'সংরক্ষণ হচ্ছে…' : 'ডিপোজিট নম্বরসমূহ আপডেট করুন'}</span>
                </button>
              </div>

              {/* Deposit Requests List & Status Filter */}
              <div className="space-y-3">
                <div className="flex items-center justify-between text-xs text-slate-300 font-bold px-1">
                  <span>সর্বশেষ ডিপোজিট রিকোয়েস্টসমূহ ({filteredDeposits.length}/{deposits.length})</span>
                  <button 
                    onClick={() => void loadData()}
                    className="flex items-center gap-1 text-[11px] text-cyan-300 hover:text-cyan-200"
                  >
                    <RefreshCw size={12} className={busy ? 'animate-spin' : ''} />
                    <span>রিফ্রেশ</span>
                  </button>
                </div>

                <div className="grid grid-cols-4 gap-1.5">
                  {[
                    { key: 'all', label: `সব (${deposits.length})` },
                    { key: 'pending', label: `Pending (${pendingDepositsCount})` },
                    { key: 'approved', label: `Approved (${approvedDepositsCount})` },
                    { key: 'rejected', label: `Rejected (${rejectedDepositsCount})` },
                  ].map(item => (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setDepositStatusFilter(item.key as any)}
                      className={`rounded-xl py-1.5 px-2 text-[10.5px] font-bold border transition ${
                        depositStatusFilter === item.key
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-white/10 bg-[#0d1b3e]/70 text-slate-300 hover:bg-white/5'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {depositReviewError && (
                  <div className="rounded-2xl border border-rose-400/50 bg-rose-950/70 px-3 py-2.5 text-xs font-bold text-rose-200 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <span>{depositReviewError}</span>
                      <button type="button" onClick={() => { setDepositReviewError(''); setDepositFixRequired(false) }} className="text-rose-300 hover:text-white shrink-0">
                        <X size={14} />
                      </button>
                    </div>
                    {depositFixRequired && (
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard.writeText(DEPOSIT_FIX_SQL)
                          setNotice('ডিপোজিট ফিক্স SQL কপি হয়েছে! Supabase SQL Editor-এ পেস্ট করে Run করুন।')
                        }}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-amber-400 px-3 py-1.5 text-[11px] font-black text-slate-950 hover:bg-amber-300 transition"
                      >
                        <Copy size={12} />
                        <span>SQL কপি করুন (Supabase SQL Editor-এ রান করতে)</span>
                      </button>
                    )}
                  </div>
                )}

                {filteredDeposits.length === 0 ? (
                  <div className="rounded-3xl border border-white/5 bg-[#0d1b3e]/60 p-8 text-center text-xs text-slate-400">
                    {deposits.length === 0
                      ? 'এখনো কোনো অ্যাড মানি বা ডিপোজিট রিকোয়েস্ট জমা পড়েনি।'
                      : 'এই ফিল্টারে কোনো ডিপোজিট রিকোয়েস্ট নেই।'}
                  </div>
                ) : (
                  filteredDeposits.map(dep => {
                    const isPending = dep.status === 'pending'
                    const isApproved = dep.status === 'approved'
                    return (
                      <div 
                        key={dep.id} 
                        className={`rounded-3xl border p-4 shadow-md space-y-2.5 transition ${
                          isPending 
                            ? 'border-emerald-500/40 bg-[#0d1b3e]/90 shadow-[0_0_15px_rgba(16,185,129,0.15)]' 
                            : isApproved
                            ? 'border-emerald-500/30 bg-[#082222]/75'
                            : 'border-white/5 bg-[#0a1532]/70 opacity-90'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="font-bold text-white text-sm">{dep.provider}</span>
                            <span className={`text-[10px] font-black px-2 py-0.5 rounded-full border ${
                              isApproved
                                ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                                : isPending
                                ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                                : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                            }`}>
                              {isApproved ? '✓ পেইড / সফল' : isPending ? '⏳ পেন্ডিং' : '✕ বাতিলকৃত'}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              {new Date(dep.created_at).toLocaleString('bn-BD', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                          <span className="font-black text-emerald-400 text-sm shrink-0">
                            ৳{Number(dep.amount_paisa || 0) / 100}
                          </span>
                        </div>

                        {/* Details */}
                        <div className="rounded-2xl bg-black/30 p-2.5 border border-white/5 space-y-1 text-xs">
                          <div className="flex justify-between text-slate-300">
                            <span>ইউজার:</span>
                            <span className="font-semibold text-white truncate max-w-[185px]">
                              {(dep.profiles?.full_name || userById.get(dep.user_id)?.full_name || dep.user_id.slice(0, 8))} ({dep.profiles?.phone || userById.get(dep.user_id)?.phone || 'ফোন নেই'})
                            </span>
                          </div>
                          <div className="flex justify-between text-slate-300">
                            <span>প্রেরক নম্বর:</span>
                            <span className="font-mono text-cyan-200 font-bold">{dep.sender_number}</span>
                          </div>
                          <div className="flex justify-between items-center text-slate-300">
                            <span>TrxID:</span>
                            <div className="flex items-center gap-1.5">
                              <span className="font-mono font-black text-amber-400 tracking-wider">{dep.trx_id}</span>
                              <button
                                type="button"
                                onClick={() => {
                                  navigator.clipboard.writeText(dep.trx_id)
                                  setNotice('TrxID কপি করা হয়েছে!')
                                }}
                                className="p-1 rounded bg-white/10 text-slate-300 hover:text-white"
                                title="Copy TrxID"
                              >
                                <Copy size={11} />
                              </button>
                            </div>
                          </div>
                          {dep.reviewed_at && (
                            <div className="flex justify-between text-[11px] text-slate-400 border-t border-white/5 pt-1">
                              <span>রিভিউ সময়:</span>
                              <span className="text-slate-300">{new Date(dep.reviewed_at).toLocaleString('bn-BD', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span>
                            </div>
                          )}
                          {dep.admin_note && (
                            <div className="flex justify-between text-[11px] text-slate-400 border-t border-white/5 pt-1">
                              <span>অ্যাডমিন নোট:</span>
                              <span className="text-cyan-300 italic">{dep.admin_note}</span>
                            </div>
                          )}
                        </div>

                        {/* Action buttons or status */}
                        {isPending ? (
                          <div className="grid grid-cols-2 gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() => void handleReviewDeposit(dep.id, true)}
                              disabled={busy}
                              className="rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 py-2 text-xs font-bold text-slate-950 hover:brightness-110 active:scale-98 transition shadow-[0_0_12px_rgba(16,185,129,0.3)] flex items-center justify-center gap-1"
                            >
                              <Check size={14} />
                              <span>অনুমোদন ও ক্রেডিট (Paid)</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReviewingDeposit(dep)
                                setDepositRejectNote('ভুল TrxID বা টাকা পাওয়া যায়নি')
                              }}
                              disabled={busy}
                              className="rounded-xl bg-rose-500/20 border border-rose-500/40 py-2 text-xs font-bold text-rose-300 hover:bg-rose-500/30 transition flex items-center justify-center gap-1"
                            >
                              <X size={14} />
                              <span>বাতিল করুন</span>
                            </button>
                          </div>
                        ) : (
                          <div className="flex justify-end pt-1">
                            <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full ${
                              isApproved
                                ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/30' 
                                : 'bg-rose-500/20 text-rose-300 border border-rose-500/30'
                            }`}>
                              {isApproved ? '✓ পেইড / সফল (ব্যালেন্স যুক্ত)' : '✕ বাতিলকৃত'}
                            </span>
                          </div>
                        )}
                      </div>
                    )
                  })
                )}
              </div>
            </div>
            )
          })()}

          {/* =================================================== */}
          {/* 9. SUB-VIEWS: BRANDING, DEVELOPER & SOCIAL LINKS    */}
          {/* =================================================== */}
          {tab === 'branding' && (
            <div className="space-y-4">
              <button onClick={() => setTab('settings')} className="flex items-center gap-1 text-xs font-bold text-cyan-300">
                <ArrowLeft size={16} />
                <span>সেটিংসে ফিরুন</span>
              </button>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-black text-white">App Branding & Logo</h3>
                <a href="/" target="_blank" rel="noreferrer" className="text-[11px] font-bold text-cyan-300 hover:underline flex items-center gap-1">
                  <span>ইউজার অ্যাপ দেখুন</span>
                  <ExternalLink size={12} />
                </a>
              </div>

              {/* Live Brand Header Preview */}
              <div className="rounded-3xl border border-cyan-500/35 bg-[#061021] p-4 space-y-2.5 shadow-lg">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-3 min-w-0">
                    <AppCrestLogo size={54} logoUrl={appLogoUrl} />
                    <div className="min-w-0">
                      <p className="text-base font-black text-white truncate">{projectName || 'হাত খরচ'}</p>
                      <p className="text-[11px] text-cyan-300 truncate">{appTagline || 'কাজ করুন, শিখুন, আয় করুন'}</p>
                    </div>
                  </div>
                  <span className="shrink-0 rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300 border border-emerald-400/30">
                    Live Sync
                  </span>
                </div>
                <p className="text-[10.5px] leading-relaxed text-cyan-200/80 border-t border-white/10 pt-2">
                  এখান থেকে অ্যাপের নাম ও লোগো সেভ করলে ইউজার অ্যাপের প্রতিটি স্ক্রিনে (Splash, Login, Register, Dashboard, Wallet, Referral, Support, Profile) তাৎক্ষণিক বদলে যাবে। ফোনের হোম-স্ক্রিন APK Launcher আইকন/নাম বদলাতে নতুন APK বিল্ড করতে হবে।
                </p>
              </div>

              <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3.5 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">অ্যাপের নাম (App Name)</label>
                    <input
                      type="text"
                      value={projectName}
                      onChange={e => setProjectName(e.target.value)}
                      placeholder="হাত খরচ"
                      className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">ট্যাগলাইন / সাবটাইটেল (Tagline)</label>
                    <input
                      type="text"
                      value={appTagline}
                      onChange={e => setAppTagline(e.target.value)}
                      placeholder="কাজ করুন, শিখুন, আয় করুন"
                      className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">লোগো ছবির URL</label>
                  <input
                    type="text"
                    value={appLogoUrl}
                    onChange={e => setAppLogoUrl(e.target.value)}
                    placeholder="/icons/header-logo.png বা https://..."
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div className="rounded-xl border border-cyan-400/20 bg-cyan-950/20 p-3">
                  <label className="block text-slate-300 font-semibold mb-1.5 flex items-center justify-between">
                    <span className="flex items-center gap-1.5">
                      <ImageIcon size={14} className="text-cyan-400" />
                      <span>ডিভাইস থেকে নতুন অ্যাপ লোগো আপলোড করুন:</span>
                    </span>
                    {appLogoUploading && <span className="text-[10px] text-cyan-300 animate-pulse">আপলোড হচ্ছে…</span>}
                  </label>
                  <input
                    type="file"
                    accept="image/*"
                    disabled={appLogoUploading}
                    onChange={async (e) => {
                      const file = e.target.files?.[0]
                      if (!file) return
                      setAppLogoUploading(true)
                      try {
                        const res = await processAndUploadImage(file, 'branding', 512)
                        if (res.url) {
                          setAppLogoUrl(res.url)
                          setAppIconUrl(res.url)
                          setNotice(res.storageUploaded
                            ? 'লোগো Supabase Storage-এ আপলোড হয়েছে! এখন "ব্র্যান্ডিং সেভ ও প্রকাশ করুন" বাটনে ক্লিক করুন।'
                            : 'লোগো অপ্টিমাইজ করা হয়েছে! সংরক্ষণ করতে নিচের সেভ বাটনে ক্লিক করুন।')
                        }
                      } finally {
                        setAppLogoUploading(false)
                      }
                    }}
                    className="w-full text-xs text-slate-400 file:mr-2 file:rounded-lg file:border-0 file:bg-cyan-400/20 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-cyan-200 hover:file:bg-cyan-400/30"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-300 mb-1">PWA / Favicon আইকন URL (ঐচ্ছিক)</label>
                  <input
                    type="text"
                    value={appIconUrl}
                    onChange={e => setAppIconUrl(e.target.value)}
                    placeholder="/icons/icon-192.png"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                {/* Referral Full-Width Poster Banner Editor */}
                <div className="rounded-2xl border border-amber-400/35 bg-[#06132d] p-3.5 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-black text-amber-300">রেফারেল পেজ ব্যানার পোস্টার (Full-Width Poster)</p>
                      <p className="text-[10px] text-slate-400">User App-এর Referral পেজের উপরের বড় স্ক্রিন-জুড়ে পোস্টার এখান থেকে পরিবর্তন করুন</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => setReferralPosterUrl('/icons/referral-banner-hero.jpg')}
                      className="text-[10px] font-bold text-cyan-300 hover:underline shrink-0"
                    >
                      ডিফল্ট ফিরিয়ে আনুন
                    </button>
                  </div>

                  <div className="relative w-full aspect-[16/9] rounded-xl overflow-hidden border border-cyan-400/40 bg-[#02091f]">
                    <img
                      src={referralPosterUrl || '/icons/referral-banner-hero.jpg'}
                      alt="Referral Poster Preview"
                      onError={(e) => {
                        const img = e.currentTarget
                        if (!img.dataset.fallbackApplied) {
                          img.dataset.fallbackApplied = '1'
                          img.src = '/icons/referral-banner-hero.jpg'
                        }
                      }}
                      className="w-full h-full object-cover object-center"
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-[#02091f] via-[#02091f]/60 to-transparent p-2.5">
                      <p className="text-xs font-black text-amber-300">বন্ধুদের আমন্ত্রণ করুন !</p>
                    </div>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-300 mb-1">রেফারেল পোস্টার ছবির URL</label>
                    <input
                      type="text"
                      value={referralPosterUrl}
                      onChange={e => setReferralPosterUrl(e.target.value)}
                      placeholder="/icons/referral-banner-hero.jpg বা https://..."
                      className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-xs text-white focus:border-cyan-400 focus:outline-none"
                    />
                  </div>

                  <div className="rounded-xl border border-amber-400/20 bg-amber-950/20 p-3">
                    <label className="block text-slate-200 font-semibold mb-1.5 flex items-center justify-between">
                      <span className="flex items-center gap-1.5">
                        <ImageIcon size={14} className="text-amber-300" />
                        <span>গ্যালারি থেকে নতুন রেফারেল পোস্টার আপলোড করুন:</span>
                      </span>
                      {referralPosterUploading && <span className="text-[10px] text-amber-300 animate-pulse">আপলোড হচ্ছে…</span>}
                    </label>
                    <input
                      type="file"
                      accept="image/*"
                      disabled={referralPosterUploading}
                      onChange={async (e) => {
                        const file = e.target.files?.[0]
                        if (!file) return
                        setReferralPosterUploading(true)
                        try {
                          const res = await processAndUploadImage(file, 'referral-poster', 1280)
                          if (res.url) {
                            setReferralPosterUrl(res.url)
                            setNotice(res.storageUploaded
                              ? 'রেফারেল পোস্টার আপলোড হয়েছে! এখন নিচের "ব্র্যান্ডিং ও পোস্টার সেভ করুন" বাটনে ক্লিক করুন।'
                              : 'রেফারেল পোস্টার প্রস্তুত হয়েছে! সংরক্ষণ করতে নিচের সেভ বাটনে ক্লিক করুন।')
                          }
                        } finally {
                          setReferralPosterUploading(false)
                        }
                      }}
                      className="w-full text-xs text-slate-400 file:mr-2 file:rounded-lg file:border-0 file:bg-amber-400/20 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-amber-200 hover:file:bg-amber-400/30"
                    />
                  </div>
                </div>

                <button
                  onClick={() => void handleSaveSettings()}
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 font-bold text-slate-950 hover:brightness-110 transition flex items-center justify-center gap-2"
                >
                  <CheckCircle2 size={16} />
                  <span>{busy ? 'সংরক্ষণ হচ্ছে…' : 'ব্র্যান্ডিং ও পোস্টার সেভ এবং ইউজার অ্যাপে প্রকাশ করুন'}</span>
                </button>
              </div>
            </div>
          )}

          {tab === 'developer' && (
            <div className="space-y-4">
              {/* Top Navigation & Live Page Link */}
              <div className="flex items-center justify-between">
                <button onClick={() => setTab('settings')} className="flex items-center gap-1 text-xs font-bold text-cyan-300 hover:text-cyan-200 transition">
                  <ArrowLeft size={16} />
                  <span>সেটিংসে ফিরুন</span>
                </button>
                <div className="flex items-center gap-2">
                  <span className="hidden sm:inline-flex px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-400/30">
                    ইউজার অ্যাপে সক্রিয়
                  </span>
                  <a
                    href="/developer"
                    target="_blank"
                    rel="noreferrer"
                    className="flex items-center gap-1.5 rounded-full border border-cyan-400/40 bg-cyan-400/10 px-3 py-1 text-xs font-bold text-cyan-300 hover:bg-cyan-400/20 transition shadow-[0_0_10px_rgba(0,229,255,0.2)]"
                  >
                    <span>👑 লাইভ পেজ দেখুন</span>
                    <ExternalLink size={13} />
                  </a>
                </div>
              </div>

              {/* Header Title */}
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-amber-400 to-amber-600 text-slate-950 font-black shadow-[0_0_15px_rgba(251,191,36,0.5)]">
                  👑
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-white">Developer Section Management</h3>
                  <p className="text-[11px] text-slate-400">ইউজার অ্যাপের নতুন ডেভেলপার সেকশন (হিরো কার্ড, ৫টি সোশ্যাল লিংক ও সাপোর্ট) কনফিগার করুন</p>
                </div>
              </div>

              {/* Two-Column Responsive Layout */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* LEFT COLUMN: LIVE MOBILE PREVIEW */}
                <div className="lg:col-span-5 order-2 lg:order-1">
                  <div className="sticky top-4 rounded-3xl border-2 border-cyan-500/40 bg-[#020b22] p-3 shadow-[0_0_35px_rgba(0,180,255,0.25)]">
                    <div className="flex items-center justify-between pb-2 mb-2 border-b border-cyan-500/20">
                      <span className="flex items-center gap-1.5 text-xs font-bold text-cyan-300">
                        <span className="h-2 w-2 rounded-full bg-emerald-400 animate-pulse" />
                        লাইভ মোবাইল প্রিভিউ
                      </span>
                      <span className="text-[10px] text-slate-400 font-mono">User App Preview</span>
                    </div>

                    <div className="rounded-2xl border border-cyan-400/50 bg-[#010922] p-3 text-[#edf7ff] overflow-hidden space-y-2.5">
                      <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
                        <div className="h-7 w-7 rounded-full border border-cyan-400/50 bg-[#081a44] flex items-center justify-center text-cyan-300">
                          <ArrowLeft size={13} />
                        </div>
                        <div className="rounded-full border border-cyan-400/60 bg-[#06183e] px-3 py-1 text-[11px] font-black text-white">
                          ডেভেলপার সম্পর্কে
                        </div>
                        <div className="h-7 w-7 rounded-full border border-cyan-400/50 bg-[#081a44] flex items-center justify-center text-cyan-300">
                          <Home size={13} />
                        </div>
                      </div>

                      <div className="rounded-2xl border-2 border-cyan-400/60 overflow-hidden bg-[#071942] shadow-[0_0_15px_rgba(0,217,255,0.35)]">
                        <img
                          src={devPhoto || '/assets/aistudio/developer_hero_card.png'}
                          alt="Hero Card"
                          className="w-full h-auto object-cover max-h-56"
                          onError={(e) => {
                            (e.target as HTMLImageElement).src = '/assets/aistudio/image_14d00e95.png'
                          }}
                        />
                      </div>

                      <div className="rounded-xl border border-cyan-500/40 bg-[#05163b]/90 p-2.5 text-[11px]">
                        <div className="flex items-center gap-1.5 mb-1.5">
                          <div className="h-5 w-5 rounded-full bg-gradient-to-tr from-cyan-400 to-blue-600 flex items-center justify-center text-white text-[10px]">
                            <User size={10} />
                          </div>
                          <span className="font-extrabold text-amber-300">আমার সম্পর্কে</span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-slate-200 line-clamp-4">
                          {devBio || 'আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা...'}
                        </p>
                        <div className="mt-2 pt-1 border-t border-cyan-500/20 flex items-center justify-between text-[10px] text-cyan-200">
                          <span className="text-amber-300 font-semibold truncate">{devEmail || 'আপনাদের ভালোবাসাই অনুপ্রেরণা!'}</span>
                          <span className="font-bold shrink-0">✍️ {devName}</span>
                        </div>
                      </div>

                      <div className="rounded-xl border border-cyan-500/40 bg-[#05163b]/90 p-2">
                        <div className="flex justify-center -mt-3.5 mb-1.5">
                          <span className="rounded-full border border-cyan-400/60 bg-[#061942] px-2.5 py-0.5 text-[9px] font-extrabold text-white">
                            আমার সাথে যুক্ত থাকুন
                          </span>
                        </div>
                        <div className="grid grid-cols-5 gap-1.5 text-center">
                          <div className="flex flex-col items-center">
                            <div className="h-8 w-8 rounded-xl border border-[#25D366] bg-[#25D366] flex items-center justify-center text-white shadow-sm">
                              <MessageCircle size={14} />
                            </div>
                            <span className="text-[9px] font-bold text-slate-300 mt-0.5">WhatsApp</span>
                          </div>
                          <div className="flex flex-col items-center">
                            <div className="h-8 w-8 rounded-xl border border-[#1877F2] bg-[#1877F2] flex items-center justify-center text-white shadow-sm font-black text-xs font-serif">
                              f
                            </div>
                            <span className="text-[9px] font-bold text-slate-300 mt-0.5">Facebook</span>
                          </div>
                          <div className="flex flex-col items-center">
                            <div className="h-8 w-8 rounded-xl border border-[#FF0000] bg-[#FF0000] flex items-center justify-center text-white shadow-sm">
                              <Play size={13} fill="white" />
                            </div>
                            <span className="text-[9px] font-bold text-slate-300 mt-0.5">YouTube</span>
                          </div>
                          <div className="flex flex-col items-center">
                            <div className="h-8 w-8 rounded-xl border border-[#229ED9] bg-[#229ED9] flex items-center justify-center text-white shadow-sm">
                              <Send size={13} className="-translate-x-0.5" />
                            </div>
                            <span className="text-[9px] font-bold text-slate-300 mt-0.5">Telegram</span>
                          </div>
                          <div className="flex flex-col items-center">
                            <div className="h-8 w-8 rounded-xl border border-[#8B5CF6] bg-[#8B5CF6] flex items-center justify-center text-white shadow-sm">
                              <Globe size={13} />
                            </div>
                            <span className="text-[9px] font-bold text-slate-300 mt-0.5">Website</span>
                          </div>
                        </div>
                      </div>

                      <div className="rounded-xl border border-cyan-500/40 bg-[#05163b]/90 p-2 flex items-center justify-between gap-1 text-[11px]">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <div className="h-7 w-7 rounded-full border border-cyan-400 bg-[#092258] flex items-center justify-center text-cyan-300 shrink-0">
                            <Headphones size={13} />
                          </div>
                          <div className="min-w-0">
                            <p className="font-extrabold text-amber-300 text-[10px] leading-none">সাপোর্ট সেন্টার</p>
                            <p className="text-[9px] text-slate-300 truncate mt-0.5">{supportNotice}</p>
                          </div>
                        </div>
                        <div className="shrink-0 rounded-full border border-emerald-400 bg-emerald-500 px-2 py-1 text-[9px] font-black text-white flex items-center gap-0.5">
                          <span>লাইভ সাপোর্ট</span>
                          <ChevronRight size={10} />
                        </div>
                      </div>

                      <div className="text-center pt-1 text-[10px] font-black text-amber-300 flex items-center justify-center gap-1">
                        <Star size={10} className="fill-amber-300" />
                        <span>{footerText || 'হাত খরচ • Pocket Money'}</span>
                        <Star size={10} className="fill-amber-300" />
                      </div>
                    </div>
                  </div>
                </div>

                {/* RIGHT COLUMN: EDIT CONTROLS */}
                <div className="lg:col-span-7 order-1 lg:order-2 space-y-4 text-xs">
                  <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3.5 shadow-lg">
                    <h4 className="font-bold text-cyan-200 flex items-center gap-1.5 border-b border-white/5 pb-2 text-sm">
                      <User size={16} className="text-cyan-400" />
                      <span>১. ডেভেলপার পরিচিতি ও প্রোফাইল</span>
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-300 font-semibold mb-1">ডেভেলপারের পূর্ণ নাম</label>
                        <input
                          type="text"
                          value={devName}
                          onChange={e => setDevName(e.target.value)}
                          placeholder="e.g. মোঃ নাজিম হোসেন"
                          className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-300 font-semibold mb-1">পদবী / ডেসিগনেশন</label>
                        <input
                          type="text"
                          value={devTitle}
                          onChange={e => setDevTitle(e.target.value)}
                          placeholder="e.g. প্রতিষ্ঠাতা ও প্রধান ডেভেলপার"
                          className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">ডেভেলপার ইমেইল (Developer Email)</label>
                      <input
                        type="email"
                        value={devEmail}
                        onChange={e => setDevEmail(e.target.value)}
                        placeholder="developer@hatkhoroch.app"
                        className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">হিরো ব্যানার বা ছবির লিংক (Image URL)</label>
                      <input
                        type="text"
                        value={devPhoto}
                        onChange={e => setDevPhoto(e.target.value)}
                        placeholder="/assets/aistudio/developer_hero_card.png"
                        className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                      />
                    </div>

                    <div className="rounded-xl border border-cyan-400/20 bg-cyan-950/20 p-2.5">
                      <label className="block text-slate-300 font-semibold mb-1 flex items-center justify-between">
                        <span className="flex items-center gap-1.5">
                          <Upload size={13} className="text-cyan-400" />
                          <span>অথবা মোবাইল/কম্পিউটার থেকে ছবি আপলোড করুন:</span>
                        </span>
                        {devPhotoUploading && (
                          <span className="text-[10px] text-cyan-300 flex items-center gap-1 font-bold animate-pulse">
                            <RefreshCw size={11} className="animate-spin" />
                            <span>প্রসেসিং হচ্ছে...</span>
                          </span>
                        )}
                      </label>
                      <input
                        type="file"
                        accept="image/*"
                        disabled={devPhotoUploading}
                        onChange={async (e) => {
                          const file = e.target.files?.[0]
                          if (file) {
                            setDevPhotoUploading(true)
                            try {
                              const res = await processAndUploadImage(file, 'developer', 900)
                              if (res.url) {
                                setDevPhoto(res.url)
                                setNotice(res.storageUploaded
                                  ? 'ডেভেলপার ছবি Supabase Storage-এ আপলোড হয়েছে! "Save Developer Profile" বাটনে ক্লিক করুন।'
                                  : 'ছবি অপ্টিমাইজেশন সম্পন্ন হয়েছে! "Save Developer Profile" বাটনে ক্লিক করে সংরক্ষণ করুন।')
                              }
                            } catch (err: any) {
                              setNotice('ছবি আপলোড ত্রুটি: ' + (err.message || 'ব্যর্থ হয়েছে'))
                            } finally {
                              setDevPhotoUploading(false)
                            }
                          }
                        }}
                        className="w-full text-xs text-slate-400 file:mr-2 file:rounded-lg file:border-0 file:bg-cyan-400/20 file:px-3 file:py-1 file:text-xs file:font-semibold file:text-cyan-200 hover:file:bg-cyan-400/30 disabled:opacity-50"
                      />
                    </div>

                    <div>
                      <label className="block text-slate-300 font-semibold mb-1">
                        আমার সম্পর্কে (About Me বায়ো বিবরণ)
                      </label>
                      <textarea
                        rows={4}
                        value={devBio}
                        onChange={e => setDevBio(e.target.value)}
                        placeholder="আমি মোঃ নাজিম হোসেন, এই হাত খরচ (Pocket Money) অ্যাপের ডেভেলপার ও প্রতিষ্ঠাতা..."
                        className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none leading-relaxed"
                      />
                    </div>
                  </div>

                  {/* CARD 2: 5 Social Media Links (Matching image_14d00e95.png) */}
                  <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3.5 shadow-lg">
                    <h4 className="font-bold text-cyan-200 flex items-center gap-1.5 border-b border-white/5 pb-2 text-sm">
                      <Share2 size={16} className="text-cyan-400" />
                      <span>২. ৫টি অফিসিয়াল সোশ্যাল মিডিয়া লিংক (“আমার সাথে যুক্ত থাকুন”)</span>
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {/* WhatsApp */}
                      <div className="rounded-xl border border-[#25D366]/30 bg-[#25D366]/5 p-2.5">
                        <label className="block text-emerald-300 font-bold mb-1 flex items-center gap-1.5">
                          <MessageCircle size={14} />
                          <span>1. WhatsApp নম্বর বা চ্যাট লিংক</span>
                        </label>
                        <input
                          type="text"
                          value={devWhatsapp}
                          onChange={e => setDevWhatsapp(e.target.value)}
                          placeholder="+880 1717 234567 বা https://wa.me/..."
                          className="w-full rounded-lg border border-white/10 bg-black/40 p-2 text-white focus:border-emerald-400 focus:outline-none"
                        />
                      </div>

                      {/* Facebook */}
                      <div className="rounded-xl border border-[#1877F2]/30 bg-[#1877F2]/5 p-2.5">
                        <label className="block text-blue-300 font-bold mb-1 flex items-center gap-1.5">
                          <span className="font-black font-serif leading-none">f</span>
                          <span>2. Facebook পেজ বা প্রোফাইল URL</span>
                        </label>
                        <input
                          type="url"
                          value={devFacebook}
                          onChange={e => setDevFacebook(e.target.value)}
                          placeholder="https://facebook.com/..."
                          className="w-full rounded-lg border border-white/10 bg-black/40 p-2 text-white focus:border-blue-400 focus:outline-none"
                        />
                      </div>

                      {/* YouTube */}
                      <div className="rounded-xl border border-[#FF0000]/30 bg-[#FF0000]/5 p-2.5">
                        <label className="block text-rose-300 font-bold mb-1 flex items-center gap-1.5">
                          <Play size={13} fill="currentColor" />
                          <span>3. YouTube চ্যানেল URL</span>
                        </label>
                        <input
                          type="url"
                          value={devYoutube}
                          onChange={e => setDevYoutube(e.target.value)}
                          placeholder="https://youtube.com/@..."
                          className="w-full rounded-lg border border-white/10 bg-black/40 p-2 text-white focus:border-rose-400 focus:outline-none"
                        />
                      </div>

                      {/* Telegram */}
                      <div className="rounded-xl border border-[#229ED9]/30 bg-[#229ED9]/5 p-2.5">
                        <label className="block text-cyan-300 font-bold mb-1 flex items-center gap-1.5">
                          <Send size={13} className="-translate-x-0.5" />
                          <span>4. Telegram চ্যানেল বা গ্রুপ লিংক</span>
                        </label>
                        <input
                          type="url"
                          value={devTelegram}
                          onChange={e => setDevTelegram(e.target.value)}
                          placeholder="https://t.me/HatKhorochOfficial"
                          className="w-full rounded-lg border border-white/10 bg-black/40 p-2 text-white focus:border-cyan-400 focus:outline-none"
                        />
                      </div>

                      {/* Website */}
                      <div className="sm:col-span-2 rounded-xl border border-[#8B5CF6]/30 bg-[#8B5CF6]/5 p-2.5">
                        <label className="block text-purple-300 font-bold mb-1 flex items-center gap-1.5">
                          <Globe size={14} />
                          <span>5. Website অফিসিয়াল ওয়েব লিংক</span>
                        </label>
                        <input
                          type="url"
                          value={devWebsite}
                          onChange={e => setDevWebsite(e.target.value)}
                          placeholder="https://pocket-money-pro.netlify.app"
                          className="w-full rounded-lg border border-white/10 bg-black/40 p-2 text-white focus:border-purple-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* CARD 3: Single Unified Support Center Shortcut (No Duplicate Support Form) */}
                  <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 flex items-center justify-between gap-3 shadow-lg">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-cyan-500/15 text-cyan-300">
                        <Headphones size={18} />
                      </div>
                      <div className="min-w-0">
                        <h4 className="font-bold text-cyan-200 text-xs">৩. সাপোর্ট সেন্টার ও লাইভ হেল্পলাইন</h4>
                        <p className="text-[11px] text-slate-300 truncate">সমস্ত সাপোর্ট সেটিংস ও টিকেট একক সাপোর্ট ম্যানেজমেন্ট থেকে নিয়ন্ত্রিত হয়</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('support')}
                      className="shrink-0 rounded-xl bg-cyan-400/20 border border-cyan-400/40 px-3 py-2 text-[11px] font-bold text-cyan-200 hover:bg-cyan-400/30 transition"
                    >
                      সাপোর্ট খুলুন
                    </button>
                  </div>

                  {/* CARD 4: Footer Text Branding */}
                  <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3 shadow-lg">
                    <h4 className="font-bold text-cyan-200 flex items-center gap-1.5 border-b border-white/5 pb-2 text-sm">
                      <Star size={16} className="text-amber-400 fill-amber-400" />
                      <span>৪. ফুটার ব্র্যান্ডিং ও স্লোগান</span>
                    </h4>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-slate-300 font-semibold mb-1">ফুটার প্রধান টেক্সট</label>
                        <input
                          type="text"
                          value={footerText}
                          onChange={e => setFooterText(e.target.value)}
                          placeholder="হাত খরচ • Pocket Money"
                          className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-slate-300 font-semibold mb-1">অ্যাপের স্লোগান</label>
                        <input
                          type="text"
                          value={footerSubtext}
                          onChange={e => setFooterSubtext(e.target.value)}
                          placeholder="স্মার্ট অ্যাপ, স্মার্ট উপার্জন!"
                          className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Master Save Button */}
                  <button
                    onClick={() => void handleSaveSettings()}
                    disabled={busy}
                    className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-cyan-400 via-blue-500 to-indigo-600 font-black text-slate-950 hover:brightness-110 active:scale-98 shadow-[0_0_25px_rgba(0,229,255,0.45)] transition flex items-center justify-center gap-2 text-sm"
                  >
                    {busy ? (
                      <RefreshCw size={18} className="animate-spin text-slate-950" />
                    ) : (
                      <CheckCircle2 size={18} className="text-slate-950 stroke-[2.5]" />
                    )}
                    <span>সকল ডেভেলপার সেটিংস সংরক্ষণ করুন (Save Developer Profile)</span>
                  </button>

                </div>

              </div>
            </div>
          )}

          {tab === 'social' && (
            <div className="space-y-4">
              <button onClick={() => setTab('settings')} className="flex items-center gap-1 text-xs font-bold text-cyan-300">
                <ArrowLeft size={16} />
                <span>সেটিংসে ফিরুন</span>
              </button>
              <h3 className="text-base font-bold text-white">Social Media Links</h3>
              <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Facebook Page / Profile URL</label>
                  <input
                    type="url"
                    value={devFacebook}
                    onChange={e => setDevFacebook(e.target.value)}
                    placeholder="https://facebook.com/..."
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">YouTube Channel URL</label>
                  <input
                    type="url"
                    value={devYoutube}
                    onChange={e => setDevYoutube(e.target.value)}
                    placeholder="https://youtube.com/..."
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Telegram Official Link</label>
                  <input
                    type="url"
                    value={devTelegram}
                    onChange={e => setDevTelegram(e.target.value)}
                    placeholder="https://t.me/..."
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">WhatsApp Chat Direct Link / Number</label>
                  <input
                    type="text"
                    value={devWhatsapp}
                    onChange={e => setDevWhatsapp(e.target.value)}
                    placeholder="+880 1717 234567"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">TikTok URL</label>
                  <input
                    type="url"
                    value={devTiktok}
                    onChange={e => setDevTiktok(e.target.value)}
                    placeholder="https://tiktok.com/@..."
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Website URL</label>
                  <input
                    type="url"
                    value={devWebsite}
                    onChange={e => setDevWebsite(e.target.value)}
                    placeholder="https://hatkhoroch.netlify.app"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>
                <button
                  onClick={() => void handleSaveSettings()}
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-cyan-400 font-bold text-slate-950 hover:bg-cyan-300 transition"
                >
                  সোশ্যাল মিডিয়া লিংক সংরক্ষণ করুন
                </button>
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 10. ABOUT & APP INFO SECTION                        */}
          {/* =================================================== */}
          {tab === 'about' && (
            <div className="space-y-4">
              <button onClick={() => setTab('settings')} className="flex items-center gap-1 text-xs font-bold text-cyan-300">
                <ArrowLeft size={16} />
                <span>সেটিংসে ফিরুন</span>
              </button>
              <h3 className="text-base font-black text-white">About Section & App Info</h3>
              <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">প্রজেক্ট / অ্যাপের নাম</label>
                    <input type="text" value={projectName} onChange={e => setProjectName(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">প্রজেক্ট ভার্সন</label>
                    <input type="text" value={projectVersion} onChange={e => setProjectVersion(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">লোকেশন (Location)</label>
                  <input type="text" value={projectLocation} onChange={e => setProjectLocation(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">লক্ষ্য ও বিবরণ (Mission)</label>
                  <textarea rows={3} value={projectMission} onChange={e => setProjectMission(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">ফুটার প্রধান লেখা</label>
                    <input type="text" value={footerText} onChange={e => setFooterText(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">ফুটার স্লোগান</label>
                    <input type="text" value={footerSubtext} onChange={e => setFooterSubtext(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                </div>
                <button
                  onClick={() => void handleSaveSettings()}
                  disabled={busy}
                  className="w-full py-3 rounded-xl bg-cyan-400 font-bold text-slate-950 hover:bg-cyan-300 transition"
                >
                  {busy ? 'সংরক্ষণ হচ্ছে…' : 'About ও ফুটার তথ্য সংরক্ষণ করুন'}
                </button>
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 11. SUPPORT CENTER & TICKETS QUEUE                  */}
          {/* =================================================== */}
          {tab === 'support' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-black text-white">একক সাপোর্ট ম্যানেজমেন্ট সেন্টার</h2>
                  <p className="text-[11px] text-slate-300">যে কোনো টিকেট থেকে ১-ক্লিকে সরাসরি ইউজারের ৩৬০° আইডিতে ঢুকে সব সমস্যা সমাধান করুন</p>
                </div>
                <span className="rounded-full bg-amber-500/20 px-2.5 py-0.5 text-xs font-bold text-amber-300 border border-amber-400/30">
                  {openTicketsCount} জন অপেক্ষমাণ
                </span>
              </div>

              <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                <h4 className="font-bold text-cyan-200 border-b border-white/5 pb-2">কন্টাক্ট ও হেল্পলাইন তথ্য (User App-এ সিঙ্ক হয়)</h4>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">সাপোর্ট নোটিশ বার্তা</label>
                  <input type="text" value={supportNotice} onChange={e => setSupportNotice(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">WhatsApp নম্বর / লিংক</label>
                    <input type="text" value={supportWhatsapp} onChange={e => setSupportWhatsapp(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">Telegram ইউজারনেম / লিংক</label>
                    <input type="text" value={supportTelegram} onChange={e => setSupportTelegram(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">সাপোর্ট ইমেইল</label>
                    <input type="email" value={supportEmail} onChange={e => setSupportEmail(e.target.value)} placeholder="support@hatkhoroch.app" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">হটলাইন ফোন নম্বর</label>
                    <input type="text" value={supportPhone} onChange={e => setSupportPhone(e.target.value)} placeholder="+8801XXXXXXXXX" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                </div>
                <button
                  onClick={() => void handleSaveSettings()}
                  disabled={busy}
                  className="w-full py-2.5 rounded-xl bg-cyan-400 font-bold text-slate-950 hover:bg-cyan-300 transition"
                >
                  {busy ? 'সংরক্ষণ হচ্ছে…' : 'কন্টাক্ট সেটিংস সংরক্ষণ করুন'}
                </button>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h4 className="text-xs font-bold text-slate-300">ইউজার সাপোর্ট টিকেট ({tickets.length})</h4>
                  <span className="text-[10px] font-bold text-cyan-300">সব ৭টি সমস্যার সরাসরি সমাধান টুল যুক্ত</span>
                </div>

                {/* Search & Filters */}
                <div className="rounded-2xl border border-blue-500/25 bg-[#0d1b3e]/80 p-3 space-y-2 text-xs">
                  <div className="flex flex-wrap gap-1.5">
                    {([
                      { id: 'all', label: `সব (${tickets.length})` },
                      { id: 'open', label: `অপেক্ষমাণ (${openTicketsCount})` },
                      { id: 'resolved', label: `সমাধানকৃত (${tickets.length - openTicketsCount})` },
                    ] as const).map(f => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setTicketStatusFilter(f.id)}
                        className={`rounded-xl px-2.5 py-1 text-[11px] font-bold transition ${
                          ticketStatusFilter === f.id
                            ? 'bg-cyan-400 text-slate-950'
                            : 'bg-white/5 text-slate-300 border border-white/10 hover:text-white'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div className="relative">
                      <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="text"
                        value={ticketSearch}
                        onChange={e => setTicketSearch(e.target.value)}
                        placeholder="নাম, ফোন বা সমস্যার কথা খুঁজুন…"
                        className="w-full rounded-xl border border-white/10 bg-[#071225] pl-8 pr-3 py-2 text-xs text-white"
                      />
                    </div>
                    <select
                      value={ticketCategoryFilter}
                      onChange={e => setTicketCategoryFilter(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-[#071225] px-3 py-2 text-xs text-white"
                    >
                      <option value="all">সকল সমস্যার ধরন</option>
                      <option value="লগইন">১. লগইন সমস্যা</option>
                      <option value="পাসওয়ার্ড">২. পাসওয়ার্ড রিসেট / রিকভারি</option>
                      <option value="ডিপোজিট">৩. অ্যাড মানি / ডিপোজিট</option>
                      <option value="উত্তোলন">৪. টাকা উত্তোলন / উইথড্রয়াল</option>
                      <option value="রেফারেল">৫. রেফারেল বোনাস সমস্যা</option>
                      <option value="অ্যাক্টিভেশন">৬. অ্যাকাউন্ট ভেরিফিকেশন ও অ্যাক্টিভেশন</option>
                      <option value="অন্যান্য">৭. অন্যান্য প্রযুক্তিগত সমস্যা</option>
                    </select>
                  </div>
                </div>

                {(() => {
                  const filteredTickets = tickets.filter(t => {
                    const isOpen = ['open', 'pending', 'in_progress', 'replied'].includes(String(t.status || '').toLowerCase())
                    if (ticketStatusFilter === 'open' && !isOpen) return false
                    if (ticketStatusFilter === 'resolved' && isOpen) return false
                    if (ticketCategoryFilter !== 'all' && !String(t.subject || '').includes(ticketCategoryFilter)) return false
                    if (ticketSearch.trim()) {
                      const q = ticketSearch.toLowerCase()
                      const uObj = users.find(u => u.id === t.user_id)
                      const hay = `${t.subject || ''} ${t.message || ''} ${uObj?.full_name || ''} ${uObj?.phone || ''} ${t.user_id || ''}`.toLowerCase()
                      if (!hay.includes(q)) return false
                    }
                    return true
                  })

                  if (filteredTickets.length === 0) {
                    return (
                      <div className="rounded-3xl border border-white/5 bg-[#0d1b3e]/60 p-8 text-center text-xs text-slate-400">
                        {tickets.length === 0 ? 'এখনো কোনো সাপোর্ট টিকেট জমা পড়েনি।' : 'এই ফিল্টারে কোনো টিকেট পাওয়া যায়নি।'}
                      </div>
                    )
                  }

                  return filteredTickets.map(t => {
                    const uObj = users.find(u => u.id === t.user_id)
                    const wObj = walletsList.find(w => w.user_id === t.user_id)
                    const paObj = paymentAccountsList.find(p => p.user_id === t.user_id)
                    const relObj = referrals.find(r => r.referred_id === t.user_id && r.status !== 'rejected')
                    const refProf = relObj ? users.find(u => u.id === relObj.referrer_id) : null
                    const uPendingDeps = deposits.filter(d => d.user_id === t.user_id && d.status === 'pending').length
                    const uPendingWds = withdrawals.filter(w => w.user_id === t.user_id && ['requested', 'pending', 'under_review', 'approved', 'processing'].includes(w.status)).length
                    const uPendingActs = activations.filter(a => a.user_id === t.user_id && ['pending', 'submitted', 'under_review'].includes(a.status)).length

                    const activeBalP = Number((wObj as any)?.active_balance ?? 0)
                    const referBalP = Number((wObj as any)?.refer_balance ?? wObj?.available_balance ?? 0)
                    const subj = String(t.subject || '')

                    const quickReplies = subj.includes('পাসওয়ার্ড') || subj.includes('লগইন')
                      ? [
                          'আপনার পাসওয়ার্ড ও ৪-ডিজিট PIN রিসেট করে দেওয়া হয়েছে। এখন লগইন করুন।',
                          'আপনার অ্যাকাউন্টের লগইন লক খুলে দেওয়া হয়েছে। পুনরায় চেষ্টা করুন।',
                        ]
                      : subj.includes('ডিপোজিট') || subj.includes('অ্যাড মানি')
                      ? [
                          'আপনার ডিপোজিট যাচাই করে মূল ব্যালেন্সে টাকা যোগ করা হয়েছে।',
                          'প্রদত্ত TrxID যাচাই করা যায়নি; সঠিক TrxID ও স্ক্রিনশট দিন।',
                        ]
                      : subj.includes('উত্তোলন') || subj.includes('উইথড্র')
                      ? [
                          'আপনার পেআউট নম্বর আপডেট/যাচাই করা হয়েছে এবং উত্তোলন প্রসেস করা হয়েছে।',
                          'আপনার উত্তোলন বাতিল করে বোনাস ব্যালেন্স ওয়ালেটে ফেরত দেওয়া হয়েছে।',
                        ]
                      : subj.includes('রেফারেল')
                      ? [
                          'আপনার রেফারেল সম্পর্ক ও বোনাস যাচাই করে ওয়ালেটে ক্রেডিট করা হয়েছে।',
                        ]
                      : subj.includes('অ্যাক্টিভেশন') || subj.includes('ভেরিফিকেশন')
                      ? [
                          'আপনার অ্যাকাউন্ট যাচাই করে সক্রিয় (Active) করে দেওয়া হয়েছে!',
                        ]
                      : [
                          'আপনার প্রযুক্তিগত সমস্যাটি যাচাই করে সমাধান করা হয়েছে। অ্যাপ রিলোড দিয়ে দেখুন।',
                        ]

                    return (
                      <div key={t.id} className="rounded-3xl border border-blue-500/25 bg-[#0d1b3e]/90 p-4 space-y-2.5 text-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <h5 className="font-bold text-white truncate">{t.subject}</h5>
                            <p className="text-[11px] text-cyan-200/80 truncate">
                              {uObj?.full_name || t.user_id?.slice(0, 8)} • {uObj?.phone || 'ফোন নেই'} • {new Date(t.created_at).toLocaleString('bn-BD')}
                            </p>
                          </div>
                          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold shrink-0 ${
                            t.status === 'resolved' || t.status === 'closed'
                              ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-400/30'
                              : t.status === 'replied'
                              ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-400/30'
                              : 'bg-amber-500/20 text-amber-300 border border-amber-400/30'
                          }`}>
                            {t.status}
                          </span>
                        </div>

                        <p className="text-slate-200 leading-relaxed whitespace-pre-wrap rounded-xl bg-black/25 p-2.5 border border-white/5">
                          {t.message}
                        </p>

                        {/* User Attached Screenshot Preview */}
                        {t.attachment_url && (
                          <div className="flex items-center gap-2.5 rounded-xl border border-cyan-400/25 bg-[#071225] p-2">
                            <img
                              src={t.attachment_url}
                              alt="User Attachment"
                              onClick={() => setTicketImagePreview(t.attachment_url)}
                              className="h-16 w-16 rounded-lg object-cover border border-cyan-400/40 cursor-pointer hover:opacity-90 shrink-0"
                            />
                            <div className="min-w-0 flex-1">
                              <p className="text-[11px] font-bold text-cyan-200">ইউজার সংযুক্ত স্ক্রিনশট</p>
                              <button
                                type="button"
                                onClick={() => setTicketImagePreview(t.attachment_url)}
                                className="mt-1 inline-flex items-center gap-1 rounded-lg bg-cyan-500/20 border border-cyan-400/40 px-2.5 py-1 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/30"
                              >
                                <Eye size={12} />
                                <span>বড় করে দেখুন</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Live User Account Snapshot */}
                        {uObj && (
                          <div className="rounded-2xl border border-white/10 bg-[#071225]/90 p-2.5 space-y-2">
                            <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10.5px]">
                              <span className={`font-bold ${uObj.is_banned ? 'text-rose-300' : uObj.is_activated ? 'text-emerald-300' : 'text-amber-300'}`}>
                                স্ট্যাটাস: {uObj.is_banned ? 'Banned' : uObj.is_activated ? 'Active ✓' : 'Pending'}
                              </span>
                              <span className="text-cyan-200">মূল: <strong>{money(activeBalP)}</strong></span>
                              <span className="text-amber-300">বোনাস: <strong>{money(referBalP)}</strong></span>
                              <span className="text-slate-300 font-mono">
                                পেআউট: {paObj?.account_number ? `${paObj.provider} ${paObj.account_number}` : 'সেট নেই'}
                              </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                              <span>ডিপোজিট পেন্ডিং: <strong className="text-white">{uPendingDeps}</strong></span>
                              <span>• উত্তোলন পেন্ডিং: <strong className="text-white">{uPendingWds}</strong></span>
                              <span>• অ্যাক্টিভেশন পেন্ডিং: <strong className="text-white">{uPendingActs}</strong></span>
                              <span>• রেফারার: <strong className="text-cyan-200">{refProf ? `${refProf.full_name} (${refProf.referral_code || refProf.phone})` : 'নেই'}</strong></span>
                            </div>

                            {/* 1-Click Resolution Action Bar for All 7 Categories */}
                            <div className="flex flex-wrap gap-1.5 pt-1.5 border-t border-white/5">
                              <button
                                type="button"
                                onClick={() => openUserEditModal(uObj, activeBalP, referBalP)}
                                className="inline-flex items-center gap-1 rounded-lg bg-gradient-to-r from-amber-300 to-cyan-300 px-2.5 py-1 text-[10.5px] font-black text-slate-950 shadow hover:brightness-110"
                              >
                                <UserCheck size={12} />
                                <span>১-ক্লিকে আইডিতে ঢুকে সমাধান (360°)</span>
                              </button>
                              {uObj.role !== 'admin' && (
                                <button
                                  type="button"
                                  onClick={() => openRecoveryModal(uObj)}
                                  className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 border border-amber-400/40 px-2 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/30"
                                >
                                  <KeyRound size={11} />
                                  <span>পাসওয়ার্ড/PIN রিকভারি</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => setTab('deposits')}
                                className="inline-flex items-center gap-1 rounded-lg bg-white/5 border border-white/15 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-cyan-400/40"
                              >
                                <Banknote size={11} />
                                <span>ডিপোজিট ({uPendingDeps})</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setTab('withdrawals')}
                                className="inline-flex items-center gap-1 rounded-lg bg-white/5 border border-white/15 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-cyan-400/40"
                              >
                                <CreditCard size={11} />
                                <span>উত্তোলন ({uPendingWds})</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => setTab('activation')}
                                className="inline-flex items-center gap-1 rounded-lg bg-white/5 border border-white/15 px-2 py-1 text-[10px] font-bold text-slate-200 hover:border-cyan-400/40"
                              >
                                <ShieldCheck size={11} />
                                <span>অ্যাক্টিভেশন ({uPendingActs})</span>
                              </button>
                              <button
                                type="button"
                                disabled={resolveReferralBusy}
                                onClick={() => void handleResolveUserReferral(uObj.id)}
                                className="inline-flex items-center gap-1 rounded-lg bg-purple-500/20 border border-purple-400/40 px-2 py-1 text-[10px] font-bold text-purple-200 hover:bg-purple-500/30 disabled:opacity-50"
                              >
                                <Gift size={11} />
                                <span>রেফারেল বোনাস যাচাই</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {t.admin_reply && (
                          <p className="rounded-xl bg-cyan-500/10 border border-cyan-400/20 p-2 text-cyan-200 whitespace-pre-wrap">
                            পূর্ববর্তী উত্তর: {t.admin_reply}
                          </p>
                        )}

                        <div className="space-y-2 pt-1">
                          {/* Quick Reply Presets */}
                          <div className="flex flex-wrap gap-1">
                            {quickReplies.map((qr, i) => (
                              <button
                                key={i}
                                type="button"
                                onClick={() => setTicketReplies(prev => ({ ...prev, [t.id]: qr }))}
                                className="rounded-lg border border-cyan-400/25 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-200 hover:bg-cyan-500/20 text-left"
                              >
                                + {qr.slice(0, 48)}{qr.length > 48 ? '…' : ''}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={ticketReplies[t.id] ?? t.admin_reply ?? ''}
                            onChange={e => setTicketReplies(prev => ({ ...prev, [t.id]: e.target.value }))}
                            placeholder="অ্যাডমিনের উত্তর লিখুন (ইউজারকে নোটিফিকেশনও যাবে)…"
                            className="w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-xs text-white"
                          />
                          <div className="grid grid-cols-2 gap-2">
                            <button
                              type="button"
                              onClick={() => void handleUpdateTicket(t.id, 'replied')}
                              disabled={busy}
                              className="rounded-xl bg-cyan-400/20 border border-cyan-400/40 px-3 py-2 font-bold text-cyan-200 hover:bg-cyan-400/30 transition"
                            >
                              উত্তর পাঠান
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleUpdateTicket(t.id, 'resolved')}
                              disabled={busy}
                              className="rounded-xl bg-emerald-500 px-3 py-2 font-bold text-slate-950 hover:bg-emerald-400 transition"
                            >
                              সমাধান করুন
                            </button>
                          </div>
                        </div>
                      </div>
                    )
                  })
                })()}
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 11B. CENTRALIZED NOTIFICATION MANAGEMENT            */}
          {/* =================================================== */}
          {tab === 'notifications' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-black text-white">নোটিফিকেশন ম্যানেজমেন্ট</h2>
                  <p className="text-[11px] text-cyan-200/80">
                    একক কন্ট্রোল সেন্টার • ব্রডকাস্ট, শিডিউল ও নির্দিষ্ট ইউজার নোটিফিকেশন
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void loadData(true)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-cyan-400/35 bg-cyan-500/10 px-3 py-1.5 text-xs font-bold text-cyan-200 hover:bg-cyan-500/20"
                >
                  <RefreshCw size={13} className={busy ? 'animate-spin' : ''} />
                  <span>রিফ্রেশ</span>
                </button>
              </div>

              {/* Audience Mode Switcher */}
              <div className="grid grid-cols-2 gap-2 rounded-2xl border border-blue-500/25 bg-[#091533] p-1.5 text-xs">
                <button
                  type="button"
                  onClick={() => setNotifMode('all')}
                  className={`min-h-[44px] rounded-xl px-3 py-2 font-black transition ${
                    notifMode === 'all'
                      ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  সকল ইউজার (ব্রডকাস্ট / শিডিউল)
                </button>
                <button
                  type="button"
                  onClick={() => setNotifMode('selected')}
                  className={`min-h-[44px] rounded-xl px-3 py-2 font-black transition ${
                    notifMode === 'selected'
                      ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 shadow'
                      : 'text-slate-300 hover:bg-white/5'
                  }`}
                >
                  নির্দিষ্ট ইউজার ({notifSelectedUserIds.length} জন)
                </button>
              </div>

              {/* Composer Form */}
              <form onSubmit={handleSendCentralizedNotification} className="rounded-3xl border border-cyan-500/35 bg-[#0d1b3e]/90 p-4 space-y-3.5 text-xs">
                {notifMode === 'selected' && (() => {
                  const q = notifUserSearch.trim().toLowerCase()
                  const eligibleUsers = users.filter((u) => u.role !== 'admin')
                  const filteredUsers = eligibleUsers.filter((u) => {
                    if (!q) return true
                    return (
                      String(u.full_name || '').toLowerCase().includes(q) ||
                      String(u.phone || '').toLowerCase().includes(q) ||
                      String(u.referral_code || '').toLowerCase().includes(q) ||
                      String(u.id || '').toLowerCase().includes(q)
                    )
                  })
                  const selectedSet = new Set(notifSelectedUserIds)

                  return (
                    <div className="space-y-2.5 rounded-2xl border border-blue-400/25 bg-[#071225] p-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-cyan-200">
                          প্রাপক ইউজার নির্বাচন করুন ({notifSelectedUserIds.length} জন নির্বাচিত)
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const ids = filteredUsers.map((u) => u.id)
                              setNotifSelectedUserIds((prev) => Array.from(new Set([...prev, ...ids])))
                            }}
                            className="rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-[11px] font-bold text-cyan-200 hover:bg-cyan-500/25"
                          >
                            সব সিলেক্ট ({filteredUsers.length})
                          </button>
                          {notifSelectedUserIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setNotifSelectedUserIds([])}
                              className="rounded-lg border border-rose-400/35 bg-rose-500/15 px-2.5 py-1 text-[11px] font-bold text-rose-200 hover:bg-rose-500/25"
                            >
                              বাতিল করুন
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="relative">
                        <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={notifUserSearch}
                          onChange={(e) => setNotifUserSearch(e.target.value)}
                          placeholder="নাম, মোবাইল নম্বর বা রেফার কোড দিয়ে খুঁজুন…"
                          className="w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-3 py-2 text-xs text-white focus:border-cyan-400 focus:outline-none"
                        />
                      </div>

                      <div className="max-h-56 overflow-y-auto space-y-1.5 pr-1">
                        {filteredUsers.length === 0 ? (
                          <p className="py-4 text-center text-[11px] text-slate-400">কোনো ইউজার পাওয়া যায়নি।</p>
                        ) : (
                          filteredUsers.slice(0, 150).map((u) => {
                            const checked = selectedSet.has(u.id)
                            return (
                              <label
                                key={u.id}
                                className={`flex min-h-[44px] items-center justify-between gap-2 rounded-xl border px-3 py-2 cursor-pointer transition ${
                                  checked
                                    ? 'border-cyan-400/60 bg-cyan-500/15'
                                    : 'border-white/10 bg-[#0b1836] hover:border-white/25'
                                }`}
                              >
                                <div className="flex items-center gap-2.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => {
                                      setNotifSelectedUserIds((prev) =>
                                        prev.includes(u.id)
                                          ? prev.filter((id) => id !== u.id)
                                          : [...prev, u.id],
                                      )
                                    }}
                                    className="h-4 w-4 accent-cyan-400 rounded shrink-0"
                                  />
                                  <div className="min-w-0">
                                    <p className="font-bold text-white truncate">
                                      {u.full_name || 'নাম নেই'}
                                    </p>
                                    <p className="text-[10.5px] text-slate-400 font-mono truncate">
                                      {u.phone || 'ফোন নেই'} · {u.referral_code || u.id.slice(0, 8)}
                                    </p>
                                  </div>
                                </div>
                                <span
                                  className={`text-[10px] font-bold shrink-0 ${
                                    u.is_banned
                                      ? 'text-rose-300'
                                      : u.is_activated
                                        ? 'text-emerald-300'
                                        : 'text-amber-300'
                                  }`}
                                >
                                  {u.is_banned ? 'Banned' : u.is_activated ? 'Active' : 'Pending'}
                                </span>
                              </label>
                            )
                          })
                        )}
                      </div>
                    </div>
                  )
                })()}

                <div>
                  <label className="block text-slate-200 font-bold mb-1">নোটিফিকেশন শিরোনাম</label>
                  <input
                    type="text"
                    required
                    maxLength={180}
                    value={notifTitle}
                    onChange={(e) => setNotifTitle(e.target.value)}
                    placeholder="যেমন: জরুরি ঘোষণা / বিশেষ বোনাস অফার"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-slate-200 font-bold mb-1">বিস্তারিত বার্তা</label>
                  <textarea
                    rows={3}
                    required
                    maxLength={1200}
                    value={notifBody}
                    onChange={(e) => setNotifBody(e.target.value)}
                    placeholder="ইউজারদের ইন-অ্যাপ নোটিফিকেশন ইনবক্সে যে বার্তা দেখা যাবে…"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white focus:border-cyan-400 focus:outline-none"
                  />
                </div>

                {/* Delivery Timing: Immediate vs Scheduled */}
                <div className="rounded-2xl border border-white/10 bg-[#071225] p-3 space-y-2.5">
                  <p className="font-bold text-slate-200">পাঠানোর সময় নির্ধারণ করুন</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setNotifSendTiming('now')}
                      className={`min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-bold transition ${
                        notifSendTiming === 'now'
                          ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-white/5 text-slate-300'
                      }`}
                    >
                      <Send size={13} />
                      <span>এখনই পাঠান</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setNotifSendTiming('scheduled')}
                      className={`min-h-[42px] flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 font-bold transition ${
                        notifSendTiming === 'scheduled'
                          ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                          : 'border-white/10 bg-white/5 text-slate-300'
                      }`}
                    >
                      <Clock size={13} />
                      <span>শিডিউল (তারিখ ও সময়)</span>
                    </button>
                  </div>

                  {notifSendTiming === 'scheduled' && (
                    <div className="space-y-2 pt-1">
                      <input
                        type="datetime-local"
                        value={notifScheduledAt}
                        onChange={(e) => setNotifScheduledAt(e.target.value)}
                        className="w-full rounded-xl border border-amber-400/40 bg-[#0b1836] p-2.5 text-white font-mono text-xs focus:border-amber-300 focus:outline-none"
                      />
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          { label: '+১৫ মিনিট', mins: 15 },
                          { label: '+১ ঘণ্টা', mins: 60 },
                          { label: '+৬ ঘণ্টা', mins: 360 },
                          { label: '+২৪ ঘণ্টা', mins: 1440 },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            onClick={() =>
                              setNotifScheduledAt(
                                toLocalDateTimeInput(new Date(Date.now() + preset.mins * 60 * 1000)),
                              )
                            }
                            className="rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[10.5px] font-bold text-amber-200 hover:bg-amber-500/20"
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={notifBusy}
                  className="w-full min-h-[46px] flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-cyan-400 to-blue-500 py-3 font-black text-slate-950 shadow-lg hover:brightness-110 transition disabled:opacity-50"
                >
                  {notifSendTiming === 'scheduled' ? <Calendar size={16} /> : <Send size={16} />}
                  <span>
                    {notifBusy
                      ? 'প্রক্রিয়া হচ্ছে…'
                      : notifSendTiming === 'scheduled'
                        ? notifMode === 'all'
                          ? 'সকল ইউজারের জন্য শিডিউল সেট করুন'
                          : `নির্বাচিত ${notifSelectedUserIds.length} জনের জন্য শিডিউল সেট করুন`
                        : notifMode === 'all'
                          ? 'এখনই সকল ইউজারকে পাঠান'
                          : `এখনই নির্বাচিত ${notifSelectedUserIds.length} জনকে পাঠান`}
                  </span>
                </button>
              </form>

              {/* Active Automatic Event Notifications Info */}
              <div className="rounded-3xl border border-emerald-400/30 bg-[#081a34]/90 p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2 font-black text-emerald-300">
                  <CheckCircle2 size={15} />
                  <span>৪টি অটোমেটিক ইভেন্ট নোটিফিকেশন সক্রিয়</span>
                </div>
                <ul className="space-y-1 text-[11px] text-slate-300 leading-relaxed">
                  <li>১. অ্যাকাউন্ট অ্যাক্টিভ হলে স্বাগতম ও শুভেচ্ছা বার্তা</li>
                  <li>২. অ্যাক্টিভ রেফারে ডাইনামিক বোনাস (বর্তমান ৳{referralCommission || '75'}) ক্রেডিট হলে</li>
                  <li>৩. উইথড্রয়াল Paid হলে নিট টাকা ও পেমেন্ট মেথডসহ বার্তা</li>
                  <li>৪. মাসিক বা লেভেল রেফার টার্গেট পূর্ণ হলে পুরস্কার ও ক্লেইম নির্দেশনা</li>
                </ul>
                <p className="text-[10.5px] text-slate-400">
                  প্রতিটি ইউজারের ইনবক্সে সর্বোচ্চ ১০টি সাম্প্রতিক বার্তা সংরক্ষিত থাকে (নতুন এলে পুরনো অটো ডিলিট)।
                </p>
              </div>

              {/* Scheduled & Sent History */}
              <div className="rounded-3xl border border-blue-500/25 bg-[#0d1b3e]/85 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between">
                  <h3 className="font-black text-white">শিডিউল ও প্রেরিত নোটিফিকেশন তালিকা</h3>
                  <span className="text-[11px] text-slate-400 tabular-nums">{notifCampaigns.length}টি</span>
                </div>

                {notifCampaigns.length === 0 ? (
                  <p className="py-6 text-center text-[11px] text-slate-400">
                    এখনো কোনো ব্রডকাস্ট বা শিডিউল নোটিফিকেশন পাঠানো হয়নি।
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {notifCampaigns.map((camp) => (
                      <div
                        key={camp.id}
                        className="rounded-2xl border border-white/10 bg-[#071225] p-3 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="font-bold text-white break-words">{camp.title}</p>
                            <p className="text-[10.5px] text-slate-400 tabular-nums">
                              {camp.target_mode === 'all'
                                ? 'সকল ইউজার'
                                : `নির্দিষ্ট ${(camp.target_user_ids || []).length} জন`}
                              {' · '}
                              {camp.status === 'scheduled' && camp.scheduled_at
                                ? `শিডিউল: ${new Date(camp.scheduled_at).toLocaleString('bn-BD')}`
                                : `সময়: ${new Date(camp.sent_at || camp.created_at).toLocaleString('bn-BD')}`}
                              {camp.status === 'sent' ? ` · প্রেরিত: ${camp.sent_count} জন` : ''}
                            </p>
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[10px] font-black ${
                                camp.status === 'scheduled'
                                  ? 'text-amber-300'
                                  : camp.status === 'sent'
                                    ? 'text-emerald-300'
                                    : 'text-rose-300'
                              }`}
                            >
                              {camp.status === 'scheduled'
                                ? 'শিডিউলড'
                                : camp.status === 'sent'
                                  ? 'প্রেরিত'
                                  : 'বাতিল'}
                            </span>
                            {camp.status === 'scheduled' && (
                              <button
                                type="button"
                                disabled={notifBusy}
                                onClick={() => void handleCancelScheduledNotification(camp.id)}
                                className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-200 hover:bg-amber-500/25"
                              >
                                বাতিল
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={notifBusy}
                              onClick={() => void handleDeleteNotificationCampaign(camp.id)}
                              aria-label="নোটিফিকেশন ডিলিট করুন"
                              title="ডিলিট করুন"
                              className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                            >
                              <Trash2 size={12} />
                              <span>ডিলিট</span>
                            </button>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-300 leading-relaxed whitespace-pre-line break-words">
                          {camp.body}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 12. WALLET MANAGEMENT                               */}
          {/* =================================================== */}
          {tab === 'wallets' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white">Wallet Management</h2>
                <span className="rounded-full bg-cyan-500/20 px-2.5 py-0.5 text-xs font-bold text-cyan-300 border border-cyan-400/30">
                  {walletsList.length} ওয়ালেট
                </span>
              </div>

              <div className="relative">
                <Search size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={walletSearch}
                  onChange={e => setWalletSearch(e.target.value)}
                  placeholder="নাম, ফোন বা ইউজার আইডি দিয়ে খুঁজুন…"
                  className="w-full rounded-2xl border border-blue-500/30 bg-[#0d1b3e]/90 pl-10 pr-4 py-2.5 text-xs text-white"
                />
              </div>

              <div className="space-y-2.5">
                {(() => {
                  const userMap = new Map(users.map(u => [u.id, u]))
                  const rows = walletsList.filter(w => {
                    const u = userMap.get(w.user_id)
                    if (!walletSearch.trim()) return true
                    const q = walletSearch.toLowerCase()
                    return (
                      (u?.full_name || '').toLowerCase().includes(q) ||
                      (u?.phone || '').includes(q) ||
                      (w.user_id || '').toLowerCase().includes(q)
                    )
                  })
                  if (rows.length === 0) {
                    return (
                      <div className="rounded-3xl border border-white/5 bg-[#0d1b3e]/60 p-8 text-center text-xs text-slate-400">
                        কোনো ওয়ালেট পাওয়া যায়নি।
                      </div>
                    )
                  }
                  return rows.map(w => {
                    const u = userMap.get(w.user_id)
                    const activeBal = Number((w as any).active_balance ?? 0)
                    const referBal = Number((w as any).refer_balance ?? w.available_balance ?? 0)
                    return (
                      <div key={w.user_id} className="rounded-3xl border border-blue-500/20 bg-[#0d1b3e]/85 p-3.5 space-y-2 text-xs">
                        <div className="flex items-center justify-between">
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{u?.full_name || `User ${w.user_id.slice(0, 8)}`}</p>
                            <p className="text-[11px] font-mono text-slate-400">{u?.phone || w.user_id.slice(0, 12)}</p>
                          </div>
                          <button
                            onClick={() => {
                              if (u) {
                                openUserEditModal(u, activeBal, referBal)
                              }
                            }}
                            className="rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-3 py-1 font-bold text-cyan-300 hover:bg-cyan-400/20"
                          >
                            এডিট
                          </button>
                        </div>
                        <div className="grid grid-cols-3 gap-2 rounded-2xl bg-black/30 p-2.5 text-center">
                          <div>
                            <p className="text-[10px] text-slate-400">মূল / ডিপোজিট</p>
                            <p className="font-bold text-cyan-300">{money(activeBal)}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">রেফার / উত্তোলন</p>
                            <p className="font-bold text-amber-300">{money(referBal)}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-slate-400">মোট আয়</p>
                            <p className="font-bold text-emerald-300">{money(w.lifetime_earnings || 0)}</p>
                          </div>
                        </div>
                      </div>
                    )
                  })
                })()}
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 13. TRANSACTION LEDGER                              */}
          {/* =================================================== */}
          {tab === 'ledger' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-black text-white">Transaction Ledger</h2>
                <span className="rounded-full bg-blue-500/20 px-2.5 py-0.5 text-xs font-bold text-cyan-300 border border-blue-400/30">
                  {ledgerList.length} এন্ট্রি
                </span>
              </div>
              {ledgerList.length === 0 ? (
                <div className="rounded-3xl border border-white/5 bg-[#0d1b3e]/60 p-8 text-center text-xs text-slate-400">
                  এখনো কোনো লেনদেনের লেজার এন্ট্রি পাওয়া যায়নি।
                </div>
              ) : (
                <div className="space-y-2.5">
                  {ledgerList.map(l => (
                    <div key={l.id} className="rounded-3xl border border-blue-500/20 bg-[#0d1b3e]/85 p-3.5 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-bold text-cyan-300 uppercase">
                            {l.transaction_type}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {new Date(l.created_at).toLocaleString('bn-BD', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="font-semibold text-white mt-1 truncate">{l.description}</p>
                        <p className="text-[10px] text-slate-400 font-mono truncate">User: {l.user_id?.slice(0, 12)}</p>
                      </div>
                      <span className={`font-black shrink-0 ${Number(l.amount) >= 0 ? 'text-emerald-400' : 'text-rose-400'}`}>
                        {Number(l.amount) >= 0 ? '+' : ''}{money(l.amount)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* 14E. YOUTUBE MANAGEMENT */}
          {tab === 'youtube_admin' && supabase && (
            <PlatformAdminView
              platform="YouTube"
              props={{
                client: supabase,
                users,
                walletsList,
                platformCategories,
                platformSettings: platformSettingsList,
                pointRewardRules,
                platformVideos,
                videoWatchSessions,
                userPointWallets,
                pointTransactions,
                pointPackages,
                creatorCampaigns,
                videoReports,
                auditLogs: multiPlatformAuditLogs,
                busy,
                setBusy,
                setNotice,
                loadData,
              }}
            />
          )}

          {/* 14F. FACEBOOK MANAGEMENT */}
          {tab === 'facebook_admin' && supabase && (
            <PlatformAdminView
              platform="Facebook"
              props={{
                client: supabase,
                users,
                walletsList,
                platformCategories,
                platformSettings: platformSettingsList,
                pointRewardRules,
                platformVideos,
                videoWatchSessions,
                userPointWallets,
                pointTransactions,
                pointPackages,
                creatorCampaigns,
                videoReports,
                auditLogs: multiPlatformAuditLogs,
                busy,
                setBusy,
                setNotice,
                loadData,
              }}
            />
          )}

          {/* 14G. SHARED POINT MANAGEMENT */}
          {tab === 'point_admin' && supabase && (
            <SharedPointManagementView
              props={{
                client: supabase,
                users,
                walletsList,
                platformCategories,
                platformSettings: platformSettingsList,
                pointRewardRules,
                platformVideos,
                videoWatchSessions,
                userPointWallets,
                pointTransactions,
                pointPackages,
                creatorCampaigns,
                videoReports,
                auditLogs: multiPlatformAuditLogs,
                busy,
                setBusy,
                setNotice,
                loadData,
              }}
            />
          )}

          {/* 14H. USER ACTIVITY MANAGEMENT */}
          {tab === 'user_activity_admin' && supabase && (
            <UserActivityManagementView
              props={{
                client: supabase,
                users,
                walletsList,
                platformCategories,
                platformSettings: platformSettingsList,
                pointRewardRules,
                platformVideos,
                videoWatchSessions,
                userPointWallets,
                pointTransactions,
                pointPackages,
                creatorCampaigns,
                videoReports,
                auditLogs: multiPlatformAuditLogs,
                busy,
                setBusy,
                setNotice,
                loadData,
              }}
            />
          )}

          {/* =================================================== */}
          {/* 15. USER APP DISTRIBUTION (QR, SHARE, PWA, ZIPS)    */}
          {/* =================================================== */}
          {tab === 'distribution' && (() => {
            const liveUserAppUrl = typeof window !== 'undefined' ? `${window.location.origin}/` : 'https://hatkhoroch.netlify.app/'
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <h2 className="text-lg font-black text-white">User App Distribution</h2>
                  <span className="rounded-full bg-cyan-500/20 px-2.5 py-0.5 text-[11px] font-bold text-cyan-300 border border-cyan-400/30">
                    v{pwaLatestVersion || CURRENT_APP_VERSION}
                  </span>
                </div>

                {/* Live URL + Copy & Native Share */}
                <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                  <label className="block font-bold text-cyan-200">লাইভ ইউজার অ্যাপ URL (Live User App Link)</label>
                  <div className="flex items-center gap-2 rounded-xl bg-black/40 border border-white/10 p-2.5">
                    <Globe size={15} className="text-cyan-400 shrink-0" />
                    <span className="font-mono text-white truncate flex-1">{liveUserAppUrl}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(liveUserAppUrl)
                        setNotice('লাইভ ইউজার অ্যাপ লিংক কপি করা হয়েছে!')
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-xl bg-cyan-400 py-2.5 font-bold text-slate-950 hover:bg-cyan-300 transition"
                    >
                      <Copy size={14} /> লিংক কপি করুন
                    </button>
                    <button
                      onClick={async () => {
                        if (navigator.share) {
                          try {
                            await navigator.share({ title: projectName || 'হাত খরচ', text: appTagline || 'হাত খরচ অ্যাপ ব্যবহার করুন', url: liveUserAppUrl })
                          } catch { /* cancelled */ }
                        } else {
                          navigator.clipboard.writeText(liveUserAppUrl)
                          setNotice('শেয়ার লিংক কপি করা হয়েছে!')
                        }
                      }}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-blue-400/40 bg-blue-600/25 py-2.5 font-bold text-white hover:bg-blue-600/40 transition"
                    >
                      <Share2 size={14} /> শেয়ার করুন
                    </button>
                  </div>
                </div>

                {/* QR Code Card */}
                <div className="rounded-3xl border border-cyan-500/35 bg-[#0d1b3e]/90 p-5 text-center space-y-3">
                  <h4 className="text-sm font-black text-white flex items-center justify-center gap-1.5">
                    <QrCode size={17} className="text-cyan-300" />
                    <span>স্ক্যান করে ইউজার অ্যাপ খুলুন</span>
                  </h4>
                  <div className="mx-auto inline-block rounded-2xl bg-white p-3 shadow-lg">
                    {qrDataUrl ? (
                      <img src={qrDataUrl} alt="User App QR Code" className="h-44 w-44" />
                    ) : (
                      <div className="h-44 w-44 flex items-center justify-center text-slate-600 text-xs">QR তৈরি হচ্ছে…</div>
                    )}
                  </div>
                  {qrDataUrl && (
                    <a
                      href={qrDataUrl}
                      download="hat-khoroch-user-app-qr.png"
                      className="inline-flex items-center gap-1.5 rounded-xl border border-cyan-400/40 bg-cyan-400/10 px-4 py-2 text-xs font-bold text-cyan-300 hover:bg-cyan-400/20"
                    >
                      <Download size={14} /> QR কোড ডাউনলোড (PNG)
                    </a>
                  )}
                </div>

                {/* PWA Install Instructions */}
                <div className="rounded-3xl border border-emerald-500/30 bg-[#0d1b3e]/90 p-4 space-y-2 text-xs">
                  <h4 className="font-bold text-emerald-300 flex items-center gap-1.5">
                    <Smartphone size={16} />
                    <span>মোবাইলে PWA অ্যাপ ইন্সটল নির্দেশিকা</span>
                  </h4>
                  <p className="text-slate-300 leading-relaxed">
                    <strong>Android (Chrome):</strong> উপরের লিংক Chrome-এ খুলুন → "অ্যাপ ইন্সটল করুন" পপ-আপ অথবা মেনু (⋮) থেকে <em>Add to Home screen / Install app</em>-এ ক্লিক করুন।
                  </p>
                  <p className="text-slate-300 leading-relaxed">
                    <strong>iPhone / iPad (Safari):</strong> Safari-তে লিংক খুলুন → Share আইকনে ট্যাপ করে <em>Add to Home Screen</em> নির্বাচন করুন।
                  </p>
                </div>

                {/* Conditional External Download / APK Card */}
                {(apkUrl.trim() || adminApkDownloadUrl.trim()) && (
                  <div className="rounded-3xl border border-amber-500/30 bg-amber-500/10 p-4 space-y-2.5 text-xs">
                    <h4 className="font-bold text-amber-300">অফিসিয়াল Android APK ডাউনলোড লিংকসমূহ</h4>
                    {apkUrl.trim() && (
                      <div className="space-y-1.5">
                        <p className="text-[11px] font-semibold text-white">১. User App APK (<code className="text-cyan-300">com.hatkhoroch.app</code>)</p>
                        <p className="text-[10.5px] font-mono text-slate-300 truncate">{apkUrl}</p>
                        <a
                          href={apkUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full flex items-center justify-center gap-2 rounded-xl bg-amber-400 py-2.5 font-bold text-slate-950"
                        >
                          <Download size={15} /> User App APK ডাউনলোড
                        </a>
                      </div>
                    )}
                    {adminApkDownloadUrl.trim() && (
                      <div className="space-y-1.5 border-t border-white/10 pt-2.5">
                        <p className="text-[11px] font-semibold text-purple-200">২. Admin App APK (<code className="text-purple-300">com.hatkhoroch.admin</code>)</p>
                        <p className="text-[10.5px] font-mono text-slate-300 truncate">{adminApkDownloadUrl}</p>
                        <a
                          href={adminApkDownloadUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="w-full flex items-center justify-center gap-2 rounded-xl bg-purple-400 py-2.5 font-bold text-slate-950"
                        >
                          <Download size={15} /> Admin App APK ডাউনলোড
                        </a>
                      </div>
                    )}
                  </div>
                )}

                {/* Production & Source Delivery ZIPs */}
                <div className="rounded-3xl border border-blue-500/30 bg-[#0d1b3e]/90 p-4 space-y-2.5 text-xs">
                  <h4 className="font-bold text-white">প্রোডাকশন ডেলিভারি ফাইল (ZIP Packages)</h4>
                  <button
                    type="button"
                    disabled={Boolean(zipDownloadState)}
                    onClick={() => void handleAdminZipDownload('/Hat-Khoroch-Final-Netlify-Production.zip', 'Hat-Khoroch-Final-Netlify-Production.zip')}
                    className="w-full flex items-center justify-between rounded-2xl border border-emerald-400/40 bg-emerald-500/15 px-3.5 py-2.5 font-bold text-emerald-200 hover:bg-emerald-500/25 transition disabled:opacity-70"
                  >
                    <span>
                      {zipDownloadState?.file === 'Hat-Khoroch-Final-Netlify-Production.zip'
                        ? `১. ডাউনলোড হচ্ছে (${zipDownloadState.percent}%)`
                        : '১. Netlify Production Build ZIP'}
                    </span>
                    <Download size={15} />
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(zipDownloadState)}
                    onClick={() => void handleAdminZipDownload('/Hat-Khoroch-Final-Complete-Source.zip', 'Hat-Khoroch-Final-Complete-Source.zip')}
                    className="w-full flex items-center justify-between rounded-2xl border border-cyan-400/40 bg-cyan-500/15 px-3.5 py-2.5 font-bold text-cyan-200 hover:bg-cyan-500/25 transition disabled:opacity-70"
                  >
                    <span>
                      {zipDownloadState?.file === 'Hat-Khoroch-Final-Complete-Source.zip'
                        ? `২. ডাউনলোড হচ্ছে (${zipDownloadState.percent}%)`
                        : '২. Complete Clean Source ZIP'}
                    </span>
                    <Download size={15} />
                  </button>
                </div>
              </div>
            )
          })()}

          {/* =================================================== */}
          {/* 16. UPDATE MANAGEMENT (USER PWA, USER APK & ADMIN)  */}
          {/* =================================================== */}
          {tab === 'updates' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-black text-white">Update Management Center</h2>
                  <p className="text-[11px] text-slate-400">User App (PWA + Native APK) এবং Admin App-এর আপডেট আলাদাভাবে নিয়ন্ত্রণ করুন</p>
                </div>
                <button
                  type="button"
                  onClick={() => dispatchManualUpdateCheck()}
                  className="shrink-0 rounded-xl border border-cyan-400/40 bg-cyan-500/15 px-2.5 py-1.5 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/25"
                >
                  ↻ আপডেট চেক
                </button>
              </div>

              {/* 1. USER APP — WEB / PWA UPDATE CONTROL */}
              <div className="rounded-3xl border border-cyan-500/40 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <div>
                    <h3 className="text-sm font-black text-cyan-300">১. User App — Web / PWA Update</h3>
                    <p className="text-[10px] text-slate-400">নতুন Netlify ডিপ্লয়মেন্ট ও Service Worker ক্যাশ আপডেট</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                    pwaUpdatePublished
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                      : 'bg-slate-600/20 text-slate-300 border-white/10'
                  }`}>
                    {pwaUpdatePublished ? 'Published' : 'Draft'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">চলতি User ভার্সন</label>
                    <input type="text" readOnly value={USER_APP_VERSION} className="w-full rounded-xl border border-white/10 bg-black/40 p-2.5 font-mono text-slate-300" />
                  </div>
                  <div>
                    <label className="block text-cyan-300 font-semibold mb-1">নতুন PWA ভার্সন (Latest)</label>
                    <input type="text" value={pwaLatestVersion} onChange={e => setPwaLatestVersion(e.target.value)} placeholder="1.0.1" className="w-full rounded-xl border border-cyan-400/30 bg-white/5 p-2.5 font-mono text-white" />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">আপডেট শিরোনাম (Update Title)</label>
                  <input type="text" value={pwaUpdateTitle} onChange={e => setPwaUpdateTitle(e.target.value)} placeholder="নতুন পারফরম্যান্স ও ফিচার আপডেট" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">সংক্ষিপ্ত বিবরণ (Update Description)</label>
                  <textarea rows={2} value={pwaUpdateDesc} onChange={e => setPwaUpdateDesc(e.target.value)} placeholder="ইউজারদের জন্য নতুন কী পরিবর্তন আনা হয়েছে…" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">আপডেট / রিলিজ লিংক (ঐচ্ছিক URL)</label>
                  <input type="url" value={pwaUpdateUrl} onChange={e => setPwaUpdateUrl(e.target.value)} placeholder="https://hatkhoroch.netlify.app/" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 font-mono text-white" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-emerald-300 font-semibold mb-1">নতুন ফিচারসমূহ (New Features)</label>
                    <textarea rows={2} value={pwaNewFeatures} onChange={e => setPwaNewFeatures(e.target.value)} placeholder="নতুন টাস্ক সিস্টেম, দ্রুত ওয়ালেট সিঙ্ক…" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                  <div>
                    <label className="block text-amber-300 font-semibold mb-1">বাগ ফিক্স (Bug Fixes)</label>
                    <textarea rows={2} value={pwaBugFixes} onChange={e => setPwaBugFixes(e.target.value)} placeholder="প্রোফাইল আপলোড ও নোটিফিকেশন ফিক্স…" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                  </div>
                </div>

                <div className="rounded-2xl bg-black/30 p-3 border border-white/5 space-y-2">
                  <p className="font-bold text-white">আপডেটের ধরন (User PWA Update Type)</p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPwaUpdateMandatory(false)}
                      className={`rounded-xl py-2 px-3 font-bold border transition ${
                        !pwaUpdateMandatory
                          ? 'border-cyan-400 bg-cyan-500/20 text-cyan-200'
                          : 'border-white/10 bg-white/5 text-slate-400'
                      }`}
                    >
                      ঐচ্ছিক (Optional)
                    </button>
                    <button
                      type="button"
                      onClick={() => setPwaUpdateMandatory(true)}
                      className={`rounded-xl py-2 px-3 font-bold border transition ${
                        pwaUpdateMandatory
                          ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                          : 'border-white/10 bg-white/5 text-slate-400'
                      }`}
                    >
                      বাধ্যতামূলক (Mandatory)
                    </button>
                  </div>
                  <p className="text-[10px] text-slate-400">
                    {pwaUpdateMandatory
                      ? 'Mandatory চালু থাকলে আপডেট না করা পর্যন্ত ইউজার অ্যাপের মূল ফিচার (ড্যাশবোর্ড/ওয়ালেট/টাস্ক) লক থাকবে।'
                      : 'Optional চালু থাকলে ইউজার নোটিশ পাবেন এবং চাইলে "পরে করব" চাপতে পারবেন।'}
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setPwaUpdatePublished(true)
                      void handleSaveSettings(undefined, { pwa_update_published: true })
                    }}
                    disabled={busy}
                    className="rounded-xl bg-gradient-to-r from-emerald-400 to-cyan-400 py-2.5 font-black text-slate-950 hover:brightness-110 flex items-center justify-center gap-1.5"
                  >
                    <Rocket size={15} />
                    <span>{busy ? 'প্রকাশ হচ্ছে…' : 'User PWA প্রকাশ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPwaUpdatePublished(false)
                      void handleSaveSettings(undefined, { pwa_update_published: false })
                    }}
                    disabled={busy}
                    className="rounded-xl border border-white/15 bg-white/5 py-2.5 font-bold text-slate-200 hover:bg-white/10"
                  >
                    ড্রাফট / বন্ধ রাখুন
                  </button>
                </div>
              </div>

              {/* 2. USER APP — NATIVE ANDROID APK UPDATE CONTROL */}
              <div className="rounded-3xl border border-amber-500/40 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <div>
                    <h3 className="text-sm font-black text-amber-300">২. User App — Native Android APK Update</h3>
                    <p className="text-[10px] text-slate-400">App ID: com.hatkhoroch.app • APK Version &amp; versionCode নিয়ন্ত্রণ</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                    apkUpdatePublished
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                      : 'bg-slate-600/20 text-slate-300 border-white/10'
                  }`}>
                    {apkUpdatePublished ? 'APK Published' : 'Draft'}
                  </span>
                </div>

                <div className="rounded-2xl border border-rose-400/35 bg-rose-500/10 p-3 text-[11px] text-rose-100 leading-relaxed">
                  <strong className="text-rose-300">গুরুত্বপূর্ণ সতর্কতা:</strong> শুধু Netlify-তে Deploy করলে ইউজারের ফোনে ইনস্টল করা Native APK নিজে থেকে আপডেট হয় না। নতুন APK আপডেট দিতে হলে অবশ্যই Android Studio/Capacitor-এ <code className="font-mono text-amber-300">versionCode</code> বাড়িয়ে (যেমন 1 → 2) নতুন Signed APK বিল্ড করতে হবে, APK ফাইল হোস্ট করে ডাউনলোড লিংক নিচে বসাতে হবে।
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">বর্তমান Code</label>
                    <input type="text" readOnly value={`${USER_APP_VERSION} (${USER_APK_VERSION_CODE})`} className="w-full rounded-xl border border-white/10 bg-black/40 p-2 font-mono text-slate-300 text-[11px]" />
                  </div>
                  <div>
                    <label className="block text-amber-300 font-semibold mb-1">নতুন APK ভার্সন</label>
                    <input type="text" value={apkLatestVersion} onChange={e => setApkLatestVersion(e.target.value)} placeholder="1.0.1" className="w-full rounded-xl border border-amber-400/30 bg-white/5 p-2 font-mono text-white" />
                  </div>
                  <div>
                    <label className="block text-amber-300 font-semibold mb-1">নতুন Version Code</label>
                    <input type="number" min={1} value={apkVersionCode} onChange={e => setApkVersionCode(e.target.value)} placeholder="2" className="w-full rounded-xl border border-amber-400/30 bg-white/5 p-2 font-mono text-white" />
                  </div>
                </div>

                <div>
                  <label className="block text-amber-300 font-semibold mb-1">সরাসরি User App APK ডাউনলোড লিংক (স্থায়ী HTTPS .apk URL)</label>
                  <input type="url" value={apkUrl} onChange={e => setApkUrl(e.target.value)} placeholder="https://github.com/<owner>/<repo>/releases/latest/download/PocketMoney-User.apk" className="w-full rounded-xl border border-amber-400/30 bg-white/5 p-2.5 font-mono text-white" />
                  <p className="mt-1 text-[10px] text-slate-400 leading-relaxed">
                    শুধুমাত্র User App-এর স্থায়ী ডাউনলোড লিংক (GitHub Releases / Supabase Storage <code className="text-cyan-300">app-assets</code>) দিন। অস্থায়ী Actions artifact বা Admin APK লিংক গ্রহণ করা হবে না।
                  </p>
                  {apkUrl.trim() && !isValidApkDownloadUrl(apkUrl.trim()) && (
                    <p className="mt-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2.5 py-1.5 text-[10.5px] font-semibold text-rose-200">
                      সতর্কতা: এই লিংকটি অবৈধ, Admin APK লিংক অথবা অস্থায়ী GitHub Actions artifact লিংক — Invite Welcome পেজ থেকে সরাসরি ইউজার ডাউনলোডের জন্য এটি কাজ করবে না।
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">APK আপডেট শিরোনাম</label>
                  <input type="text" value={apkUpdateTitle} onChange={e => setApkUpdateTitle(e.target.value)} placeholder="নতুন Android APK রিলিজ" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">APK পরিবর্তন ও ইনস্টলেশন নির্দেশনা</label>
                  <textarea rows={2} value={apkUpdateDesc} onChange={e => setApkUpdateDesc(e.target.value)} placeholder="নতুন APK ডাউনলোড করে পূর্বের অ্যাপের ওপর Update/Install করুন…" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setApkUpdateMandatory(false)}
                    className={`rounded-xl py-2 px-3 font-bold border transition ${
                      !apkUpdateMandatory
                        ? 'border-amber-400 bg-amber-500/20 text-amber-200'
                        : 'border-white/10 bg-white/5 text-slate-400'
                    }`}
                  >
                    APK ঐচ্ছিক (Optional)
                  </button>
                  <button
                    type="button"
                    onClick={() => setApkUpdateMandatory(true)}
                    className={`rounded-xl py-2 px-3 font-bold border transition ${
                      apkUpdateMandatory
                        ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                        : 'border-white/10 bg-white/5 text-slate-400'
                    }`}
                  >
                    APK বাধ্যতামূলক (Mandatory)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setApkUpdatePublished(true)
                      void handleSaveSettings(undefined, { apk_update_published: true })
                    }}
                    disabled={busy}
                    className="rounded-xl bg-gradient-to-r from-amber-400 to-orange-400 py-2.5 font-black text-slate-950 hover:brightness-110 flex items-center justify-center gap-1.5"
                  >
                    <Download size={15} />
                    <span>{busy ? 'প্রকাশ হচ্ছে…' : 'APK আপডেট প্রকাশ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setApkUpdatePublished(false)
                      void handleSaveSettings(undefined, { apk_update_published: false })
                    }}
                    disabled={busy}
                    className="rounded-xl border border-white/15 bg-white/5 py-2.5 font-bold text-slate-200 hover:bg-white/10"
                  >
                    APK ড্রাফট রাখুন
                  </button>
                </div>
              </div>

              {/* 3. ADMIN APP — SEPARATE UPDATE CONTROL */}
              <div className="rounded-3xl border border-purple-500/40 bg-[#0d1b3e]/90 p-4 space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <div>
                    <h3 className="text-sm font-black text-purple-300">৩. Admin App — আলাদা Update Control</h3>
                    <p className="text-[10px] text-slate-400">ইউজার অ্যাপ থেকে সম্পূর্ণ পৃথক Admin Panel / Admin PWA / Admin APK নিয়ন্ত্রণ</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold border ${
                    adminUpdatePublished
                      ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/30'
                      : 'bg-slate-600/20 text-slate-300 border-white/10'
                  }`}>
                    {adminUpdatePublished ? 'Admin Published' : 'Draft'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">চলতি Admin</label>
                    <input type="text" readOnly value={`${ADMIN_APP_VERSION} (${ADMIN_APK_VERSION_CODE})`} className="w-full rounded-xl border border-white/10 bg-black/40 p-2 font-mono text-slate-300 text-[11px]" />
                  </div>
                  <div>
                    <label className="block text-purple-300 font-semibold mb-1">নতুন Admin ভার্সন</label>
                    <input type="text" value={adminLatestVersion} onChange={e => setAdminLatestVersion(e.target.value)} placeholder="1.0.1" className="w-full rounded-xl border border-purple-400/30 bg-white/5 p-2 font-mono text-white" />
                  </div>
                  <div>
                    <label className="block text-purple-300 font-semibold mb-1">Admin APK Code</label>
                    <input type="number" min={1} value={adminApkVersionCode} onChange={e => setAdminApkVersionCode(e.target.value)} placeholder="2" className="w-full rounded-xl border border-purple-400/30 bg-white/5 p-2 font-mono text-white" />
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Admin আপডেট শিরোনাম</label>
                  <input type="text" value={adminUpdateTitle} onChange={e => setAdminUpdateTitle(e.target.value)} placeholder="Admin Panel সিকিউরিটি ও রিপোর্ট আপডেট" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">Admin আপডেট বিবরণ</label>
                  <textarea rows={2} value={adminUpdateDesc} onChange={e => setAdminUpdateDesc(e.target.value)} placeholder="অ্যাডমিন প্যানেলের পরিবর্তনসমূহ…" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white" />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">Admin Web/PWA Update Link</label>
                    <input type="url" value={adminUpdateUrl} onChange={e => setAdminUpdateUrl(e.target.value)} placeholder="https://hatkhoroch.netlify.app/admin" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 font-mono text-white" />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">Admin APK Download Link</label>
                    <input type="url" value={adminApkDownloadUrl} onChange={e => setAdminApkDownloadUrl(e.target.value)} placeholder="https://github.com/<owner>/<repo>/releases/latest/download/PocketMoney-Admin.apk" className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 font-mono text-white" />
                    {adminApkDownloadUrl.trim() && /github\.com\/[^/]+\/[^/]+\/actions\/runs\/\d+\/artifacts/i.test(adminApkDownloadUrl.trim()) && (
                      <p className="mt-1 rounded-lg border border-rose-400/40 bg-rose-500/15 px-2 py-1 text-[10px] font-semibold text-rose-200">
                        সতর্কতা: এটি অস্থায়ী GitHub Actions artifact লিংক — স্থায়ী Releases বা Supabase Storage URL ব্যবহার করুন।
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setAdminUpdateMandatory(false)}
                    className={`rounded-xl py-2 px-3 font-bold border transition ${
                      !adminUpdateMandatory
                        ? 'border-purple-400 bg-purple-500/20 text-purple-200'
                        : 'border-white/10 bg-white/5 text-slate-400'
                    }`}
                  >
                    Admin ঐচ্ছিক (Optional)
                  </button>
                  <button
                    type="button"
                    onClick={() => setAdminUpdateMandatory(true)}
                    className={`rounded-xl py-2 px-3 font-bold border transition ${
                      adminUpdateMandatory
                        ? 'border-rose-400 bg-rose-500/20 text-rose-200'
                        : 'border-white/10 bg-white/5 text-slate-400'
                    }`}
                  >
                    Admin বাধ্যতামূলক (Mandatory)
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setAdminUpdatePublished(true)
                      void handleSaveSettings(undefined, { admin_update_published: true })
                    }}
                    disabled={busy}
                    className="rounded-xl bg-gradient-to-r from-purple-400 to-cyan-400 py-2.5 font-black text-slate-950 hover:brightness-110 flex items-center justify-center gap-1.5"
                  >
                    <Rocket size={15} />
                    <span>{busy ? 'প্রকাশ হচ্ছে…' : 'Admin আপডেট প্রকাশ'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setAdminUpdatePublished(false)
                      void handleSaveSettings(undefined, { admin_update_published: false })
                    }}
                    disabled={busy}
                    className="rounded-xl border border-white/15 bg-white/5 py-2.5 font-bold text-slate-200 hover:bg-white/10"
                  >
                    Admin ড্রাফট রাখুন
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* =================================================== */}
          {/* 17. SYSTEM DIAGNOSTIC, ERROR MONITOR & GLOBAL REFRESH */}
          {/* =================================================== */}
          {tab === 'diagnostics' && (
            <AdminDiagnosticRefreshCenter
              adminClient={supabase}
              settings={settings}
              businessSettings={businessSettings}
              metrics={effectiveLiveFinancialMetrics}
              onNotify={(msg) => setNotice(msg)}
              onReloadAdminData={async () => {
                await loadData(true)
                await refreshLiveFinancialOverview(true)
              }}
            />
          )}
        </main>

        {/* =================================================== */}
        {/* SLIDE-OVER DRAWER MENU (Screen 3 in attachment)     */}
        {/* =================================================== */}
        {drawerOpen && (
          <div className="absolute inset-0 z-50 flex">
            {/* Backdrop Blur Overlay */}
            <div 
              onClick={() => setDrawerOpen(false)} 
              className="absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity" 
            />

            {/* Slide Drawer Panel */}
            <div className="relative w-[320px] max-w-[85%] h-full bg-[#061021] border-r border-blue-500/30 shadow-2xl flex flex-col z-10 overflow-hidden">
              
              {/* Drawer Profile Header */}
              <div className="p-4 border-b border-blue-500/20 bg-gradient-to-b from-[#0d1f47] to-[#061021]">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-2xl border-2 border-cyan-400 bg-[#020a24] p-0.5 flex items-center justify-center text-white font-bold text-lg shadow-md overflow-hidden">
                      <img 
                        src={adminProfile?.avatar_url || appLogoUrl || '/icons/hat-khoroch-approved-logo.png'} 
                        alt="Super Admin"
                        referrerPolicy="no-referrer"
                        className="w-full h-full rounded-xl object-contain" 
                      />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white">Super Admin</h3>
                      <p className="text-[11px] text-slate-300 font-mono truncate max-w-[150px]">
                        {adminUser?.email || 'Admin'}
                      </p>
                      <div className="flex items-center gap-1 text-[10px] font-semibold text-emerald-400 mt-0.5">
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse" />
                        <span>Online</span>
                      </div>
                    </div>
                  </div>

                  {/* Close Button */}
                  <button
                    onClick={() => setDrawerOpen(false)}
                    className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-white/10 transition"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Drawer Menu Items */}
              <div className="flex-1 overflow-y-auto no-scrollbar py-2 px-3 space-y-1 text-xs">
                {[
                  { id: 'dashboard', label: 'Dashboard', icon: TrendingUp },
                  { id: 'youtube_admin', label: 'YouTube Management', icon: Tv, badge: pendingYtCampCount },
                  { id: 'facebook_admin', label: 'Facebook Management', icon: Video, badge: pendingFbCampCount },
                  { id: 'point_admin', label: 'Shared Point Management', icon: Crown },
                  { id: 'user_activity_admin', label: 'User Activity Management', icon: Activity },
                  { id: 'users', label: 'User Management', icon: Users },
                  { id: 'activation', label: 'Activation Management', icon: ShieldAlert, badge: pendingActivationsCount },
                  { id: 'wallets', label: 'Wallet Management', icon: Wallet },
                  { id: 'ledger', label: 'Transaction Ledger', icon: Activity },
                  { id: 'withdrawals', label: 'Withdrawal Management', icon: CreditCard, badge: pendingWithdrawalsCount },
                  { id: 'deposits', label: 'Add Money / ডিপোজিট', icon: PlusCircle, badge: pendingDepositsCount },
                  { id: 'campaigns', label: 'Referral Management', icon: Trophy },
                  { id: 'reports', label: 'Reports & Analytics', icon: BarChart3 },
                  { id: 'support', label: 'Support Center', icon: Phone, badge: openTicketsCount },
                  { id: 'notifications', label: 'নোটিফিকেশন ম্যানেজমেন্ট', icon: Bell, badge: notifCampaigns.filter(c => c.status === 'scheduled').length },
                  { id: 'branding', label: 'App Branding & Logo', icon: ImageIcon },
                  { id: 'distribution', label: 'App Distribution & QR', icon: QrCode },
                  { id: 'updates', label: 'PWA App Updates', icon: Rocket },
                  { id: 'diagnostics', label: 'Diagnostics & Global Refresh', icon: ShieldCheck },
                  { id: 'settings', label: 'App Settings', icon: Settings },
                  { id: 'about', label: 'About Section', icon: HelpCircle },
                  { id: 'developer', label: 'Developer Profile', icon: Sparkles },
                  { id: 'social', label: 'Social Media Links', icon: ExternalLink },
                ].map(item => {
                  const Icon = item.icon
                  const active = tab === item.id
                  return (
                    <button
                      key={item.id}
                      onClick={() => {
                        setTab(item.id as Tab)
                        setDrawerOpen(false)
                      }}
                      className={`w-full flex items-center justify-between rounded-2xl px-3.5 py-2.5 font-bold transition ${
                        active
                          ? 'bg-blue-600 text-white shadow-md'
                          : 'text-slate-300 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon size={16} className={active ? 'text-white' : 'text-cyan-400'} />
                        <span>{item.label}</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {Boolean(item.badge) && (
                          <span className="rounded-full bg-rose-500 px-1.5 py-0.2 text-[9px] font-black text-white">
                            {item.badge}
                          </span>
                        )}
                        <ChevronRight size={14} className="text-slate-500" />
                      </div>
                    </button>
                  )
                })}
              </div>

              {/* Actions at bottom of drawer */}
              <div className="p-3 border-t border-blue-500/20 space-y-2">
                <button
                  onClick={() => {
                    setDrawerOpen(false)
                    openUserApp()
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl border border-blue-400/40 bg-[#0d1b3e] py-2.5 text-xs font-bold text-cyan-300 hover:text-white hover:bg-blue-600/30 transition active:scale-[0.98]"
                >
                  <ArrowLeft size={15} />
                  <span>{isAdminApkFlavor ? 'ইউজার ওয়েব খুলুন' : 'ইউজার অ্যাপে যান'}</span>
                </button>

                <button
                  onClick={handleLogout}
                  className="w-full flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-rose-600 to-red-700 py-3 text-xs font-bold text-white shadow-[0_0_15px_rgba(225,29,72,0.4)] hover:brightness-110 active:scale-[0.98] transition"
                >
                  <LogOut size={16} />
                  <span>Logout</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* =================================================== */}
        {/* FIXED BOTTOM NAVIGATION BAR (Mobile Only <1024px)   */}
        {/* =================================================== */}
        <nav className="lg:hidden fixed bottom-0 inset-x-0 mx-auto w-full sm:max-w-[740px] md:max-w-[920px] z-40 flex items-center justify-around border-t border-blue-500/20 bg-[#061021]/95 py-2 px-1 backdrop-blur-lg">
          {[
            { id: 'dashboard', label: 'Home', icon: TrendingUp },
            { id: 'users', label: 'Users', icon: Users },
            { id: 'campaigns', label: 'Referral', icon: Trophy },
            { id: 'reports', label: 'Reports', icon: BarChart3 },
            { id: 'settings', label: 'More', icon: MoreHorizontal },
          ].map(btn => {
            const Icon = btn.icon
            const active = btn.id === 'campaigns' ? (tab === 'campaigns' || tab === 'leaderboard') : tab === btn.id
            return (
              <button
                key={btn.id}
                onClick={() => {
                  if (btn.id === 'settings') {
                    setDrawerOpen(true)
                  } else {
                    setTab(btn.id as Tab)
                  }
                }}
                className={`flex flex-col items-center justify-center py-1 px-3 rounded-2xl transition active:scale-95 relative ${
                  active ? 'text-cyan-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <div className="relative">
                  <Icon size={20} className={active ? 'drop-shadow-[0_0_8px_rgba(0,255,255,0.7)]' : ''} />
                </div>
                <span className={`text-[10px] mt-0.5 ${active ? 'font-black' : 'font-semibold'}`}>
                  {btn.label}
                </span>
                {active && (
                  <span className="absolute -bottom-1 h-1 w-6 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(0,255,255,0.8)]" />
                )}
              </button>
            )
          })}
        </nav>

        </div>{/* END WORKSPACE COLUMN */}

        {/* =================================================== */}
        {/* FULL 360-DEGREE USER MANAGEMENT & INSPECTOR MODAL   */}
        {/* =================================================== */}
        {editingUser && (() => {
          const pw = userPointWallets.find(p => p.user_id === editingUser.id)
          const availPts = Number(pw?.available_points ?? 0)
          const purchasedPts = Number(pw?.purchased_points ?? 0)
          const lifetimePts = Number(pw?.lifetime_earned_points ?? 0)
          const watchedPts = Math.max(0, lifetimePts - purchasedPts)
          const usedPts = Number(pw?.used_points ?? 0)
          const pendingPts = Number(pw?.pending_points ?? 0)
          const uPendingDeps = deposits.filter(d => d.user_id === editingUser.id && d.status === 'pending')
          const uPendingWds = withdrawals.filter(w => w.user_id === editingUser.id && ['requested', 'pending', 'under_review', 'approved', 'processing'].includes(w.status))
          const uPendingActs = activations.filter(a => a.user_id === editingUser.id && ['pending', 'submitted', 'under_review'].includes(a.status))
          const uTickets = tickets.filter(t => t.user_id === editingUser.id)

          return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 sm:p-4 backdrop-blur-sm">
            <div className="w-full max-w-lg max-h-[92vh] overflow-y-auto rounded-3xl border border-cyan-400/45 bg-[#071225] p-4 sm:p-5 shadow-2xl space-y-3.5 text-xs">
              {/* 360 Header */}
              <div className="flex items-center justify-between border-b border-white/10 pb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="h-11 w-11 rounded-full border border-cyan-400/50 bg-gradient-to-br from-blue-600 to-cyan-500 flex items-center justify-center text-white font-black text-sm shrink-0 overflow-hidden">
                    {editingUser.avatar_url ? (
                      <img src={editingUser.avatar_url} alt={editingUser.full_name} className="h-full w-full object-cover" />
                    ) : (
                      (editingUser.full_name || 'U').charAt(0).toUpperCase()
                    )}
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-black text-white text-sm truncate">
                      ৩৬০° ইউজার কন্ট্রোল: {editingUser.full_name || 'সদস্য'}
                    </h4>
                    <p className="text-[10.5px] text-cyan-300 font-mono truncate">
                      {editingUser.phone || 'ফোন নেই'} · ID: {editingUser.id.slice(0, 12)}…
                    </p>
                  </div>
                </div>
                <button onClick={() => setEditingUser(null)} className="p-1.5 rounded-xl bg-white/5 text-slate-400 hover:text-white shrink-0">
                  <X size={16} />
                </button>
              </div>

              {/* Quick Activation & Ban Toggles */}
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setEditUserActivated(!editUserActivated)}
                  className={`py-2 rounded-xl border font-bold text-center transition ${
                    editUserActivated
                      ? 'bg-emerald-500/20 border-emerald-400 text-emerald-300'
                      : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                  }`}
                >
                  {editUserActivated ? '✓ অ্যাকাউন্ট সক্রিয় (Active)' : '⏳ পেন্ডিং (Inactive)'}
                </button>

                <button
                  type="button"
                  onClick={() => setEditUserBanned(!editUserBanned)}
                  className={`py-2 rounded-xl border font-bold text-center transition ${
                    editUserBanned
                      ? 'bg-rose-500/20 border-rose-400 text-rose-300'
                      : 'bg-white/5 border-white/10 text-slate-300'
                  }`}
                >
                  {editUserBanned ? '🚫 স্থগিত (Banned)' : '✓ স্বাভাবিক (Unbanned)'}
                </button>
              </div>

              {/* 1. Profile Name & Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">পূর্ণ নাম</label>
                  <input
                    type="text"
                    value={editUserName}
                    onChange={e => setEditUserName(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 font-semibold mb-1">ফোন নম্বর</label>
                  <input
                    type="text"
                    value={editUserPhone}
                    onChange={e => setEditUserPhone(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white font-mono"
                  />
                </div>
              </div>

              {/* 2. Dual Cash Wallet Balances (Active & Bonus) */}
              <div className="rounded-2xl border border-cyan-400/25 bg-black/40 p-3 space-y-2">
                <p className="text-[11px] font-bold text-cyan-300">ওয়ালেট ব্যালেন্স নিয়ন্ত্রণ (টাকা)</p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-cyan-200/80 mb-0.5">Active ব্যালেন্স (মূল ৳)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editUserActiveBal}
                      onChange={e => setEditUserActiveBal(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-lg border border-cyan-400/30 bg-white/5 p-2 text-white font-mono text-xs focus:border-cyan-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-amber-200/80 mb-0.5">Bonus ব্যালেন্স (রেফার ৳)</label>
                    <input
                      type="number"
                      step="0.01"
                      value={editUserReferBal}
                      onChange={e => setEditUserReferBal(e.target.value)}
                      placeholder="0.00"
                      className="w-full rounded-lg border border-amber-400/30 bg-white/5 p-2 text-white font-mono text-xs focus:border-amber-400 focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              {/* 3. Live Points Wallet Control (Watched + Purchased + Add/Deduct Live) */}
              <div className="rounded-2xl border border-amber-400/35 bg-[#12162e]/90 p-3 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-black text-amber-300 flex items-center gap-1.5">
                    <Crown size={14} />
                    <span>পয়েন্ট ওয়ালেট নিয়ন্ত্রণ (লাইভ সিঙ্ক)</span>
                  </p>
                  <span className="rounded-full bg-amber-400/20 border border-amber-400/40 px-2.5 py-0.5 text-[10.5px] font-black text-amber-200">
                    মোট: {availPts.toLocaleString('en-US')} পয়েন্ট
                  </span>
                </div>
                <div className="grid grid-cols-4 gap-1.5 text-center rounded-xl bg-black/35 p-2 text-[10px]">
                  <div>
                    <p className="text-slate-400">ওয়াচ আয়</p>
                    <p className="font-bold text-cyan-300">{watchedPts.toLocaleString('en-US')}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">কেনা পয়েন্ট</p>
                    <p className="font-bold text-emerald-300">{purchasedPts.toLocaleString('en-US')}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">ব্যবহৃত</p>
                    <p className="font-bold text-rose-300">{usedPts.toLocaleString('en-US')}</p>
                  </div>
                  <div>
                    <p className="text-slate-400">পেন্ডিং</p>
                    <p className="font-bold text-amber-300">{pendingPts.toLocaleString('en-US')}</p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    value={editPointAmount}
                    onChange={e => setEditPointAmount(e.target.value)}
                    placeholder="পয়েন্ট সংখ্যা (যেমন: 500)"
                    className="w-full rounded-lg border border-amber-400/30 bg-white/5 p-2 text-white font-mono text-xs"
                  />
                  <input
                    type="text"
                    value={editPointNote}
                    onChange={e => setEditPointNote(e.target.value)}
                    placeholder="কারণ / নোট"
                    className="w-full rounded-lg border border-white/15 bg-white/5 p-2 text-white text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={pointAdjustBusy}
                    onClick={() => void handleAdjustUserPointsInInspector(1)}
                    className="rounded-xl bg-emerald-500/20 border border-emerald-400/45 py-2 font-black text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                  >
                    + পয়েন্ট যোগ করুন
                  </button>
                  <button
                    type="button"
                    disabled={pointAdjustBusy}
                    onClick={() => void handleAdjustUserPointsInInspector(-1)}
                    className="rounded-xl bg-rose-500/20 border border-rose-400/45 py-2 font-black text-rose-200 hover:bg-rose-500/30 disabled:opacity-50"
                  >
                    - পয়েন্ট বিয়োগ করুন
                  </button>
                </div>
              </div>

              {/* 4. Payout Account Override */}
              <div className="rounded-2xl border border-emerald-400/20 bg-black/40 p-3 space-y-2">
                <p className="text-[11px] font-bold text-emerald-300">উত্তোলন প্রাপক নম্বর (Payout Account)</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['bKash', 'Nagad', 'Rocket'] as const).map(p => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setEditUserProvider(p)}
                      className={`rounded-lg py-1.5 text-[11px] font-bold border transition ${
                        editUserProvider === p
                          ? 'border-emerald-400 bg-emerald-500/20 text-emerald-200'
                          : 'border-white/10 bg-white/5 text-slate-400'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
                <input
                  type="text"
                  value={editUserPayNumber}
                  onChange={e => setEditUserPayNumber(e.target.value)}
                  placeholder="01XXXXXXXXX (ফাঁকা রাখলে পরিবর্তন হবে না)"
                  className="w-full rounded-lg border border-emerald-400/30 bg-white/5 p-2 text-white font-mono text-xs focus:border-emerald-400 focus:outline-none"
                />
              </div>

              {/* 5. Referral Link & Bonus Fix */}
              <div className="rounded-2xl border border-purple-400/25 bg-black/40 p-3 space-y-2">
                <p className="text-[11px] font-bold text-purple-300">রেফারেল বোনাস ও কোড সমাধান</p>
                <div className="flex gap-1.5">
                  <input
                    type="text"
                    value={editUserReferrerInput}
                    onChange={e => setEditUserReferrerInput(e.target.value)}
                    placeholder="রেফারারের কোড বা ফোন (যেমন HK-1234)"
                    className="flex-1 rounded-lg border border-purple-400/30 bg-white/5 p-2 text-white font-mono text-[11px]"
                  />
                  <button
                    type="button"
                    disabled={resolveReferralBusy}
                    onClick={() => void handleResolveUserReferral(editingUser.id, editUserReferrerInput)}
                    className="rounded-lg bg-purple-500/25 border border-purple-400/40 px-2.5 py-1.5 text-[10.5px] font-bold text-purple-200 hover:bg-purple-500/35 shrink-0"
                  >
                    {resolveReferralBusy ? 'যাচাই…' : 'বোনাস সমাধান'}
                  </button>
                </div>
              </div>

              {/* 6. Inline Login / Password / 4-Digit Backup PIN Recovery */}
              {editingUser.role !== 'admin' && (
                <div className="rounded-2xl border border-amber-400/30 bg-[#1a1406]/70 p-3 space-y-2">
                  <p className="text-[11px] font-bold text-amber-300 flex items-center gap-1.5">
                    <KeyRound size={13} />
                    <span>পাসওয়ার্ড, ৪-ডিজিট ব্যাকআপ পিন ও লগইন ঠিক করুন</span>
                  </p>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={inlineRecPassword}
                      onChange={e => setInlineRecPassword(e.target.value)}
                      placeholder="নতুন পাসওয়ার্ড (৮+ অক্ষর, ঐচ্ছিক)"
                      className="w-full rounded-lg border border-amber-400/25 bg-black/40 p-2 text-white font-mono text-[11px]"
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={inlineRecPin}
                      onChange={e => setInlineRecPin(normalizePin4(e.target.value))}
                      placeholder="নতুন ৪-ডিজিট PIN (ঐচ্ছিক)"
                      className="w-full rounded-lg border border-amber-400/25 bg-black/40 p-2 text-white font-mono text-[11px]"
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[10.5px]">
                    <label className="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                      <input type="checkbox" checked={inlineRecUnlock} onChange={e => setInlineRecUnlock(e.target.checked)} />
                      <span>Lockout আনলক</span>
                    </label>
                    <label className="flex items-center gap-1.5 text-slate-200 cursor-pointer">
                      <input type="checkbox" checked={inlineRecConfirmAuth} onChange={e => setInlineRecConfirmAuth(e.target.checked)} />
                      <span>Auth ভেরিফাই</span>
                    </label>
                    <button
                      type="button"
                      disabled={inlineRecBusy}
                      onClick={() => void handleInlineRecoverInInspector()}
                      className="rounded-lg bg-amber-400 px-3 py-1.5 font-black text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                    >
                      {inlineRecBusy ? 'সমাধান হচ্ছে…' : 'রিকভারি সম্পন্ন করুন'}
                    </button>
                  </div>
                </div>
              )}

              {/* 7. User Pending Requests (Deposits / Withdrawals / Activations) */}
              {(uPendingDeps.length > 0 || uPendingWds.length > 0 || uPendingActs.length > 0) && (
                <div className="rounded-2xl border border-blue-400/30 bg-black/40 p-3 space-y-2">
                  <p className="text-[11px] font-bold text-cyan-200">
                    এই ইউজারের অপেক্ষমাণ অনুরোধ ({uPendingDeps.length + uPendingWds.length + uPendingActs.length}টি)
                  </p>
                  {uPendingActs.map(a => (
                    <div key={a.id} className="rounded-xl border border-amber-400/25 bg-[#091533] p-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-amber-200">অ্যাক্টিভেশন · {money(a.fee_amount ?? a.amount_paisa ?? 0)}</p>
                        <p className="text-[10px] text-slate-300 truncate">{a.provider} • Trx: {a.trx_id}</p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button type="button" disabled={busy} onClick={() => void handleReviewActivation(a.id, true, '360 Support Approved')} className="rounded-lg bg-emerald-500 px-2 py-1 text-[10px] font-black text-slate-950">Approve</button>
                        <button type="button" disabled={busy} onClick={() => void handleReviewActivation(a.id, false, 'TrxID পাওয়া যায়নি')} className="rounded-lg bg-rose-500/25 border border-rose-400/40 px-2 py-1 text-[10px] font-bold text-rose-200">Reject</button>
                      </div>
                    </div>
                  ))}
                  {uPendingDeps.map(d => (
                    <div key={d.id} className="rounded-xl border border-emerald-400/25 bg-[#091533] p-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-emerald-200">ডিপোজিট · {money(d.amount_paisa ?? 0)}</p>
                        <p className="text-[10px] text-slate-300 truncate">{d.provider} • Trx: {d.trx_id}</p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button type="button" disabled={busy} onClick={() => void handleReviewDeposit(d.id, true, '360 Support Paid')} className="rounded-lg bg-emerald-500 px-2 py-1 text-[10px] font-black text-slate-950">Paid</button>
                        <button type="button" disabled={busy} onClick={() => void handleReviewDeposit(d.id, false, 'ভুল TrxID')} className="rounded-lg bg-rose-500/25 border border-rose-400/40 px-2 py-1 text-[10px] font-bold text-rose-200">Reject</button>
                      </div>
                    </div>
                  ))}
                  {uPendingWds.map(w => (
                    <div key={w.id} className="rounded-xl border border-rose-400/25 bg-[#091533] p-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-bold text-rose-200">উইথড্র · {money(w.net_amount ?? w.amount ?? 0)}</p>
                        <p className="text-[10px] text-slate-300 truncate">{w.provider} • {w.account_number}</p>
                      </div>
                      <div className="flex gap-1 shrink-0">
                        <button type="button" disabled={busy} onClick={() => void handleReviewWithdrawal(w.id, 'paid', 'Provider transfer verified')} className="rounded-lg bg-emerald-500 px-2 py-1 text-[10px] font-black text-slate-950">Paid</button>
                        <button type="button" disabled={busy} onClick={() => void handleReviewWithdrawal(w.id, 'rejected', 'Payment rejected')} className="rounded-lg bg-rose-500/25 border border-rose-400/40 px-2 py-1 text-[10px] font-bold text-rose-200">Refund</button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {/* 8. User's Support Tickets Inside 360 Inspector */}
              {uTickets.length > 0 && (
                <div className="rounded-2xl border border-indigo-400/30 bg-black/40 p-3 space-y-2">
                  <p className="text-[11px] font-bold text-indigo-200">ইউজারের সাপোর্ট টিকেটসমূহ ({uTickets.length})</p>
                  {uTickets.slice(0, 4).map(t => (
                    <div key={t.id} className="rounded-xl border border-white/10 bg-[#081530] p-2 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <p className="font-bold text-white truncate">{t.subject}</p>
                        <span className="text-[10px] font-bold text-cyan-300">{t.status}</span>
                      </div>
                      <p className="text-[10.5px] text-slate-300 whitespace-pre-wrap">{t.message}</p>
                      {t.attachment_url && (
                        <button
                          type="button"
                          onClick={() => setTicketImagePreview(t.attachment_url)}
                          className="inline-flex items-center gap-1 rounded bg-cyan-500/20 px-2 py-0.5 text-[10px] font-bold text-cyan-200"
                        >
                          <Eye size={11} /> স্ক্রিনশট দেখুন
                        </button>
                      )}
                      {!['resolved', 'closed'].includes(String(t.status || '').toLowerCase()) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleUpdateTicket(t.id, 'resolved', 'আপনার আইডির সমস্যা যাচাই করে সমাধান করা হয়েছে।')}
                          className="w-full rounded-lg bg-emerald-500/25 border border-emerald-400/45 py-1.5 text-[10.5px] font-bold text-emerald-200 hover:bg-emerald-500/35"
                        >
                          টিকেট সমাধান হয়েছে মার্ক করুন ও নোটিফিকেশন পাঠান
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {/* Save Profile & Cash Wallet Footer */}
              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setEditingUser(null)}
                  className="rounded-xl px-3 py-2 text-slate-400 hover:text-white"
                >
                  বন্ধ করুন
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleSaveUserOverride}
                  className="rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 px-4 py-2 font-black text-slate-950 hover:brightness-110"
                >
                  প্রোফাইল ও টাকা সংরক্ষণ করুন
                </button>
              </div>
            </div>
          </div>
          )
        })()}

        {/* =================================================== */}
        {/* USER ACCOUNT RECOVERY (LOGIN / PASSWORD / PIN) MODAL */}
        {/* =================================================== */}
        {recoveringUser && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <form onSubmit={handleRecoverUserAccount} className="w-full max-w-sm rounded-3xl border border-amber-400/45 bg-[#071225] p-5 shadow-2xl space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <div className="flex items-center gap-2">
                  <KeyRound size={16} className="text-amber-300" />
                  <h4 className="font-bold text-white text-sm">অ্যাকাউন্ট রিকভারি ও পাসওয়ার্ড রিসেট</h4>
                </div>
                <button type="button" onClick={() => setRecoveringUser(null)} className="p-1 text-slate-400 hover:text-white">
                  <X size={16} />
                </button>
              </div>

              <div className="rounded-xl border border-white/10 bg-white/5 px-3 py-2">
                <p className="font-bold text-white">{recoveringUser.full_name || 'সদস্য'}</p>
                <p className="text-[11px] font-mono text-cyan-300">{recoveringUser.phone || recoveringUser.id}</p>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">নতুন লগইন পাসওয়ার্ড (ঐচ্ছিক, কমপক্ষে ৮ অক্ষর)</label>
                <input
                  type="text"
                  value={recoverNewPassword}
                  onChange={e => setRecoverNewPassword(e.target.value)}
                  placeholder="যেমন: HatKhoroch2026 (না বদলালে ফাঁকা রাখুন)"
                  className="w-full rounded-xl border border-white/15 bg-white/5 p-2.5 text-white font-mono"
                />
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">নতুন ৪-ডিজিট ব্যাকআপ পিন (ঐচ্ছিক)</label>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={recoverNewPin}
                  onChange={e => setRecoverNewPin(normalizePin4(e.target.value))}
                  placeholder="৪ সংখ্যার পিন (যেমন: 4829)"
                  className="w-full rounded-xl border border-white/15 bg-white/5 p-2.5 text-white font-mono tracking-widest"
                />
              </div>

              <div className="space-y-1.5 rounded-xl border border-white/10 bg-black/30 p-2.5">
                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recoverUnlockLockout}
                    onChange={e => setRecoverUnlockLockout(e.target.checked)}
                    className="rounded border-white/20"
                  />
                  <span>ভুল পিনের কারণে হওয়া রিকভারি লক (Lockout) আনলক করুন</span>
                </label>
                <label className="flex items-center gap-2 text-slate-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recoverConfirmAuth}
                    onChange={e => setRecoverConfirmAuth(e.target.checked)}
                    className="rounded border-white/20"
                  />
                  <span>অ্যাকাউন্ট ভেরিফিকেশন ও লগইন সচল নিশ্চিত করুন</span>
                </label>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">নোট (ঐচ্ছিক)</label>
                <input
                  type="text"
                  value={recoverNote}
                  onChange={e => setRecoverNote(e.target.value)}
                  placeholder="সাপোর্ট টিকেট অনুযায়ী সমাধান"
                  className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-white/10">
                <button
                  type="button"
                  onClick={() => setRecoveringUser(null)}
                  className="rounded-xl px-3 py-2 text-slate-400 hover:text-white"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={recoverBusy}
                  className="rounded-xl bg-amber-400 px-4 py-2 font-black text-slate-950 hover:bg-amber-300 disabled:opacity-50"
                >
                  {recoverBusy ? 'সংরক্ষণ হচ্ছে…' : 'রিকভারি সম্পন্ন করুন'}
                </button>
              </div>
            </form>
          </div>
        )}

        {/* =================================================== */}
        {/* SUPPORT ATTACHMENT LIGHTBOX MODAL                   */}
        {/* =================================================== */}
        {ticketImagePreview && (
          <div
            onClick={() => setTicketImagePreview(null)}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-md"
          >
            <div className="relative max-w-lg w-full rounded-2xl border border-cyan-400/50 bg-[#040f25] p-2" onClick={e => e.stopPropagation()}>
              <button
                type="button"
                onClick={() => setTicketImagePreview(null)}
                className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-slate-900/90 text-white border border-white/20"
              >
                <X size={16} />
              </button>
              <img src={ticketImagePreview} alt="Attachment Full View" className="w-full max-h-[80vh] object-contain rounded-xl" />
            </div>
          </div>
        )}

        {/* =================================================== */}
        {/* DELETE CAMPAIGN CONFIRMATION MODAL                  */}
        {/* =================================================== */}
        {campaignToDelete && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="w-full max-w-xs rounded-3xl border border-rose-500/40 bg-[#071225] p-5 shadow-2xl space-y-3 text-center text-xs">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-500/20 text-rose-400">
                <Trash2 size={24} />
              </div>
              <h4 className="text-sm font-bold text-white">ক্যাম্পেইনটি মুছে ফেলতে চান?</h4>
              <p className="text-slate-300 text-[11px]">
                এই ক্যাম্পেইনটি এবং এর সকল ডাটা স্থায়ীভাবে ডিলিট হয়ে যাবে।
              </p>
              <div className="grid grid-cols-2 gap-2 pt-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setCampaignToDelete(null)}
                  className="rounded-xl border border-white/10 py-2 font-semibold text-slate-300 hover:bg-white/5 active:scale-95 transition-all cursor-pointer"
                >
                  না, বাতিল
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleDeleteCampaign(campaignToDelete.id)}
                  className="rounded-xl bg-rose-500 py-2 font-bold text-white hover:bg-rose-400 active:scale-95 transition-all disabled:opacity-60 cursor-pointer"
                >
                  {campActionBusyId === `delete:${campaignToDelete.id}` ? 'ডিলিট হচ্ছে…' : 'হ্যাঁ, ডিলিট'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Deposit Reject Modal */}
        {reviewingDeposit && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-3xl border border-rose-500/30 bg-[#0d1b3e] p-5 shadow-2xl text-xs space-y-3">
              <div className="flex items-center justify-between border-b border-white/10 pb-2">
                <h4 className="font-bold text-rose-300">ডিপোজিট অনুরোধ বাতিল করুন</h4>
                <button onClick={() => setReviewingDeposit(null)} className="text-slate-400 hover:text-white">
                  <X size={16} />
                </button>
              </div>
              <p className="text-slate-300">
                ইউজারের ৳{Number(reviewingDeposit.amount_paisa || 0) / 100} ({reviewingDeposit.provider}) ডিপোজিট অনুরোধ বাতিলের কারণ লিখুন:
              </p>
              <textarea
                value={depositRejectNote}
                onChange={e => setDepositRejectNote(e.target.value)}
                placeholder="বাতিলের কারণ লিখুন…"
                className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white text-xs focus:border-rose-400 focus:outline-none"
                rows={3}
              />
              <div className="flex gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setReviewingDeposit(null)}
                  className="flex-1 rounded-xl bg-white/10 py-2 font-bold text-slate-300 hover:bg-white/15 transition"
                >
                  ফিরে যান
                </button>
                <button
                  type="button"
                  onClick={() => void handleReviewDeposit(reviewingDeposit.id, false, depositRejectNote)}
                  disabled={busy}
                  className="flex-1 rounded-xl bg-rose-600 py-2 font-bold text-white hover:bg-rose-500 transition shadow-md"
                >
                  বাতিল নিশ্চিত করুন
                </button>
              </div>
            </div>
          </div>
        )}

        {/* CAMPAIGN CREATE / EDIT MODAL (Dual Mode: Cash Auto-Split Pool vs Gift/Product Mode + Past Archive) */}
        {editingCampaign && (() => {
          const allocatedCashSum = campPrizes
            .slice(0, campWinnersCount)
            .reduce((acc, s) => acc + Math.max(0, Number(s.amount || 0)), 0)
          const poolTargetTaka = Math.max(0, Number(campTotalPoolTaka || 0))
          return (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
              <form onSubmit={handleSaveCampaign} className="w-full max-w-lg max-h-[90vh] overflow-y-auto rounded-3xl border border-cyan-500/35 bg-[#071225] p-5 shadow-2xl space-y-3 text-xs">
                <div className="flex items-center justify-between border-b border-white/10 pb-2 sticky top-0 bg-[#071225] z-10">
                  <h4 className="font-bold text-white text-sm">
                    {editingCampaign.id
                      ? 'ক্যাম্পেইন সংশোধন'
                      : campLifecycle === 'past'
                        ? 'পূর্বের সম্পন্ন ক্যাম্পেইন যোগ করুন'
                        : 'নতুন মেগা ক্যাম্পেইন তৈরি'}
                  </h4>
                  <button type="button" onClick={() => setEditingCampaign(null)} className="text-slate-400 hover:text-white"><X size={16} /></button>
                </div>

                {/* 1. Lifecycle Switcher: Live/Upcoming vs Past Record */}
                <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-white/10 bg-[#040c1b] p-1">
                  <button
                    type="button"
                    onClick={() => setCampLifecycle('live')}
                    className={`rounded-xl py-2 text-[11px] font-black transition ${
                      campLifecycle === 'live'
                        ? 'bg-cyan-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    🚀 চলমান / আসন্ন ক্যাম্পেইন
                  </button>
                  <button
                    type="button"
                    onClick={() => setCampLifecycle('past')}
                    className={`rounded-xl py-2 text-[11px] font-black transition ${
                      campLifecycle === 'past'
                        ? 'bg-purple-400 text-slate-950'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    📜 আগে হয়ে যাওয়া ক্যাম্পেইন
                  </button>
                </div>

                {/* 2. Prize Mode Filter: Cash Pool vs Gift/Product Mode */}
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-amber-300">পুরস্কার সিস্টেম ফিল্টার নির্বাচন করুন:</label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCampPrizeMode('cash')}
                      className={`rounded-2xl border p-2.5 text-left transition ${
                        campPrizeMode === 'cash'
                          ? 'border-emerald-400 bg-emerald-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300'
                      }`}
                    >
                      <p className="font-black text-xs">💵 নগদ টাকা পুল</p>
                      <p className="text-[10px] text-slate-300 mt-0.5">মোট টাকা দিন, বিজয়ীদের মাঝে অটো ভাগ হয়ে যাবে</p>
                    </button>
                    <button
                      type="button"
                      onClick={() => setCampPrizeMode('gift')}
                      className={`rounded-2xl border p-2.5 text-left transition ${
                        campPrizeMode === 'gift'
                          ? 'border-purple-400 bg-purple-500/20 text-white'
                          : 'border-white/10 bg-white/5 text-slate-300'
                      }`}
                    >
                      <p className="font-black text-xs">🎁 গিফট / পণ্য পুরস্কার</p>
                      <p className="text-[10px] text-slate-300 mt-0.5">পণ্যের ছবি ও বিবরণ দিন, বিজয়ী ঠিকানা দেবেন</p>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">ক্যাম্পেইন নম্বর (#)</label>
                    <input
                      type="number"
                      min={1}
                      required
                      value={campNumber}
                      onChange={e => setCampNumber(e.target.value)}
                      className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">ক্যাম্পেইনের ধরন</label>
                    <select
                      value={campType}
                      onChange={e => setCampType(e.target.value as any)}
                      className="w-full rounded-xl border border-white/10 bg-[#0d1b3e] p-2.5 text-white"
                    >
                      <option value="monthly">মাসিক</option>
                      <option value="special">স্পেশাল / মেগা</option>
                      <option value="yearly">বাৎসরিক</option>
                      <option value="custom">কাস্টম</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">শিরোনাম</label>
                  <input
                    type="text"
                    required
                    value={campTitle}
                    onChange={e => setCampTitle(e.target.value)}
                    placeholder="মেগা রেফারেল ক্যাম্পেইন"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 font-semibold mb-1">বিবরণ</label>
                  <textarea
                    rows={2}
                    value={campDesc}
                    onChange={e => setCampDesc(e.target.value)}
                    placeholder="সবার সম্মিলিত টার্গেট পূরণ করুন এবং শীর্ষ বিজয়ী হন..."
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2.5 text-white"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-cyan-300 font-semibold mb-1">টার্গেট অ্যাক্টিভ রেফার</label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={campTargetRefs}
                      onChange={e => setCampTargetRefs(e.target.value)}
                      placeholder="1000"
                      className="w-full rounded-xl border border-cyan-400/30 bg-cyan-500/10 p-2.5 text-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-amber-300 font-semibold mb-1">মোট বিজয়ীর সংখ্যা (N)</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      required
                      value={campWinnersCount}
                      onChange={e => handleWinnerCountChange(Number(e.target.value))}
                      className="w-full rounded-xl border border-amber-400/30 bg-amber-500/10 p-2.5 text-white font-bold"
                    />
                  </div>
                </div>

                {campLifecycle === 'past' && (
                  <div>
                    <label className="block text-emerald-300 font-semibold mb-1">অর্জিত অ্যাক্টিভ রেফার সংখ্যা</label>
                    <input
                      type="number"
                      min={0}
                      value={campAchievedRefs}
                      onChange={e => setCampAchievedRefs(e.target.value)}
                      className="w-full rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-2.5 text-white font-bold"
                    />
                  </div>
                )}

                {/* Quick Winner Count Presets */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[10px] text-slate-400">দ্রুত বিজয়ী সেট:</span>
                  {[3, 5, 7, 10, 15].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => handleWinnerCountChange(preset)}
                      className={`rounded-lg px-2 py-1 text-[10px] font-bold border transition ${
                        campWinnersCount === preset
                          ? 'border-amber-400 bg-amber-400 text-slate-950'
                          : 'border-white/10 bg-white/5 text-slate-300 hover:border-amber-400/40'
                      }`}
                    >
                      {preset} জন
                    </button>
                  ))}
                </div>

                {/* Launch Date & Optional End Condition */}
                <div className="space-y-2 rounded-2xl border border-white/10 bg-[#040e21] p-3">
                  <div>
                    <label className="block text-cyan-200 font-semibold mb-1">
                      কবে শুরু হবে (ভবিষ্যতের তারিখ দিলে ইউজাররা আসন্ন হিসেবে দেখতে পাবেন)
                    </label>
                    <input
                      type="datetime-local"
                      value={campStart}
                      onChange={e => setCampStart(e.target.value)}
                      className="w-full rounded-xl border border-white/15 bg-white/5 p-2 text-white"
                    />
                  </div>

                  <div>
                    <label className="block text-slate-300 font-semibold mb-1">শেষ হওয়ার নিয়ম (শেষ তারিখ বাধ্যতামূলক নয়)</label>
                    <select
                      value={campEndMode}
                      onChange={e => setCampEndMode(e.target.value as any)}
                      className="w-full rounded-xl border border-white/15 bg-[#0d1b3e] p-2 text-white"
                    >
                      <option value="target_only">শুধু টার্গেট পূরণ হলে শেষ (কোনো শেষ তারিখ নেই)</option>
                      <option value="time_and_target">টার্গেট অথবা নির্ধারিত তারিখ — যেকোনো একটি আগে পূর্ণ হলে</option>
                      <option value="time_only">নির্ধারিত শেষ তারিখেই শেষ</option>
                    </select>
                  </div>

                  {(campEndMode !== 'target_only' || campLifecycle === 'past') && (
                    <div>
                      <label className="block text-slate-300 mb-1">
                        {campLifecycle === 'past' ? 'সম্পন্ন হওয়ার তারিখ ও সময়' : 'শেষ হওয়ার তারিখ ও সময়'}
                      </label>
                      <input
                        type="datetime-local"
                        value={campEnd}
                        onChange={e => setCampEnd(e.target.value)}
                        className="w-full rounded-xl border border-white/15 bg-white/5 p-2 text-white"
                      />
                    </div>
                  )}
                </div>

                {/* Mode-Specific Prize Builder */}
                {campPrizeMode === 'cash' ? (
                  <div className="space-y-2.5 rounded-2xl border border-emerald-400/30 bg-emerald-950/20 p-3">
                    <div className="flex flex-wrap items-end justify-between gap-2">
                      <div className="flex-1 min-w-[140px]">
                        <label className="block text-emerald-300 font-bold mb-1">মোট নগদ পুরস্কার পুল (৳)</label>
                        <input
                          type="number"
                          min={0}
                          value={campTotalPoolTaka}
                          onChange={e => {
                            const val = e.target.value
                            setCampTotalPoolTaka(val)
                            applyAutoSplitToPool(val, campWinnersCount, 'weighted')
                          }}
                          placeholder="10000"
                          className="w-full rounded-xl border border-emerald-400/40 bg-black/30 p-2 text-white font-black"
                        />
                      </div>
                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => applyAutoSplitToPool(campTotalPoolTaka, campWinnersCount, 'weighted')}
                          className="rounded-xl border border-emerald-400/40 bg-emerald-500/20 px-2.5 py-2 text-[10px] font-bold text-emerald-200 hover:bg-emerald-500/30"
                        >
                          র‍্যাংক অনুযায়ী ভাগ
                        </button>
                        <button
                          type="button"
                          onClick={() => applyAutoSplitToPool(campTotalPoolTaka, campWinnersCount, 'equal')}
                          className="rounded-xl border border-cyan-400/40 bg-cyan-500/20 px-2.5 py-2 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/30"
                        >
                          সমান ভাগ
                        </button>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[10.5px] px-1">
                      <span className="text-amber-300 font-bold">
                        অটো-ভাগ ({campWinnersCount} জন বিজয়ী — চাইলে কমবেশি এডিট করুন)
                      </span>
                      <span
                        className={`font-black tabular-nums ${
                          poolTargetTaka > 0 && allocatedCashSum !== poolTargetTaka
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                        }`}
                      >
                        বণ্টনকৃত: ৳{allocatedCashSum.toLocaleString('bn-BD')}
                      </span>
                    </div>

                    <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                      {campPrizes.slice(0, campWinnersCount).map((slot, idx) => (
                        <div key={slot.rank} className="grid grid-cols-12 gap-1.5 items-center">
                          <span className="col-span-3 text-[11px] font-bold text-slate-200">
                            {slot.rank === 1 ? '🥇 ১ম' : slot.rank === 2 ? '🥈 ২য়' : slot.rank === 3 ? '🥉 ৩য়' : `#${slot.rank} স্থান`}
                          </span>
                          <input
                            type="number"
                            min={0}
                            value={slot.amount}
                            onChange={e => {
                              const val = e.target.value
                              setCampPrizes(prev => {
                                const updated = prev.map((p, i) => (i === idx ? { ...p, amount: val } : p))
                                const newSum = updated
                                  .slice(0, campWinnersCount)
                                  .reduce((acc, s) => acc + Math.max(0, Number(s.amount || 0)), 0)
                                setCampTotalPoolTaka(String(newSum))
                                return updated
                              })
                            }}
                            placeholder="টাকা (৳)"
                            className="col-span-4 rounded-lg border border-white/15 bg-black/30 p-2 text-white font-bold"
                          />
                          <input
                            type="text"
                            value={slot.label}
                            onChange={e => {
                              const val = e.target.value
                              setCampPrizes(prev => prev.map((p, i) => (i === idx ? { ...p, label: val } : p)))
                            }}
                            placeholder="ঐচ্ছিক লেবেল"
                            className="col-span-5 rounded-lg border border-white/15 bg-black/30 p-2 text-white text-[11px]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-2.5 rounded-2xl border border-purple-400/35 bg-purple-950/20 p-3">
                    <p className="text-[11px] font-bold text-purple-200">
                      প্রতিটি বিজয়ীর জন্য গিফট / পণ্যের ছবি, নাম ও বিস্তারিত সেট করুন ({campWinnersCount} জন):
                    </p>
                    <div className="max-h-64 overflow-y-auto space-y-2.5 pr-1">
                      {campPrizes.slice(0, campWinnersCount).map((slot, idx) => (
                        <div key={slot.rank} className="rounded-xl border border-white/10 bg-black/35 p-2.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-black text-amber-300">
                              {slot.rank === 1 ? '🥇 ১ম বিজয়ী' : slot.rank === 2 ? '🥈 ২য় বিজয়ী' : slot.rank === 3 ? '🥉 ৩য় বিজয়ী' : `#${slot.rank} বিজয়ী`}
                            </span>
                            <label className="cursor-pointer rounded-lg border border-purple-400/40 bg-purple-500/20 px-2.5 py-1 text-[10px] font-bold text-purple-200 hover:bg-purple-500/30 flex items-center gap-1">
                              <Upload size={11} />
                              <span>{campGiftUploadingRank === slot.rank ? 'আপলোড হচ্ছে…' : 'পণ্য ছবি আপলোড'}</span>
                              <input
                                type="file"
                                accept="image/*"
                                className="hidden"
                                onChange={async e => {
                                  const file = e.target.files?.[0]
                                  if (!file) return
                                  setCampGiftUploadingRank(slot.rank)
                                  try {
                                    const res = await processAndUploadImage(file, 'gifts', 900)
                                    setCampPrizes(prev =>
                                      prev.map((p, i) => (i === idx ? { ...p, giftImageUrl: res.url } : p))
                                    )
                                  } catch (err: any) {
                                    setNotice('গিফট ছবি আপলোড ব্যর্থ: ' + err.message)
                                  } finally {
                                    setCampGiftUploadingRank(null)
                                  }
                                }}
                              />
                            </label>
                          </div>

                          <div className="flex items-center gap-2">
                            <div className="h-12 w-12 shrink-0 rounded-xl border border-amber-400/35 bg-[#081633] overflow-hidden flex items-center justify-center">
                              {slot.giftImageUrl ? (
                                <img src={slot.giftImageUrl} alt={slot.giftName || 'Gift'} className="h-full w-full object-cover" />
                              ) : (
                                <Gift size={18} className="text-amber-300" />
                              )}
                            </div>
                            <div className="flex-1 space-y-1.5">
                              <input
                                type="text"
                                value={slot.giftName}
                                onChange={e => {
                                  const val = e.target.value
                                  setCampPrizes(prev => prev.map((p, i) => (i === idx ? { ...p, giftName: val } : p)))
                                }}
                                placeholder="পণ্য/গিফটের নাম (যেমন: স্মার্টফোন, টি-শার্ট, স্মার্ট টিভি)"
                                className="w-full rounded-lg border border-white/15 bg-black/30 px-2.5 py-1.5 text-white font-bold text-[11px]"
                              />
                              <input
                                type="url"
                                value={slot.giftImageUrl}
                                onChange={e => {
                                  const val = e.target.value
                                  setCampPrizes(prev => prev.map((p, i) => (i === idx ? { ...p, giftImageUrl: val } : p)))
                                }}
                                placeholder="অথবা ছবির URL দিন (ঐচ্ছিক)"
                                className="w-full rounded-lg border border-white/10 bg-black/25 px-2.5 py-1 text-slate-300 text-[10px]"
                              />
                            </div>
                          </div>

                          <input
                            type="text"
                            value={slot.giftDescription}
                            onChange={e => {
                              const val = e.target.value
                              setCampPrizes(prev => prev.map((p, i) => (i === idx ? { ...p, giftDescription: val } : p)))
                            }}
                            placeholder="পণ্যের বিবরণ (যেমন: ৮ জিবি র‍্যাম, ফ্রি হোম ডেলিভারি)"
                            className="w-full rounded-lg border border-white/10 bg-black/25 px-2.5 py-1.5 text-white text-[10.5px]"
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-cyan-400 font-bold text-slate-950 hover:bg-cyan-300 transition">
                  {busy ? 'সংরক্ষণ হচ্ছে…' : campLifecycle === 'past' ? 'পূর্বের ক্যাম্পেইন সংরক্ষণ করুন' : 'ক্যাম্পেইন সংরক্ষণ করুন'}
                </button>
              </form>
            </div>
          )
        })()}

        {/* CAMPAIGN WINNER ADD / EDIT MODAL (Supports Cash & Gift Mode + Gift Photo Upload) */}
        {editingWinner && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
            <form onSubmit={handleSaveWinner} className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl border border-amber-400/35 bg-[#071225] p-5 shadow-2xl space-y-3 text-xs">
              <div className="flex items-center justify-between border-b border-white/10 pb-2 sticky top-0 bg-[#071225] z-10">
                <h4 className="font-bold text-amber-300 text-sm flex items-center gap-1.5">
                  <Crown size={16} />
                  <span>{editingWinner.id ? 'বিজয়ীর তথ্য সংশোধন' : 'নতুন ক্যাম্পেইন বিজয়ী যুক্ত করুন'}</span>
                </h4>
                <button type="button" onClick={() => setEditingWinner(null)} className="text-slate-400 hover:text-white"><X size={16} /></button>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">ক্যাম্পেইন নির্বাচন করুন</label>
                <select
                  required
                  value={winnerCampaignId}
                  onChange={e => {
                    const cid = e.target.value
                    setWinnerCampaignId(cid)
                    const chosen = campaigns.find(c => c.id === cid)
                    if (chosen) {
                      setWinnerCampNumber(String(chosen.campaign_number || 1))
                      setWinnerTargetRefs(String(chosen.target_referrals ?? 1000))
                      setWinnerAchievedRefs(String(chosen.achieved_referrals ?? 0))
                      setWinnerPrizeMode(chosen.prize_mode === 'gift' ? 'gift' : 'cash')
                    }
                  }}
                  className="w-full rounded-xl border border-white/10 bg-[#0d1b3e] p-2.5 text-white"
                >
                  {campaigns.map(c => (
                    <option key={c.id} value={c.id}>
                      #{c.campaign_number || 1} — {c.title} ({c.prize_mode === 'gift' ? 'গিফট' : 'নগদ'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-black/30 p-1">
                <button
                  type="button"
                  onClick={() => setWinnerPrizeMode('cash')}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                    winnerPrizeMode === 'cash' ? 'bg-emerald-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  💵 নগদ পুরস্কার
                </button>
                <button
                  type="button"
                  onClick={() => setWinnerPrizeMode('gift')}
                  className={`rounded-lg py-1.5 text-[11px] font-bold transition ${
                    winnerPrizeMode === 'gift' ? 'bg-purple-400 text-slate-950' : 'text-slate-300'
                  }`}
                >
                  🎁 গিফট পুরস্কার
                </button>
              </div>

              <div>
                <label className="block text-slate-300 font-semibold mb-1">নিবন্ধিত ইউজার সিলেক্ট (ঐচ্ছিক)</label>
                <select
                  value={winnerUserId}
                  onChange={e => {
                    const uid = e.target.value
                    setWinnerUserId(uid)
                    if (uid) {
                      const u = userById.get(uid)
                      if (u) {
                        setWinnerName(u.full_name || 'বিজয়ী সদস্য')
                        setWinnerAvatarUrl(u.avatar_url || '')
                      }
                    }
                  }}
                  className="w-full rounded-xl border border-white/10 bg-[#0d1b3e] p-2.5 text-white"
                >
                  <option value="">-- কাস্টম নাম / ম্যানুয়াল বিজয়ী --</option>
                  {users.slice(0, 250).map(u => (
                    <option key={u.id} value={u.id}>
                      {u.full_name || 'সদস্য'} ({u.is_activated ? 'অ্যাক্টিভ' : 'পেন্ডিং'})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center gap-3">
                <div className="h-12 w-12 shrink-0 rounded-full overflow-hidden border-2 border-amber-400/50 bg-[#0d1b3e] flex items-center justify-center font-black text-white">
                  {winnerAvatarUrl ? (
                    <img src={winnerAvatarUrl} alt={winnerName || 'Winner'} className="h-full w-full object-cover" />
                  ) : (
                    (winnerName || 'W').charAt(0).toUpperCase()
                  )}
                </div>
                <div className="flex-1">
                  <label className="block text-slate-300 font-semibold mb-1">বিজয়ীর নাম (পাবলিক ডিসপ্লে)</label>
                  <input
                    type="text"
                    required
                    value={winnerName}
                    onChange={e => setWinnerName(e.target.value)}
                    placeholder="যেমন: মোঃ আরিফুল ইসলাম"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">প্রোফাইল ছবি URL (ঐচ্ছিক)</label>
                <input
                  type="url"
                  value={winnerAvatarUrl}
                  onChange={e => setWinnerAvatarUrl(e.target.value)}
                  placeholder="https://..."
                  className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-amber-300 mb-1">র‍্যাংক (#)</label>
                  <input type="number" min={1} required value={winnerRank} onChange={e => setWinnerRank(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white font-bold" />
                </div>
                <div>
                  <label className="block text-emerald-300 mb-1">অ্যাক্টিভ রেফার</label>
                  <input type="number" min={0} required value={winnerRefCount} onChange={e => setWinnerRefCount(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white font-bold" />
                </div>
                {winnerPrizeMode === 'cash' ? (
                  <div>
                    <label className="block text-cyan-300 mb-1">পুরস্কার (৳)</label>
                    <input type="number" min={0} required value={winnerPrizeTaka} onChange={e => setWinnerPrizeTaka(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white font-bold" />
                  </div>
                ) : (
                  <div>
                    <label className="block text-purple-300 mb-1">ক্লেইম স্ট্যাটাস</label>
                    <select value={winnerClaimStatus} onChange={e => setWinnerClaimStatus(e.target.value as any)} className="w-full rounded-xl border border-white/10 bg-[#0d1b3e] p-2 text-white">
                      <option value="unclaimed">Unclaimed</option>
                      <option value="claimed">Claimed</option>
                      <option value="processing">Processing</option>
                      <option value="shipped">Shipped</option>
                      <option value="delivered">Delivered</option>
                    </select>
                  </div>
                )}
              </div>

              {winnerPrizeMode === 'gift' ? (
                <div className="rounded-2xl border border-purple-400/30 bg-purple-950/20 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-purple-200">গিফটের তথ্য ও ছবি</span>
                    <label className="cursor-pointer rounded-lg border border-purple-400/40 bg-purple-500/20 px-2.5 py-1 text-[10px] font-bold text-purple-200 flex items-center gap-1">
                      <Upload size={11} />
                      <span>{winnerGiftUploading ? 'আপলোড হচ্ছে…' : 'গিফট ছবি আপলোড'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={async e => {
                          const file = e.target.files?.[0]
                          if (!file) return
                          setWinnerGiftUploading(true)
                          try {
                            const res = await processAndUploadImage(file, 'gifts', 900)
                            setWinnerGiftImageUrl(res.url)
                          } catch (err: any) {
                            setNotice('গিফট ছবি আপলোড ব্যর্থ: ' + err.message)
                          } finally {
                            setWinnerGiftUploading(false)
                          }
                        }}
                      />
                    </label>
                  </div>
                  <input
                    type="text"
                    required
                    value={winnerGiftName}
                    onChange={e => setWinnerGiftName(e.target.value)}
                    placeholder="গিফটের নাম (যেমন: স্মার্টফোন / টি-শার্ট)"
                    className="w-full rounded-xl border border-white/10 bg-black/30 p-2 text-white font-bold"
                  />
                  <input
                    type="url"
                    value={winnerGiftImageUrl}
                    onChange={e => setWinnerGiftImageUrl(e.target.value)}
                    placeholder="গিফট ছবি URL"
                    className="w-full rounded-xl border border-white/10 bg-black/30 p-2 text-white"
                  />
                  <input
                    type="text"
                    value={winnerGiftDescription}
                    onChange={e => setWinnerGiftDescription(e.target.value)}
                    placeholder="গিফটের বিস্তারিত বিবরণ"
                    className="w-full rounded-xl border border-white/10 bg-black/30 p-2 text-white"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-slate-300 mb-1">পুরস্কার বিবরণ</label>
                  <input
                    type="text"
                    value={winnerPrizeDesc}
                    onChange={e => setWinnerPrizeDesc(e.target.value)}
                    placeholder="যেমন: ৳৫,০০০ নগদ"
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white"
                  />
                </div>
              )}

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-slate-400 mb-1">ক্যাম্পেইন #</label>
                  <input type="number" min={1} value={winnerCampNumber} onChange={e => setWinnerCampNumber(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">টার্গেট</label>
                  <input type="number" min={0} value={winnerTargetRefs} onChange={e => setWinnerTargetRefs(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white" />
                </div>
                <div>
                  <label className="block text-slate-400 mb-1">অর্জিত</label>
                  <input type="number" min={0} value={winnerAchievedRefs} onChange={e => setWinnerAchievedRefs(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white" />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-300 mb-1">বিজয়ের তারিখ ও সময়</label>
                  <input type="datetime-local" value={winnerWonAt} onChange={e => setWinnerWonAt(e.target.value)} className="w-full rounded-xl border border-white/10 bg-white/5 p-2 text-white" />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">স্ট্যাটাস</label>
                  <select value={winnerPayoutStatus} onChange={e => setWinnerPayoutStatus(e.target.value as any)} className="w-full rounded-xl border border-white/10 bg-[#0d1b3e] p-2 text-white">
                    <option value="delivered">Delivered (প্রদত্ত)</option>
                    <option value="paid">Paid (পেইড)</option>
                    <option value="pending">Pending (বাকি)</option>
                  </select>
                </div>
              </div>

              <button type="submit" disabled={busy} className="w-full py-2.5 rounded-xl bg-amber-400 font-black text-slate-950 hover:bg-amber-300 transition">
                {busy ? 'সংরক্ষণ হচ্ছে…' : 'বিজয়ীর তথ্য সংরক্ষণ করুন'}
              </button>
            </form>
          </div>
        )}

      </div>
    </div>
  )
}
