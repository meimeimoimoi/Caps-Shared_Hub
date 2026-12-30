import { ArrowUpRight, LockKeyhole, type LucideIcon } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { useFormatters } from '@/hooks/useFormatters'
import { CountUp } from './CountUp'

/* KPI card: a big number (counts up once loaded) and one note line saying whether anything is wrong.
 * value undefined = loading ("…") or failed ("—"); the note then says which instead of showing zeros */
export function KpiCard(props: {
  label: string
  value: number | undefined
  /** Plain number by default; pass f.money for money */
  format?: (n: number) => string
  note: string
  warn?: boolean
  /** The query behind the value failed */
  failed?: boolean
  /** The backend for this figure is not connected yet: say so instead of showing a number */
  unavailable?: boolean
  /** Note shown when unavailable; defaults to "not connected" */
  unavailableNote?: string
  /** Drill-down page; without it the card is not a link (e.g. that page is not connected yet) */
  to?: string
  icon: LucideIcon
  locked?: boolean
}) {
  const f = useFormatters()
  const { t } = useTranslation('admin')
  const missing = props.unavailable || props.value === undefined
  const locked = props.locked && missing
  const note = locked ? t('staffVerification.locked') : props.unavailable
    ? (props.unavailableNote ?? '')
    : !missing
      ? props.note
      : props.failed
        ? t('dashboard.kpi.failed')
        : t('dashboard.loading')
  const body = (
    <>
      <div className="flex items-center gap-3">
        <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-xl">
          <props.icon size={20} aria-hidden />
        </span>
        <p className="text-fg-strong min-w-0 flex-1 text-sm font-semibold">
          {props.label}
        </p>
        {props.to && (
          <ArrowUpRight
            size={16}
            className="text-accent-text shrink-0"
            aria-hidden="true"
          />
        )}
      </div>
      {locked ? (
        <LockKeyhole className="text-fg-muted mt-3 h-8" size={22} aria-hidden />
      ) : props.unavailable ? (
        // Not connected is a status, not a figure: no hero numeral or dash
        <p className="text-fg mt-2 text-base font-semibold">
          {t('navigation.notConnected')}
        </p>
      ) : (
        <p
          className={cn(
            'num mt-3 text-3xl leading-none font-semibold tracking-tight',
            props.warn && !missing
              ? 'text-warning'
              : props.failed && missing
                ? 'text-danger'
                : 'text-fg-strong'
          )}
        >
          {props.value === undefined ? (
            <>
              <span aria-hidden="true">{props.failed ? '—' : '…'}</span>
              <span className="sr-only">{note}</span>
            </>
          ) : (
            <CountUp
              value={props.value}
              format={props.format ?? ((n) => f.number(n))}
            />
          )}
        </p>
      )}
      <p
        className={cn(
          'text-caption mt-3',
          props.warn && !missing
            ? 'text-warning font-semibold'
            : 'text-fg-muted'
        )}
        aria-hidden={(missing && !props.unavailable && !locked) || undefined}
      >
        {note}
      </p>
    </>
  )
  const frame = 'paper block min-w-0 p-5'
  return props.to ? (
    <Link
      to={props.to}
      className={cn(
        frame,
        'motion-lift hover:border-accent/40 no-underline'
      )}
    >
      {body}
    </Link>
  ) : (
    <div className={frame}>{body}</div>
  )
}
