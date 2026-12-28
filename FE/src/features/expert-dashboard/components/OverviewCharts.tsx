import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useExpertPresentation } from '../hooks/useExpertPresentation'
import type { DashboardDto, WorkStatus } from '../types'

/** Both charts describe the same loaded snapshot; unavailable data is never zero-filled. */
export function OverviewCharts({
  queue,
  generatedAt,
}: {
  queue: DashboardDto['queue']
  generatedAt: string
}) {
  const { t } = useTranslation('expert')
  const display = useExpertPresentation()
  if (queue.status !== 'available') return null
  const items = queue.data.items
  const stages: { status: WorkStatus; color: string }[] = [
    { status: 'PENDING_EXPERT_RESPONSE', color: 'var(--ui-chart-response)' },
    { status: 'PAYMENT_CONFIRMED', color: 'var(--ui-chart-ready)' },
    { status: 'IN_REVIEW', color: 'var(--ui-chart-review)' },
    {
      status: 'AWAITING_USER_INFORMATION',
      color: 'var(--ui-chart-information)',
    },
    { status: 'AWAITING_ACCEPTANCE', color: 'var(--ui-chart-acceptance)' },
    { status: 'AWAITING_FIX', color: 'var(--ui-accent)' },
    { status: 'DISPUTED', color: 'var(--ui-chart-disputed)' },
  ]
  const segments = stages
    .map((stage) => ({
      ...stage,
      count: items.filter((item) => item.status === stage.status).length,
    }))
    .filter((stage) => stage.count > 0)
  const now = Date.parse(generatedAt)
  const deadlines = [0, 0, 0, 0]
  for (const item of items) {
    if (item.deadline.actor !== 'EXPERT' || item.deadline.paused) continue
    const due = item.deadline.at ? Date.parse(item.deadline.at) : NaN
    if (!Number.isFinite(due) || !Number.isFinite(now)) deadlines[3]++
    else if (item.deadline.overdue || due <= now) deadlines[0]++
    else if (due - now <= 86400000) deadlines[1]++
    else deadlines[2]++
  }
  const max = Math.max(1, ...deadlines)
  const colors = [
    'var(--ui-danger)',
    'var(--ui-accent)',
    'var(--ui-chart-review)',
    'var(--ui-text-muted)',
  ]
  let offset = 0
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section
        className="border-border-subtle bg-paper min-w-0 rounded-2xl border p-5 sm:p-6"
        aria-labelledby="overview-distribution"
      >
        <div className="flex items-center gap-2">
          <h2 id="overview-distribution" className="text-lg font-semibold">
            {t('workloadMix')}
          </h2>
          <HelpTip label={t('workloadMix')}>
            {t('overviewUi.chartScope')}
          </HelpTip>
        </div>
        {items.length === 0 ? (
          <p className="text-fg-muted py-12 text-center text-sm">
            {t('overviewUi.noChartData')}
          </p>
        ) : (
          <div className="mt-6 flex flex-col items-center gap-6 sm:flex-row">
            <svg
              viewBox="0 0 160 160"
              role="img"
              aria-label={segments
                .map(
                  (stage) => `${display.status(stage.status)}: ${stage.count}`
                )
                .join(', ')}
              className="size-44 shrink-0 -rotate-90"
            >
              {segments.map((stage) => {
                const length = (stage.count / items.length) * 100
                const start = offset
                offset += length
                return (
                  <circle
                    key={stage.status}
                    cx="80"
                    cy="80"
                    r="60"
                    fill="none"
                    stroke={stage.color}
                    strokeWidth="18"
                    pathLength="100"
                    strokeDasharray={`${length} ${100 - length}`}
                    strokeDashoffset={-start}
                  />
                )
              })}
              <g transform="rotate(90 80 80)" fill="currentColor">
                <text
                  x="80"
                  y="80"
                  textAnchor="middle"
                  className="text-3xl font-semibold"
                >
                  {display.number(items.length)}
                </text>
                <text
                  x="80"
                  y="102"
                  textAnchor="middle"
                  className="text-fg-muted fill-current text-xs"
                >
                  {t('overviewUi.loadedCases')}
                </text>
              </g>
            </svg>
            <ul className="grid w-full min-w-0 gap-3">
              {segments.map((stage) => (
                <li
                  key={stage.status}
                  className="flex items-center gap-2 text-sm"
                >
                  <span
                    className="size-2.5 shrink-0 rounded-full"
                    style={{ background: stage.color }}
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1">
                    {display.status(stage.status)}
                  </span>
                  <strong>{display.number(stage.count)}</strong>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
      <section
        className="border-border-subtle bg-paper min-w-0 rounded-2xl border p-5 sm:p-6"
        aria-labelledby="overview-deadlines"
      >
        <div className="flex items-center gap-2">
          <h2 id="overview-deadlines" className="text-lg font-semibold">
            {t('overviewUi.deadlines')}
          </h2>
          <HelpTip label={t('overviewUi.deadlines')}>
            {t('overviewUi.deadlinesHelp')}
          </HelpTip>
        </div>
        {deadlines.every((count) => count === 0) ? (
          <p className="text-fg-muted py-12 text-center text-sm">
            {t('overviewUi.noWork')}
          </p>
        ) : (
          <ul className="mt-6 grid gap-5">
            {deadlines.map((count, index) => (
              <li key={index}>
                <div className="mb-2 flex justify-between gap-2 text-sm">
                  <span>
                    {t(
                      (
                        [
                          'overviewUi.deadlineOverdue',
                          'overviewUi.deadlineSoon',
                          'overviewUi.deadlineLater',
                          'overviewUi.deadlineUnknown',
                        ] as const
                      )[index]
                    )}
                  </span>
                  <strong>{display.number(count)}</strong>
                </div>
                <div
                  className="bg-sunken h-3 overflow-hidden rounded-full"
                  aria-hidden="true"
                >
                  <div
                    className="h-full rounded-full transition-[width] duration-500 motion-reduce:transition-none"
                    style={{
                      width: `${(count / max) * 100}%`,
                      background: colors[index],
                    }}
                  />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
