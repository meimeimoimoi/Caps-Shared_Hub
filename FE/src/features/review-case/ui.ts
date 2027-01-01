import { useMemo } from 'react'
import { useFormatters } from '@/hooks/useFormatters'
import { i18n } from '@/lib/i18n'
import type { CaseStatus, ReviewCase } from './types'

const TIMEZONE = 'Asia/Ho_Chi_Minh'

/** A key that may have no translation; the app's missing-key handler ignores defaultValue, so callers need a null. */
export const caseText = (key: string, options: object = {}) =>
  i18n.exists(key, { ns: 'reviewCase' })
    ? (i18n.t(key as never, { ns: 'reviewCase', ...options }) as string)
    : null

export const fieldClass =
  'bg-paper border-border-control text-fg-strong placeholder:text-fg-muted rounded-control shadow-control aria-[invalid=true]:border-danger w-full border px-3 py-2.5 text-base transition-[border-color] focus:border-accent'

export function useCaseFormat() {
  const format = useFormatters()
  return useMemo(
    () => ({
      money: (v: number) => format.money(v),
      at: (v: string) =>
        format.timestamp(v, TIMEZONE, {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }),
    }),
    [format]
  )
}

/* Nhóm trạng thái cho danh sách, tổng quan và ví */
export const ACTION_STATUSES: CaseStatus[] = [
  'AWAITING_PAYMENT',
  'AWAITING_USER_INFORMATION',
  'AWAITING_ACCEPTANCE',
]
export const CLOSED_STATUSES: CaseStatus[] = [
  'COMPLETED',
  'RESOLVED',
  'TERMINATED',
  'CANCELLED',
  'CANCELLED_UNPAID',
  'DECLINED_BY_EXPERT',
  'EXPERT_RESPONSE_TIMEOUT',
  'WITHDRAWN',
]
// The client pays first, then the expert answers: the reverse of the demo's order
export const RAIL = ['payment', 'accept', 'review', 'acceptance'] as const
export const RAIL_STEP: Partial<Record<CaseStatus, number>> = {
  AWAITING_PAYMENT: 0,
  CANCELLED_UNPAID: 0,
  PENDING_EXPERT_RESPONSE: 1,
  DECLINED_BY_EXPERT: 1,
  EXPERT_RESPONSE_TIMEOUT: 1,
  WITHDRAWN: 1,
  IN_REVIEW: 2,
  AWAITING_USER_INFORMATION: 2,
  TERMINATED: 2,
  AWAITING_ACCEPTANCE: 3,
  AWAITING_FIX: 3,
  DISPUTED: 3,
  COMPLETED: 4,
  RESOLVED: 4,
}

// CANCELLED without a settlement means the client cancelled before paying
const UNPAID: CaseStatus[] = [
  'PENDING_EXPERT_RESPONSE',
  'DECLINED_BY_EXPERT',
  'EXPERT_RESPONSE_TIMEOUT',
  'WITHDRAWN',
  'AWAITING_PAYMENT',
  'CANCELLED_UNPAID',
  'CANCELLED',
]

// In a real case the client pays before the expert answers
const LIVE_UNPAID: CaseStatus[] = ['AWAITING_PAYMENT', 'CANCELLED_UNPAID']

export const fundsOf = (c: ReviewCase) =>
  c.settlement
    ? 'settled'
    : c.dispute
      ? 'locked'
      : (c.live ? LIVE_UNPAID : UNPAID).includes(c.status)
        ? 'none'
        : 'held'

export const FUNDS_TONE = {
  none: 'neutral',
  held: 'info',
  locked: 'warning',
  settled: 'success',
} as const

/**
 * Both parties add evidence until the statement window ends; an extension reopens it until the new decision
 * deadline (the API refuses after that). A dispute without the dates (demo data) stays open.
 */
export function evidenceOpen(d: { statementDueBy?: string; decideBy?: string; extended?: boolean }) {
  const until = d.extended ? d.decideBy : d.statementDueBy
  return !until || new Date(until).getTime() > Date.now()
}
