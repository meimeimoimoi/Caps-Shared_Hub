import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import {
  FilterX,
  Search,
  SearchX,
  RefreshCw,
  TriangleAlert,
  LoaderCircle,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { ReactNode } from 'react'

export const logField = 'grid min-w-0 grid-cols-1 gap-2 text-sm font-semibold'
export const logTable =
  'w-full text-left text-sm [&_th]:whitespace-nowrap [&_th]:px-4 [&_th]:py-3 [&_th]:font-semibold [&_thead]:bg-sunken [&_thead]:border-b [&_thead]:border-border-subtle [&_thead]:text-fg-muted [&_td]:px-4 [&_td]:py-4 [&_td]:wrap-anywhere [&_td:first-child]:whitespace-nowrap [&_tbody_tr]:border-b [&_tbody_tr]:border-border-subtle [&_tbody_tr]:data-row'

export function LogToolbar({
  children,
  active,
  onReset,
  activity = false,
}: {
  children: ReactNode
  active: boolean
  onReset: () => void
  activity?: boolean
}) {
  const { t } = useTranslation('admin')
  const columns = activity
    ? '@min-[72rem]:grid-cols-[1.3fr_0.95fr_1.3fr_1fr_1fr_2.75rem]'
    : '@min-[64rem]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_2.75rem]'
  return (
    <div className="@container mb-5">
      <div className={`grid items-end gap-3 @xl:grid-cols-2 ${columns}`}>
        {children}
        <button
          disabled={!active}
          type="button"
          title={t('systemLog.reset')}
          aria-label={t('systemLog.reset')}
          className="bg-paper border-border-control text-fg-muted action-hover focus-visible:ring-accent inline-flex size-11 cursor-pointer items-center justify-center justify-self-end rounded-lg border transition-colors focus-visible:ring-2 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:cursor-default disabled:opacity-40"
          onClick={onReset}
        >
          <FilterX size={19} aria-hidden="true" />
        </button>
      </div>
    </div>
  )
}

export function LogState({
  message,
  retry,
  loading,
  initial,
}: {
  message: string
  retry?: () => void
  loading?: boolean
  initial?: boolean
}) {
  const { t } = useTranslation('admin')
  const Icon = retry
    ? TriangleAlert
    : loading
      ? LoaderCircle
      : initial
        ? Search
        : SearchX
  return (
    <div className="paper py-4" role={retry ? 'alert' : undefined}>
      <EmptyState
        appearance="accent"
        title={message}
        icon={
          <span className="bg-accent-soft text-accent-text rounded-full p-3">
            <Icon
              aria-hidden="true"
              size={24}
              className={loading ? 'motion-safe:animate-spin' : ''}
            />
          </span>
        }
        actions={
          retry && (
            <button
              type="button"
              className="btn btn-primary btn-press"
              onClick={retry}
            >
              <RefreshCw size={16} aria-hidden="true" />
              {t('sensitiveAudit.retrySearch')}
            </button>
          )
        }
      />
    </div>
  )
}

export function LogHeader({
  tab,
  refresh,
  busy,
}: {
  tab: 'authentication' | 'activity' | 'access'
  refresh?: () => void
  busy: boolean
}) {
  const { t } = useTranslation('admin')
  return (
    <PageHeader
      className="mb-5"
      title={t(`systemLog.tabs.${tab}`)}
      actions={
        <button
          type="button"
          className="btn btn-primary btn-press"
          disabled={!refresh || busy}
          onClick={refresh}
        >
          <RefreshCw
            size={16}
            className={busy ? 'motion-safe:animate-spin' : ''}
          />
          {t('systemLog.refresh')}
        </button>
      }
    />
  )
}

export function LogTime({ value }: { value: string }) {
  const { i18n } = useTranslation()
  const date = new Date(value)
  return (
    <time dateTime={value} className="grid gap-1 tabular-nums">
      <span className="font-medium">
        {date.toLocaleDateString(i18n.language, {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        })}
      </span>
      <span className="text-fg-muted">
        {date.toLocaleTimeString(i18n.language, { hour12: false })}
      </span>
    </time>
  )
}
