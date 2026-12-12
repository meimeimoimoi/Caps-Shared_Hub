import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import { SYSTEM_ACTOR } from '../constants'
import type { HistoryEntry } from '../types'
import { formatDateTime } from '../utils/applications'
import { useFormatters } from '@/hooks/useFormatters'
import { ReviewerStatusBadge } from '@/features/reviewer/ReviewerStatusBadge'

/** Newest first, as a timeline. `panel` drops the card and heading when it already sits in a tab panel. */
export function HistoryTab({
  history,
  title,
  variant = 'card',
  reviewer = false,
}: {
  history: HistoryEntry[]
  title?: string
  variant?: 'card' | 'panel'
  reviewer?: boolean
}) {
  const { t } = useTranslation('admin')
  const format = useFormatters()
  if (variant === 'panel') {
    const ordered = [...history].sort((a, b) => b.at.localeCompare(a.at))
    const byDay = new Map<string, typeof ordered>()
    for (const entry of ordered) {
      const day = format.timestamp(entry.at, 'Asia/Ho_Chi_Minh', { day: '2-digit', month: '2-digit', year: 'numeric' })
      byDay.set(day, [...(byDay.get(day) ?? []), entry])
    }
    return <div className="flex flex-col gap-5">
      {[...byDay].map(([day, entries], groupIndex) => <section key={day} aria-label={day}>
        <div className="mb-2 flex items-center gap-3"><h3 className="!m-0 shrink-0 !font-sans !text-xs font-semibold tabular-nums text-text-muted">{day}</h3><span aria-hidden="true" className="h-px flex-1 bg-border-subtle" /></div>
        <ol className="!m-0 list-none !p-0">
          {entries.map((entry, index) => {
            const newest = groupIndex === 0 && index === 0
            return <li key={`${entry.at}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
              {index < entries.length - 1 && <span aria-hidden="true" className="absolute bottom-0 left-[4px] top-4 w-px bg-border-subtle" />}
              <span aria-hidden="true" className={cn('relative mt-2 size-[9px] shrink-0 rounded-full', newest ? 'bg-accent' : 'bg-border-strong')} />
              <div className="min-w-0 flex-1">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs text-text-muted">
                  <span className="min-w-0 break-words">{entry.actor === SYSTEM_ACTOR ? t('detail.history.system') : entry.actor || t('detail.history.reviewer')}</span>
                  <time dateTime={entry.at} className="shrink-0 tabular-nums">{format.timestamp(entry.at, 'Asia/Ho_Chi_Minh', { hour: '2-digit', minute: '2-digit' })}</time>
                </div>
                {reviewer && entry.statusCode && entry.statusGate && <ReviewerStatusBadge code={entry.statusCode} gate={entry.statusGate} className="mb-1" />}
                {!(reviewer && entry.statusCode) ? <p className={cn('!m-0 break-words text-sm leading-relaxed [text-wrap:pretty]', newest ? 'font-medium text-text-strong' : 'text-text')}>{entry.text}</p> : entry.statusNote && <p className="!m-0 break-words text-sm leading-relaxed text-text">{entry.statusNote}</p>}
              </div>
            </li>
          })}
        </ol>
      </section>)}
      {ordered.length === 0 && <p className="text-sm text-text-muted">—</p>}
    </div>
  }
  const timeline = history.length ? (
    <ol className="relative">
      {history.map((h, i) => (
        <li key={i} className="relative flex gap-3 pb-5 last:pb-0">
          {/* Connector to the next entry */}
          {i < history.length - 1 && <span aria-hidden="true" className="bg-border absolute top-4 bottom-0 left-[5px] w-px" />}
          <span aria-hidden="true" className={cn('relative mt-1.5 size-[11px] shrink-0 rounded-full border-2', i === 0 ? 'border-text-strong bg-text-strong' : 'border-border-strong bg-surface')} />
          <div className="min-w-0 flex-1">
            <p className="text-text-strong text-sm leading-6 font-medium break-words">{h.text}</p>
            <p className="text-text-muted mt-0.5 flex flex-wrap items-center gap-x-1.5 text-xs">
              {h.actor === 'AI' ? <span className="badge-ai">AI</span> : h.actor === SYSTEM_ACTOR ? <span>{t('detail.history.system')}</span> : <span>{h.actor || t('detail.history.reviewer')}</span>}
              <span aria-hidden="true">·</span>
              <time dateTime={h.at} className="tabular-nums">{formatDateTime(h.at)}</time>
            </p>
          </div>
        </li>
      ))}
    </ol>
  ) : (
    <p className="text-text-muted text-sm">—</p>
  )

  return (
    <section className="paper p-5 md:p-6">
      <h2 className="text-h2">{title ?? t('detail.history.title')}</h2>
      <div className="mt-4">{timeline}</div>
    </section>
  )
}
