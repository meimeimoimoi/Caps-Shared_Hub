import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { ChevronDown, CircleCheck, CircleX, LogOut } from 'lucide-react'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { api } from '@/lib/api-client'

type Entry = {
  occurredAt: string
  eventType: string
  result: string
  authMethod: string | null
  ipAddress: string | null
}

/** The last 30 days of the account's own sign-ins; addresses arrive masked from the server. */
export function LoginHistory({
  className,
  titleClass,
  accentEmpty = false,
}: {
  className?: string
  titleClass?: string
  accentEmpty?: boolean
}) {
  const { t, i18n } = useTranslation('auth')
  const [open, setOpen] = useState(false)
  const history = useQuery({
    queryKey: ['login-history'],
    gcTime: 0,
    queryFn: async () =>
      (await api.get<{ data: Entry[] }>('/api/v1/users/me/login-history')).data,
  })
  const sorted = useTableSort(history.data ?? [], {
    time: (entry) => Date.parse(entry.occurredAt),
    activity: (entry) => entry.eventType,
  })
  const label = (group: 'events' | 'methods', code: string) =>
    t(`loginHistory.${group}.${code}` as never, {
      defaultValue: code,
    }) as string

  return (
    <section className={className} aria-labelledby="account-login-history">
      <div className="relative flex min-h-10 items-center gap-2 pr-10">
        <h2 id="account-login-history" className={titleClass}>
          <span aria-hidden="true">{t('loginHistory.title')}</span>
          <button
            type="button"
            aria-label={t('loginHistory.title')}
            aria-expanded={open}
            aria-controls="login-history-panel"
            onClick={() => setOpen(!open)}
            className="group absolute inset-0 flex w-full cursor-pointer items-center justify-end rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <ChevronDown
              aria-hidden
              size={20}
              className={`text-fg-muted group-hover:text-accent pointer-events-none motion-chevron ${open ? 'rotate-180' : ''}`}
            />
          </button>
        </h2>
        <div className="relative z-10">
          <HelpTip label={t('loginHistory.title')}>
            {t('loginHistory.help')}
          </HelpTip>
        </div>
      </div>
      <div
        id="login-history-panel"
        inert={!open}
        className={`grid motion-disclosure ${open ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}
      >
        <div className="@container min-h-0 overflow-hidden">
          {history.isPending && (
            <p role="status" className="text-fg-muted mt-3 text-sm">
              {t('loginHistory.loading')}
            </p>
          )}
          {history.isError && (
            <p role="alert" className="mt-3 text-sm">
              {t('loginHistory.unavailable')}
            </p>
          )}
          {history.data?.length === 0 && (accentEmpty ? (
            <EmptyState appearance="accent" title={t('loginHistory.empty')} />
          ) : (
            <p className="text-fg-muted mt-3 text-sm">
              {t('loginHistory.empty')}
            </p>
          ))}
          {!!history.data?.length && (
            <div className="border-border-subtle mt-4 max-h-96 overflow-y-auto rounded-2xl border [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              <table
                className="block w-full text-left text-sm @min-[620px]:table"
                aria-labelledby="account-login-history"
              >
                <thead className="sr-only @min-[620px]:not-sr-only @min-[620px]:sticky @min-[620px]:top-0">
                  <tr className="text-fg-muted bg-stone-100 dark:bg-stone-900 [&>th]:px-4 [&>th]:py-3 [&>th]:font-medium">
                    <SortableTh column="activity" {...sorted}>{t('loginHistory.activity')}</SortableTh>
                    <th scope="col">{t('loginHistory.method')}</th>
                    <SortableTh column="time" {...sorted}>{t('loginHistory.time')}</SortableTh>
                    <th scope="col" className="text-right">
                      IP
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-border-subtle block divide-y @min-[620px]:table-row-group">
                  {sorted.rows.map((entry) => {
                    const failed =
                      entry.result === 'FAILURE' ||
                      entry.eventType === 'LOGIN_FAILED'
                    const success =
                      entry.eventType === 'LOGIN_SUCCEEDED' && !failed
                    const Icon = failed
                      ? CircleX
                      : success
                        ? CircleCheck
                        : LogOut
                    const date = new Date(entry.occurredAt)
                    return (
                      <tr
                        key={`${entry.occurredAt}-${entry.eventType}`}
                        className="grid grid-cols-[1fr_auto] items-center gap-2 p-3 data-row @min-[620px]:table-row @min-[620px]:[&>td]:px-4 @min-[620px]:[&>td]:py-3"
                      >
                        <td>
                          <span
                            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ${
                              failed
                                ? 'bg-danger/10 text-danger'
                                : success
                                  ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                  : 'text-fg-muted bg-stone-500/10'
                            }`}
                          >
                            <Icon size={14} aria-hidden className="shrink-0" />
                            {label('events', entry.eventType)}
                          </span>
                        </td>
                        <td className="text-right @min-[620px]:text-left">
                          {entry.authMethod
                            ? label('methods', entry.authMethod)
                            : '—'}
                        </td>
                        <td>
                          <time
                            dateTime={entry.occurredAt}
                            className="flex flex-wrap gap-x-2 tabular-nums"
                          >
                            {date.toLocaleTimeString(i18n.language)}
                            <span className="text-fg-muted">
                              {date.toLocaleDateString(i18n.language)}
                            </span>
                          </time>
                        </td>
                        <td className="text-fg-muted text-right font-mono text-xs">
                          <span className="@min-[620px]:hidden">IP </span>
                          {entry.ipAddress || '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
