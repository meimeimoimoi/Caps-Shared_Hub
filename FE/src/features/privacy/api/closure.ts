import { api, getApiBaseUrl } from '@/lib/api-client'
import type { CreditWallet, PaymentTransaction } from '@/features/credits/types'
import type { ReviewCaseDto } from '@/features/review-case/types'

const prefix = getApiBaseUrl().endsWith('/api') ? '/v1' : '/api/v1'
const endpoint = prefix + '/auth/local-closure'
type Envelope<T> = { data: T }
export type ClosureProgress = {
  ticket: string
  acknowledgeBy: string
  completeBy: string
  extendedDays: number
  extensionReason: string | null
  status: string
  pending: string[]
  receipts: {
    service: string
    reason: string
    state: string
    recheck: string | null
  }[]
}

const open = new Set([
  'AWAITING_PAYMENT',
  'PENDING_EXPERT_RESPONSE',
  'IN_REVIEW',
  'AWAITING_USER_INFORMATION',
  'AWAITING_ACCEPTANCE',
  'DISPUTED',
])
export async function checkObligations(signal: AbortSignal) {
  const [wallet, payments, cases] = await Promise.all([
    api.get<Envelope<CreditWallet>>(prefix + '/billing/wallet', { signal }),
    api.get<Envelope<PaymentTransaction[]>>(
      prefix + '/billing/wallet/payments',
      { signal }
    ),
    api.get<Envelope<ReviewCaseDto[]>>(prefix + '/review-cases', { signal }),
  ])
  return {
    balance: wallet.data.balance,
    held: wallet.data.held,
    pending: payments.data
      .filter((p) => p.status === 'PENDING')
      .reduce((sum, p) => sum + p.amount, 0),
    active: cases.data.filter((c) => open.has(c.status)).length,
    disputes: cases.data.filter((c) => c.status === 'DISPUTED').length,
  }
}

// Do not put the password or tracking capability into the query cache.
export async function submitClosure(
  currentPassword: string,
  trackingKey: string
) {
  await api.post<Envelope<ClosureProgress>>(endpoint, {
    currentPassword,
    trackingKey,
    confirm: true,
  })
}

export async function trackClosure(trackingKey: string) {
  return (
    await api.post<Envelope<ClosureProgress>>(endpoint + '/track', {
      trackingKey,
    })
  ).data
}

export type Decision = {
  id: string
  service: string
  evidence: string
  reason: string
  days: number
}
export type ClosureWork = {
  proofs: { evidence: string; service: string; checkedAt: string }[]
  progress: ClosureProgress
  reviews: (Decision & { author: string })[]
  actor: string
  canPropose: boolean
  canReview: boolean
}

export async function closureQueue(signal: AbortSignal) {
  return (
    await api.get<Envelope<ClosureWork | null>>(endpoint + '/work', { signal })
  ).data
}

// A System Admin proposes on /work; an assigned Author/Reviewer decides on /work/review (FIX-06.12).
export async function decideClosure(
  input: Decision & { ticket: string; approve: boolean | null }
) {
  const path = input.approve === null ? '/work' : '/work/review'
  return (await api.post<Envelope<ClosureWork>>(endpoint + path, input)).data
}
