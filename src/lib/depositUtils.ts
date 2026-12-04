export type DepositProvider = 'bKash' | 'Nagad' | 'Rocket'

export type DepositErrorContext =
  | 'user_submit'
  | 'user_load'
  | 'admin_load'
  | 'admin_review'

export interface DepositValidationInput {
  amount: string | number
  provider: string
  senderNumber: string
  trxId: string
}

export type DepositValidationResult =
  | {
      ok: true
      amountPaisa: number
      amountTaka: number
      provider: DepositProvider
      senderNumber: string
      trxId: string
    }
  | {
      ok: false
      error: string
    }

const ALLOWED_PROVIDERS: ReadonlySet<string> = new Set(['bKash', 'Nagad', 'Rocket'])

export function isValidBdPhone(raw: string): boolean {
  const clean = String(raw || '').replace(/[\s-]+/g, '').trim()
  return /^01[3-9]\d{8}$/.test(clean)
}

export function normalizeDepositPhone(raw: string): string {
  return String(raw || '').replace(/[\s-]+/g, '').trim()
}

export function normalizeDepositTrxId(raw: string): string {
  return String(raw || '').trim().toUpperCase()
}

export function validateDepositSubmission(
  input: DepositValidationInput
): DepositValidationResult {
  const provider = String(input.provider || '').trim()
  if (!ALLOWED_PROVIDERS.has(provider)) {
    return {
      ok: false,
      error: 'সঠিক পেমেন্ট মাধ্যম (bKash, Nagad অথবা Rocket) নির্বাচন করুন।',
    }
  }

  const amountTaka = Number(input.amount)
  if (!Number.isFinite(amountTaka) || amountTaka <= 0) {
    return {
      ok: false,
      error: 'সঠিক জমার পরিমাণ লিখুন।',
    }
  }
  if (amountTaka < 100) {
    return {
      ok: false,
      error: 'সর্বনিম্ন জমার পরিমাণ ৳১০০।',
    }
  }

  const senderNumber = normalizeDepositPhone(input.senderNumber)
  if (!isValidBdPhone(senderNumber)) {
    return {
      ok: false,
      error: 'সঠিক ১১ সংখ্যার মোবাইল নম্বর দিন (যেমন: 01922236743)।',
    }
  }

  const trxId = normalizeDepositTrxId(input.trxId)
  if (!trxId || trxId.length < 4 || trxId.length > 64 || /\s/.test(trxId)) {
    return {
      ok: false,
      error: 'সঠিক ট্রানজেকশন আইডি (TrxID) লিখুন।',
    }
  }

  const amountPaisa = Math.round(amountTaka * 100)
  if (!Number.isFinite(amountPaisa) || amountPaisa <= 0) {
    return {
      ok: false,
      error: 'সঠিক জমার পরিমাণ লিখুন।',
    }
  }

  return {
    ok: true,
    amountPaisa,
    amountTaka,
    provider: provider as DepositProvider,
    senderNumber,
    trxId,
  }
}

export function formatDepositErrorMessage(
  err: any,
  context: DepositErrorContext
): { message: string; fixSqlRequired: boolean } {
  const rawMessage = String(err?.message || '')
  const rawCode = String(err?.code || '')
  const lower = rawMessage.toLowerCase()

  if (
    lower.includes('admin_required') ||
    lower.includes('not authorized') ||
    lower.includes('unauthorized')
  ) {
    return {
      message: 'এই কাজ করার অনুমতি নেই।',
      fixSqlRequired: false,
    }
  }

  if (lower.includes('request_not_found')) {
    return {
      message: 'Deposit Request পাওয়া যায়নি।',
      fixSqlRequired: false,
    }
  }

  if (
    lower.includes('request_already_processed') ||
    lower.includes('deposit_already_credited')
  ) {
    return {
      message: 'এই Request ইতোমধ্যে Approve করা হয়েছে।',
      fixSqlRequired: false,
    }
  }

  if (lower.includes('invalid_deposit_amount')) {
    return {
      message: 'সঠিক ডিপোজিট পরিমাণ পাওয়া যায়নি।',
      fixSqlRequired: false,
    }
  }

  if (
    rawCode === '23505' ||
    lower.includes('deposit_requests_trx_id_unique') ||
    lower.includes('duplicate key') ||
    (lower.includes('unique') && lower.includes('trx_id'))
  ) {
    return {
      message: 'এই TrxID দিয়ে ইতিমধ্যে একটি অনুরোধ জমা করা হয়েছে!',
      fixSqlRequired: false,
    }
  }

  if (
    rawCode === '23514' ||
    lower.includes('violates check constraint')
  ) {
    return {
      message: 'সঠিক পরিমাণ, প্রেরক নম্বর ও পেমেন্ট মাধ্যম দিন।',
      fixSqlRequired: false,
    }
  }

  const isSchemaOrRpcMissing =
    rawCode === 'PGRST205' ||
    rawCode === 'PGRST202' ||
    rawCode === 'PGRST204' ||
    rawCode === '42P01' ||
    rawCode === '42883' ||
    rawCode === '42703' ||
    lower.includes('could not find the table') ||
    lower.includes('could not find the function') ||
    lower.includes('schema cache') ||
    /relation\s+[^\n]*does not exist/i.test(rawMessage) ||
    /function\s+[^\n]*does not exist/i.test(rawMessage) ||
    /column\s+[^\n]*does not exist/i.test(rawMessage)

  if (isSchemaOrRpcMissing) {
    if (context === 'admin_load' || context === 'admin_review') {
      return {
        message: 'ডাটাবেজে ডিপোজিট স্কিমা বা অনুমোদন ফাংশন আপডেট প্রয়োজন। নিচের SQL কপি করে Supabase SQL Editor-এ রান করুন।',
        fixSqlRequired: true,
      }
    }
    return {
      message: 'আপনার Request জমা দেওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।',
      fixSqlRequired: false,
    }
  }

  const isPermissionOrRls =
    rawCode === '42501' ||
    lower.includes('permission denied') ||
    lower.includes('row-level security') ||
    lower.includes('insufficient_privilege')

  if (isPermissionOrRls) {
    if (context === 'admin_review') {
      return {
        message: 'এই কাজ করার অনুমতি নেই।',
        fixSqlRequired: true,
      }
    }
    if (context === 'admin_load') {
      return {
        message: 'এই কাজ করার অনুমতি নেই। অ্যাডমিন সেশন বা ডাটাবেজ অনুমোদন যাচাই করুন।',
        fixSqlRequired: true,
      }
    }
    return {
      message: 'আপনার Request জমা দেওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।',
      fixSqlRequired: false,
    }
  }

  if (
    lower.includes('failed to fetch') ||
    lower.includes('load failed') ||
    lower.includes('networkerror')
  ) {
    return {
      message: 'সার্ভারের সাথে সংযোগ পাওয়া যাচ্ছে না। ইন্টারনেট সংযোগ পরীক্ষা করে আবার চেষ্টা করুন।',
      fixSqlRequired: false,
    }
  }

  if (context === 'admin_review') {
    return {
      message: 'Request প্রক্রিয়াকরণ করা যায়নি। পরে আবার চেষ্টা করুন।',
      fixSqlRequired: false,
    }
  }

  if (context === 'admin_load') {
    return {
      message: 'ডিপোজিট তালিকা লোড করা যায়নি। পরে আবার চেষ্টা করুন।',
      fixSqlRequired: false,
    }
  }

  return {
    message: 'আপনার Request জমা দেওয়া যাচ্ছে না। পরে আবার চেষ্টা করুন।',
    fixSqlRequired: false,
  }
}
