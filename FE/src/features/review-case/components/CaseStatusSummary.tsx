import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { staggerDelay } from '@/components/ui/motion/tokens'
import { useFormatters } from '@/hooks/useFormatters'
import type { CaseStatus, ReviewCase } from '../types'
import { ACTION_STATUSES } from '../ui'

/* Four buckets a client cares about, in the order a case moves through them */
const BUCKETS: {
  key: 'action' | 'inProgress' | 'completed' | 'closed'
  statuses: CaseStatus[]
}[] = [
  { key: 'action', statuses: ACTION_STATUSES },
  {
    key: 'inProgress',
    statuses: [
      'PENDING_EXPERT_RESPONSE',
      'PAYMENT_CONFIRMED',
      'IN_REVIEW',
      'AWAITING_FIX',
      'DISPUTED',
    ],
  },
  { key: 'completed', statuses: ['COMPLETED', 'RESOLVED'] },
  {
    key: 'closed',
    statuses: [
      'TERMINATED',
      'CANCELLED',
      'CANCELLED_UNPAID',
      'DECLINED_BY_EXPERT',
      'EXPERT_RESPONSE_TIMEOUT',
      'WITHDRAWN',
    ],
  },
]

/** One-hue bar list: how many of the client's cases sit in each stage. */
export function CaseStatusSummary({ cases }: { cases: ReviewCase[] }) {
  const { t } = useTranslation('reviewCase')
  const { number } = useFormatters()
  const id = useId()
  const rows = BUCKETS.map((b) => ({
    key: b.key,
    value: cases.filter((c) => b.statuses.includes(c.status)).length,
  }))
  const max = Math.max(1, ...rows.map((r) => r.value))

  return (
    <section className="paper p-5" aria-labelledby={id}>
      <h2 id={id} className="text-h2">
        {t('dashboard.charts.casesTitle')}{' '}
        <span className="num text-fg-muted">({number(cases.length)})</span>
      </h2>
      {cases.length === 0 ? (
        <p className="text-fg-muted mt-6 text-sm">
          {t('dashboard.charts.casesEmpty')}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {rows.map((row, i) => (
            <li
              key={row.key}
              className="grid grid-cols-[minmax(0,8.5rem)_1fr_auto] items-center gap-3 text-sm"
            >
              <span className="text-fg truncate">
                {t(`dashboard.charts.bucket.${row.key}`)}
              </span>
              <span className="bg-sunken h-2 overflow-hidden rounded-full">
                <span
                  className="motion-bar-x bg-accent block h-full rounded-full"
                  style={{
                    width: `${(row.value / max) * 100}%`,
                    animationDelay: `${staggerDelay(i, 60)}ms`,
                  }}
                />
              </span>
              <span className="num text-fg-strong w-6 text-right font-semibold tabular-nums">
                {number(row.value)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
