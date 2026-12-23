import type { Escrow } from '../types/index.ts'

/** An escrow as billing returns it (EscrowResponse) */
export interface EscrowDto {
  id: string
  reviewCaseId: string
  userId: string
  amount: number
  status: string
  createdAt: string
  updatedAt: string
  /** The refund transfer to the client (payout status); null without one */
  refundStatus?: string | null
  /** The released share's transfer to the expert (payout status); null without one */
  payoutStatus?: string | null
  /** When the last transfer out of the case went through, once they all have */
  transferredAt?: string | null
  /** The settled split; all three are null while the fee is held */
  userRefundAmount?: number | null
  expertPayoutAmount?: number | null
  platformFeeAmount?: number | null
}

// Released credits wait in a PENDING payout, so they read as a scheduled payout here.
// Unknown states never map to HELD, the only state that offers release and refund.
const STATUS: Record<string, Escrow['status']> = {
  HELD: 'HELD',
  RELEASED: 'PAYOUT_SCHEDULED',
  REFUNDED: 'REFUNDED',
}

// A closed escrow follows its transfers: the money leaves only when staff send them
function statusOf(e: EscrowDto): Escrow['status'] {
  if (
    e.status === 'REFUNDED' &&
    e.refundStatus &&
    e.refundStatus !== 'SUCCEEDED'
  )
    return e.refundStatus === 'FAILED' ? 'REFUND_FAILED' : 'REFUND_PENDING'
  if (e.status === 'RELEASED') {
    if (e.payoutStatus === 'FAILED') return 'PAYOUT_FAILED'
    if (e.refundStatus === 'FAILED') return 'REFUND_FAILED'
    if (e.transferredAt) return 'PAID'
    // Nothing for the expert, only the client's share to send back
    if (!e.payoutStatus && e.refundStatus) return 'REFUND_PENDING'
  }
  return STATUS[e.status] ?? 'PAYOUT_SCHEDULED'
}

/** Billing knows the payer by id only, not the expert or the PayOS order: those cells show a dash */
export function toEscrow(e: EscrowDto): Escrow {
  return {
    caseId: e.reviewCaseId,
    client: e.userId,
    expert: '—',
    amount: e.amount,
    status: statusOf(e),
    nextAt: e.transferredAt ?? e.updatedAt,
    paidAt: e.createdAt,
    payosRef: '—',
    payoutAccount: '—',
    split:
      e.expertPayoutAmount == null
        ? null
        : {
            client: e.userRefundAmount ?? 0,
            expert: e.expertPayoutAmount,
            platform: e.platformFeeAmount ?? 0,
          },
    history: [],
  }
}

/** Billing's split on release: the fee is rounded down, the expert gets the rest */
export function releaseSplit(amount: number, platformFeePct: number) {
  const fee = Math.floor((amount * platformFeePct) / 100)
  return { fee, expert: amount - fee }
}
