import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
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
}: {
  className?: string
  titleClass?: string
}) {
  const { t, i18n } = useTranslation('auth')
  const history = useQuery({
    queryKey: ['login-history'],
    gcTime: 0,
    queryFn: async () =>
      (await api.get<{ data: Entry[] }>('/api/v1/users/me/login-history')).data,
  })
  const label = (group: 'events' | 'methods', code: string) =>
    t(`loginHistory.${group}.${code}` as never, {
      defaultValue: code,
    }) as string

  return (
    <section className={className} aria-labelledby="account-login-history">
      <div className="flex items-center gap-2">
        <h2 id="account-login-history" className={titleClass}>
          {t('loginHistory.title')}
        </h2>
        <HelpTip label={t('loginHistory.title')}>
          {t('loginHistory.help')}
        </HelpTip>
      </div>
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
      {history.data?.length === 0 && (
        <p className="text-fg-muted mt-3 text-sm">{t('loginHistory.empty')}</p>
      )}
      {!!history.data?.length && (
        <ul className="divide-border-subtle mt-3 divide-y text-sm">
          {history.data.map((entry) => (
            <li
              key={`${entry.occurredAt}-${entry.eventType}`}
              className="grid gap-1 py-2 sm:grid-cols-[1fr_auto]"
            >
              <span
                className={
                  entry.result === 'FAILURE'
                    ? 'text-danger font-medium'
                    : 'text-fg-strong'
                }
              >
                {label('events', entry.eventType)}
                {entry.authMethod && (
                  <span className="text-fg-muted">
                    {' '}
                    · {label('methods', entry.authMethod)}
                  </span>
                )}
              </span>
              <span className="text-fg-muted num">
                {new Date(entry.occurredAt).toLocaleString(i18n.language)}
                {entry.ipAddress && <> · {entry.ipAddress}</>}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
