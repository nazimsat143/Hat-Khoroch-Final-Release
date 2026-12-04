import { useEffect, useState, useCallback } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { 
  ArrowLeft, Home as HomeIcon, Zap, ArrowUp, Send, 
  RotateCw, CheckCircle2, Clock3, AlertCircle, Copy, Check, X,
  Wallet as WalletIcon, Gift, ShieldAlert, ChevronRight
} from 'lucide-react'
import Layout from '../components/common/Layout'
import NotificationBellButton from '../components/common/NotificationBellButton'
import { useAuth } from '../context/AuthContext'
import { useAppSettings } from '../context/AppSettingsContext'
import { supabase } from '../lib/supabase'
import ActivationModal from '../components/common/ActivationModal'
import { calculateWithdrawalBreakdown, getStoredWithdrawalBreakdown } from '../lib/withdrawalMath'
import { getUserWalletSyncChannel } from '../lib/walletSync'
import { SOFT_DATA_REFRESH_EVENT } from '../lib/globalRefresh'
import { formatDepositErrorMessage, validateDepositSubmission } from '../lib/depositUtils'
import type { PaymentAccount, Wallet as WalletType, WithdrawalRequest } from '../types'

const providers = ['bKash', 'Nagad', 'Rocket'] as const
type Provider = typeof providers[number]

function getProviderNumber(prov: Provider, acct?: PaymentAccount | null): string {
  if (!acct) return ''
  if (prov === 'bKash') return acct.bkash_number || (acct.provider === 'bKash' ? acct.account_number : '') || ''
  if (prov === 'Nagad') return acct.nagad_number || (acct.provider === 'Nagad' ? acct.account_number : '') || ''
  return acct.rocket_number || (acct.provider === 'Rocket' ? acct.account_number : '') || ''
}

const formatTaka = (paisa: number) => {
  const taka = (Number(paisa) || 0) / 100
  return `৳${taka.toFixed(2)}`
}

export default function Wallet() {
  const { user, profile, refreshProfile } = useAuth()
  const { settings, businessSettings } = useAppSettings()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  // Balance states
  const [activeBalancePaisa, setActiveBalancePaisa] = useState(0)
  const [referBalancePaisa, setReferBalancePaisa] = useState(0)
  const [wallet, setWallet] = useState<WalletType>({ 
    user_id: user?.id || '', 
    available_balance: 0, 
    pending_balance: 0, 
    lifetime_earnings: 0 
  })

  // Business settings synced from AppSettingsContext
  const [minimumWithdrawal, setMinimumWithdrawal] = useState(
    Math.round((businessSettings.minimum_withdrawal_paisa || 10000) / 100)
  )
  const [withdrawalCommissionPercent, setWithdrawalCommissionPercent] = useState(
    Number(businessSettings.withdrawal_commission_percent ?? 25)
  )
  const [cashoutChargePerThousand, setCashoutChargePerThousand] = useState(
    Number(businessSettings.cashout_charge_per_thousand ?? 18.5)
  )
  const [gatewayNumbers, setGatewayNumbers] = useState<Record<string, string>>({
    bKash: settings.deposit_bkash_number || settings.bkash_number || '01717234567',
    Nagad: settings.deposit_nagad_number || settings.nagad_number || '01817234567',
    Rocket: settings.deposit_rocket_number || settings.rocket_number || '01917234567'
  })

  // Interaction states
  const [selectedAddProvider, setSelectedAddProvider] = useState<Provider>('bKash')
  const [selectedWithdrawProvider, setSelectedWithdrawProvider] = useState<Provider>('bKash')
  const [withdrawProviderInitialized, setWithdrawProviderInitialized] = useState(false)
  const [withdrawAmount, setWithdrawAmount] = useState('')
  const [savedPayment, setSavedPayment] = useState<PaymentAccount | null>(null)
  const [savingPayment, setSavingPayment] = useState(false)
  const [depositRequests, setDepositRequests] = useState<any[]>([])
  const [withdrawalRequests, setWithdrawalRequests] = useState<WithdrawalRequest[]>([])
  const [txs, setTxs] = useState<any[]>([])
  const [notice, setNotice] = useState<{ text: string; isError: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const [showActivationModal, setShowActivationModal] = useState(false)
  const [showAddMoneyModal, setShowAddMoneyModal] = useState(false)
  const [showSetPaymentModal, setShowSetPaymentModal] = useState(false)
  const [copiedNumber, setCopiedNumber] = useState(false)
  const [walletTab, setWalletTab] = useState<'withdraw' | 'deposit' | 'history'>('withdraw')
  const [showRulesInfo, setShowRulesInfo] = useState(false)
  const [userCurrentLevel, setUserCurrentLevel] = useState(0)

  // Deposit Form State (inside Add Money modal)
  const [depositSenderNumber, setDepositSenderNumber] = useState('')
  const [depositAmount, setDepositAmount] = useState('')
  const [depositTrxId, setDepositTrxId] = useState('')
  const [depositBusy, setDepositBusy] = useState(false)
  const [depositModalError, setDepositModalError] = useState<string | null>(null)

  // Save payment number modal state
  const [newPayNumber, setNewPayNumber] = useState('')

  const isActivated = Boolean(profile?.is_activated)
  const activationFeePaisa = businessSettings.activation_fee_paisa || 10000
  const activationFeeTaka = Math.round(activationFeePaisa / 100)

  // Load backend data
  const loadWalletData = useCallback(async () => {
    // Check cached gateway numbers
    try {
      const cached = localStorage.getItem('hat_khoroch_support_settings')
      if (cached) {
        const parsed = JSON.parse(cached)
        setGatewayNumbers({
          bKash: parsed.deposit_bkash_number || parsed.bkash_number || '01717234567',
          Nagad: parsed.deposit_nagad_number || parsed.nagad_number || '01817234567',
          Rocket: parsed.deposit_rocket_number || parsed.rocket_number || '01917234567'
        })
      }
    } catch {
      // ignore
    }

    if (!supabase || !user) {
      setActiveBalancePaisa(0)
      setReferBalancePaisa(0)
      setTxs([])
      return
    }

    try {
      const [wRes, payRes, depRes, commRes, withRes, busRes, gateRes, ledgerRes, lvlRes] = await Promise.all([
        supabase.from('wallets').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('payment_accounts').select('*').eq('user_id', user.id).maybeSingle(),
        supabase.from('deposit_requests').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('referral_commissions').select('amount, status').eq('referrer_id', user.id),
        supabase.from('withdrawal_requests').select('*').eq('user_id', user.id).order('created_at', { ascending: false }),
        supabase.from('app_business_settings').select('minimum_withdrawal_paisa,withdrawal_commission_percent,cashout_charge_per_thousand').eq('id', 'primary').maybeSingle(),
        supabase.from('support_settings').select('bkash_number,nagad_number,rocket_number,deposit_bkash_number,deposit_nagad_number,deposit_rocket_number').eq('id', 'primary').maybeSingle(),
        supabase.from('transaction_ledger').select('*').eq('user_id', user.id).order('created_at', { ascending: false }).limit(20),
        supabase.from('user_referral_level_states').select('current_level').eq('user_id', user.id).maybeSingle()
      ])
      if (!lvlRes.error && lvlRes.data) {
        setUserCurrentLevel(Number((lvlRes.data as any).current_level || 0))
      } else {
        setUserCurrentLevel(0)
      }

      const wData = wRes.data as WalletType | null
      if (wData) setWallet(wData)
      if (depRes.error) {
        console.error('[WalletDepositLoad]', { code: depRes.error.code })
      } else if (depRes.data) {
        setDepositRequests(depRes.data)
      }
      if (!withRes.error && withRes.data) {
        setWithdrawalRequests(withRes.data as WithdrawalRequest[])
      }
      if (payRes.data) {
        const acct = payRes.data as PaymentAccount
        setSavedPayment(acct)
        if (!withdrawProviderInitialized && acct.provider && providers.includes(acct.provider)) {
          setSelectedWithdrawProvider(acct.provider)
          setWithdrawProviderInitialized(true)
        }
      }
      if (busRes.data?.minimum_withdrawal_paisa) {
        setMinimumWithdrawal(Number(busRes.data.minimum_withdrawal_paisa) / 100)
      }
      if (busRes.data?.withdrawal_commission_percent !== undefined && busRes.data?.withdrawal_commission_percent !== null) {
        setWithdrawalCommissionPercent(Number(busRes.data.withdrawal_commission_percent))
      }
      if (busRes.data?.cashout_charge_per_thousand !== undefined && busRes.data?.cashout_charge_per_thousand !== null) {
        setCashoutChargePerThousand(Number(busRes.data.cashout_charge_per_thousand))
      }
      if (gateRes.data) {
        setGatewayNumbers({
          bKash: gateRes.data.deposit_bkash_number || gateRes.data.bkash_number || '01717234567',
          Nagad: gateRes.data.deposit_nagad_number || gateRes.data.nagad_number || '01817234567',
          Rocket: gateRes.data.deposit_rocket_number || gateRes.data.rocket_number || '01917234567'
        })
      }

      // Calculate Current / Active Balance (from approved Add Money deposits)
      const approvedDepositsTotal = (depRes.data || [])
        .filter((d: any) => d.status === 'approved')
        .reduce((sum: number, d: any) => sum + Number(d.amount_paisa || 0), 0)

      let finalActive = 0
      if (wData && typeof wData.active_balance === 'number' && wData.active_balance >= 0) {
        finalActive = wData.active_balance
      } else if (approvedDepositsTotal > 0) {
        finalActive = approvedDepositsTotal
      } else {
        finalActive = 0
      }
      setActiveBalancePaisa(finalActive)

      // Calculate Refer / Bonus Balance (withdrawable from referral commissions minus withdrawals)
      const totalReferralComms = (commRes.data || [])
        .filter((c: any) => ['credited', 'paid', 'approved', 'completed'].includes(c.status))
        .reduce((sum: number, c: any) => sum + Number(c.amount || 0), 0)
      const totalWithdrawn = (withRes.data || [])
        .filter((wr: any) => ['requested', 'under_review', 'approved', 'processing', 'paid', 'completed'].includes(wr.status))
        .reduce((sum: number, wr: any) => sum + Number(wr.requested_amount ?? (Number(wr.amount || 0) + Number(wr.tax_deduction || 0))), 0)

      let finalRefer = 0
      if (wData && typeof wData.refer_balance === 'number' && wData.refer_balance >= 0) {
        finalRefer = wData.refer_balance
      } else {
        if (wData && wData.available_balance > 0) {
          const remaining = Math.max(0, wData.available_balance - finalActive)
          finalRefer = remaining > 0 ? remaining : Math.max(0, totalReferralComms - totalWithdrawn)
        } else if (totalReferralComms > 0) {
          finalRefer = Math.max(0, totalReferralComms - totalWithdrawn)
        } else {
          finalRefer = 0
        }
      }
      setReferBalancePaisa(finalRefer)

      // Combined transactions history
      if (!ledgerRes.error && ledgerRes.data) {
        setTxs(ledgerRes.data)
      }

    } catch (err) {
      console.error('Wallet data load error:', err)
    }
  }, [user, withdrawProviderInitialized])

  useEffect(() => {
    setGatewayNumbers({
      bKash: settings.deposit_bkash_number || settings.bkash_number || '01717234567',
      Nagad: settings.deposit_nagad_number || settings.nagad_number || '01817234567',
      Rocket: settings.deposit_rocket_number || settings.rocket_number || '01917234567'
    })
  }, [settings.deposit_bkash_number, settings.bkash_number, settings.deposit_nagad_number, settings.nagad_number, settings.deposit_rocket_number, settings.rocket_number])

  useEffect(() => {
    if (businessSettings.minimum_withdrawal_paisa) {
      setMinimumWithdrawal(Math.round(businessSettings.minimum_withdrawal_paisa / 100))
    }
    if (businessSettings.withdrawal_commission_percent !== undefined) {
      setWithdrawalCommissionPercent(Number(businessSettings.withdrawal_commission_percent))
    }
    if (businessSettings.cashout_charge_per_thousand !== undefined) {
      setCashoutChargePerThousand(Number(businessSettings.cashout_charge_per_thousand))
    }
  }, [
    businessSettings.minimum_withdrawal_paisa,
    businessSettings.withdrawal_commission_percent,
    businessSettings.cashout_charge_per_thousand
  ])

  useEffect(() => {
    void loadWalletData()
  }, [loadWalletData])

  // Auto-open Add Money modal when navigated with ?tab=deposit or ?action=deposit
  useEffect(() => {
    if (searchParams.get('tab') === 'deposit' || searchParams.get('action') === 'deposit') {
      setWalletTab('deposit')
      setShowAddMoneyModal(true)
      const next = new URLSearchParams(searchParams)
      next.delete('tab')
      next.delete('action')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  // Real-time sync for deposits, wallet balances, ledger, withdrawals & notifications
  useEffect(() => {
    if (!supabase || !user) return
    const client = supabase
    let syncTimer: number | null = null
    let followUpTimer: number | null = null

    const runSync = () => {
      void loadWalletData()
      void refreshProfile()
    }

    const scheduleSync = (withFollowUp = false) => {
      if (syncTimer !== null) window.clearTimeout(syncTimer)
      syncTimer = window.setTimeout(() => {
        syncTimer = null
        runSync()
      }, 120)
      if (withFollowUp) {
        if (followUpTimer !== null) window.clearTimeout(followUpTimer)
        followUpTimer = window.setTimeout(() => {
          followUpTimer = null
          runSync()
        }, 750)
      }
    }

    const channel = client
      .channel(`wallet-live-${user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'deposit_requests', filter: `user_id=eq.${user.id}` }, () => scheduleSync(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'wallets', filter: `user_id=eq.${user.id}` }, () => scheduleSync(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transaction_ledger', filter: `user_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'payment_accounts', filter: `user_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'withdrawal_requests', filter: `user_id=eq.${user.id}` }, () => scheduleSync(true))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'referral_commissions', filter: `referrer_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'user_referral_level_states', filter: `user_id=eq.${user.id}` }, () => scheduleSync(false))
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'profiles', filter: `id=eq.${user.id}` }, () => scheduleSync(false))
      .subscribe()

    const broadcastChannel = client
      .channel(getUserWalletSyncChannel(user.id))
      .on('broadcast', { event: 'wallet-refresh' }, () => scheduleSync(true))
      .subscribe()

    const handleFocus = () => scheduleSync(false)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') scheduleSync(false)
    }
    const handleSoftRefresh = () => scheduleSync(false)
    window.addEventListener('focus', handleFocus)
    window.addEventListener(SOFT_DATA_REFRESH_EVENT, handleSoftRefresh)
    document.addEventListener('visibilitychange', handleVisibility)

    const pollInterval = window.setInterval(() => {
      if (document.visibilityState === 'visible') runSync()
    }, 15000)

    return () => {
      if (syncTimer !== null) window.clearTimeout(syncTimer)
      if (followUpTimer !== null) window.clearTimeout(followUpTimer)
      window.clearInterval(pollInterval)
      window.removeEventListener('focus', handleFocus)
      window.removeEventListener(SOFT_DATA_REFRESH_EVENT, handleSoftRefresh)
      document.removeEventListener('visibilitychange', handleVisibility)
      void client.removeChannel(channel)
      void client.removeChannel(broadcastChannel)
    }
  }, [user, loadWalletData, refreshProfile])

  useEffect(() => {
    if (isActivated && showActivationModal) {
      setShowActivationModal(false)
    }
  }, [isActivated, showActivationModal])

  const openSetPaymentModal = (prov?: Provider) => {
    const targetProv = prov || selectedWithdrawProvider
    if (prov) {
      setSelectedWithdrawProvider(prov)
      setWithdrawProviderInitialized(true)
    }
    setNewPayNumber(getProviderNumber(targetProv, savedPayment))
    setShowSetPaymentModal(true)
  }

  // Copy gateway payment number
  const handleCopyNumber = async () => {
    const num = gatewayNumbers[selectedAddProvider] || '01717234567'
    try {
      await navigator.clipboard.writeText(num)
      setCopiedNumber(true)
      setTimeout(() => setCopiedNumber(false), 2000)
    } catch {
      // ignore
    }
  }

  // Handle Add Money submission
  const handleDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (depositBusy) return
    setNotice(null)
    setDepositModalError(null)
    if (!supabase || !user) {
      const msg = 'টাকা জমা দিতে দয়া করে আগে লগইন করুন।'
      setDepositModalError(msg)
      setNotice({ text: msg, isError: true })
      navigate('/login')
      return
    }

    const validation = validateDepositSubmission({
      amount: depositAmount,
      provider: selectedAddProvider,
      senderNumber: depositSenderNumber,
      trxId: depositTrxId,
    })
    if (!validation.ok) {
      setDepositModalError(validation.error)
      setNotice({ text: validation.error, isError: true })
      return
    }

    setDepositBusy(true)
    try {
      const { data: insertedRow, error } = await supabase
        .from('deposit_requests')
        .insert({
          user_id: user.id,
          amount_paisa: validation.amountPaisa,
          provider: validation.provider,
          sender_number: validation.senderNumber,
          trx_id: validation.trxId,
          status: 'pending'
        })
        .select('*')
        .maybeSingle()

      if (error) {
        console.error('[DepositSubmit]', { code: error.code })
        const formatted = formatDepositErrorMessage(error, 'user_submit')
        setDepositModalError(formatted.message)
        setNotice({ text: formatted.message, isError: true })
        return
      }

      if (insertedRow) {
        setDepositRequests((prev) => [insertedRow, ...prev.filter((x) => x.id !== insertedRow.id)])
      }

      setNotice({
        text: 'Deposit Request জমা হয়েছে। অ্যাডমিন অনুমোদন করলে মূল ব্যালেন্সে যুক্ত হবে।',
        isError: false,
      })
      setDepositSenderNumber('')
      setDepositAmount('')
      setDepositTrxId('')
      setDepositModalError(null)
      setShowAddMoneyModal(false)
      await loadWalletData()
    } catch (err: any) {
      console.error('[DepositSubmitException]', { code: err?.code })
      const formatted = formatDepositErrorMessage(err, 'user_submit')
      setDepositModalError(formatted.message)
      setNotice({ text: formatted.message, isError: true })
    } finally {
      setDepositBusy(false)
    }
  }

  // Handle Save / Update Payment Account per Provider (bKash / Nagad / Rocket)
  const handleSavePayment = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!supabase || !user) {
      setNotice({ text: 'পেমেন্ট নম্বর সংরক্ষণ করতে দয়া করে আগে লগইন করুন।', isError: true })
      navigate('/login')
      return
    }
    const phone = newPayNumber.replace(/[\s-]+/g, '').trim()
    if (!/^01[3-9]\d{8}$/.test(phone)) {
      setNotice({ text: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর লিখুন (যেমন: 017XXXXXXXX)।', isError: true })
      return
    }

    setSavingPayment(true)
    try {
      const { data, error } = await supabase.rpc('upsert_user_payout_accounts', {
        p_active_provider: selectedWithdrawProvider,
        p_bkash: selectedWithdrawProvider === 'bKash' ? phone : null,
        p_nagad: selectedWithdrawProvider === 'Nagad' ? phone : null,
        p_rocket: selectedWithdrawProvider === 'Rocket' ? phone : null,
      })

      if (error) {
        if (error.code === 'PGRST202' || error.code === '42883') {
          throw new Error('মাল্টি-প্রোভাইডার পেমেন্ট RPC সেটআপ করা নেই। অনুগ্রহ করে SQL Editor-এ সর্বশেষ SQL রান করুন।')
        }
        throw error
      }

      if (data) {
        setSavedPayment(data as PaymentAccount)
        setWithdrawProviderInitialized(true)
      }
      setNewPayNumber('')
      setShowSetPaymentModal(false)
      setNotice({
        text: `${selectedWithdrawProvider} নম্বর (${phone}) সফলভাবে সংরক্ষিত হয়েছে! বারবার সেট করা লাগবে না।`,
        isError: false,
      })
      await loadWalletData()
    } catch (err: any) {
      setNotice({ text: 'পেমেন্ট নম্বর সংরক্ষণ ব্যর্থ: ' + (err?.message || 'আবার চেষ্টা করুন'), isError: true })
    } finally {
      setSavingPayment(false)
    }
  }

  // Handle Withdrawal submission
  const handleWithdraw = async (e: React.FormEvent) => {
    e.preventDefault()
    setNotice(null)

    if (!supabase || !user) {
      setNotice({ text: 'টাকা উত্তোলন করতে দয়া করে আগে লগইন করুন।', isError: true })
      navigate('/login')
      return
    }

    if (!isActivated) {
      setShowActivationModal(true)
      return
    }

    const activeNumber = getProviderNumber(selectedWithdrawProvider, savedPayment)
    if (!/^01[3-9]\d{8}$/.test(activeNumber)) {
      setNotice({
        text: `উত্তোলনের আগে আপনার ${selectedWithdrawProvider} নম্বরটি সেট করে সেভ করুন।`,
        isError: true,
      })
      openSetPaymentModal(selectedWithdrawProvider)
      return
    }

    const val = Number(withdrawAmount)
    if (!Number.isFinite(val) || val <= 0) {
      setNotice({ text: 'সঠিক উত্তোলনের পরিমাণ লিখুন।', isError: true })
      return
    }

    if (val < minimumWithdrawal) {
      setNotice({ text: `সর্বনিম্ন উত্তোলনের পরিমাণ ৳${minimumWithdrawal}।`, isError: true })
      return
    }

    const paisa = Math.round(val * 100)
    if (paisa > referBalancePaisa) {
      setNotice({ 
        text: `উত্তোলনের জন্য পর্যাপ্ত রেফার ব্যালেন্স নেই। আপনার উত্তোলনযোগ্য ব্যালেন্স: ${formatTaka(referBalancePaisa)}। কারেন্ট ব্যালেন্স সরাসরি উত্তোলনযোগ্য নয়।`, 
        isError: true 
      })
      return
    }

    setBusy(true)
    try {
      if (supabase && user) {
        if (savedPayment?.provider !== selectedWithdrawProvider || savedPayment?.account_number !== activeNumber) {
          const { data: switchedAcct, error: switchErr } = await supabase.rpc('select_user_payout_provider', {
            p_provider: selectedWithdrawProvider,
          })
          if (switchErr) {
            if (/provider_number_not_set/i.test(String(switchErr.message || ''))) {
              openSetPaymentModal(selectedWithdrawProvider)
              throw new Error(`প্রথমে ${selectedWithdrawProvider} নম্বর সেট করুন।`)
            }
            throw switchErr
          }
          if (switchedAcct) {
            setSavedPayment(switchedAcct as PaymentAccount)
          }
        }

        const { error } = await supabase.rpc('request_withdrawal', { p_amount: paisa })
        if (error) {
          if (error.message.toLowerCase().includes('activation')) {
            setShowActivationModal(true)
            return
          }
          throw error
        }
      }

      const liveNet = calculateWithdrawalBreakdown(paisa, effectivePlatformChargePercent, cashoutChargePerThousand)
      setNotice({ 
        text: `${selectedWithdrawProvider} (${activeNumber})-এ ৳${val.toFixed(2)} উত্তোলনের অনুরোধ পাঠানো হয়েছে! চার্জ বাদে আপনি নিট ${formatTaka(liveNet.netReceivablePaisa)} পাবেন।`, 
        isError: false 
      })
      setWithdrawAmount('')
      await loadWalletData()
    } catch (err: any) {
      setNotice({ text: 'উত্তোলন ব্যর্থ: ' + err.message, isError: true })
    } finally {
      setBusy(false)
    }
  }

  // Handle Instant Account Activation using Main Balance (atomic server-side deduction)
  const handleInstantActivationWithMainBalance = async () => {
    if (!user || isActivated) return
    const feePaisa = businessSettings.activation_fee_paisa || 10000
    const feeTaka = Math.round(feePaisa / 100)

    if (activeBalancePaisa < feePaisa) {
      setNotice({ 
        text: `অ্যাকাউন্ট সক্রিয় করতে মূল ব্যালেন্সে কমপক্ষে ৳${feeTaka} প্রয়োজন (আপনার বর্তমান মূল ব্যালেন্স: ${formatTaka(activeBalancePaisa)})। দয়া করে প্রথমে Add Money করুন।`, 
        isError: true 
      })
      setShowAddMoneyModal(true)
      return
    }

    if (!supabase) {
      setNotice({ text: 'সার্ভার সংযোগ পাওয়া যায়নি।', isError: true })
      return
    }

    setBusy(true)
    setNotice(null)
    try {
      const { data: actRes, error: rpcErr } = await supabase.rpc('activate_account_with_main_balance')
      if (rpcErr) {
        const msg = rpcErr.message.toLowerCase()
        if (msg.includes('already_activated')) {
          await refreshProfile()
          setNotice({ text: 'আপনার অ্যাকাউন্টটি ইতিমধ্যে সক্রিয় আছে!', isError: false })
          return
        }
        if (msg.includes('insufficient_main_balance')) {
          setShowAddMoneyModal(true)
          throw new Error(`মূল ব্যালেন্সে পর্যাপ্ত ৳${feeTaka} নেই।`)
        }
        if (msg.includes('banned_user')) {
          throw new Error('স্থগিত অ্যাকাউন্ট সক্রিয় করা যাবে না।')
        }
        if (rpcErr.code === 'PGRST202' || msg.includes('activate_account_with_main_balance')) {
          throw new Error("ডাটাবেজে তাৎক্ষণিক অ্যাক্টিভেশন RPC নেই। অনুগ্রহ করে SQL Editor-এ 'Hat-Khoroch-Final-Supabase-Migration.sql' রান করুন।")
        }
        throw rpcErr
      }

      await Promise.all([refreshProfile(), loadWalletData()])
      const paidTaka = actRes?.fee_paisa ? Math.round(Number(actRes.fee_paisa) / 100) : feeTaka
      setNotice({ 
        text: `অভিনন্দন! মূল ব্যালেন্স থেকে ৳${paidTaka} কেটে নিয়ে আপনার অ্যাকাউন্ট তাৎক্ষণিকভাবে সক্রিয় করা হয়েছে!`, 
        isError: false 
      })
    } catch (err: any) {
      setNotice({ text: 'অ্যাক্টিভেশন সম্পন্ন হয়নি: ' + (err.message || 'অজানা ত্রুটি'), isError: true })
    } finally {
      setBusy(false)
    }
  }

  const isPlatformChargeExempt = userCurrentLevel > 10
  const effectivePlatformChargePercent = isPlatformChargeExempt ? 0 : withdrawalCommissionPercent
  const parsedWithdrawTaka = Number(withdrawAmount)
  const requestedWithdrawPaisa =
    Number.isFinite(parsedWithdrawTaka) && parsedWithdrawTaka > 0
      ? Math.round(parsedWithdrawTaka * 100)
      : 0
  const withdrawBreakdown = calculateWithdrawalBreakdown(
    requestedWithdrawPaisa,
    effectivePlatformChargePercent,
    cashoutChargePerThousand
  )
  const effectiveWithdrawProvider = selectedWithdrawProvider
  const selectedProviderNumber = getProviderNumber(selectedWithdrawProvider, savedPayment)
  const maxWithdrawableTaka = Math.floor(referBalancePaisa / 100)
  const hasWithdrawAmount = requestedWithdrawPaisa > 0
  const isBelowMinWithdraw = hasWithdrawAmount && parsedWithdrawTaka < minimumWithdrawal
  const isAboveReferBalance = hasWithdrawAmount && requestedWithdrawPaisa > referBalancePaisa
  const isWithdrawReady =
    hasWithdrawAmount &&
    !isBelowMinWithdraw &&
    !isAboveReferBalance &&
    withdrawBreakdown.netReceivablePaisa > 0
  const pendingDeposits = depositRequests.filter((d) => d.status === 'pending')
  const pendingDepositAmountPaisa = pendingDeposits.reduce(
    (sum, d) => sum + Number(d.amount_paisa || 0),
    0
  )

  return (
    <Layout hideHeader={true}>
      {/* Toast Notice */}
      {notice && (
        <div className={`fixed top-3 left-1/2 -translate-x-1/2 z-50 rounded-2xl border px-3.5 py-2 text-xs font-semibold shadow-2xl backdrop-blur-md animate-fade-in flex items-center gap-2 max-w-[92%] ${
          notice.isError 
            ? 'border-rose-400/50 bg-rose-950/90 text-rose-200 shadow-rose-900/40' 
            : 'border-emerald-400/50 bg-emerald-950/90 text-emerald-200 shadow-emerald-900/40'
        }`}>
          {notice.isError ? <AlertCircle size={15} className="shrink-0 text-rose-400" /> : <CheckCircle2 size={15} className="shrink-0 text-emerald-400" />}
          <span className="truncate">{notice.text}</span>
          <button onClick={() => setNotice(null)} className="ml-auto text-slate-400 hover:text-white">
            <X size={14} />
          </button>
        </div>
      )}

      {(() => {
        const pendingWithdrawCount = withdrawalRequests.filter((w) =>
          ['requested', 'under_review', 'approved', 'processing'].includes(w.status)
        ).length
        const totalPendingRequests = pendingDeposits.length + pendingWithdrawCount

        return (
          <div className="flex flex-col gap-2.5 pb-2">
            {/* 1. COMPACT TOP HEADER */}
            <header className="flex items-center justify-between gap-2 py-0.5">
              <button
                onClick={() => navigate(-1)}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-cyan-400/50 bg-[#071c40] text-cyan-200 hover:border-cyan-300 transition active:scale-95"
                aria-label="ফিরে যান"
              >
                <ArrowLeft size={17} />
              </button>

              <div className="flex items-center gap-2 min-w-0">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-cyan-400 bg-[#020a24] p-0.5 shadow-[0_0_10px_rgba(0,229,255,0.4)]">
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
                <div className="min-w-0">
                  <h1 className="text-sm sm:text-base font-black text-white leading-tight truncate">
                    আমার ওয়ালেট
                  </h1>
                  <p className="text-[10px] font-bold text-cyan-300 leading-tight truncate">
                    {settings.project_name || 'হাত খরচ'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <NotificationBellButton
                  className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/50 bg-[#071c40] text-cyan-200 hover:border-cyan-300 transition active:scale-95"
                  iconSize={16}
                  badgeClassName="-top-0.5 -right-0.5 flex h-4 min-w-[16px] px-1 items-center justify-center rounded-full bg-rose-500 text-[9px] font-black text-white ring-1 ring-[#02091f] tabular-nums"
                />

                <button
                  onClick={() => navigate('/dashboard')}
                  className="flex h-9 w-9 items-center justify-center rounded-xl border border-cyan-400/50 bg-[#071c40] text-cyan-200 hover:border-cyan-300 transition active:scale-95"
                  aria-label="হোম পেজ"
                >
                  <HomeIcon size={16} />
                </button>
              </div>
            </header>

            {/* 2. COMPACT DUAL BALANCE GRID + TOTAL BAR */}
            <section className="rounded-2xl border border-cyan-400/55 bg-gradient-to-b from-[#071c42]/95 to-[#041028]/98 p-2.5 shadow-[0_6px_22px_rgba(0,140,255,0.18)] space-y-2">
              <div className="grid grid-cols-2 gap-2">
                {/* Main Balance */}
                <button
                  type="button"
                  onClick={() => {
                    setDepositModalError(null)
                    setShowAddMoneyModal(true)
                  }}
                  className="rounded-xl border border-cyan-400/45 bg-[#04132e] p-2.5 text-left hover:border-cyan-300 active:scale-[0.98] transition"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-cyan-200 truncate">মূল ব্যালেন্স</span>
                    <span className="shrink-0 rounded-md bg-cyan-400/15 border border-cyan-400/35 px-1.5 py-0.5 text-[9px] font-black text-cyan-300">
                      + Add
                    </span>
                  </div>
                  <p className="mt-1 text-lg sm:text-xl font-black text-white tabular-nums tracking-tight leading-none">
                    {formatTaka(activeBalancePaisa)}
                  </p>
                  <p className="mt-1 text-[9.5px] font-semibold text-slate-400 truncate">
                    {pendingDepositAmountPaisa > 0 ? `পেন্ডিং: ${formatTaka(pendingDepositAmountPaisa)}` : 'জমাকৃত ব্যালেন্স'}
                  </p>
                </button>

                {/* Bonus Balance */}
                <button
                  type="button"
                  onClick={() => {
                    setWalletTab('withdraw')
                    window.setTimeout(() => document.getElementById('withdraw-input-field')?.focus(), 50)
                  }}
                  className="rounded-xl border border-amber-400/45 bg-[#121210]/90 p-2.5 text-left hover:border-amber-300 active:scale-[0.98] transition"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[11px] font-bold text-amber-200 truncate">বোনাস ব্যালেন্স</span>
                    <span className="shrink-0 rounded-md bg-amber-400/15 border border-amber-400/35 px-1.5 py-0.5 text-[9px] font-black text-amber-300">
                      উত্তোলনযোগ্য
                    </span>
                  </div>
                  <p className="mt-1 text-lg sm:text-xl font-black text-amber-300 tabular-nums tracking-tight leading-none">
                    {formatTaka(referBalancePaisa)}
                  </p>
                  <p className="mt-1 text-[9.5px] font-semibold text-slate-400 truncate">
                    {Number(wallet.pending_balance || 0) > 0 ? `পেন্ডিং: ${formatTaka(wallet.pending_balance)}` : 'রেফার ও বোনাস আয়'}
                  </p>
                </button>
              </div>

              {/* Total Balance Strip + Concise Rules Toggle */}
              <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#020b1d]/90 px-2.5 py-1.5">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="text-[11px] font-bold text-slate-300 truncate">মোট ব্যালেন্স:</span>
                  <span className="text-sm font-black text-cyan-300 tabular-nums">
                    {formatTaka(activeBalancePaisa + referBalancePaisa)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRulesInfo((v) => !v)}
                  className="shrink-0 rounded-lg border border-cyan-400/30 bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/20 transition"
                >
                  {showRulesInfo ? 'বন্ধ করুন' : 'নিয়ম দেখুন'}
                </button>
              </div>

              {showRulesInfo && (
                <div className="rounded-xl border border-cyan-400/25 bg-[#020919] px-2.5 py-2 text-[10.5px] text-slate-300 space-y-1">
                  <p>• <strong className="text-white">মূল ব্যালেন্স:</strong> Add Money থেকে জমা হয়; অ্যাকাউন্ট অ্যাক্টিভেশন ও পয়েন্ট ক্রয়ে ব্যবহৃত হয়।</p>
                  <p>• <strong className="text-white">বোনাস ব্যালেন্স:</strong> রেফার ও বোনাস আয় এখানে জমা হয় এবং এখান থেকেই উত্তোলন করা যায়।</p>
                </div>
              )}
            </section>

            {/* 3. COMPACT ACCOUNT ACTIVATION STRIP (ONLY IF INACTIVE) */}
            {user && !isActivated && (
              <section className="rounded-2xl border border-emerald-400/60 bg-gradient-to-r from-[#042113]/95 to-[#031224]/98 p-2.5 flex flex-wrap items-center justify-between gap-2 shadow-[0_0_16px_rgba(52,211,153,0.18)]">
                <div className="flex items-center gap-2 min-w-0">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-emerald-400/20 text-emerald-300 border border-emerald-400/40">
                    <ShieldAlert size={16} />
                  </div>
                  <div className="min-w-0">
                    <p className="text-[11px] font-black text-white truncate">
                      অ্যাকাউন্ট সক্রিয় করুন (ফি: ৳{activationFeeTaka})
                    </p>
                    <p className="text-[9.5px] text-emerald-200/85 truncate">
                      উত্তোলন চালু করতে মূল ব্যালেন্স দিয়ে অ্যাক্টিভ করুন
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {activeBalancePaisa >= activationFeePaisa ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleInstantActivationWithMainBalance}
                      className="rounded-xl bg-gradient-to-r from-emerald-400 to-teal-500 px-2.5 py-1.5 text-[10.5px] font-black text-slate-950 hover:brightness-110 active:scale-95 transition disabled:opacity-50"
                    >
                      {busy ? 'অপেক্ষা...' : `৳${activationFeeTaka} দিয়ে সক্রিয়`}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setShowAddMoneyModal(true)}
                      className="rounded-xl bg-gradient-to-r from-amber-300 to-yellow-500 px-2.5 py-1.5 text-[10.5px] font-black text-slate-950 hover:brightness-110 active:scale-95 transition"
                    >
                      Add Money
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setShowActivationModal(true)}
                    className="rounded-xl border border-cyan-400/40 bg-cyan-500/10 px-2 py-1.5 text-[10px] font-bold text-cyan-200 hover:bg-cyan-500/20 transition"
                  >
                    TrxID
                  </button>
                </div>
              </section>
            )}

            {/* 4. SINGLE-SCREEN SEGMENTED TAB SWITCHER */}
            <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-cyan-400/35 bg-[#041128] p-1">
              <button
                type="button"
                onClick={() => setWalletTab('withdraw')}
                className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-black transition ${
                  walletTab === 'withdraw'
                    ? 'bg-gradient-to-r from-emerald-400 to-teal-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <ArrowUp size={13} />
                <span>উত্তোলন</span>
              </button>

              <button
                type="button"
                onClick={() => setWalletTab('deposit')}
                className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-black transition ${
                  walletTab === 'deposit'
                    ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <Zap size={13} />
                <span>অ্যাড মানি</span>
                {pendingDeposits.length > 0 && (
                  <span className="rounded-full bg-amber-400 px-1.5 text-[9px] font-black text-slate-950">
                    {pendingDeposits.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setWalletTab('history')}
                className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-black transition ${
                  walletTab === 'history'
                    ? 'bg-gradient-to-r from-amber-300 to-yellow-500 text-slate-950 shadow'
                    : 'text-slate-300 hover:text-white'
                }`}
              >
                <RotateCw size={12} />
                <span>ইতিহাস</span>
                {totalPendingRequests > 0 && (
                  <span className="rounded-full bg-rose-500 px-1.5 text-[9px] font-black text-white">
                    {totalPendingRequests}
                  </span>
                )}
              </button>
            </div>

            {/* 5A. TAB: WITHDRAW */}
            {walletTab === 'withdraw' && (
              <section className="rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#061e46]/95 to-[#020b1e]/98 p-3 shadow-[0_0_18px_rgba(0,180,255,0.18)]">
                {user && profile && !isActivated && (
                  <div className="mb-2.5 rounded-xl border border-amber-400/50 bg-amber-500/10 p-2.5 text-[11px] text-amber-100 flex items-center justify-between gap-2">
                    <span className="leading-snug">
                      আপনার অ্যাকাউন্টটি অ্যাক্টিভ নয়। টাকা উত্তোলন করতে কমপক্ষে ৳{activationFeeTaka}+ Add Money করে কারেন্ট ব্যালেন্স থেকে অ্যাক্টিভ করুন (বোনাস ব্যালেন্স দিয়ে হবে না)।
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowActivationModal(true)}
                      className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1.5 text-[10px] font-black text-slate-950 hover:brightness-110 transition"
                    >
                      অ্যাক্টিভ করুন
                    </button>
                  </div>
                )}
                <form onSubmit={handleWithdraw} noValidate className="space-y-2">
                  {/* Provider Pills */}
                  <div className="flex items-center gap-1.5">
                    {(['bKash', 'Nagad', 'Rocket'] as const).map((prov) => {
                      const activeProv = selectedWithdrawProvider === prov
                      const savedForProv = getProviderNumber(prov, savedPayment)
                      const hasSavedNum = /^01[3-9]\d{8}$/.test(savedForProv)
                      const label = prov === 'bKash' ? 'bKash' : prov === 'Nagad' ? 'নগদ' : 'রকেট'
                      const styleClass =
                        prov === 'bKash'
                          ? activeProv
                            ? 'bg-gradient-to-r from-[#d12053] to-[#e2136e] text-white ring-1 ring-pink-300'
                            : 'bg-[#d12053]/30 text-white/80 hover:bg-[#d12053]/55'
                          : prov === 'Nagad'
                          ? activeProv
                            ? 'bg-gradient-to-r from-[#d9381e] to-[#f7931e] text-white ring-1 ring-orange-300'
                            : 'bg-[#d9381e]/30 text-white/80 hover:bg-[#d9381e]/55'
                          : activeProv
                          ? 'bg-gradient-to-r from-[#7a1b8c] to-[#9933cc] text-white ring-1 ring-purple-300'
                          : 'bg-[#7a1b8c]/30 text-white/80 hover:bg-[#7a1b8c]/55'

                      return (
                        <button
                          key={prov}
                          type="button"
                          onClick={() => {
                            setSelectedWithdrawProvider(prov)
                            setWithdrawProviderInitialized(true)
                          }}
                          className={`flex-1 py-1.5 px-2 rounded-xl text-[11px] font-black transition flex items-center justify-center gap-1 ${styleClass}`}
                        >
                          <span>{label}</span>
                          {hasSavedNum && (
                            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-300" title={`${prov}: ${savedForProv}`} />
                          )}
                        </button>
                      )
                    })}
                  </div>

                  {/* Recipient Number Bar */}
                  <div className="rounded-xl border border-white/10 bg-[#020b1e]/90 px-2.5 py-1.5 text-[10.5px] text-cyan-200 flex items-center justify-between gap-2">
                    <div className="min-w-0 truncate">
                      {selectedProviderNumber ? (
                        <span>
                          প্রাপক ({selectedWithdrawProvider}): <strong className="font-mono text-amber-200">{selectedProviderNumber}</strong>
                        </span>
                      ) : (
                        <span className="text-amber-300">
                          {selectedWithdrawProvider} নম্বর সেট করা নেই
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => openSetPaymentModal(selectedWithdrawProvider)}
                        className="font-bold underline text-amber-300 hover:text-amber-200"
                      >
                        {selectedProviderNumber ? 'পরিবর্তন' : 'নম্বর সেট'}
                      </button>
                      <button
                        type="button"
                        onClick={() => navigate('/profile?open=payout')}
                        className="text-[10px] font-bold text-cyan-300/90 hover:text-cyan-200 underline"
                      >
                        সেটিংস
                      </button>
                    </div>
                  </div>

                  {/* Amount Input */}
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <label htmlFor="withdraw-input-field" className="text-[10.5px] font-bold text-slate-200">
                        পরিমাণ (সর্বনিম্ন ৳{minimumWithdrawal})
                      </label>
                      {maxWithdrawableTaka >= minimumWithdrawal && (
                        <button
                          type="button"
                          onClick={() => setWithdrawAmount(String(maxWithdrawableTaka))}
                          className="rounded-md border border-cyan-400/40 bg-cyan-400/15 px-2 py-0.5 text-[9.5px] font-bold text-cyan-200 hover:bg-cyan-400/25 transition"
                        >
                          সব বসান (৳{maxWithdrawableTaka})
                        </button>
                      )}
                    </div>
                    <input
                      id="withdraw-input-field"
                      type="number"
                      min={minimumWithdrawal}
                      step="1"
                      placeholder={`৳ ${minimumWithdrawal} বা তার বেশি লিখুন`}
                      value={withdrawAmount}
                      onChange={(e) => setWithdrawAmount(e.target.value)}
                      className="w-full rounded-xl border border-cyan-400/55 bg-[#020b1e] px-3 py-2 text-sm font-bold text-white placeholder-slate-500 focus:border-cyan-300 focus:outline-none focus:ring-1 focus:ring-cyan-400"
                    />
                  </div>

                  {/* Compact Live Commission & Charge Breakdown */}
                  <div className={`rounded-xl border px-2.5 py-2 text-[10.5px] ${
                    hasWithdrawAmount && (isBelowMinWithdraw || isAboveReferBalance)
                      ? 'border-rose-400/45 bg-[#1b0b18]/85'
                      : 'border-emerald-400/35 bg-[#03162b]/90'
                  }`}>
                    {hasWithdrawAmount ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-slate-300">
                          <span>আবেদন: <strong className="text-white">{formatTaka(withdrawBreakdown.requestedPaisa)}</strong></span>
                          <span className="text-rose-300">প্ল্যাটফর্ম চার্জ ({effectivePlatformChargePercent}%): -{formatTaka(withdrawBreakdown.platformCommissionPaisa)}</span>
                        </div>
                        <div className="flex items-center justify-between text-amber-300">
                          <span>{effectiveWithdrawProvider} চার্জ (৳{cashoutChargePerThousand}/১ হাজারে): -{formatTaka(withdrawBreakdown.cashoutChargePaisa)}</span>
                          <span className="font-bold text-rose-200">কর্তন: -{formatTaka(withdrawBreakdown.totalDeductionPaisa)}</span>
                        </div>
                        <div className={`flex items-center justify-between border-t pt-1 text-xs font-black ${
                          isBelowMinWithdraw || isAboveReferBalance
                            ? 'border-rose-400/25 text-slate-300'
                            : 'border-emerald-400/30 text-emerald-300'
                        }`}>
                          <span>নিট পাবেন ({effectiveWithdrawProvider}):</span>
                          <span className="text-sm">{formatTaka(withdrawBreakdown.netReceivablePaisa)}</span>
                        </div>
                        <p className="text-[9.5px] text-slate-300/90 leading-snug pt-0.5">
                          {isPlatformChargeExempt
                            ? `✓ লেভেল ১০ পার হওয়ায় (লেভেল ${userCurrentLevel}) আপনার প্ল্যাটফর্ম চার্জ ফ্রি (০%)।`
                            : `ℹ️ লেভেল ১০ পর্যন্ত ${withdrawalCommissionPercent}% প্ল্যাটফর্ম চার্জ প্রযোজ্য; লেভেল ১০ পার হলে আর চার্জ লাগবে না।`}
                        </p>
                      </div>
                    ) : (
                      <p className="text-[10px] text-cyan-200/85 text-center">
                        {isPlatformChargeExempt
                          ? `লেভেল ১০+ ফ্রি (প্ল্যাটফর্ম চার্জ ০%) + ${effectiveWithdrawProvider} চার্জ ৳${cashoutChargePerThousand}/১ হাজারে · পরিমাণ দিন`
                          : `প্ল্যাটফর্ম চার্জ ${withdrawalCommissionPercent}% (লেভেল ১০ পর্যন্ত) + ${effectiveWithdrawProvider} চার্জ ৳${cashoutChargePerThousand}/১ হাজারে`}
                      </p>
                    )}

                    {isBelowMinWithdraw && (
                      <p className="mt-1 text-[10px] font-bold text-rose-300">
                        ⚠️ সর্বনিম্ন উত্তোলন ৳{minimumWithdrawal}।
                      </p>
                    )}
                    {isAboveReferBalance && (
                      <p className="mt-1 text-[10px] font-bold text-rose-300">
                        ⚠️ পর্যাপ্ত বোনাস ব্যালেন্স ({formatTaka(referBalancePaisa)}) নেই। শুধু বোনাস ব্যালেন্স থেকেই উত্তোলন করা যায়।
                      </p>
                    )}
                  </div>

                  {(() => {
                    const isBlockedByAmountOrBalance = Boolean(
                      user &&
                        isActivated &&
                        hasWithdrawAmount &&
                        (isBelowMinWithdraw || isAboveReferBalance || withdrawBreakdown.netReceivablePaisa <= 0)
                    )
                    return (
                      <button
                        type="submit"
                        disabled={busy || isBlockedByAmountOrBalance}
                        className={`w-full flex items-center justify-center gap-1.5 rounded-xl py-2.5 px-3 text-xs font-black transition ${
                          isBlockedByAmountOrBalance
                            ? 'bg-slate-700/70 text-slate-300 border border-rose-400/30 cursor-not-allowed opacity-80'
                            : 'bg-gradient-to-r from-[#059669] to-[#10b981] text-white shadow-[0_0_12px_rgba(16,185,129,0.45)] hover:brightness-110 active:scale-95 disabled:opacity-50'
                        }`}
                      >
                        <Send size={13} className={isBlockedByAmountOrBalance ? 'text-slate-300' : 'text-white'} />
                        <span>
                          {busy
                            ? 'প্রসেসিং...'
                            : user && !isActivated
                            ? 'অ্যাক্টিভ করে উত্তোলন করুন'
                            : isBlockedByAmountOrBalance && isAboveReferBalance
                            ? 'পর্যাপ্ত বোনাস ব্যালেন্স নেই'
                            : isBlockedByAmountOrBalance && isBelowMinWithdraw
                            ? `সর্বনিম্ন ৳${minimumWithdrawal} প্রয়োজন`
                            : isWithdrawReady
                            ? `উত্তোলন করুন (নিট ${formatTaka(withdrawBreakdown.netReceivablePaisa)})`
                            : 'উত্তোলন করুন'}
                        </span>
                      </button>
                    )
                  })()}
                </form>
              </section>
            )}

            {/* 5B. TAB: ADD MONEY */}
            {walletTab === 'deposit' && (
              <section className="rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#061e46]/95 to-[#020b1e]/98 p-3 shadow-[0_0_18px_rgba(0,180,255,0.18)] space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-yellow-400/20 text-yellow-300">
                      <Zap size={15} className="fill-yellow-300 text-yellow-300" />
                    </div>
                    <div>
                      <h3 className="text-xs font-black text-white">মূল ব্যালেন্সে টাকা জমা দিন</h3>
                      <p className="text-[10px] text-cyan-200/80">
                        {isActivated
                          ? 'সর্বনিম্ন জমা ৳১০০ · অতিরিক্ত ফি কাটবে না'
                          : `প্রথমবার ৳${activationFeeTaka}+ অ্যাপ্রুভ হলে অটো অ্যাক্টিভ`}
                      </p>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {providers.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => {
                        setSelectedAddProvider(p)
                        setDepositModalError(null)
                        setShowAddMoneyModal(true)
                      }}
                      className={`py-2.5 rounded-xl text-xs font-black text-white transition active:scale-95 ${
                        p === 'bKash'
                          ? 'bg-gradient-to-r from-[#d12053] to-[#e2136e]'
                          : p === 'Nagad'
                          ? 'bg-gradient-to-r from-[#d9381e] to-[#f7931e]'
                          : 'bg-gradient-to-r from-[#7a1b8c] to-[#9933cc]'
                      }`}
                    >
                      {p === 'bKash' ? 'bKash' : p === 'Nagad' ? 'নগদ' : 'রকেট'}
                    </button>
                  ))}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setDepositModalError(null)
                    setShowAddMoneyModal(true)
                  }}
                  className="w-full rounded-xl bg-gradient-to-r from-cyan-400 to-blue-500 py-2.5 text-xs font-black text-slate-950 shadow-[0_0_14px_rgba(0,180,216,0.45)] hover:brightness-110 active:scale-95 transition"
                >
                  এখনই অ্যাড মানি করুন →
                </button>

                {depositRequests.length > 0 && (
                  <div className="pt-2 border-t border-white/10 space-y-1.5">
                    <p className="text-[10.5px] font-black text-cyan-300">সাম্প্রতিক ডিপোজিট ({depositRequests.length})</p>
                    {depositRequests.slice(0, 3).map((dep) => {
                      const isDepPending = dep.status === 'pending'
                      const isDepApproved = dep.status === 'approved'
                      return (
                        <div key={dep.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#020b1e] px-2.5 py-1.5 text-[10px]">
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{dep.provider} · {formatTaka(dep.amount_paisa || 0)}</p>
                            <p className="font-mono text-[9.5px] text-slate-400 truncate">TrxID: {dep.trx_id}</p>
                          </div>
                          <span className={`rounded-full px-2 py-0.5 text-[9px] font-black shrink-0 border ${
                            isDepApproved
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                              : isDepPending
                              ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                              : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                          }`}>
                            {isDepApproved ? '✓ সফল' : isDepPending ? '⏳ পেন্ডিং' : '✕ বাতিল'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )}

            {/* 5C. TAB: HISTORY (REQUESTS + LEDGER) */}
            {walletTab === 'history' && (
              <section className="rounded-2xl border border-cyan-400/65 bg-gradient-to-b from-[#061e46]/95 to-[#020b1e]/98 p-2.5 shadow-[0_0_18px_rgba(0,180,255,0.18)] space-y-2.5">
                <div className="flex items-center justify-between border-b border-cyan-400/20 pb-1.5">
                  <div className="flex items-center gap-1.5">
                    <RotateCw size={13} className="text-cyan-300" />
                    <h3 className="text-xs font-black text-white">অনুরোধ ও লেনদেনের ইতিহাস</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => void loadWalletData()}
                    className="text-[10px] font-bold text-cyan-300 hover:text-cyan-200"
                  >
                    রিফ্রেশ ↻
                  </button>
                </div>

                {withdrawalRequests.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-black text-amber-300">উত্তোলন অনুরোধ</p>
                    {withdrawalRequests.slice(0, 3).map((w) => {
                      const wb = getStoredWithdrawalBreakdown(w)
                      const isPending = ['requested', 'under_review', 'approved', 'processing'].includes(w.status)
                      const isPaid = w.status === 'paid' || w.status === 'completed'
                      return (
                        <div key={w.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#020b1e] px-2.5 py-1.5 text-[10px]">
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{w.provider} ({w.account_number || '—'})</p>
                            <p className="text-[9.5px] text-slate-400 truncate">
                              আবেদন {formatTaka(wb.requestedPaisa)} · নিট <strong className="text-emerald-300">{formatTaka(wb.netReceivablePaisa)}</strong>
                            </p>
                          </div>
                          <span className={`rounded-full px-2 py-0.5 text-[9px] font-black shrink-0 border ${
                            isPaid
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                              : isPending
                              ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                              : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                          }`}>
                            {isPaid ? 'পরিশোধিত' : isPending ? 'পেন্ডিং' : 'বাতিল'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                {depositRequests.length > 0 && (
                  <div className="space-y-1">
                    <p className="text-[10px] font-black text-cyan-300">অ্যাড মানি অনুরোধ</p>
                    {depositRequests.slice(0, 3).map((dep) => {
                      const isDepPending = dep.status === 'pending'
                      const isDepApproved = dep.status === 'approved'
                      return (
                        <div key={dep.id} className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#020b1e] px-2.5 py-1.5 text-[10px]">
                          <div className="min-w-0">
                            <p className="font-bold text-white truncate">{dep.provider} · {formatTaka(dep.amount_paisa || 0)}</p>
                            <p className="font-mono text-[9.5px] text-slate-400 truncate">TrxID: {dep.trx_id}</p>
                          </div>
                          <span className={`rounded-full px-2 py-0.5 text-[9px] font-black shrink-0 border ${
                            isDepApproved
                              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                              : isDepPending
                              ? 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                              : 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                          }`}>
                            {isDepApproved ? '✓ সফল' : isDepPending ? '⏳ পেন্ডিং' : '✕ বাতিল'}
                          </span>
                        </div>
                      )
                    })}
                  </div>
                )}

                <div className="overflow-hidden rounded-xl border border-cyan-400/30">
                  <div className="grid grid-cols-4 bg-[#052254] px-2 py-1 text-[9.5px] font-black text-cyan-200 border-b border-cyan-400/30">
                    <span>ধরন</span>
                    <span className="text-center">পরিমাণ</span>
                    <span className="text-center">তারিখ</span>
                    <span className="text-right">স্ট্যাটাস</span>
                  </div>
                  <div className="divide-y divide-cyan-400/15 bg-[#020d24]">
                    {txs.length === 0 ? (
                      <p className="py-3 text-center text-[11px] text-slate-400">এখনো কোনো লেনদেন হয়নি।</p>
                    ) : (
                      txs.slice(0, 12).map((tx, idx) => {
                        const txKind = String(tx.transaction_type || tx.type || '')
                        const txTitleMap: Record<string, string> = {
                          deposit: 'অ্যাড মানি',
                          activation: 'অ্যাক্টিভেশন',
                          activation_fee: 'অ্যাক্টিভেশন',
                          referral_commission: 'রেফার বোনাস',
                          referral_level_bonus: 'লেভেল বোনাস',
                          referral: 'রেফার বোনাস',
                          task_reward: 'পুরস্কার',
                          withdrawal: 'উত্তোলন',
                          withdraw: 'উত্তোলন',
                          withdrawal_reversal: 'রিফান্ড',
                          admin_adjustment: 'সমন্বয়',
                          point_purchase: 'পয়েন্ট ক্রয়',
                        }
                        const title = tx.description || txTitleMap[txKind] || 'লেনদেন'
                        const rawAmountPaisa = typeof tx.amount === 'number'
                          ? tx.amount
                          : Number(tx.amount_paisa ?? tx.amount ?? 0)
                        const isFeeEntry = String(tx.idempotency_key || '').startsWith('withdrawal-tax:') || String(tx.description || '').includes('কমিশন/ট্যাক্স')
                        const amtTaka = (Math.abs(rawAmountPaisa) / 100).toFixed(2)
                        const isDebit = isFeeEntry || rawAmountPaisa < 0 || ['withdrawal', 'withdraw', 'activation', 'activation_fee', 'point_purchase', 'task_budget_reserve'].includes(txKind)
                        const dateStr = tx.created_at
                          ? new Date(tx.created_at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
                          : '—'
                        const isPendingStatus = tx.status === 'pending' || tx.status === 'requested' || tx.status === 'processing'

                        return (
                          <div key={tx.id || idx} className="grid grid-cols-4 items-center px-2 py-1.5 text-[9.5px]">
                            <div className="flex items-center gap-1 font-bold text-slate-100 truncate" title={title}>
                              {txKind === 'deposit' ? (
                                <WalletIcon size={10} className="shrink-0 text-cyan-400" />
                              ) : txKind === 'activation' || txKind === 'activation_fee' ? (
                                <ShieldAlert size={10} className="shrink-0 text-emerald-400" />
                              ) : txKind.includes('referral') || txKind === 'task_reward' ? (
                                <Gift size={10} className="shrink-0 text-pink-400" />
                              ) : (
                                <ArrowUp size={10} className="shrink-0 text-emerald-400" />
                              )}
                              <span className="truncate">{title}</span>
                            </div>
                            <div className={`text-center font-black tabular-nums ${isDebit ? 'text-rose-300' : 'text-[#fbbf24]'}`}>
                              {isDebit ? '-' : '+'}৳{amtTaka}
                            </div>
                            <div className="text-center text-[9px] text-slate-400 truncate">{dateStr}</div>
                            <div className="text-right">
                              <span className={`inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.2 text-[8.5px] font-bold border ${
                                !isPendingStatus
                                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                                  : 'bg-amber-500/20 text-amber-300 border-amber-400/40'
                              }`}>
                                {!isPendingStatus ? <Check size={8} strokeWidth={3} /> : <Clock3 size={8} strokeWidth={2.5} />}
                                <span>{!isPendingStatus ? 'সফল' : 'পেন্ডিং'}</span>
                              </span>
                            </div>
                          </div>
                        )
                      })
                    )}
                  </div>
                </div>
              </section>
            )}
          </div>
        )
      })()}

      {/* ============================================================ */}
      {/* ADD MONEY MODAL (SLIDE-DOWN INTERACTIVE FORM)                */}
      {/* ============================================================ */}
      {showAddMoneyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl border-2 border-cyan-400/70 bg-gradient-to-b from-[#081f44] to-[#030e24] p-4 text-white shadow-[0_0_30px_rgba(0,229,255,0.4)]">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <div className="flex items-center gap-2">
                <Zap size={18} className="text-yellow-400 fill-yellow-400" />
                <h3 className="text-sm font-black text-white">Add Money - টাকা জমা দিন</h3>
              </div>
              <button 
                onClick={() => setShowAddMoneyModal(false)}
                className="rounded-full bg-white/10 p-1 text-slate-300 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            {/* Provider Switcher inside modal */}
            <div className="mt-3 flex gap-2">
              {providers.map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedAddProvider(p)}
                  className={`flex-1 py-1.5 rounded-xl text-xs font-bold transition ${
                    selectedAddProvider === p
                      ? p === 'bKash' ? 'bg-[#e2136e] text-white shadow-md' : p === 'Nagad' ? 'bg-[#f7931e] text-white shadow-md' : 'bg-[#9933cc] text-white shadow-md'
                      : 'bg-white/5 text-slate-300 hover:bg-white/10'
                  }`}
                >
                  {p}
                </button>
              ))}
            </div>

            {/* Admin Number Box */}
            <div className="mt-3 rounded-2xl border border-cyan-400/40 bg-cyan-950/40 p-2.5">
              <p className="text-[10px] text-cyan-200">
                নিচের {selectedAddProvider} নম্বরে &ldquo;Send Money&rdquo; করুন:
              </p>
              <div className="mt-1 flex items-center justify-between">
                <span className="text-base font-black text-[#fbbf24] tracking-wider">
                  {gatewayNumbers[selectedAddProvider] || '01717234567'}
                </span>
                <button
                  onClick={handleCopyNumber}
                  className="flex items-center gap-1 rounded-xl bg-cyan-500/20 border border-cyan-400/40 px-2 py-1 text-xs font-bold text-cyan-200 hover:bg-cyan-500/30"
                >
                  {copiedNumber ? <Check size={12} className="text-emerald-400" /> : <Copy size={12} />}
                  <span>{copiedNumber ? 'কপি হয়েছে' : 'কপি'}</span>
                </button>
              </div>
            </div>

            {/* Form */}
            <form onSubmit={handleDepositSubmit} className="mt-3 space-y-2.5">
              <div>
                <label className="block text-[10px] font-bold text-slate-300">
                  আপনার প্রেরক মোবাইল নম্বর (১১ সংখ্যা)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  placeholder="যেমন: 01922236743"
                  value={depositSenderNumber}
                  onChange={(e) => {
                    setDepositModalError(null)
                    setDepositSenderNumber(e.target.value)
                  }}
                  className="mt-1 w-full rounded-xl border border-cyan-400/40 bg-[#020b1e] px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-cyan-400 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-300">
                  জমার পরিমাণ (সর্বনিম্ন ৳১০০)
                </label>
                <input
                  type="number"
                  min={100}
                  placeholder="৳ 500"
                  value={depositAmount}
                  onChange={(e) => {
                    setDepositModalError(null)
                    setDepositAmount(e.target.value)
                  }}
                  className="mt-1 w-full rounded-xl border border-cyan-400/40 bg-[#020b1e] px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-cyan-400 focus:outline-none"
                  required
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-300">
                  ট্রানজেকশন আইডি (TrxID)
                </label>
                <input
                  type="text"
                  placeholder="যেমন: BL9X1234AB"
                  value={depositTrxId}
                  onChange={(e) => {
                    setDepositModalError(null)
                    setDepositTrxId(e.target.value)
                  }}
                  className="mt-1 w-full rounded-xl border border-cyan-400/40 bg-[#020b1e] px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-cyan-400 focus:outline-none uppercase"
                  required
                />
              </div>

              {!isActivated ? (
                <div className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-3 py-2 text-[10.5px] font-semibold text-amber-200">
                  বিঃদ্রঃ প্রথমবার ৳{activationFeeTaka}+ অ্যাড মানি অনুমোদিত হলে এককালীন ৳{activationFeeTaka} কেটে আপনার অ্যাকাউন্ট স্বয়ংক্রিয়ভাবে সক্রিয় হবে।
                </div>
              ) : (
                <div className="rounded-xl border border-emerald-400/40 bg-emerald-500/10 px-3 py-1.5 text-[10.5px] font-semibold text-emerald-200">
                  ✓ আপনার অ্যাকাউন্ট ইতিমধ্যে সক্রিয় — সম্পূর্ণ টাকা মূল ব্যালেন্সে যোগ হবে।
                </div>
              )}

              {depositModalError && (
                <div className="rounded-xl border border-rose-400/60 bg-rose-950/70 px-3 py-2 text-[11px] font-bold text-rose-200 flex items-center gap-1.5">
                  <AlertCircle size={14} className="shrink-0 text-rose-400" />
                  <span>{depositModalError}</span>
                </div>
              )}

              <button
                type="submit"
                disabled={depositBusy}
                className="mt-2 w-full rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 py-2 text-xs font-black text-white shadow-[0_0_15px_rgba(0,229,255,0.4)] hover:brightness-110 active:scale-95 transition disabled:opacity-50"
              >
                {depositBusy ? 'অনুরোধ পাঠানো হচ্ছে...' : 'অ্যাড মানি নিশ্চিত করুন'}
              </button>
            </form>

            {depositRequests.length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-white/10 space-y-1.5 max-h-28 overflow-y-auto">
                <p className="text-[10px] font-bold text-cyan-300">সাম্প্রতিক ডিপোজিট স্ট্যাটাস:</p>
                {depositRequests.slice(0, 3).map((dep) => {
                  const isDepPending = dep.status === 'pending'
                  const isDepApproved = dep.status === 'approved'
                  return (
                    <div key={dep.id} className="flex items-center justify-between rounded-lg bg-black/35 px-2.5 py-1.5 text-[10px]">
                      <span className="text-slate-200 font-semibold truncate">
                        {dep.provider} · ৳{Math.round(Number(dep.amount_paisa || 0) / 100)} · {dep.trx_id}
                      </span>
                      <span className={`font-black shrink-0 ml-2 ${
                        isDepApproved ? 'text-emerald-300' : isDepPending ? 'text-amber-300' : 'text-rose-300'
                      }`}>
                        {isDepApproved ? '✓ পেইড' : isDepPending ? '⏳ পেন্ডিং' : '✕ বাতিল'}
                      </span>
                    </div>
                  )
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================================================ */}
      {/* SET / UPDATE PAYMENT ACCOUNT MODAL                           */}
      {/* ============================================================ */}
      {showSetPaymentModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-3 backdrop-blur-md animate-fade-in">
          <div className="w-full max-w-sm rounded-3xl border-2 border-emerald-400/70 bg-gradient-to-b from-[#081f44] to-[#030e24] p-4 text-white shadow-[0_0_30px_rgba(16,185,129,0.4)]">
            <div className="flex items-center justify-between pb-2 border-b border-white/10">
              <h3 className="text-sm font-black text-white">উইথড্র পেমেন্ট নম্বর সেট / পরিবর্তন</h3>
              <button 
                onClick={() => setShowSetPaymentModal(false)}
                className="rounded-full bg-white/10 p-1 text-slate-300 hover:text-white"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSavePayment} className="mt-3 space-y-3">
              <div>
                <label className="block text-[10px] font-bold text-slate-300">
                  পেমেন্ট মাধ্যম বেছে নিন (প্রতিটির নম্বর আলাদাভাবে সেভ থাকবে)
                </label>
                <div className="mt-1 flex gap-2">
                  {providers.map((p) => {
                    const existingNum = getProviderNumber(p, savedPayment)
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => {
                          setSelectedWithdrawProvider(p)
                          setWithdrawProviderInitialized(true)
                          setNewPayNumber(existingNum)
                        }}
                        className={`flex-1 py-1.5 rounded-lg text-xs font-bold transition ${
                          selectedWithdrawProvider === p ? 'bg-emerald-500 text-white' : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        {p} {existingNum ? '✓' : ''}
                      </button>
                    )
                  })}
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold text-slate-300">
                  আপনার {selectedWithdrawProvider} নম্বর (১১ সংখ্যা)
                </label>
                <input
                  type="tel"
                  inputMode="numeric"
                  maxLength={11}
                  placeholder="017XXXXXXXX"
                  value={newPayNumber}
                  onChange={(e) => setNewPayNumber(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-cyan-400/40 bg-[#020b1e] px-3 py-1.5 text-xs text-white placeholder-slate-400 focus:border-cyan-400 focus:outline-none"
                  required
                />
                <p className="mt-1 text-[9.5px] text-cyan-200/75">
                  একবার সেভ করলে প্রতিবার আর লিখতে হবে না; পরে সেটিংস থেকেও পরিবর্তন করতে পারবেন।
                </p>
              </div>

              <button
                type="submit"
                disabled={savingPayment}
                className="w-full rounded-xl bg-gradient-to-r from-emerald-500 to-teal-600 py-2 text-xs font-black text-white shadow-[0_0_15px_rgba(16,185,129,0.4)] hover:brightness-110 active:scale-95 transition disabled:opacity-50"
              >
                {savingPayment ? 'সংরক্ষণ হচ্ছে...' : `${selectedWithdrawProvider} নম্বর সংরক্ষণ করুন`}
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Activation Modal */}
      {showActivationModal && (
        <ActivationModal
          isOpen={showActivationModal}
          bonusBalancePaisa={referBalancePaisa}
          onRequestAddMoney={() => {
            setShowActivationModal(false)
            setShowAddMoneyModal(true)
          }}
          onClose={() => setShowActivationModal(false)}
          onSuccess={() => {
            setShowActivationModal(false)
            void refreshProfile()
            void loadWalletData()
          }}
        />
      )}
    </Layout>
  )
}
