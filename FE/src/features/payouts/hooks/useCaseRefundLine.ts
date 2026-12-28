import { useTranslation } from 'react-i18next'
import { useFormatters } from '@/hooks/useFormatters'
import type { MyPayout } from '../types'
import { useMyPayouts } from './useMyPayouts'

/** The refund that counts for a case: one cancelled by an outcome review is over */
export const caseRefundOf = (items: MyPayout[] | undefined, caseId: string) =>
  items?.find(
    (p) => p.reviewCaseId === caseId && !p.isExtra && p.status !== 'CANCELLED'
  )

/** A case's refund as one line for the printed settlement statement: sent (with the bank reference) or not yet */
export function useCaseRefundLine(caseId: string) {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { data } = useMyPayouts()
  // ponytail: reads the newest page of refunds only, like CaseRefundStatus
  const refund = caseRefundOf(data?.items, caseId)
  if (!refund) return null
  const day = (at: string) =>
    format.timestamp(at, 'Asia/Ho_Chi_Minh', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  if (refund.status !== 'SUCCEEDED')
    return refund.dueAt
      ? t('statement.refundDue', { date: day(refund.dueAt) })
      : t('statement.refundPending')
  const sent = t('wallet.refunds.sent', {
    date: refund.completedAt ? day(refund.completedAt) : '',
  })
  return refund.bankRef
    ? `${sent} · ${t('wallet.refunds.bankRef', { ref: refund.bankRef })}`
    : sent
}
