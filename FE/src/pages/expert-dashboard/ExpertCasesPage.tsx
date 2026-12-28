import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { statusTone } from '@/features/expert-dashboard/statusTone'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useExpertDashboard } from '../../features/expert-dashboard/hooks/useExpertDashboard'
import { useExpertContext } from '@/features/expert-context'
import { toDashboardViewModel } from '../../features/expert-dashboard/utils/toDashboardViewModel'
import {
  DashboardSectionState,
  DashboardSkeleton,
} from '../../features/expert-dashboard/components/DashboardSectionState'
import { Link, useLocation, useSearchParams, useNavigate } from 'react-router-dom'
import { FilterX, ArrowRight, RefreshCw, Download, LoaderCircle } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { downloadMyContractData } from '@/features/review-case/api/reviewCaseApi'
import { isExpertDemo } from '@/lib/expert-data-source'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import type { WorkStatus } from '../../features/expert-dashboard/types'
import { caseCode } from '@/features/review-case/mapper'
import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'

// Matches ReviewCase.ReminderHours on the server: the expert is reminded 3 hours before
const URGENT_MS = 3 * 3_600_000

export default function ExpertCasesPage() {
  const display = useExpertPresentation()

  const { t } = useTranslation('expert')

  const statusFilters: { value: WorkStatus | 'ALL'; label: string }[] = [
    { value: 'ALL', label: t('allStatuses') },
    { value: 'PENDING_EXPERT_RESPONSE', label: t('responseNeeded') },
    { value: 'PAYMENT_CONFIRMED', label: t('readyToStart') },
    { value: 'IN_REVIEW', label: t('inReview') },
    { value: 'AWAITING_USER_INFORMATION', label: t('waitingForInfo') },
    { value: 'AWAITING_ACCEPTANCE', label: t('awaitingAcceptance') },
    { value: 'AWAITING_FIX', label: t('awaitingFix') },
    { value: 'DISPUTED', label: t('disputed') },
  ]

  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  // Preserve existing overview links while keeping one canonical case list.
  useEffect(() => {
    if (pathname !== '/expert/queue' && pathname !== '/expert/active') return
    const next = new URLSearchParams(search)
    if (pathname === '/expert/queue' && !next.has('status')) next.set('status', 'PENDING_EXPERT_RESPONSE')
    navigate({ pathname: '/expert/cases', search: next.toString() }, { replace: true })
  }, [pathname, search, navigate])
  const { t: tn } = useTranslation('navigation')
  const heading = tn('clientCases')
  const context = useExpertContext()
  const dashboard = useExpertDashboard()
  // Re-checked each minute so a case crossing the reminder hours moves up without a reload
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const refresh = () => {
    void context.refetch()
    void dashboard.refetch()
  }
  // E-commerce Law art. 17(2)(đ): the expert downloads the data of every contract they signed
  const [contracts, setContracts] = useState<'idle' | 'busy' | 'failed'>('idle')
  const downloadContracts = () => {
    setContracts('busy')
    downloadMyContractData().then(
      () => setContracts('idle'),
      () => setContracts('failed')
    )
  }
  const model =
    dashboard.data && context.data
      ? toDashboardViewModel(dashboard.data, context.data.version)
      : null
  const scopedItems = model?.queue.status === 'available' ? model.queue.data.items : []
  const filters = statusFilters.filter((option) => isExpertDemo || option.value !== 'PAYMENT_CONFIRMED')
  const filter = filters.find((option) => option.value === params.get('status'))?.value ?? 'ALL'
  const query = params.get('q') ?? ''
  const service = params.get('service') ?? 'ALL'
  const deadline = params.get('deadline') ?? 'ALL'
  const serviceOptions = [
    { value: 'ALL', label: t('caseList.allServices') },
    ...Array.from(new Set(scopedItems.map((item) => item.serviceName))).map((name) => ({ value: name, label: name })),
  ]
  const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLocaleLowerCase().trim()
  const filtered = Boolean(query || filter !== 'ALL' || service !== 'ALL' || deadline !== 'ALL')
  // How pressing the expert's own deadline is: 0 overdue, 1 within the reminder hours, 2 otherwise.
  // Waiting on the client or paused never counts: the expert cannot act on it.
  const urgency = (item: (typeof scopedItems)[number]) => {
    const d = item.deadline
    if (d.actor !== 'EXPERT' || d.paused || !d.at) return 2
    if (d.overdue) return 0
    return Date.parse(d.at) - now < URGENT_MS ? 1 : 2
  }
  // Newest request first; the warning column still sorts the pressing ones to the top
  const visibleItems = scopedItems
    .filter((item) => (filter === 'ALL' || item.status === filter) &&
      (service === 'ALL' || item.serviceName === service) &&
      (deadline === 'ALL' || (deadline === 'OVERDUE' ? urgency(item) === 0 : urgency(item) === 1)) &&
      (!query.trim() || normalize(`${isExpertDemo ? item.id : caseCode(item.id)} ${item.title} ${item.serviceName}`).includes(normalize(query))))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const sorting = useTableSort(visibleItems, {
    code: (item) => isExpertDemo ? item.id : caseCode(item.id),
    title: (item) => item.title,
    status: (item) => statusFilters.find((option) => option.value === item.status)?.label ?? item.status,
    deadline: (item) => item.deadline.at || null,
    warning: urgency,
  })
  const pagination = usePagination(sorting.rows, JSON.stringify([filter, query, service, deadline, sorting.sort]))
  const setParam = (key: string, value: string) => {
    setParams((current) => {
      if (value === 'ALL' || !value) current.delete(key)
      else current.set(key, value)
      return current
    }, { replace: true })
  }
  const clearFilters = () => setParams((current) => {
    for (const key of ['q', 'status', 'service', 'deadline']) current.delete(key)
    return current
  }, { replace: true })

  const refreshing = dashboard.isFetching || context.isFetching
  return (
    <div className="ep-client-cases mx-auto max-w-[1360px] tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]!">
      <PageHeader title={heading} badge={model?.consistent && model.queue.status === 'available' ? <span className="rounded-lg bg-sunken px-2.5 py-1 text-xs font-medium text-fg-muted" title={model.queue.data.hasMore ? t('partialDataset') : undefined}>{t('caseList.count', { count: visibleItems.length })}</span> : undefined} help={t('casesHelp')} className="mb-6" actions={
        <span className="flex flex-wrap items-center gap-2">
          <span className="flex items-center gap-1">
            <button type="button" className="btn btn-press btn-secondary" onClick={downloadContracts} disabled={isExpertDemo || contracts === 'busy'} aria-busy={contracts === 'busy'}>
              {contracts === 'busy' ? <LoaderCircle size={16} aria-hidden="true" className="animate-spin" /> : <Download size={16} aria-hidden="true" />}
              {t('caseList.contractData')}
            </button>
            <HelpTip label={t('caseList.contractData')}>{t('caseList.contractDataHint')}</HelpTip>
          </span>
          <button type="button" className="btn btn-press btn-secondary min-w-[144px]" onClick={refresh} disabled={refreshing} aria-busy={refreshing}>
            <RefreshCw size={16} aria-hidden="true" className={refreshing ? 'ep-spin' : ''} />
            {t(refreshing ? 'refreshingOverview' : 'refresh')}
          </button>
        </span>
      } />
      {contracts === 'failed' && (
        <p role="alert" className="bg-danger-soft text-danger mb-4 rounded-lg px-4 py-3 text-sm">{t('caseList.contractDataFailed')}</p>
      )}
      {dashboard.isPending || context.isPending ? (
        <DashboardSkeleton />
      ) : !model ? (
        <DashboardSectionState
          title={t('casesUnavailable')}
          message={t('caseDataCouldNotBeLoaded')}
          retry={refresh}
        />
      ) : !model.consistent ? (
        <DashboardSectionState
          title={t('dataVersionsDoNotMatch')}
          message={t('refreshToLoadCasesAndExpertContextFromTheSameSnapshot')}
          retry={refresh}
        />
      ) : model.queue.status !== 'available' ? (
        <DashboardSectionState
          title={t('casesUnavailable')}
          message={model.queue.message}
          retry={refresh}
        />
      ) : (
        <>
          {(dashboard.isError || model.freshness.stale) && (
            <div className="ep-notice" role="status">
              <strong>{t('showingEarlierData')}</strong>{' '}
              {dashboard.isError
                ? t('theLatestRefreshFailed')
                : display.demoCopy(model.freshness.message ?? '')}{' '}
              <button
                className="ep-inline-button"
                onClick={refresh}
                disabled={dashboard.isFetching}
              >
                {t('retryRefresh')}
              </button>
            </div>
          )}
          <ListToolbar className="mt-6 mb-5">
            <ListSearchInput label={t('caseList.search')} className="min-w-56 flex-1" value={query} onChange={(event) => setParam('q', event.target.value)} placeholder={t('caseList.search')}  />
            <ListFilter label={t('status')} value={filter} onChange={(value) => setParam('status', value)} options={filters} className="w-full sm:w-52 [&>span]:sr-only" />
            <ListFilter label={t('caseList.service')} value={service} onChange={(value) => setParam('service', value)} options={serviceOptions} className="w-full sm:w-56 [&>span]:sr-only" />
            <ListFilter label={t('deadline')} value={deadline} onChange={(value) => setParam('deadline', value)} options={[
              { value: 'ALL', label: t('caseList.allDeadlines') },
              { value: 'OVERDUE', label: t('overdue') },
              { value: 'SOON', label: t('dueSoon') },
            ]} className="w-full sm:w-44 [&>span]:sr-only" />
            {filtered && <button type="button" onClick={clearFilters} aria-label={t('clearFilter')} title={t('clearFilter')} className="grid size-11 shrink-0 place-items-center rounded-lg text-fg-muted hover:bg-accent-soft hover:text-accent-text"><FilterX size={19} aria-hidden="true" /></button>}
          </ListToolbar>
            <>
              <div className={`ep-cases-table-wrapper shadow-none ${visibleItems.length > 0 ? 'rounded-b-none border-b-0' : ''}`}>
                <table className="ep-cases-table">
                  <thead>
                    <tr>
                      <SortableTh column="code" sort={sorting.sort} onSort={sorting.onSort}>{t('caseList.code')}</SortableTh>
                      <SortableTh column="title" sort={sorting.sort} onSort={sorting.onSort}>{t('caseList.name')}</SortableTh>
                      <SortableTh column="status" sort={sorting.sort} onSort={sorting.onSort}>{t('status')}</SortableTh>
                      <SortableTh column="deadline" sort={sorting.sort} onSort={sorting.onSort}>{t('deadline')}</SortableTh>
                      <SortableTh column="warning" sort={sorting.sort} onSort={sorting.onSort}>{t('caseList.warning')}</SortableTh>
                      <th scope="col">
                        {t('caseList.actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleItems.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="cursor-default!">
              <EmptyState
                title={
                  filtered
                    ? t('noCasesMatchThisFilter')
                    : t('noOpenCases')
                }
                actions={
                  filtered ? (
                    <button type="button" className="btn btn-primary btn-press" onClick={clearFilters}>
                      {t('clearFilter')}
                    </button>
                  ) : undefined
                }
              >
                {!filtered && t('newRequestsAndOngoingReviewsWillAppearHere')}
              </EmptyState>
                        </td>
                      </tr>
                    ) : pagination.rows.map((item) => {
                      const level = urgency(item)
                      const overdue = level === 0
                      return (
                        <tr
                          key={item.id}
                          onClick={(event) => {
                            if (event.target instanceof Element && event.target.closest('a, button, summary, input')) return
                            if (window.getSelection()?.toString()) return
                            navigate(`/expert/cases/${encodeURIComponent(item.id)}`, { state: { expertCaseReturnTo: pathname + search } })
                          }}
                          className={
                            overdue
                              ? 'ep-row-urgent ep-row-overdue'
                              : level === 1
                                ? 'ep-row-urgent'
                                : undefined
                          }
                        >
                          <td className="ep-case-code whitespace-nowrap! text-[13px] font-medium text-[var(--ep-muted)]">
                            {isExpertDemo ? item.id : caseCode(item.id)}
                          </td>
                          <td className="ep-case-title whitespace-normal!" data-label={t('case')}>
                            <Link to={`/expert/cases/${encodeURIComponent(item.id)}`} state={{ expertCaseReturnTo: pathname + search }} className="line-clamp-2 font-semibold hover:text-[var(--ep-accent-text)]! hover:underline underline-offset-4">
                              {item.title}
                            </Link>
                          </td>
                          <td data-label={t('status')}>
                            <span
                              className={`ep-status ${statusTone(item.status)}`}
                            >
                              {display.status(item.status)}
                            </span>
                          </td>
                          <td className="ep-case-deadline" data-label={t('deadline')}>
                            <div className="flex flex-col items-start gap-1.5">
                              <div className="flex items-center gap-1.5" title={display.deadlineKind(item.deadline.kind)}>
                                {item.deadline.at ? (
                                  <time dateTime={item.deadline.at} aria-label={`${display.deadlineKind(item.deadline.kind)}: ${display.deadline(item.deadline.at, model.timezone)}`} className="inline-flex items-center gap-2 whitespace-nowrap text-[13px]!">
                                    <span className="font-medium">{display.timestamp(item.deadline.at, model.timezone, { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
                                    <span aria-hidden="true" className="text-[var(--ep-muted)]">·</span>
                                    <span className="text-[13px] text-[var(--ep-muted)]">{display.timestamp(item.deadline.at, model.timezone, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>
                                  </time>
                                ) : <span className="text-[var(--ep-muted)]">—</span>}
                              </div>
                            </div>
                          </td>
                          <td className="ep-case-warning" data-label={t('caseList.warning')}>
                            {level < 2 ? <span className={`inline-flex rounded-md px-2 py-1 text-xs font-medium whitespace-nowrap ${overdue ? 'bg-[var(--ep-danger-bg)] text-[var(--ep-danger)]' : 'bg-[var(--ep-warning-bg)] text-[var(--ep-warning)]'}`}>{t(overdue ? 'overdue' : 'dueSoon')}</span> : <span className="text-[var(--ep-muted)]">—</span>}
                          </td>
                          <td className="ep-case-open">
                            <Link
                              to={`/expert/cases/${encodeURIComponent(item.id)}`}
                              state={{ expertCaseReturnTo: pathname + search }}
                              aria-label={t('detailsFor', {
                                title: item.title,
                              })}
                              className="inline-flex min-h-11 items-center gap-2 text-[13px] font-semibold whitespace-nowrap text-[var(--ep-accent-text)]! underline-offset-4 hover:underline"
                            >
                              {t('viewDetails')}
                              <ArrowRight size={15} aria-hidden="true" />
                            </Link>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              {visibleItems.length > 0 && <Pagination
                page={pagination.page}
                pageSize={pagination.pageSize}
                total={pagination.total}
                onPageChange={pagination.setPage}
                onPageSizeChange={pagination.setPageSize}
                label={t('caseListPagination')}
              />}
            </>
        </>
      )}
    </div>
  )
}
