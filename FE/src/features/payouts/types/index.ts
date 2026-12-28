export type PayoutStatus =
  'PENDING' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED'

/** One of the signed-in expert's payouts (billing MyPayoutResponse) */
export interface MyPayout {
  id: string
  reviewCaseId: string | null
  amount: number
  /** Bank details copied when the payout was created; null until a default account exists */
  bankName: string | null
  accountLast4: string | null
  status: PayoutStatus
  /** Staff hold it, or the case's outcome is under review; the reason is not shown to the recipient */
  isHeld: boolean
  /** Every transfer attempt failed: the expert must link another verified account */
  attemptsExhausted: boolean
  createdAt: string
  /** Settlement + 7 days: it cannot be sent earlier */
  transferableFrom: string
  completedAt: string | null
  /** The bank's transaction reference once sent, to trace it with the bank */
  bankRef?: string | null
  /** When staff must have sent it: 2 working days after it became ready; null until a verified account exists */
  dueAt?: string | null
  /** Money paid twice or by mistake, sent back on its own: not the case's refund */
  isExtra?: boolean
}

export interface MyPayoutPage {
  items: MyPayout[]
  page: number
  pageSize: number
  total: number
  /** Sum of SUCCEEDED payouts */
  paidAmount: number
  /** Sum of every payout not paid yet (PENDING, PROCESSING, FAILED) */
  unsentAmount: number
}
