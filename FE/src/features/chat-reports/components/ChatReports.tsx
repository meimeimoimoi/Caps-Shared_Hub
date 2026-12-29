import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, FilterX, RefreshCw } from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { ListToolbar, ListFilter } from '@/components/ui/forms/list-toolbar'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { formatDate } from '@/lib/utils'
import { ANSWER_REPORT_REASONS } from '@/features/ai-assistant/types'
import { getChatReports } from '../api/chatReportsApi'
import { chatReportsKeys } from '../api/queryKeys'
import { statusTone } from '../status'
import { ChatReportDetail } from './ChatReportDetail'

/** Admin queue of users' reports about wrong AI answers, filtered by status and reason. */
export function ChatReports() {
  const { t } = useTranslation(['admin', 'aiAssistant', 'common'])
  const [params, setParams] = useSearchParams()
  const [status, setStatus] = useState<'open' | 'resolved'>('open')
  const [reason, setReason] = useState('')
  const list = useQuery({
    queryKey: chatReportsKeys.list(status === 'resolved', reason),
    queryFn: ({ signal }) =>
      getChatReports(status === 'resolved', reason, signal),
    refetchInterval: status === 'open' ? 60000 : false,
  })
  const rows = list.data ?? []
  const paged = usePagination(rows, JSON.stringify([status, reason]))
  const selectedId = params.get('report')
  const filtered = status !== 'open' || !!reason
  const clear = () => {
    setStatus('open')
    setReason('')
  }
  const href = (id: string) => {
    const next = new URLSearchParams(params)
    next.set('report', id)
    return `?${next}`
  }

  if (selectedId)
    return (
      <ChatReportDetail
        key={selectedId}
        id={selectedId}
        onBack={() => {
          const next = new URLSearchParams(params)
          next.delete('report')
          setParams(next)
        }}
      />
    )

  return (
    <>
      <PageHeader
        title={t('chatReports.title')}
        help={t('chatReports.help')}
        actions={
          <button
            type="button"
            onClick={() => void list.refetch()}
            disabled={list.isFetching}
            aria-busy={list.isFetching}
            className="btn btn-secondary min-w-32"
          >
            <RefreshCw
              size={16}
              className={list.isFetching ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('disputes.ui.refresh')}
          </button>
        }
      />
      <ListToolbar className="mt-6">
        <ListFilter
          label={t('disputes.col.status')}
          value={status}
          onChange={setStatus}
          options={[
            { value: 'open', label: t('chatReports.status.OPEN') },
            { value: 'resolved', label: t('chatReports.resolvedFilter') },
          ]}
          className="w-full sm:w-56"
        />
        <ListFilter
          label={t('chatReports.reason')}
          value={reason}
          onChange={setReason}
          options={[
            { value: '', label: t('chatReports.allReasons') },
            ...ANSWER_REPORT_REASONS.map((value) => ({
              value,
              label: t(`aiAssistant:report.reasons.${value}`),
            })),
          ]}
          className="w-full sm:w-80"
        />
        {filtered && (
          <button
            type="button"
            onClick={clear}
            title={t('disputes.filters.clear')}
            aria-label={t('disputes.filters.clear')}
            className="btn btn-ghost !size-11 !p-0"
          >
            <FilterX size={20} aria-hidden="true" />
          </button>
        )}
      </ListToolbar>
      <section
        className="paper mt-5 overflow-hidden"
        aria-busy={list.isLoading}
      >
        {list.isLoading ? (
          <table className="w-full">
            <tbody>
              <SkeletonRows cols={5} rows={5} />
            </tbody>
          </table>
        ) : list.error && !list.data ? (
          <div className="p-6">
            <LoadError error={list.error} />
          </div>
        ) : !rows.length ? (
          <EmptyState appearance="accent"
            title={t(
              status === 'open'
                ? 'chatReports.none'
                : 'chatReports.noneResolved'
            )}
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[880px] table-fixed text-sm">
                <caption className="sr-only">{t('chatReports.title')}</caption>
                <colgroup>
                  {[14, 26, 34, 12, 14].map((width, index) => (
                    <col key={index} style={{ width: `${width}%` }} />
                  ))}
                </colgroup>
                <thead>
                  <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <th scope="col">{t('chatReports.created')}</th>
                    <th scope="col">{t('chatReports.reason')}</th>
                    <th scope="col">{t('chatReports.details')}</th>
                    <th scope="col">{t('disputes.col.status')}</th>
                    <th scope="col" className="!text-right">
                      {t('disputes.col.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paged.rows.map((report) => (
                    <tr
                      key={report.id}
                      className="border-border-subtle hover:bg-sunken/60 border-t transition-colors [&>td]:px-4 [&>td]:py-5"
                    >
                      <td className="text-fg-muted whitespace-nowrap tabular-nums">
                        {formatDate(report.createdAt)}
                      </td>
                      <td className="text-fg-strong font-semibold">
                        {t(`aiAssistant:report.reasons.${report.reason}`)}
                      </td>
                      <td>
                        <span
                          className="text-fg block truncate"
                          title={report.reasonNote ?? report.quotedText ?? ''}
                        >
                          {report.reasonNote ?? report.quotedText ?? '—'}
                        </span>
                      </td>
                      <td>
                        <StatusBadge
                          showIndicator={false}
                          status={{
                            label: t(`chatReports.status.${report.status}`),
                            tone: statusTone(report.status),
                          }}
                        />
                      </td>
                      <td className="text-right">
                        <Link
                          to={href(report.id)}
                          className="text-accent-text rounded-control hover:bg-accent-soft focus-visible:bg-accent-soft -mr-3 inline-flex items-center gap-2 px-3 py-2 font-semibold whitespace-nowrap no-underline focus-visible:outline-none"
                        >
                          {t('disputes.view')}
                          <ArrowRight size={16} aria-hidden="true" />
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={paged.page}
              pageSize={paged.pageSize}
              total={paged.total}
              onPageChange={paged.setPage}
              onPageSizeChange={paged.setPageSize}
            />
          </>
        )}
      </section>
    </>
  )
}
