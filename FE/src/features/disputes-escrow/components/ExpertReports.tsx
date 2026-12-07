import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, FilterX, RefreshCw, Search } from 'lucide-react'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Pagination } from '@/components/ui/navigation/pagination'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useFormatters } from '@/hooks/useFormatters'
import { usePagination } from '@/hooks/usePagination'
import { useTableSort } from '@/hooks/useTableSort'
import { foldVietnamese } from '@/lib/utils'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import { getExpertNames } from '../api/bankReviewApi'
import { getExpertReports, type ExpertReport } from '../api/disputesApi'
import { disputesKeys } from '../api/queryKeys'
import { caseCode } from '@/features/review-case/mapper'
import { ExpertReportDetail } from './ExpertReportDetail'

/** Keep the queue compact; investigation and audited closure belong in the detail view. */
export function ExpertReports() {
  const { t } = useTranslation(['admin', 'common'])
  const format = useFormatters()
  const client = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('open')
  const [snapshot, setSnapshot] = useState<ExpertReport | null>(null)
  const open = useQuery({
    queryKey: disputesKeys.reports(false),
    queryFn: ({ signal }) => getExpertReports(false, signal),
    refetchInterval: 60000,
  })
  const closed = useQuery({
    queryKey: disputesKeys.reports(true),
    queryFn: ({ signal }) => getExpertReports(true, signal),
  })
  const names = useQuery({
    queryKey: [...disputesKeys.all, 'expert-names'],
    queryFn: ({ signal }) => getExpertNames(signal),
  })
  const users = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
    enabled: hasAnyPermission(user, [Permission.UserManage]),
  })
  const all = [...(open.data ?? []), ...(closed.data ?? [])]
  const selectedId = params.get('report')
  const selected =
    all.find((report) => report.id === selectedId) ??
    (snapshot?.id === selectedId ? snapshot : null)
  const expertOf = (report: ExpertReport) =>
    names.data?.get(report.expertUserId) ?? null
  const reporterOf = (report: ExpertReport) =>
    users.data?.find((person) => person.id === report.reporterUserId) ?? null
  const expertName = (report: ExpertReport) =>
    expertOf(report)?.name ??
    users.data?.find((person) => person.id === report.expertUserId)?.name ??
    '—'
  const matching = all.filter(
    (report) =>
      (status === 'all' ||
        (status === 'closed' ? !!report.closedAt : !report.closedAt)) &&
      foldVietnamese(
        [
          caseCode(report.reviewCaseId),
          reporterOf(report)?.name,
          expertName(report),
          report.reason,
        ]
          .filter(Boolean)
          .join(' ')
      ).includes(foldVietnamese(query.trim()))
  )
  const sorted = useTableSort(
    matching,
    {
      case: (report) => caseCode(report.reviewCaseId),
      reporter: (report) => reporterOf(report)?.name ?? '',
      expert: expertName,
      created: (report) => Date.parse(report.createdAt),
    },
    { key: 'created', direction: 'desc' }
  )
  const paged = usePagination(
    sorted.rows,
    JSON.stringify([query.trim(), status, sorted.sort])
  )
  const loading =
    status === 'open'
      ? open.isLoading
      : status === 'closed'
        ? closed.isLoading
        : open.isLoading || closed.isLoading
  const error =
    status === 'open'
      ? open.error
      : status === 'closed'
        ? closed.error
        : (open.error ?? closed.error)
  const hasCurrentData =
    status === 'open'
      ? open.data !== undefined
      : status === 'closed'
        ? closed.data !== undefined
        : open.data !== undefined && closed.data !== undefined
  const fetching = open.isFetching || closed.isFetching
  const filtered = !!query.trim() || status !== 'open'
  const clear = () => {
    setQuery('')
    setStatus('open')
  }
  const refresh = () =>
    Promise.all([
      open.refetch(),
      closed.refetch(),
      names.refetch(),
      ...(hasAnyPermission(user, [Permission.UserManage])
        ? [users.refetch()]
        : []),
    ])
  const href = (report: ExpertReport) => {
    const next = new URLSearchParams(params)
    next.set('report', report.id)
    return `?${next}`
  }
  const back = () => {
    const next = new URLSearchParams(params)
    next.delete('report')
    setParams(next)
  }
  const show = (report: ExpertReport) => {
    setSnapshot(report)
    const next = new URLSearchParams(params)
    next.set('report', report.id)
    setParams(next)
  }
  const refreshButton = (
    <button
      type="button"
      onClick={() => void refresh()}
      disabled={fetching}
      aria-busy={fetching}
      className="btn btn-primary min-w-32"
    >
      <RefreshCw
        size={16}
        className={fetching ? 'animate-spin' : ''}
        aria-hidden="true"
      />
      {t('disputes.ui.refresh')}
    </button>
  )

  if (selectedId) {
    if (selected)
      return (
        <ExpertReportDetail
          key={selected.id}
          report={selected}
          expert={expertOf(selected)}
          expertName={expertName(selected)}
          reporter={reporterOf(selected)}
          onBack={back}
          onRefresh={() => void refresh()}
          refreshing={fetching}
          refreshFailed={!!(open.error || closed.error)}
          onClosed={() =>
            client.invalidateQueries({
              queryKey: [...disputesKeys.all, 'reports'],
            })
          }
        />
      )
    return (
      <>
        <PageHeader title={t('reports.title')} actions={refreshButton} />
        <div className="paper mt-6 p-6">
          {open.isLoading || closed.isLoading ? (
            <p role="status">{t('common:loading')}</p>
          ) : open.error || closed.error ? (
            <LoadError error={open.error ?? closed.error} />
          ) : (
            <EmptyState title={t('reports.ui.notFound')} />
          )}
          <button
            type="button"
            onClick={back}
            className="btn btn-secondary mt-4"
          >
            {t('disputes.back')}
          </button>
        </div>
      </>
    )
  }
  return (
    <>
      <PageHeader
        title={t('reports.title')}
        help={t('reports.help')}
        actions={refreshButton}
      />
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="relative min-w-0 flex-1 basis-72">
          <span className="sr-only">{t('reports.ui.search')}</span>
          <Search
            size={18}
            aria-hidden="true"
            className="text-fg-muted pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
          />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('reports.ui.search')}
            className="border-border bg-paper text-fg-strong rounded-control focus-visible:border-accent h-11 w-full border pr-4 pl-11 text-sm focus-visible:outline-none"
          />
        </label>
        <CustomSelect
          label={t('disputes.col.status')}
          value={status}
          onChange={setStatus}
          floating
          options={[
            { value: 'open', label: t('reports.open') },
            { value: 'closed', label: t('reports.closed') },
            { value: 'all', label: t('disputes.filters.status.all') },
          ]}
          className="w-full sm:w-56 [&>span]:sr-only"
          triggerClassName="!h-11 !w-full"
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
      </div>
      {fetching && !loading && (
        <p role="status" className="text-fg-muted mt-3 text-sm">
          {t('reports.ui.refreshing')}
        </p>
      )}
      {error && hasCurrentData && (
        <p role="alert" className="text-warning mt-3 text-sm">
          {t('disputes.ui.refreshFailed')}
        </p>
      )}
      <section className="paper mt-5 overflow-hidden" aria-busy={loading}>
        {loading ? (
          <table className="w-full">
            <tbody>
              <SkeletonRows cols={6} rows={5} />
            </tbody>
          </table>
        ) : error && !hasCurrentData ? (
          <div className="p-6">
            <LoadError error={error} />
          </div>
        ) : !matching.length ? (
          <EmptyState
            title={
              query.trim()
                ? t('reports.ui.noMatches')
                : t(status === 'closed' ? 'reports.noneClosed' : 'reports.none')
            }
            actions={
              filtered ? (
                <button
                  type="button"
                  onClick={clear}
                  className="btn btn-primary"
                >
                  {t('disputes.filters.clear')}
                </button>
              ) : undefined
            }
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[1080px] table-fixed text-sm">
                <caption className="sr-only">{t('reports.title')}</caption>
                <colgroup>
                  {[14, 19, 17, 15, 17, 18].map((width, index) => (
                    <col key={index} style={{ width: `${width}%` }} />
                  ))}
                </colgroup>
                <thead>
                  <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <SortableTh
                      column="case"
                      sort={sorted.sort}
                      onSort={sorted.onSort}
                    >
                      {t('disputes.col.caseId')}
                    </SortableTh>
                    <SortableTh
                      column="reporter"
                      sort={sorted.sort}
                      onSort={sorted.onSort}
                    >
                      {t('reports.reporter')}
                    </SortableTh>
                    <SortableTh
                      column="expert"
                      sort={sorted.sort}
                      onSort={sorted.onSort}
                    >
                      {t('reports.expert')}
                    </SortableTh>
                    <SortableTh
                      column="created"
                      sort={sorted.sort}
                      onSort={sorted.onSort}
                    >
                      {t('reports.ui.created')}
                    </SortableTh>
                    <th scope="col">{t('disputes.col.status')}</th>
                    <th
                      scope="col"
                      className="bg-sunken sticky right-0 z-10 !text-right"
                    >
                      {t('disputes.col.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {paged.rows.map((report) => (
                    <tr
                      key={report.id}
                      onClick={(event) => {
                        if (
                          event.target instanceof Element &&
                          event.target.closest(
                            'a,button,input,select,textarea,summary'
                          )
                        )
                          return
                        if (
                          event.ctrlKey ||
                          event.metaKey ||
                          event.shiftKey ||
                          event.altKey ||
                          window.getSelection()?.toString()
                        )
                          return
                        show(report)
                      }}
                      className="group border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t transition-colors [&>td]:px-4 [&>td]:py-5"
                    >
                      <td>
                        <Link
                          to={href(report)}
                          onClick={() => setSnapshot(report)}
                          className="text-fg-strong hover:text-accent-text block truncate font-semibold no-underline"
                        >
                          {caseCode(report.reviewCaseId)}
                        </Link>
                      </td>
                      <td>
                        <span
                          className="block truncate"
                          title={reporterOf(report)?.name}
                        >
                          {reporterOf(report)?.name ?? '—'}
                        </span>
                      </td>
                      <td>
                        <span
                          className="block truncate"
                          title={expertName(report)}
                        >
                          {expertName(report)}
                        </span>
                      </td>
                      <td className="text-fg-muted whitespace-nowrap tabular-nums">
                        {format.timestamp(
                          report.createdAt,
                          'Asia/Ho_Chi_Minh',
                          { dateStyle: 'medium' }
                        )}
                      </td>
                      <td>
                        <StatusBadge
                          showIndicator={false}
                          status={{
                            label: t(
                              report.closedAt
                                ? 'reports.closed'
                                : 'reports.open'
                            ),
                            tone: report.closedAt ? 'success' : 'warning',
                          }}
                        />
                      </td>
                      <td className="bg-paper sticky right-0 !pl-0 text-right group-focus-within:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))] group-hover:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))]">
                        <Link
                          to={href(report)}
                          onClick={() => setSnapshot(report)}
                          className="text-accent-text rounded-control hover:bg-accent-soft focus-visible:bg-accent-soft inline-flex items-center gap-2 px-3 py-2 font-semibold whitespace-nowrap no-underline focus-visible:outline-none"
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
