export interface WithdrawalBreakdown {
  requestedPaisa: number
  commissionPercent: number
  cashoutChargePerThousand: number
  platformCommissionPaisa: number
  afterCommissionPaisa: number
  cashoutChargePaisa: number
  totalDeductionPaisa: number
  netReceivablePaisa: number
}

/**
 * Shared exact paisa calculation matching Supabase `request_withdrawal()` RPC:
 * 1. Platform commission = floor(requestedPaisa * commissionPercent / 100)
 * 2. Remaining after commission = requestedPaisa - platformCommissionPaisa
 * 3. Cashout charge (bKash/Nagad/Rocket) = round(requestedPaisa * cashoutChargePerThousand / 1000)
 * 4. Total deduction = platformCommissionPaisa + cashoutChargePaisa
 * 5. Net receivable = requestedPaisa - totalDeductionPaisa
 */
export function calculateWithdrawalBreakdown(
  requestedPaisa: number,
  commissionPercent = 25,
  cashoutChargePerThousand = 18.5
): WithdrawalBreakdown {
  const safeRequested = Math.max(0, Math.round(Number(requestedPaisa) || 0))
  const safeCommPct = Math.min(100, Math.max(0, Number(commissionPercent) || 0))
  const safeCashRate = Math.max(0, Number(cashoutChargePerThousand) || 0)

  const platformCommissionPaisa = Math.floor((safeRequested * safeCommPct) / 100)
  const afterCommissionPaisa = Math.max(0, safeRequested - platformCommissionPaisa)
  const cashoutChargePaisa = Math.round((safeRequested * safeCashRate) / 1000)
  const totalDeductionPaisa = platformCommissionPaisa + cashoutChargePaisa
  const netReceivablePaisa = Math.max(0, safeRequested - totalDeductionPaisa)

  return {
    requestedPaisa: safeRequested,
    commissionPercent: safeCommPct,
    cashoutChargePerThousand: safeCashRate,
    platformCommissionPaisa,
    afterCommissionPaisa,
    cashoutChargePaisa,
    totalDeductionPaisa,
    netReceivablePaisa,
  }
}

export interface StoredWithdrawalBreakdown {
  requestedPaisa: number
  platformCommissionPaisa: number
  cashoutChargePaisa: number
  totalDeductionPaisa: number
  netReceivablePaisa: number
}

export function getStoredWithdrawalBreakdown(row: Record<string, any>): StoredWithdrawalBreakdown {
  const netPaisa = Number(row?.net_amount ?? row?.amount ?? 0)
  const totalTax = Number(row?.tax_deduction ?? row?.admin_fee ?? 0)
  const cashoutCharge = Number(row?.cashout_charge_paisa ?? 0)
  const platformCommission =
    row?.platform_commission_paisa !== undefined && row?.platform_commission_paisa !== null
      ? Number(row.platform_commission_paisa)
      : Math.max(0, totalTax - cashoutCharge)
  const requestedPaisa = Number(row?.requested_amount ?? netPaisa + totalTax)
  const totalDeductionPaisa = Math.max(totalTax, platformCommission + cashoutCharge)

  return {
    requestedPaisa,
    platformCommissionPaisa: platformCommission,
    cashoutChargePaisa: cashoutCharge,
    totalDeductionPaisa,
    netReceivablePaisa: netPaisa,
  }
}
