import { useTranslation } from 'react-i18next'
import { useFormatters } from '@/hooks/useFormatters'
import { caseCode } from '@/features/review-case/mapper'
import { useMyPayouts } from '../hooks/useMyPayouts'
import { HelpTip } from '@/components/ui/feedback/help-tip'

/**
 * Shown before a client pays for a new case while an earlier fee is still on its way back: the refund goes to their
 * bank on its own and is never used for this payment, so they are not surprised to pay twice for a few days.
 */
export function PendingRefundNote({ compact = false, iconOnly = false }: { compact?: boolean; iconOnly?: boolean }) {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { data } = useMyPayouts()
  // ponytail: reads the newest page only; unsent refunds are recent, so older pages hardly ever hold one
  const unsent = (data?.items ?? []).filter(
    (p) => p.status !== 'SUCCEEDED' && p.status !== 'CANCELLED'
  )
  if (unsent.length === 0) return null
  const amount = format.money(unsent.reduce((sum, p) => sum + p.amount, 0))
  const only = unsent.length === 1 ? unsent[0] : null
  const text = !only
    ? t('request.pendingRefund.many', { count: unsent.length, amount })
    : t(
        only.dueAt
          ? 'request.pendingRefund.oneBy'
          : 'request.pendingRefund.one',
        {
          code: only.reviewCaseId ? caseCode(only.reviewCaseId) : '',
          amount,
          date: only.dueAt
            ? format.timestamp(only.dueAt, 'Asia/Ho_Chi_Minh', {
                day: '2-digit',
                month: '2-digit',
                year: 'numeric',
              })
            : '',
        }
      )
  if (iconOnly) return <HelpTip label={t('request.pendingRefund.helpLabel')}>{text}</HelpTip>
  if (compact) return (
    <div role="note" className="text-fg mt-4 flex items-center gap-2 text-sm">
      <span>{t('request.pendingRefund.short', { amount })}</span>
      <HelpTip label={t('request.pendingRefund.helpLabel')}>{text}</HelpTip>
    </div>
  )
  return (
    <p
      role="note"
      className="border-border-subtle bg-sunken text-fg-muted mt-6 rounded-md border p-3 text-sm"
    >
      {text}
    </p>
  )
}
