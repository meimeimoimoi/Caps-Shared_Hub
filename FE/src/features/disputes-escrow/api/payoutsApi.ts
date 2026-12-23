import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { api, ApiError } from '@/lib/api-client'
import { i18n } from '@/lib/i18n'
import { isExpertDemo } from '@/lib/expert-data-source'

const BASE = '/api/v1/admin/billing/payouts'
export const PAYOUT_PAGE_SIZE = DEFAULT_PAGE_SIZE

interface Envelope<T> {
  success: boolean
  data: T
  message?: string
}

export type PayoutStatus =
  | 'PENDING'
  | 'PROCESSING'
  | 'SUCCEEDED'
  | 'FAILED'
  /** Never sent: an outcome review gave this recipient nothing */
  | 'CANCELLED'
/** What allows holding for longer than 30 days in all */
export const HOLD_GROUNDS = ['AUTHORITY_REQUEST', 'BOTH_AGREED'] as const

/** One transfer to an expert (billing PayoutResponse); bank details are copied when it is created */
export interface Payout {
  id: string
  /** Null for money paid by mistake */
  settlementId: string | null
  /** The review case the payout settles; null in a transfer's own response */
  reviewCaseId: string | null
  payoutType: string
  /** A client paid twice or the wrong amount: this sends that money back, not the case fee */
  isExtra?: boolean
  recipientUserId: string
  amount: number
  bankName: string | null
  accountLast4: string | null
  holderName: string | null
  /** PENDING → PROCESSING (sent through PayOS) → SUCCEEDED, or FAILED (may be sent again) */
  status: PayoutStatus
  attemptCount: number
  lastError: string | null
  /** PayOS payout id of the current attempt */
  providerRef: string | null
  createdAt: string
  completedAt: string | null
  /** Settlement + 7 calendar days: it cannot be sent earlier */
  transferableFrom: string
  /** Staff must send it by then: 2 working days after the hold or the account check, null without a verified account */
  dueAt: string | null
  /** 1 working day before dueAt, when staff are reminded */
  remindAt: string | null
  /** Every allowed attempt failed; only another verified account of the expert is tried */
  attemptsExhausted: boolean
  /** Why staff hold it for review; null when it is not held */
  holdReason: string | null
  /** Staff must review the hold by then */
  holdReviewBy: string | null
  /** Days staff may still hold it without a special ground; all holds together last 30 */
  holdDaysLeft?: number
  /** What the transfer cost the platform once paid; the expert receives the full amount */
  transferFee: number | null
  /** Status changes, oldest first; never edited */
  history: PayoutHistoryEntry[]
}

/** One payout status change; actorUserId is null when the system or PayOS made it */
export interface PayoutHistoryEntry {
  /** A status, ON_HOLD / RELEASED when staff held or released it, ADJUSTED when a review changed the amount */
  status: PayoutStatus | 'ON_HOLD' | 'RELEASED' | 'ADJUSTED'
  attemptNo: number
  accountLast4: string | null
  actorUserId: string | null
  /** PayOS payout id, or the failure reason */
  note: string | null
  at: string
}

export interface PayoutPage {
  items: Payout[]
  page: number
  pageSize: number
  total: number
}

/** Staff filters on the payout table; empty fields do not filter */
export interface PayoutFilters {
  sortBy?: string
  sortDescending?: boolean
  status: string | null
  recipientUserId?: string
  /** Created on or after this day (YYYY-MM-DD, Vietnam time) */
  fromDay?: string
  /** Created on or before this day (YYYY-MM-DD, Vietnam time) */
  toDay?: string
  minAmount?: number
  maxAmount?: number
  /** EXPERT_PAYOUT or USER_REFUND; undefined for both */
  payoutType?: string
}

// A Vietnam calendar day as the instant it starts
const dayStart = (day: string) => `${day}T00:00:00+07:00`
const nextDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + 1)
  return d.toISOString().slice(0, 10)
}

/** Unsent payouts first, the most urgent on top (the server sorts by deadline) */
export async function getPayouts(
  filters: PayoutFilters,
  page: number,
  signal?: AbortSignal,
  pageSize = PAYOUT_PAGE_SIZE
): Promise<PayoutPage> {
  // Demo escrows carry their own payout state, so the demo has no separate payout list
  if (isExpertDemo)
    return { items: [], page, pageSize, total: 0 }
  const res = await api.get<Envelope<PayoutPage>>(BASE, {
    params: {
      sortBy: filters.sortBy,
      sortDescending: filters.sortDescending,
      status: filters.status ?? undefined,
      page,
      pageSize,
      recipientUserId: filters.recipientUserId || undefined,
      from: filters.fromDay ? dayStart(filters.fromDay) : undefined,
      to: filters.toDay ? dayStart(nextDay(filters.toDay)) : undefined,
      minAmount: filters.minAmount ?? undefined,
      maxAmount: filters.maxAmount ?? undefined,
      payoutType: filters.payoutType || undefined,
    },
    signal,
  })
  return res.data
}

/** Someone the table holds orders for, per kind (billing PayoutRecipientResponse) */
export interface PayoutRecipient {
  recipientUserId: string
  payoutType: string
  /** Account holder of their latest bank snapshot; null before they added an account */
  holderName: string | null
  total: number
  unsent: number
  /** Their email on the orders, to search by */
  email?: string | null
}

export async function getPayoutRecipients(
  signal?: AbortSignal
): Promise<PayoutRecipient[]> {
  if (isExpertDemo) return []
  const res = await api.get<Envelope<PayoutRecipient[]>>(`${BASE}/recipients`, {
    signal,
  })
  return res.data
}

/** Unsent payouts by deadline stage and the PayOS payout balance (billing PayoutSummaryResponse) */
export interface PayoutSummary {
  summary: {
    overdue: number
    overdueAmount: number
    dueSoon: number
    ready: number
    waitingForAccount: number
    amountToSend: number
    heldPastReview: number
  }
  /** Null when PayOS cannot be read */
  balance: number | null
  /** False when no PayOS payout channel is configured: staff pay by hand */
  channelAvailable: boolean
}

export async function getPayoutSummary(
  signal?: AbortSignal
): Promise<PayoutSummary | null> {
  if (isExpertDemo) return null
  const res = await api.get<Envelope<PayoutSummary>>(`${BASE}/summary`, {
    signal,
  })
  return res.data
}

type PayoutErrorKey =
  | 'payouts.errors.notTransferable'
  | 'payouts.errors.noAccount'
  | 'payouts.errors.notVerified'
  | 'payouts.errors.noAccountClient'
  | 'payouts.errors.notVerifiedClient'
  | 'payouts.errors.notFound'
  | 'payouts.errors.onHold'
  | 'payouts.errors.attemptsExhausted'
  | 'payouts.errors.insufficientBalance'
  | 'payouts.errors.held'
  | 'payouts.errors.selfTransfer'
  | 'payouts.errors.holdInvalid'
  | 'payouts.errors.notHeld'
  | 'payouts.errors.unavailable'
  | 'payouts.errors.sessionCheck'
  | 'payouts.errors.amountMismatch'
  | 'payouts.errors.manualInvalid'
  | 'payouts.errors.bankRefUsed'
  | 'payouts.errors.channelAvailable'

// Billing errors staff can hit on a transfer; others are in English, so they read as a plain failure
const ERRORS: Record<string, PayoutErrorKey> = {
  PAYOUT_NOT_TRANSFERABLE: 'payouts.errors.notTransferable',
  PAYOUT_NO_BANK_ACCOUNT: 'payouts.errors.noAccount',
  PAYOUT_ACCOUNT_NOT_VERIFIED: 'payouts.errors.notVerified',
  PAYOUT_NOT_FOUND: 'payouts.errors.notFound',
  PAYOUT_ON_HOLD: 'payouts.errors.onHold',
  PAYOUT_ATTEMPTS_EXHAUSTED: 'payouts.errors.attemptsExhausted',
  PAYOUT_INSUFFICIENT_BALANCE: 'payouts.errors.insufficientBalance',
  PAYOUT_HELD: 'payouts.errors.held',
  PAYOUT_SELF_TRANSFER: 'payouts.errors.selfTransfer',
  PAYOUT_HOLD_INVALID: 'payouts.errors.holdInvalid',
  PAYOUT_NOT_HELD: 'payouts.errors.notHeld',
  PAYMENT_UNAVAILABLE: 'payouts.errors.unavailable',
  SESSION_CHECK_UNAVAILABLE: 'payouts.errors.sessionCheck',
  PAYOUT_AMOUNT_MISMATCH: 'payouts.errors.amountMismatch',
  PAYOUT_MANUAL_INVALID: 'payouts.errors.manualInvalid',
  PAYOUT_BANK_REF_USED: 'payouts.errors.bankRefUsed',
  PAYOUT_CHANNEL_AVAILABLE: 'payouts.errors.channelAvailable',
}

// A client's refund names the client's account, not the expert's
const CLIENT_ERRORS: Partial<Record<PayoutErrorKey, PayoutErrorKey>> = {
  'payouts.errors.noAccount': 'payouts.errors.noAccountClient',
  'payouts.errors.notVerified': 'payouts.errors.notVerifiedClient',
}

const translated = (e: unknown, refund = false) => {
  let key = e instanceof ApiError && e.code ? ERRORS[e.code] : undefined
  if (!key || !(e instanceof ApiError)) return new Error(i18n.t('common:states.actionFailed'))
  if (refund) key = CLIENT_ERRORS[key] ?? key
  return new ApiError(String(i18n.t(key, { ns: 'admin' })), e.status, e.code)
}

async function action(
  id: string,
  name:
    | 'transfer'
    | 'refresh'
    | 'hold'
    | 'release'
    | 'manual/confirm'
    | 'manual/fail',
  body?: object
) {
  try {
    const res = await api.post<Envelope<Payout>>(
      `${BASE}/${encodeURIComponent(id)}/${name}`,
      body
    )
    return res.data
  } catch (e) {
    throw translated(e)
  }
}

/** Holds an unsent payout for review: a reason (10+ characters), a review date, and past 30 days in all a ground */
export const holdPayout = (
  id: string,
  reason: string,
  reviewDays: number,
  ground?: string
) => action(id, 'hold', { reason, reviewDays, ground })

/** Lifts a hold after review; the deadline restarts */
export const releasePayout = (id: string, note: string) =>
  action(id, 'release', { note: note || null })

/** Sends a PENDING or FAILED payout to the expert's bank account through PayOS */
export const transferPayout = (id: string) => action(id, 'transfer')

/** Asks PayOS for the outcome of a PROCESSING payout (PayOS sends no payout webhook) */
export const refreshPayout = (id: string) => action(id, 'refresh')

/** What staff type into the banking app to pay a payout by hand (billing PayoutTransferInfoResponse) */
export interface PayoutTransferInfo {
  payoutId: string
  bankBin: string
  bankName: string
  accountNumber: string
  accountHolderName: string
  amount: number
  description: string
  /** Sent back with the confirmation, so the payout records the account staff were shown */
  bankAccountId: string
}

/** The full account and amount of a manual transfer; only staff with the payout permission can read it */
export async function getPayoutTransferInfo(
  id: string,
  refund = false
): Promise<PayoutTransferInfo> {
  try {
    const res = await api.get<Envelope<PayoutTransferInfo>>(
      `${BASE}/${encodeURIComponent(id)}/manual`
    )
    return res.data
  } catch (e) {
    throw translated(e, refund)
  }
}

/** Confirms a manual transfer: bank transaction id, the amount typed again, when it was sent and the account shown */
export const confirmManualPayout = (
  id: string,
  bankRef: string,
  amount: number,
  transferredAt: string,
  bankAccountId?: string
) =>
  action(id, 'manual/confirm', {
    bankRef,
    amount,
    transferredAt,
    bankAccountId,
  })

/** Reports a failed manual transfer; it uses up one attempt */
export const failManualPayout = (id: string, reason: string) =>
  action(id, 'manual/fail', { reason })

/** Payouts paid within the Vietnam days [fromDay, toDay], as CSV, to match the monthly bank statement */
export async function downloadPaidPayoutsCsv(fromDay: string, toDay: string) {
  const blob = await api
    .get<Blob>(`${BASE}/export`, {
      params: { from: dayStart(fromDay), to: dayStart(nextDay(toDay)) },
      responseType: 'blob',
      timeout: 60_000,
    })
    .catch((e: unknown) => {
      throw translated(e)
    })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `payouts_${fromDay}_${toDay}.csv`
  link.click()
  URL.revokeObjectURL(url)
}
