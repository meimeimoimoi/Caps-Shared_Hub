import { useQuery } from '@tanstack/react-query'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { ArrowRight, FilterX, RefreshCw, Search } from 'lucide-react'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { formatVnd } from '@/lib/format-money'
import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { cn } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Toast } from '@/components/ui/feedback/toast'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import {
  DISPUTE_ESCALATION_DAYS,
  DISPUTE_SLA_DAYS,
} from '@/features/disputes-escrow/constants'
import { useDisputes } from '@/features/disputes-escrow/hooks/useDispute'
import {
  disputeBadgeKey,
  disputeHoursLeft,
  disputeSlaHours,
  filterDisputes,
  type DisputeStatusFilter,
  type DisputeSlaFilter,
} from '@/features/disputes-escrow/utils/disputes'
import type { Dispute } from '@/features/disputes-escrow/types'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { OperationsUnavailable } from '@/features/disputes-escrow/components/OperationsUnavailable'

type DisputeRow = Dispute & { hoursLeft: number | null }
const statuses: DisputeStatusFilter[] = ['all', 'open', 'escalated', 'resolved']
const deadlines: DisputeSlaFilter[] = ['all', 'overdue', 'dueSoon', 'onTime']

/** Search and filter the full returned queue before taking the visible page. */
export default function AdminDisputesPage() {
  const nav = useAdminNav()
  const user = useAuthStore((state) => state.user)
  const directory = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
    enabled: hasAnyPermission(user, [Permission.UserManage]),
  })
  const { t } = useTranslation(['admin', 'common'])
  // A decision made on the detail page arrives with its confirmation; clear the state so a reload does not repeat it
  const location = useLocation()
  const navigate = useNavigate()
  const [toast, setToast] = useState<string | null>(
    (location.state as { toast?: string } | null)?.toast ?? null
  )
  const clearToast = useCallback(() => {
    setToast(null)
    navigate('.', { replace: true, state: null })
  }, [navigate])
  const {
    data = [],
    isLoading,
    isFetching,
    refetch,
    error,
  } = useDisputes(!nav.disputesUnavailable)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<DisputeStatusFilter>('all')
  const [sla, setSla] = useState<DisputeSlaFilter>('all')
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const allRows = data
    .map((d) => ({
      ...d,
      client:
        directory.data?.find(
          (person) => person.id === d.clientUserId || person.email === d.client
        )?.name ?? (d.client?.includes('@') ? undefined : d.client),
      hoursLeft: d.resolvedAt ? null : disputeHoursLeft(d, now),
    }))
    .sort((a, b) =>
      a.hoursLeft !== null && b.hoursLeft !== null
        ? a.hoursLeft - b.hoursLeft
        : a.hoursLeft !== null
          ? -1
          : b.hoursLeft !== null
            ? 1
            : b.resolvedAt!.localeCompare(a.resolvedAt!)
    )
  const rows = filterDisputes(allRows, query, status, sla, (kind) =>
    t(`disputes.kind.${kind}`)
  )
  const tableSort = useTableSort(
    rows,
    {
      caseId: (d) => d.code ?? d.id,
      amount: (d) => d.fee,
      openedAt: (d) => Date.parse(d.openedAt),
      resolvedAt: (d) => (d.resolvedAt ? Date.parse(d.resolvedAt) : null),
      deadline: (d) =>
        d.resolvedAt
          ? null
          : d.decideBy
            ? Date.parse(d.decideBy)
            : Date.parse(d.openedAt) + disputeSlaHours(d) * 3_600_000,
    },
    { key: 'deadline', direction: 'asc' }
  )
  const paged = usePagination(
    tableSort.rows,
    JSON.stringify([query.trim(), status, sla, tableSort.sort])
  )
  const hasFilters = !!query.trim() || status !== 'all' || sla !== 'all'
  const clearFilters = () => {
    setQuery('')
    setStatus('all')
    setSla('all')
  }
  const statusBadge = (d: DisputeRow) => (
    <StatusBadge
      showIndicator={false}
      status={
        d.resolvedAt
          ? { label: t('disputes.resolved'), tone: 'success' }
          : {
              label: t(
                d.kind === 'USER_NON_RESPONSE_CHALLENGE' && !d.escalatedAt
                  ? 'disputes.ui.challenge'
                  : disputeBadgeKey(d)
              ),
              tone: d.escalatedAt ? 'info' : 'warning',
            }
      }
    />
  )
  const deadline = (d: DisputeRow) =>
    d.hoursLeft === null ? (
      '—'
    ) : (
      <span
        className={cn(
          'num whitespace-nowrap',
          d.hoursLeft <= 12 ? 'text-danger font-semibold' : 'text-fg-muted'
        )}
      >
        {d.hoursLeft === 0
          ? t('disputes.filters.sla.overdue')
          : t('disputes.hours', { hours: d.hoursLeft })}
      </span>
    )
  const viewLink = (d: DisputeRow) => (
    <Link
      to={`/admin/disputes/${d.id}`}
      aria-label={t('disputes.viewLabel', {
        id: d.code ?? (d.id.startsWith('HS-') ? d.id : '—'),
      })}
      className="text-accent-text rounded-control hover:bg-accent-soft focus-visible:bg-accent-soft inline-flex items-center gap-2 px-3 py-2 font-semibold whitespace-nowrap no-underline focus-visible:outline-none"
    >
      {t('disputes.view')}
      <ArrowRight size={16} aria-hidden="true" />
    </Link>
  )
  return (
    <AdminLayout {...nav} section="disputes" breadcrumb={t('disputes.title')}>
      <PageHeader
        title={t('disputes.title')}
        help={t('disputes.introRule', {
          days: DISPUTE_SLA_DAYS,
          extra: DISPUTE_ESCALATION_DAYS,
        })}
        actions={
          !nav.disputesUnavailable && (
            <button
              type="button"
              onClick={() => void refetch()}
              disabled={isFetching}
              aria-busy={isFetching}
              className="btn btn-primary min-w-32"
            >
              <RefreshCw
                size={16}
                className={isFetching ? 'animate-spin' : ''}
                aria-hidden="true"
              />
              {t('disputes.ui.refresh')}
            </button>
          )
        }
      />
      {nav.disputesUnavailable ? (
        <OperationsUnavailable area="disputes" />
      ) : (
        <>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <label className="relative min-w-0 flex-1 basis-72">
              <span className="sr-only">{t('disputes.filters.search')}</span>
              <Search
                size={18}
                aria-hidden="true"
                className="text-fg-muted pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('disputes.filters.search')}
                className="border-border bg-paper text-fg-strong rounded-control focus-visible:border-accent h-11 w-full border pr-4 pl-11 text-sm focus-visible:outline-none"
              />
            </label>
            <CustomSelect
              label={t('disputes.col.status')}
              value={status}
              onChange={setStatus}
              floating
              options={statuses.map((value) => ({
                value,
                label: t(`disputes.filters.status.${value}`),
              }))}
              className="w-full sm:w-52 [&>span]:sr-only"
              triggerClassName="!h-11 !w-full"
            />
            <CustomSelect
              label={t('disputes.filters.deadline')}
              value={sla}
              onChange={setSla}
              floating
              options={deadlines.map((value) => ({
                value,
                label: t(`disputes.filters.sla.${value}`),
              }))}
              className="w-full sm:w-52 [&>span]:sr-only"
              triggerClassName="!h-11 !w-full"
            />
            {hasFilters && (
              <button
                type="button"
                onClick={clearFilters}
                title={t('disputes.filters.clear')}
                aria-label={t('disputes.filters.clear')}
                className="btn btn-ghost !size-11 !p-0"
              >
                <FilterX size={20} aria-hidden="true" />
              </button>
            )}
          </div>
          {isFetching && !isLoading && (
            <p role="status" className="text-fg-muted mt-3 text-sm">
              {t('disputes.ui.refreshing')}
            </p>
          )}
          {error && data.length > 0 && (
            <p role="alert" className="text-warning mt-3 text-sm">
              {t('disputes.ui.refreshFailed')}
            </p>
          )}
          <section className="paper mt-5 overflow-hidden" aria-busy={isLoading}>
            {isLoading ? (
              <table className="w-full">
                <tbody>
                  <SkeletonRows cols={8} rows={5} />
                </tbody>
              </table>
            ) : error && !data.length ? (
              <div className="p-6">
                <LoadError error={error} />
              </div>
            ) : !rows.length ? (
              <EmptyState
                title={
                  hasFilters ? t('disputes.filters.empty') : t('disputes.empty')
                }
                actions={
                  hasFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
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
                  <table className="w-full min-w-[1440px] table-fixed text-sm">
                    <caption className="sr-only">{t('disputes.title')}</caption>
                    <colgroup>
                      <col className="w-[12%]" />
                      <col className="w-[14%]" />
                      <col className="w-[13%]" />
                      <col className="w-[17%]" />
                      <col className="w-[12%]" />
                      <col className="w-[12%]" />
                      <col className="w-[8%]" />
                      <col className="w-[12%]" />
                    </colgroup>
                    <thead>
                      <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap">
                        <SortableTh
                          column="caseId"
                          sort={tableSort.sort}
                          onSort={tableSort.onSort}
                        >
                          {t('disputes.col.caseId')}
                        </SortableTh>
                        <th scope="col">{t('disputes.meta.client')}</th>
                        <th scope="col">{t('disputes.meta.expert')}</th>
                        <th scope="col">{t('disputes.col.ground')}</th>
                        <SortableTh
                          column="amount"
                          sort={tableSort.sort}
                          onSort={tableSort.onSort}
                        >
                          {t('disputes.meta.fee')}
                        </SortableTh>
                        <th scope="col">{t('disputes.col.status')}</th>
                        <SortableTh
                          column="deadline"
                          sort={tableSort.sort}
                          onSort={tableSort.onSort}
                        >
                          {t('disputes.col.left')}
                        </SortableTh>
                        <th scope="col" className="!text-right">
                          {t('disputes.col.actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {paged.rows.map((d) => (
                        <tr
                          key={d.id}
                          onClick={(e) => {
                            if (
                              e.target instanceof Element &&
                              e.target.closest(
                                'a,button,input,select,textarea,summary'
                              )
                            )
                              return
                            if (
                              e.ctrlKey ||
                              e.metaKey ||
                              e.shiftKey ||
                              e.altKey ||
                              window.getSelection()?.toString()
                            )
                              return
                            navigate(`/admin/disputes/${d.id}`)
                          }}
                          className="border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t transition-colors [&>td]:px-4 [&>td]:py-5"
                        >
                          <td>
                            <Link
                              to={`/admin/disputes/${d.id}`}
                              className="text-fg-strong hover:text-accent-text block truncate font-semibold no-underline"
                            >
                              {d.code ?? (d.id.startsWith('HS-') ? d.id : '—')}
                            </Link>
                          </td>
                          <td>
                            <span className="block truncate" title={d.client}>
                              {d.client ?? '—'}
                            </span>
                          </td>
                          <td>
                            <span className="block truncate" title={d.expert}>
                              {d.expert ?? '—'}
                            </span>
                          </td>
                          <td className="text-fg">
                            <span className="block truncate" title={d.ground}>
                              {d.ground}
                            </span>
                          </td>
                          <td className="num whitespace-nowrap">
                            {formatVnd(d.fee)}
                          </td>
                          <td>{statusBadge(d)}</td>
                          <td>{deadline(d)}</td>
                          <td className="!pl-0 text-right">{viewLink(d)}</td>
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
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
