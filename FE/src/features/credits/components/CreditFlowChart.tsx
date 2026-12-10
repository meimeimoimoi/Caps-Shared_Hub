import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { staggerDelay } from '@/components/ui/motion/tokens'
import { useFormatters } from '@/hooks/useFormatters'
import { cn } from '@/lib/utils'
import type { CreditLedgerEntry } from '../types'

const MONTHS = 6
const PLOT_H = 160
// Validated categorical tokens, in their fixed order
const SERIES = [
  { key: 'topUp', color: 'var(--ui-series-1)' },
  { key: 'used', color: 'var(--ui-series-2)' },
] as const

/** Round axis: about 4 steps of 1/2/5 × 10^n */
function niceTicks(max: number) {
  if (max <= 0) return [0]
  const raw = max / 4
  const pow = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? raw
  return Array.from({ length: Math.ceil(max / step) + 1 }, (_, i) => i * step)
}

const monthKey = (date: Date) => `${date.getFullYear()}-${date.getMonth()}`

/**
 * Credits topped up vs used per month (last 6). "Used" is the net of every non-top-up movement,
 * so holds that are released or refunded cancel out and only what was really spent remains.
 */
function monthlyFlow(ledger: CreditLedgerEntry[], now = new Date()) {
  const months = Array.from({ length: MONTHS }, (_, i) => {
    const date = new Date(
      now.getFullYear(),
      now.getMonth() - (MONTHS - 1 - i),
      1
    )
    return { date, topUp: 0, net: 0 }
  })
  const byKey = new Map(months.map((m) => [monthKey(m.date), m]))
  for (const entry of ledger) {
    const month = byKey.get(monthKey(new Date(entry.createdAt)))
    if (!month) continue
    if (entry.entryType === 'TOPUP') month.topUp += entry.amount
    else month.net += entry.amount
  }
  return months.map((m) => ({
    date: m.date,
    values: [m.topUp, Math.max(0, -m.net)] as [number, number],
  }))
}

/** Grouped columns: credits topped up and used per month, with a hover/focus tooltip and a table. */
export function CreditFlowChart({ ledger }: { ledger: CreditLedgerEntry[] }) {
  const { t, i18n } = useTranslation('reviewCase')
  const { number } = useFormatters()
  const id = useId()
  const [active, setActive] = useState<number | null>(null)
  const columns = monthlyFlow(ledger)
  const empty = columns.every((c) => c.values[0] === 0 && c.values[1] === 0)
  const ticks = niceTicks(Math.max(0, ...columns.flatMap((c) => c.values)))
  const top = ticks[ticks.length - 1] || 1
  const tick = new Intl.DateTimeFormat(i18n.language, { month: 'short' })
  const full = new Intl.DateTimeFormat(i18n.language, {
    month: 'long',
    year: 'numeric',
  })
  const names = SERIES.map((s) => t(`dashboard.charts.${s.key}`))

  return (
    <figure
      className="paper min-w-0 p-5 md:p-6"
      aria-labelledby={`${id}-title`}
    >
      <figcaption className="flex items-center gap-1.5">
        <h2 id={`${id}-title`} className="text-h2">
          {t('dashboard.charts.creditTitle')}
        </h2>
        <HelpTip label={t('dashboard.charts.creditTitle')}>
          {t('dashboard.charts.creditHelp')}
        </HelpTip>
      </figcaption>
      {/* Two series: a legend always, so identity never rests on colour alone */}
      <ul className="text-fg-muted mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {SERIES.map((s, k) => (
          <li key={s.key} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2.5 rounded-sm"
              style={{ background: s.color }}
            />
            {names[k]}
          </li>
        ))}
      </ul>

      {empty ? (
        <p className="text-fg-muted mt-6 text-sm">
          {t('dashboard.charts.creditEmpty')}
        </p>
      ) : (
        <>
          <div className="mt-4 flex gap-2">
            <div
              className="relative w-14 shrink-0"
              style={{ height: PLOT_H }}
              aria-hidden="true"
            >
              {ticks.map((value) => (
                <span
                  key={value}
                  className="text-fg-muted num text-caption absolute right-0 tabular-nums"
                  style={{
                    bottom: `${(value / top) * 100}%`,
                    transform: 'translateY(50%)',
                  }}
                >
                  {number(value, { notation: 'compact' })}
                </span>
              ))}
            </div>
            <div className="min-w-0 flex-1">
              <div className="relative" style={{ height: PLOT_H }}>
                {ticks.map((value) => (
                  <span
                    key={value}
                    aria-hidden="true"
                    className="bg-border-subtle absolute inset-x-0 h-px"
                    style={{ bottom: `${(value / top) * 100}%` }}
                  />
                ))}
                <div className="absolute inset-0 flex items-end">
                  {columns.map((col, i) => (
                    <button
                      key={col.date.toISOString()}
                      type="button"
                      // The whole column band is the hit target, wider than the bars
                      className="relative flex h-full flex-1 cursor-default items-end justify-center gap-0.5 outline-offset-2"
                      aria-label={`${full.format(col.date)}: ${names
                        .map((n, k) => `${n} ${number(col.values[k])}`)
                        .join(', ')}`}
                      onPointerEnter={() => setActive(i)}
                      onPointerLeave={() => setActive(null)}
                      onFocus={() => setActive(i)}
                      onBlur={() => setActive(null)}
                    >
                      {col.values.map((value, k) => (
                        <span
                          key={SERIES[k].key}
                          aria-hidden="true"
                          className={cn(
                            'motion-bar block w-full max-w-4 rounded-t transition-opacity',
                            active !== null && active !== i && 'opacity-50'
                          )}
                          style={{
                            height: `${(value / top) * 100}%`,
                            background: SERIES[k].color,
                            animationDelay: `${staggerDelay(i, 40)}ms`,
                          }}
                        />
                      ))}
                      {active === i && (
                        <span
                          role="tooltip"
                          className="bg-paper border-hairline shadow-overlay text-fg text-caption pointer-events-none absolute bottom-full z-10 mb-2 w-max max-w-56 rounded-lg border px-3 py-2 text-left"
                        >
                          <span className="text-fg-muted block">
                            {full.format(col.date)}
                          </span>
                          {SERIES.map((s, k) => (
                            <span
                              key={s.key}
                              className="mt-1 flex items-center gap-2"
                            >
                              <span
                                aria-hidden="true"
                                className="h-0.5 w-3 rounded-full"
                                style={{ background: s.color }}
                              />
                              <span className="text-fg-strong num font-semibold">
                                {number(col.values[k])}
                              </span>
                              <span className="text-fg-muted">{names[k]}</span>
                            </span>
                          ))}
                        </span>
                      )}
                    </button>
                  ))}
                </div>
              </div>
              <div className="mt-2 flex" aria-hidden="true">
                {columns.map((col) => (
                  <span
                    key={col.date.toISOString()}
                    className="text-fg-muted text-caption flex-1 truncate text-center"
                  >
                    {tick.format(col.date)}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {/* The numbers as a table, for screen readers and exact values */}
          <details className="motion-details border-border-subtle mt-5 border-t pt-3 text-sm">
            <summary className="text-fg-strong hover:text-accent-text cursor-pointer px-3 py-2 font-semibold">
              {t('dashboard.charts.showTable')}
            </summary>
            <table className="mt-3 w-full text-sm">
              <caption className="sr-only">
                {t('dashboard.charts.creditTitle')}
              </caption>
              <thead>
                <tr className="bg-sunken text-fg-strong text-left">
                  <th scope="col" className="px-3 py-2 font-semibold">
                    {t('dashboard.charts.month')}
                  </th>
                  {names.map((n) => (
                    <th
                      key={n}
                      scope="col"
                      className="px-3 py-2 text-right font-semibold"
                    >
                      {n}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {columns.map((col) => (
                  <tr
                    key={col.date.toISOString()}
                    className="border-border-subtle border-t"
                  >
                    <th scope="row" className="px-3 py-2 text-left font-normal">
                      {full.format(col.date)}
                    </th>
                    {col.values.map((value, k) => (
                      <td
                        key={SERIES[k].key}
                        className="num px-3 py-2 text-right"
                      >
                        {number(value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </details>
        </>
      )}
    </figure>
  )
}
