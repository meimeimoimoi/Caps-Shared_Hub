import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ChevronRight } from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { CASE_STATUS } from '@/lib/constants'
import { cn } from '@/lib/utils'
import type { CaseStatus, ReviewCase } from '../types'
import { CLOSED_STATUSES, RAIL, RAIL_STEP, useCaseFormat } from '../ui'

/* The deadline that matters in each status; it also names the sentence in dashboard.next */
const DUE: Partial<Record<CaseStatus, keyof NonNullable<ReviewCase['due']>>> = {
  AWAITING_PAYMENT: 'payment',
  PENDING_EXPERT_RESPONSE: 'response',
  IN_REVIEW: 'delivery',
  AWAITING_USER_INFORMATION: 'info',
  AWAITING_ACCEPTANCE: 'acceptance',
  AWAITING_FIX: 'fix',
}

/** Running cases with their step and next deadline, then closed ones on a single line each. */
export function RecentCases({ cases }: { cases: ReviewCase[] }) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const closed = cases.filter((c) => CLOSED_STATUSES.includes(c.status))
  const running = cases.filter((c) => !closed.includes(c))

  const nextOf = (c: ReviewCase) => {
    if (c.status === 'DISPUTED') return t('dashboard.next.dispute')
    const key = DUE[c.status]
    const due = key && c.due?.[key]
    if (!due) return null
    return new Date(due).getTime() < Date.now()
      ? t('dashboard.next.late', { at: f.at(due) })
      : t(`dashboard.next.${key as 'payment'}`, { at: f.at(due) })
  }

  const group = (
    title: string,
    items: ReviewCase[],
    row: (c: ReviewCase) => ReactNode,
    rowClass: string
  ) =>
    items.length > 0 && (
      <div className="mt-5">
        <h3 className="text-fg-strong mb-2.5 text-sm font-semibold">
          {title}{' '}
          <span className="num text-fg-muted font-normal">{items.length}</span>
        </h3>
        <ul>
          {items.map((c) => (
            <li key={c.id} className="border-border-subtle border-t">
              <Link
                to={`/cases/${c.id}`}
                className={cn(
                  'group hover:bg-sunken/50 focus-visible:outline-accent flex items-center gap-4 focus-visible:outline-2 focus-visible:outline-offset-2',
                  rowClass
                )}
              >
                {row(c)}
                <ChevronRight
                  size={18}
                  aria-hidden="true"
                  className="text-fg-muted shrink-0"
                />
              </Link>
            </li>
          ))}
        </ul>
      </div>
    )

  const title = (c: ReviewCase) => (
    <span className="text-fg-strong group-hover:text-accent-text truncate font-semibold">
      {c.title}
    </span>
  )
  const updated = (c: ReviewCase) => c.timeline[0] && f.at(c.timeline[0].at)

  return (
    <>
      {group(
        t('cases.filters.active'),
        running,
        (c) => {
          const { tone } = CASE_STATUS[c.status]
          const step = (RAIL_STEP[c.status] ?? 0) + 1
          return (
            <span className="grid min-w-0 flex-1 items-center gap-x-8 gap-y-3 md:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <span className="grid min-w-0">
                {title(c)}
                <span className="text-fg-muted num text-sm">
                  {[
                    c.code,
                    updated(c) && t('dashboard.updated', { at: updated(c) }),
                  ]
                    .filter(Boolean)
                    .join(', ')}
                </span>
              </span>
              <span className="grid min-w-0 gap-2">
                <span className="flex flex-wrap justify-between gap-x-4 text-sm">
                  <span
                    className={cn(
                      'font-semibold',
                      tone === 'accent'
                        ? 'text-accent-text'
                        : tone === 'warning'
                          ? 'text-warning'
                          : 'text-fg-strong'
                    )}
                  >
                    {t(`status.${c.status}`)}
                  </span>
                  <span className="text-fg-muted num">{nextOf(c)}</span>
                </span>
                <span
                  role="img"
                  aria-label={t('dashboard.step', { step, total: RAIL.length })}
                  className="flex gap-1"
                >
                  {RAIL.map((k, i) => (
                    <span
                      key={k}
                      className={cn(
                        'h-1.5 flex-1 rounded-full',
                        i >= step
                          ? 'bg-border'
                          : tone === 'accent'
                            ? 'bg-accent'
                            : tone === 'warning'
                              ? 'bg-warning'
                              : 'bg-fg-muted'
                      )}
                    />
                  ))}
                </span>
              </span>
            </span>
          )
        },
        'py-4'
      )}
      {group(
        t('cases.filters.closed'),
        closed,
        (c) => {
          const { tone } = CASE_STATUS[c.status]
          return (
            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1.5">
              <span className="flex min-w-0 flex-1 basis-60 items-baseline gap-3">
                {title(c)}
                <span className="text-fg-muted num shrink-0 text-sm">
                  {c.code}
                </span>
              </span>
              <span className="text-fg-muted num text-sm">{updated(c)}</span>
              <span className="sm:min-w-44 sm:text-right">
                <StatusBadge
                  showIndicator={false}
                  status={{
                    label: t(`status.${c.status}`),
                    // Plain statuses would be the only ones without a badge here
                    tone: tone === 'plain' ? 'neutral' : tone,
                  }}
                />
              </span>
            </span>
          )
        },
        'py-3'
      )}
    </>
  )
}
