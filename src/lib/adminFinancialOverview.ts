import { getStoredWithdrawalBreakdown } from './withdrawalMath'

export interface AdminLiveFinancialMetrics {
  approvedAddMoneyPaisa: number
  paidWithdrawalPaisa: number
  businessCashRemainingPaisa: number
  walletBonusBalancePaisa: number
  pendingWithdrawalLiabilityPaisa: number
  withdrawableBonusLiabilityPaisa: number
  remainingBusinessFundPaisa: number
  withdrawalCommissionIncomePaisa: number
  activationCommissionIncomePaisa: number
  coinPointSalesIncomePaisa: number
  totalUsers: number
  totalActiveUsers: number
  computedAt: string
  source: 'rpc' | 'fallback'
}

export function mapRpcToFinancialMetrics(raw: Record<string, any>): AdminLiveFinancialMetrics {
  const approvedAddMoneyPaisa = Math.max(0, Math.round(Number(raw?.approved_add_money_paisa ?? 0)))
  const paidWithdrawalPaisa = Math.max(0, Math.round(Number(raw?.paid_withdrawal_paisa ?? 0)))
  const businessCashRemainingPaisa =
    raw?.business_cash_remaining_paisa !== undefined && raw?.business_cash_remaining_paisa !== null
      ? Math.round(Number(raw.business_cash_remaining_paisa))
      : approvedAddMoneyPaisa - paidWithdrawalPaisa
  const walletBonusBalancePaisa = Math.max(0, Math.round(Number(raw?.wallet_bonus_balance_paisa ?? 0)))
  const pendingWithdrawalLiabilityPaisa = Math.max(0, Math.round(Number(raw?.pending_withdrawal_liability_paisa ?? 0)))
  const withdrawableBonusLiabilityPaisa =
    raw?.withdrawable_bonus_liability_paisa !== undefined && raw?.withdrawable_bonus_liability_paisa !== null
      ? Math.max(0, Math.round(Number(raw.withdrawable_bonus_liability_paisa)))
      : walletBonusBalancePaisa + pendingWithdrawalLiabilityPaisa
  const remainingBusinessFundPaisa =
    raw?.remaining_business_fund_paisa !== undefined && raw?.remaining_business_fund_paisa !== null
      ? Math.round(Number(raw.remaining_business_fund_paisa))
      : businessCashRemainingPaisa - withdrawableBonusLiabilityPaisa

  return {
    approvedAddMoneyPaisa,
    paidWithdrawalPaisa,
    businessCashRemainingPaisa,
    walletBonusBalancePaisa,
    pendingWithdrawalLiabilityPaisa,
    withdrawableBonusLiabilityPaisa,
    remainingBusinessFundPaisa,
    withdrawalCommissionIncomePaisa: Math.max(0, Math.round(Number(raw?.withdrawal_commission_income_paisa ?? 0))),
    activationCommissionIncomePaisa: Math.max(0, Math.round(Number(raw?.activation_commission_income_paisa ?? 0))),
    coinPointSalesIncomePaisa: Math.max(0, Math.round(Number(raw?.coin_point_sales_income_paisa ?? 0))),
    totalUsers: Math.max(0, Math.round(Number(raw?.total_users ?? 0))),
    totalActiveUsers: Math.max(0, Math.round(Number(raw?.total_active_users ?? 0))),
    computedAt: String(raw?.computed_at || new Date().toISOString()),
    source: 'rpc',
  }
}

export interface FallbackFinancialInputs {
  deposits: Array<Record<string, any>>
  withdrawals: Array<Record<string, any>>
  wallets: Array<Record<string, any>>
  users: Array<Record<string, any>>
  activations: Array<Record<string, any>>
  commissions: Array<Record<string, any>>
  ledger: Array<Record<string, any>>
}

const PAID_WITHDRAWAL_STATUSES = new Set(['paid', 'completed'])
const PENDING_WITHDRAWAL_STATUSES = new Set(['requested', 'under_review', 'approved', 'processing'])
const CREDITED_COMMISSION_STATUSES = new Set(['credited', 'paid', 'approved', 'completed'])

export function computeFallbackFinancialOverview(input: FallbackFinancialInputs): AdminLiveFinancialMetrics {
  const nonAdminIds = new Set<string>()
  let totalUsers = 0
  let totalActiveUsers = 0

  for (const u of input.users || []) {
    const role = String(u?.role || 'user').toLowerCase()
    if (role === 'admin') continue
    if (u?.id) nonAdminIds.add(String(u.id))
    totalUsers += 1
    if (Boolean(u?.is_activated) && !Boolean(u?.is_banned)) {
      totalActiveUsers += 1
    }
  }

  let approvedAddMoneyPaisa = 0
  for (const d of input.deposits || []) {
    if (String(d?.status || '').toLowerCase() === 'approved') {
      approvedAddMoneyPaisa += Math.max(0, Math.round(Number(d?.amount_paisa ?? 0)))
    }
  }

  let paidWithdrawalPaisa = 0
  let pendingWithdrawalLiabilityPaisa = 0
  let withdrawalCommissionIncomePaisa = 0
  for (const w of input.withdrawals || []) {
    const status = String(w?.status || '').toLowerCase()
    const wb = getStoredWithdrawalBreakdown(w)
    const netPaisa = Math.max(0, Math.round(wb.netReceivablePaisa || Number(w?.amount ?? 0)))
    if (PAID_WITHDRAWAL_STATUSES.has(status)) {
      paidWithdrawalPaisa += netPaisa
      withdrawalCommissionIncomePaisa += Math.max(0, Math.round(wb.platformCommissionPaisa))
    } else if (PENDING_WITHDRAWAL_STATUSES.has(status)) {
      pendingWithdrawalLiabilityPaisa += netPaisa
    }
  }

  let walletBonusBalancePaisa = 0
  for (const w of input.wallets || []) {
    const uid = String(w?.user_id || '')
    if (uid && input.users.length > 0 && !nonAdminIds.has(uid)) {
      const matchedUser = input.users.find((u) => String(u?.id || '') === uid)
      if (matchedUser && String(matchedUser.role || 'user').toLowerCase() === 'admin') {
        continue
      }
    }
    const referBal = Number(w?.refer_balance ?? 0)
    const activeBal = Number(w?.active_balance ?? 0)
    const availBal = Number(w?.available_balance ?? 0)
    if (referBal > 0) {
      walletBonusBalancePaisa += Math.round(referBal)
    } else if (availBal > activeBal) {
      walletBonusBalancePaisa += Math.max(0, Math.round(availBal - activeBal))
    }
  }

  const activationLedgerByUser = new Map<string, number>()
  let coinPointSalesIncomePaisa = 0
  for (const row of input.ledger || []) {
    const txType = String(row?.transaction_type || '').toLowerCase()
    const amount = Number(row?.amount ?? 0)
    if (txType === 'activation' && amount < 0 && row?.user_id) {
      const uid = String(row.user_id)
      activationLedgerByUser.set(uid, (activationLedgerByUser.get(uid) || 0) + Math.abs(Math.round(amount)))
    } else if (txType === 'point_purchase' && amount < 0) {
      coinPointSalesIncomePaisa += Math.abs(Math.round(amount))
    }
  }

  const activationReqByUser = new Map<string, number>()
  for (const act of input.activations || []) {
    if (String(act?.status || '').toLowerCase() === 'approved' && act?.user_id) {
      const uid = String(act.user_id)
      const fee = Math.max(0, Math.round(Number(act?.fee_amount ?? 0)))
      activationReqByUser.set(uid, Math.max(activationReqByUser.get(uid) || 0, fee))
    }
  }

  const referralCommByUser = new Map<string, number>()
  for (const c of input.commissions || []) {
    if (CREDITED_COMMISSION_STATUSES.has(String(c?.status || '').toLowerCase()) && c?.referred_id) {
      const uid = String(c.referred_id)
      referralCommByUser.set(uid, (referralCommByUser.get(uid) || 0) + Math.max(0, Math.round(Number(c?.amount ?? 0))))
    }
  }

  const paidActivatedUserIds = new Set<string>([
    ...activationLedgerByUser.keys(),
    ...activationReqByUser.keys(),
  ])
  let activationCommissionIncomePaisa = 0
  for (const uid of paidActivatedUserIds) {
    const ledgerFee = activationLedgerByUser.get(uid) || 0
    const reqFee = activationReqByUser.get(uid) || 0
    const grossFee = ledgerFee > 0 ? ledgerFee : reqFee
    const commPaid = referralCommByUser.get(uid) || 0
    activationCommissionIncomePaisa += Math.max(0, grossFee - commPaid)
  }

  const businessCashRemainingPaisa = approvedAddMoneyPaisa - paidWithdrawalPaisa
  const withdrawableBonusLiabilityPaisa = walletBonusBalancePaisa + pendingWithdrawalLiabilityPaisa
  const remainingBusinessFundPaisa = businessCashRemainingPaisa - withdrawableBonusLiabilityPaisa

  return {
    approvedAddMoneyPaisa,
    paidWithdrawalPaisa,
    businessCashRemainingPaisa,
    walletBonusBalancePaisa,
    pendingWithdrawalLiabilityPaisa,
    withdrawableBonusLiabilityPaisa,
    remainingBusinessFundPaisa,
    withdrawalCommissionIncomePaisa,
    activationCommissionIncomePaisa,
    coinPointSalesIncomePaisa,
    totalUsers,
    totalActiveUsers,
    computedAt: new Date().toISOString(),
    source: 'fallback',
  }
}

export function formatTakaUI(paisa: number): string {
  const num = Number(paisa || 0)
  const isNeg = num < 0
  const formatted = (Math.abs(num) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `${isNeg ? '-' : ''}৳${formatted}`
}

export function formatReportTaka(paisa: number): string {
  const num = Number(paisa || 0)
  const isNeg = num < 0
  const formatted = (Math.abs(num) / 100).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })
  return `${isNeg ? '-' : ''}৳${formatted}`
}

export function formatLastUpdatedTimestamp(iso: string | null | undefined): string {
  if (!iso) return 'এইমাত্র'
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return 'এইমাত্র'
  return dt.toLocaleString('bn-BD', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  })
}

export function buildFinancialReportText(metrics: AdminLiveFinancialMetrics, lastUpdatedText?: string): string {
  const updatedLine = lastUpdatedText || formatLastUpdatedTimestamp(metrics.computedAt)
  return [
    'হাত খরচ — ব্যবসার লাইভ আর্থিক রিপোর্ট',
    '',
    `মোট টাকা এসেছে: ${formatReportTaka(metrics.approvedAddMoneyPaisa)}`,
    `মোট টাকা দিয়েছি: ${formatReportTaka(metrics.paidWithdrawalPaisa)}`,
    `ব্যবসার হাতে বর্তমানে টাকা আছে: ${formatReportTaka(metrics.businessCashRemainingPaisa)}`,
    '',
    `ইউজারদের এখনো দিতে হবে: ${formatReportTaka(metrics.withdrawableBonusLiabilityPaisa)}`,
    '',
    `সব পাওনা পরিশোধের পর আমার হাতে থাকবে: ${formatReportTaka(metrics.remainingBusinessFundPaisa)}`,
    '',
    `উইথড্র থেকে কমিশন আয়: ${formatReportTaka(metrics.withdrawalCommissionIncomePaisa)}`,
    `অ্যাকাউন্ট অ্যাক্টিভেশন থেকে কমিশন আয়: ${formatReportTaka(metrics.activationCommissionIncomePaisa)}`,
    `পয়েন্ট/কয়েন বিক্রি থেকে আয়: ${formatReportTaka(metrics.coinPointSalesIncomePaisa)}`,
    '',
    `মোট ইউজার: ${metrics.totalUsers.toLocaleString('en-US')} জন`,
    `মোট অ্যাক্টিভ ইউজার: ${metrics.totalActiveUsers.toLocaleString('en-US')} জন`,
    '',
    `সর্বশেষ আপডেট: ${updatedLine}`,
  ].join('\n')
}
