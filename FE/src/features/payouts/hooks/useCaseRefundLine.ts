import { useTranslation } from 'react-i18next'
import { useFormatters } from '@/hooks/useFormatters'
import { useMyPayouts } from './useMyPayouts'

/** A case's refund as one line for the printed settlement statement: sent (with the bank reference) or not yet */
export function useCaseRefundLine(caseId: string) {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { data } = useMyPayouts()
  // ponytail: reads the newest page of refunds only, like CaseRefundStatus
  const refund = data?.items.find((p) => p.reviewCaseId === caseId && !p.isExtra)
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
