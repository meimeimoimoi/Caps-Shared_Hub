import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useCallback, useEffect, useId, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowDownUp, Eye, Hand, ListFilter, RefreshCw, Search, UserRound } from 'lucide-react'
import { useReviewerQueue, useReviewerSearch } from '@/features/reviewer/useReviewerQueue'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Pagination } from '@/components/ui/navigation/pagination'
import { Button } from '@/components/ui/actions/button'
import { useFormatters } from '@/hooks/useFormatters'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import { Input } from '@/components/ui/forms/input'
import { formatDate } from '@/lib/utils'
import { isOverdue } from '@/features/expert-vetting/hooks/useReviewSlaDays'
import { Toast } from '@/components/ui/feedback/toast'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { ApiError } from '@/lib/api-client'
import { claimApplication } from '@/features/expert-vetting/api/adminApi'
import { claimQualification } from '@/features/expert-vetting/api/qualificationApi'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'
import { saveQueueContext } from '@/features/reviewer/queueContext'
import type { ClaimFilter } from '@/features/expert-vetting/api/reviewQueueApi'

const CLAIM_FILTERS: ClaimFilter[] = ['MINE_OR_UNCLAIMED', 'MINE', 'UNCLAIMED', 'ALL']
// Server sort keys with direction; "queue" keeps the server's default order
const SORTS = ['queue:asc', 'waiting:desc', 'submittedAt:desc', 'submittedAt:asc', 'name:asc', 'name:desc', 'years:desc'] as const
type QueueSort = `${'queue' | 'waiting' | 'submittedAt' | 'name' | 'years'}:${'asc' | 'desc'}`
const SORT_LABELS = {
  'queue:asc': 'sorts.queue_asc',
  'waiting:desc': 'sorts.waiting_desc',
  'submittedAt:desc': 'sorts.submittedAt_desc',
  'submittedAt:asc': 'sorts.submittedAt_asc',
  'name:asc': 'sorts.name_asc',
  'name:desc': 'sorts.name_desc',
  'years:desc': 'sorts.years_desc',
} as const satisfies Record<(typeof SORTS)[number], string>

export default function ReviewerQueuePage({ history = false, gate: routeGate = 'ALL' }: { history?: boolean; gate?: 'ALL' | 'GATE_1' | 'GATE_2' }) {
  const { t } = useTranslation('reviewer')
  const { query, setQuery } = useReviewerSearch()
  const format = useFormatters()
  const fieldLabel = useFieldLabel()
  const navigate = useNavigate()
  const [historyGate, setHistoryGate] = useState('ALL')
  const gate = history ? historyGate : routeGate
  const changeGate = (value: string) => {
    if (history) setHistoryGate(value)
    else navigate(value === 'GATE_1' ? '/reviewer/gate-1' : value === 'GATE_2' ? '/reviewer/gate-2' : '/reviewer')
  }
  const [status, setStatus] = useState('OPEN')
  // Default: what this reviewer can work on (held by them or by nobody)
  const [claimFilter, setClaimFilter] = useState<ClaimFilter>('MINE_OR_UNCLAIMED')
  const [sort, setSort] = useState<QueueSort>('queue:asc')
  const [sortBy, sortDirection] = sort.split(':')
  const sorting = {
    sort: { key: sortBy, direction: sortDirection as 'asc' | 'desc' },
    onSort: (key: string) => setSort(`${key}:${sortBy === key && sortDirection === 'asc' ? 'desc' : 'asc'}` as QueueSort),
  }
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const qc = useQueryClient()
  // Paging, search and status filtering run on the server; the search waits for typing to pause
  const search = useDebouncedValue(query)
  // Remember this view so "next review" on the detail page follows the same filters and order
  useEffect(() => {
    if (!history) saveQueueContext({ gate, search, claim: claimFilter, sortBy, sortDescending: sortDirection === 'desc' })
  }, [history, gate, search, claimFilter, sortBy, sortDirection])
  const filterKey = `${history}:${search}:${gate}:${status}:${claimFilter}:${sort}`
  const [paging, setPaging] = useState({ key: filterKey, page: 1, pageSize: 10 })
  const page = paging.key === filterKey ? paging.page : 1
  const { records, total, slaDays, isLoading, isFetching, error, refresh } = useReviewerQueue({
    gate,
    mode: history ? 'HISTORY' : status === 'ALL' ? 'ALL' : 'OPEN',
    search,
    page,
    pageSize: paging.pageSize,
    claim: claimFilter,
    sortBy,
    sortDescending: sortDirection === 'desc',
  })
  const rows = records
  // Read the clock once on mount so renders stay pure
  const [now] = useState(() => Date.now())
  const waitedDays = (iso: string) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000))
  const waited = (iso: string) => format.relativeTime(-waitedDays(iso), 'day')
  const clear = () => {
    setQuery('')
    if (history) setHistoryGate('ALL')
    setStatus('OPEN')
    setClaimFilter('MINE_OR_UNCLAIMED')
    setSort('queue:asc')
  }
  const searchId = useId()
  const title = t(history ? 'history' : gate === 'GATE_1' ? 'gate1' : gate === 'GATE_2' ? 'gate2' : 'queue')
  const description = t(history ? 'liveHistoryIntro' : gate === 'GATE_1' ? 'gate1QueueIntro' : gate === 'GATE_2' ? 'gate2QueueIntro' : 'queueIntro')
  const reviewPath = (row: (typeof records)[number]) =>
    `/reviewer/${row.gate === 'GATE_1' ? 'gate-1' : 'gate-2'}/${row.id}`
  // Claiming from the list opens the review; another reviewer winning first shows who in the refreshed row
  const take = useMutation({
    mutationFn: async (row: (typeof records)[number]) => {
      if (row.gate === 'GATE_1') await claimApplication(row.id)
      else await claimQualification(row.id)
    },
    onSuccess: (_, row) => navigate(reviewPath(row)),
    onError: (e: unknown) => {
      setToast(
        e instanceof ApiError && e.code === 'REVIEW_CLAIMED'
          ? t('claimTaken')
          : t('claimFailed')
      )
      void qc.invalidateQueries({ queryKey: adminKeys.queueAll() })
    },
  })
  const holder = (row: (typeof records)[number]) =>
    row.heldByMe ? t('holderMe') : row.held ? (row.holderEmail ?? t('holderSomeone')) : t('holderNone')
  return (
    <div className="mx-auto w-full max-w-7xl space-y-5 font-sans">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h1 className="text-text-strong !font-sans text-xl font-semibold tracking-tight">{title}</h1>
            <HelpTip label={t('aboutPage')}>{description}</HelpTip>
          </div>
        </div>
      </header>

      {/* Rows from an earlier load stay visible; without rows the error takes the list's place */}
      {error && records.length > 0 && (
        <div role="alert" className="border-danger/30 bg-danger-soft text-danger flex flex-wrap items-center justify-between gap-3 rounded-lg border px-4 py-3 text-sm">
          <p>{t('loadFailed')}</p>
          <Button variant="outline" disabled={isFetching} onClick={() => void refresh()}>
            {t('retry')}
          </Button>
        </div>
      )}

      {/* No outer frame: toolbar, cards and pager sit on the page; only the cards carry a border */}
      <section aria-label={title} aria-busy={isLoading} className="space-y-4">
        {/* Search first, then compact dropdown filters; the result count sits at the far end */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-full sm:max-w-md sm:basis-auto">
            <label htmlFor={searchId} className="sr-only">{t('searchLabel')}</label>
            <Search size={15} aria-hidden="true" className="text-text-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2" />
            <Input id={searchId} type="search" value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t('search')} className="h-9 rounded-md pl-8 text-sm shadow-none" />
          </div>
          {!history && (
            <CustomSelect
              label={t('statusFilter')}
              value={status}
              options={[{ value: 'OPEN', label: t('openOnly') }, { value: 'ALL', label: t('allStatuses') }]}
              onChange={setStatus}
              triggerLeading={<ListFilter size={14} aria-hidden="true" className="text-text-muted" />}
              className="flex min-w-0 flex-col text-xs [&>span]:sr-only"
              size="sm"
              triggerClassName="h-9 w-auto px-2.5"
            />
          )}
          {!history && (
            <CustomSelect
              label={t('claimFilter')}
              value={claimFilter}
              options={CLAIM_FILTERS.map((value) => ({ value, label: t(`claimFilters.${value}`) }))}
              onChange={(value) => setClaimFilter(value as ClaimFilter)}
              triggerLeading={<UserRound size={14} aria-hidden="true" className="text-text-muted" />}
              className="flex min-w-0 flex-col text-xs [&>span]:sr-only"
              size="sm"
              triggerClassName="h-9 w-auto px-2.5"
            />
          )}
          {(routeGate === 'ALL' || history) && (
            <CustomSelect
              label={t('gateFilter')}
              value={gate}
              options={[{ value: 'ALL', label: t('allGates') }, { value: 'GATE_1', label: t('gate1') }, { value: 'GATE_2', label: t('gate2') }]}
              onChange={changeGate}
              className="flex min-w-0 flex-col text-xs [&>span]:sr-only"
              size="sm"
              triggerClassName="h-9 w-auto px-2.5"
            />
          )}
          <CustomSelect
            label={t('sortLabel')}
            value={sort}
            options={SORTS.map((value) => ({ value, label: t(SORT_LABELS[value]) }))}
            onChange={(value) => setSort(value as QueueSort)}
            triggerLeading={<ArrowDownUp size={14} aria-hidden="true" className="text-text-muted" />}
            className="flex min-w-0 flex-col text-xs [&>span]:sr-only"
            size="sm"
            triggerClassName="h-9 w-auto px-2.5"
          />
          <div className="ml-auto flex items-center gap-3">
            {!isLoading && !error && <p aria-live="polite" className="text-text-muted text-sm tabular-nums">{t('queueCount', { count: total })}</p>}
            <button type="button" aria-label={t('refresh')} title={t('refresh')} disabled={isFetching} onClick={() => void refresh()} className="border-border text-text-muted hover:bg-surface-muted hover:text-text-strong focus-visible:ring-[var(--ui-border-strong)] inline-flex size-8 shrink-0 items-center justify-center rounded-md border focus-visible:ring-2 focus-visible:outline-none disabled:opacity-40">
              <RefreshCw size={14} aria-hidden="true" className={isFetching ? 'animate-spin motion-reduce:animate-none' : ''} />
            </button>
          </div>
          {(query || status !== 'OPEN' || claimFilter !== 'MINE_OR_UNCLAIMED' || sort !== 'queue:asc' || (history && gate !== 'ALL')) && <div className="flex w-full justify-end text-xs">
            <button type="button" onClick={clear} className="text-text-strong focus-visible:ring-[var(--ui-border-strong)] rounded px-1 py-1 font-medium hover:underline focus-visible:ring-2 focus-visible:outline-none">{t('clearFilters')}</button>
          </div>}
        </div>

        {isLoading ? (
          <div role="status" className="border-border text-text-muted flex min-h-48 items-center justify-center gap-2 rounded-lg border border-dashed p-8 text-sm">
            <RefreshCw size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            {t('loading')}
          </div>
        ) : error && !records.length ? (
          <div className="border-border rounded-lg border">
            <EmptyState
              tone="error"
              title={t('loadFailed')}
              actions={<Button variant="outline" disabled={isFetching} onClick={() => void refresh()}>{t('retry')}</Button>}
            />
          </div>
        ) : total ? (
          <>
            <div className="border-border bg-surface overflow-hidden rounded-xl border shadow-sm">
            <div className="overflow-x-auto">
            <table className="w-full min-w-[1120px] table-fixed text-left text-xs">
              <caption className="sr-only">{title}</caption>
              <colgroup>
                <col className="w-[20%]" />
                <col className="w-[18%]" />
                <col className="w-[26%]" />
                <col className="w-[14%]" />
                <col className="w-[22%]" />
              </colgroup>
              <thead className="bg-surface-muted text-text-muted border-border border-b">
                <tr>
                  <SortableTh column="name" sort={sorting.sort} onSort={sorting.onSort} className="px-4 py-3 font-medium">{t('applicant')}</SortableTh>
                  <SortableTh column="submittedAt" sort={sorting.sort} onSort={sorting.onSort} className="px-4 py-3 font-medium">{t('submitted')}</SortableTh>
                  <th scope="col" className="px-4 py-3 font-medium">{t('status')}</th>
                  <th scope="col" className="px-4 py-3 font-medium">{t('holderLabel')}</th>
                  <th scope="col" className="px-4 py-3 text-right font-medium"><span className="sr-only">{t('openReview')}</span></th>
                </tr>
              </thead>
              <tbody className="divide-border divide-y">
              {rows.map((row) => {
                const fields = (row.fields ?? []).slice(0, 2).map(fieldLabel).join(', ')
                return (
                  <tr key={`${row.gate}:${row.id}`} className="hover:bg-surface-muted/50 focus-within:bg-surface-muted/50 transition-colors">
                    <td className="px-4 py-3 align-middle">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2
                          className="text-text-strong min-w-0 truncate !font-sans !text-sm font-semibold"
                          title={[row.gate === 'GATE_2' ? row.serviceLabel : '', t('yearsExperience', { count: row.years }), fields].filter(Boolean).join(' · ')}
                        >{row.name}</h2>
                        {row.isReapplication && <span className="bg-surface-muted text-text-muted rounded px-1.5 py-0.5 text-xs">{t('reapplication')}</span>}
                      </div>
                    </div>
                    </td>
                    <td className="text-text-muted px-4 py-3 align-middle text-xs leading-relaxed tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <time dateTime={row.submittedAt} className="text-text whitespace-nowrap text-xs">{formatDate(row.submittedAt)}</time>
                        {row.open && (
                          <span className={`whitespace-nowrap ${isOverdue(waitedDays(row.submittedAt), slaDays) ? 'text-warning font-medium' : ''}`}>
                            <span aria-hidden="true" className="text-text-muted mr-2">·</span>
                            {waited(row.submittedAt)}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      <div className="grid grid-cols-[128px_max-content] items-center justify-items-start gap-1.5 [&>*]:inline-flex [&>*]:min-h-6 [&>*]:items-center [&>*]:justify-center [&>*]:!text-xs [&>*]:whitespace-nowrap [&>*:first-child]:w-full">
                        <StatusBadge status={row.statusMeta} />
                        {row.open && isOverdue(waitedDays(row.submittedAt), slaDays) && (
                          <span className="bg-warning/15 text-warning rounded px-1.5 py-0.5 text-xs font-medium">{t('overdue', { days: slaDays })}</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 align-middle">
                      {!history && (
                        <p className="text-text-muted mt-1 flex min-w-0 items-center gap-1 text-xs">
                          <span className={row.heldByMe ? 'text-text-strong truncate font-medium' : 'truncate'}>{holder(row)}</span>
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-3 align-middle">
                    <div className="flex items-center justify-end gap-2">
                    {!history && row.claimable && !row.held && (
                      <Button
                        disabled={take.isPending}
                        title={t('claimHint')}
                        onClick={() => take.mutate(row)}
                        aria-label={`${t('claimAction')}: ${row.name}`}
                        className="relative z-10 h-9 shrink-0 gap-1.5 text-xs"
                      >
                        <Hand size={14} aria-hidden="true" />
                        {t('claimAction')}
                      </Button>
                    )}
                    <Link
                      to={reviewPath(row)}
                      aria-label={`${t(row.open ? 'openReview' : 'viewReview')}: ${row.name}`}
                      title={t(row.open ? 'openReview' : 'viewReview')}
                      className="text-text-muted hover:bg-accent-soft hover:text-accent-text focus-visible:ring-accent inline-flex size-9 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <Eye size={18} aria-hidden="true" />
                    </Link>
                    </div>
                    </td>
                  </tr>
                )
              })}
              </tbody>
            </table>
            </div>
            <Pagination
              page={page}
              pageSize={paging.pageSize}
              total={total}
              onPageChange={(value) => setPaging({ ...paging, key: filterKey, page: value })}
              onPageSizeChange={(size) => setPaging({ key: filterKey, page: 1, pageSize: size })}
              pageSizeOptions={[10, 20, 50]}
              label={t('queuePagination')}
            />
            </div>
          </>
        ) : (
          <div className="border-border rounded-lg border border-dashed">
            <EmptyState
              title={t('noReviews')}
              actions={(query || status !== 'OPEN' || claimFilter !== 'MINE_OR_UNCLAIMED') && <Button variant="outline" onClick={clear}>{t('clearFilters')}</Button>}
            >
              {t('noReviewsBody')}
            </EmptyState>
          </div>
        )}
      </section>
      {toast && <Toast message={toast} onDone={clearToast} />}
    </div>
  )
}
