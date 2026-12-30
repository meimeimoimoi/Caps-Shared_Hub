import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useCallback, useEffect, useId, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Clock3, FilterX, Hand, Inbox, RefreshCw, SearchX, UserRound, X } from 'lucide-react'
import { useReviewerQueue, type ReviewerStatusFilter } from '@/features/reviewer/useReviewerQueue'
import { ReviewerStatusBadge } from '@/features/reviewer/ReviewerStatusBadge'
import { ListToolbar, ListSearchInput, ListFilter } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { Button } from '@/components/ui/actions/button'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { formatDate } from '@/lib/utils'
import { isOverdue } from '@/features/expert-vetting/hooks/useReviewSlaDays'
import { Toast } from '@/components/ui/feedback/toast'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { PageHeader } from '@/components/ui/layout/page-header'
import { ApiError } from '@/lib/api-client'
import { claimApplication } from '@/features/expert-vetting/api/adminApi'
import { claimQualification } from '@/features/expert-vetting/api/qualificationApi'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'
import { saveQueueContext, readQueueView, queuePath } from '@/features/reviewer/queueContext'
import type { ClaimFilter } from '@/features/expert-vetting/api/reviewQueueApi'
import { useAuthStore } from '@/features/auth/store/authStore'

const CLAIM_FILTERS: ClaimFilter[] = ['MINE_OR_UNCLAIMED', 'MINE', 'UNCLAIMED', 'ALL']
// Column headers keep server sorting available without another toolbar control.
type QueueSort = `${'queue' | 'submittedAt' | 'name'}:${'asc' | 'desc'}`

export default function ReviewerQueuePage({ history = false, gate: routeGate = 'ALL' }: { history?: boolean; gate?: 'ALL' | 'GATE_1' | 'GATE_2' }) {
  const sessionScope = useAuthStore((state) => state.sessionScope)
  return <ReviewerQueue key={sessionScope} history={history} routeGate={routeGate} />
}

function ReviewerQueue({ history, routeGate }: { history: boolean; routeGate: 'ALL' | 'GATE_1' | 'GATE_2' }) {
  const { t } = useTranslation('reviewer')
  const [params, setParams] = useSearchParams()
  const view = readQueueView(params)
  const [query, setSearch] = useState('')
  const updateView = (key: string, value: string, resetPage = true) => {
    setParams((current) => {
      const next = new URLSearchParams(current)
      if (value) next.set(key, value)
      else next.delete(key)
      if (resetPage) next.delete('page')
      return next
    })
  }
  const setQuery = (value: string) => {
    setSearch(value)
    updateView('page', '')
  }
  const navigate = useNavigate()
  const gate = history ? 'ALL' : routeGate
  const status: ReviewerStatusFilter = !history && ['PENDING_REVIEW', 'NEED_MORE_INFORMATION'].includes(params.get('status') ?? '') ? params.get('status') as ReviewerStatusFilter : 'ALL'
  // Default: what this reviewer can work on (held by them or by nobody)
  const claimFilter = view.claim
  const setClaimFilter = (value: ClaimFilter) => updateView('claim', value === 'MINE_OR_UNCLAIMED' ? '' : value)
  const defaultSort: QueueSort = history ? 'submittedAt:desc' : 'queue:asc'
  const sort = (params.has('sort') && !view.sort.startsWith('name:') ? view.sort : defaultSort) as QueueSort
  const setSort = (value: QueueSort) => updateView('sort', value === defaultSort ? '' : value)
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
  const filters = new URLSearchParams(params)
  filters.delete('q')
  const queryString = filters.toString()
  useEffect(() => {
    if (params.has('q')) setParams(queryString, { replace: true })
  }, [params, queryString, setParams])
  useEffect(() => {
    if (!history) saveQueueContext({ gate, search, status, claim: claimFilter, sortBy, sortDescending: sortDirection === 'desc', queueHref: `${queuePath(gate)}${queryString ? `?${queryString}` : ''}` })
  }, [history, gate, search, status, claimFilter, sortBy, sortDirection, queryString])
  const page = view.page
  const pageSize = PAGE_SIZE_OPTIONS.includes(view.pageSize as typeof PAGE_SIZE_OPTIONS[number]) ? view.pageSize : DEFAULT_PAGE_SIZE
  const { records, total, slaDays, isLoading, isFetching, error, refresh } = useReviewerQueue({
    gate,
    mode: history ? 'HISTORY' : 'OPEN',
    status,
    search,
    page,
    pageSize,
    claim: claimFilter,
    sortBy,
    sortDescending: sortDirection === 'desc',
  })
  useEffect(() => {
    const lastPage = Math.max(1, Math.ceil(total / pageSize))
    if (!isFetching && !error && page > lastPage) {
      setParams((current) => {
        const next = new URLSearchParams(current)
        next.set('page', String(lastPage))
        return next
      }, { replace: true })
    }
  }, [isFetching, error, total, page, pageSize, setParams])
  const rows = records
  // Read the clock once on mount so renders stay pure
  const [now] = useState(() => Date.now())
  const waitedDays = (iso: string) => Math.max(0, Math.floor((now - new Date(iso).getTime()) / 86_400_000))
  const showStage = gate === 'ALL'
  const clear = () => { setSearch(''); setParams({}) }
  const searchId = useId()
  const hasFilters = Boolean(query || status !== 'ALL' || (!history && claimFilter !== 'MINE_OR_UNCLAIMED') || sort !== defaultSort)
  const title = t(history ? 'history' : gate === 'GATE_1' ? 'gate1' : gate === 'GATE_2' ? 'gate2' : 'queue')
  const description = t(history ? 'liveHistoryIntro' : gate === 'GATE_1' ? 'gate1QueueIntro' : gate === 'GATE_2' ? 'gate2QueueIntro' : 'queueIntro')
  const reviewPath = (row: (typeof records)[number]) =>
    `/reviewer/${row.gate === 'GATE_1' ? 'gate-1' : 'gate-2'}/${row.id}${history ? `?tab=history&returnTo=${encodeURIComponent(`/reviewer/history${queryString ? `?${queryString}` : ''}`)}` : ''}`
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
    row.heldByMe ? t('holderMe') : row.held ? t('holderSomeone') : t('holderNone')
  return (
    <div className="mx-auto min-w-0 w-full max-w-7xl space-y-6 font-sans tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]!">
      <PageHeader
        title={title}
        help={<><p>{description}</p>{!history && <p className="mt-2">{t('countScope')}</p>}</>}
        helpLabel={t('aboutPage')}
        badge={!isLoading && !error ? (
          <span role="status" className="bg-accent-soft text-accent-text rounded-lg px-3 py-1.5 text-sm font-semibold">
            {t('queueCount', { count: total })}
          </span>
        ) : undefined}
        actions={
          <button type="button" disabled={isFetching} aria-busy={isFetching} onClick={() => void refresh()} className="btn btn-press btn-primary">
            <RefreshCw size={16} aria-hidden="true" className={isFetching ? 'animate-spin motion-reduce:animate-none' : ''} />
            {t('refresh')}
          </button>
        }
      />

      {/* Rows from an earlier load stay visible; without rows the error takes the list's place */}
      {error && records.length > 0 && (
        <div role="alert" className="border-danger/30 bg-danger-soft text-danger flex flex-wrap items-center justify-between gap-3 rounded-lg border px-5 py-4 text-sm">
          <p>{t('loadFailed')}</p>
          <Button variant="outline" disabled={isFetching} onClick={() => void refresh()}>
            {t('retry')}
          </Button>
        </div>
      )}

      {/* Keep the list separate from its search and filters. */}
      <section aria-label={title} aria-busy={isFetching} className="space-y-5">
        <div className="space-y-3">
          <ListToolbar className="gap-3">
            <ListSearchInput
              id={searchId}
              label={t('searchLabel')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('search')}
              className="min-w-0 w-full sm:min-w-60 sm:flex-1"
              endAction={query ? (
                <button
                  type="button"
                  aria-label={t('clearSearch')}
                  title={t('clearSearch')}
                  onClick={() => {
                    setQuery('')
                    document.getElementById(searchId)?.focus()
                  }}
                  className="text-fg-muted hover:bg-sunken hover:text-fg-strong focus-visible:outline-accent inline-flex size-10 items-center justify-center rounded-md focus-visible:outline-2"
                >
                  <X size={16} aria-hidden="true" />
                </button>
              ) : undefined}
            />
            {!history && (
              <ListFilter
                label={t('claimFilter')}
                value={claimFilter}
                options={CLAIM_FILTERS.map((value) => ({ value, label: t(value === 'MINE_OR_UNCLAIMED' ? 'mineOrUnclaimedCompact' : `claimFilters.${value}`) }))}
                onChange={(value) => setClaimFilter(value as ClaimFilter)}
                triggerLeading={<UserRound size={16} aria-hidden="true" className="text-text-muted" />}
                className="w-full sm:w-60 sm:shrink-0"
              />
            )}
            {!history && <ListFilter
              label={t('statusFilter')}
              value={status}
              options={(['ALL', 'PENDING_REVIEW', 'NEED_MORE_INFORMATION'] as const).map((value) => ({ value, label: t(value === 'ALL' ? 'allStatuses' : `statuses.${value}`) }))}
              onChange={(value) => updateView('status', value === 'ALL' ? '' : value)}
              className="w-full sm:w-56 sm:shrink-0"
            />}
            {hasFilters && (
              <button
                type="button"
                onClick={clear}
                aria-label={t('clearFilters')}
                title={t('clearFilters')}
                className="btn btn-secondary size-11 shrink-0 p-0"
              >
                <FilterX size={16} aria-hidden="true" />
              </button>
            )}
          </ListToolbar>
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
            <div className="border-border-subtle bg-paper min-w-0 w-full max-w-full rounded-xl border">
            {/* Clip only the table so the page-size menu can open above the footer. */}
            <div className="relative min-w-0 w-full max-w-full overflow-x-auto rounded-t-xl">
            <table className="relative w-full min-w-[72rem] text-left text-[13px]">
              <caption className="sr-only">{title}</caption>
              <thead className="bg-sunken text-fg-muted">
                <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
                  <th scope="col" className={showStage ? 'w-[16%]' : 'w-[24%]'}>{t('recordReference')}</th>
                  {showStage && <th scope="col" className="w-[16%]">{t('gateFilter')}</th>}
                  <SortableTh column="submittedAt" sort={sorting.sort} onSort={sorting.onSort} className={showStage ? 'w-[12%]' : 'w-[13%]'}>{t('submitted')}</SortableTh>
                  <th scope="col" className={showStage ? 'w-[11%]' : 'w-[12%]'}>{t('waitingTime')}</th>
                  <th scope="col" className={showStage ? 'w-[13%]' : 'w-[17%]'}>{t('status')}</th>
                  {!history && <th scope="col" className={showStage ? 'w-[10%]' : 'w-[12%]'}>{t('holderLabel')}</th>}
                  <th scope="col" className="w-px whitespace-nowrap text-right">{t('actions')}</th>
                </tr>
              </thead>
              <tbody>
              {rows.map((row) => {
                const overdue = row.claimable && isOverdue(waitedDays(row.submittedAt), slaDays)
                return (
                  <tr
                    key={`${row.gate}:${row.id}`}
                    onClick={(event) => activateTableRow(event, () => navigate(reviewPath(row)))}
                    className="border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t transition-colors [&>td]:px-4 [&>td]:py-4 [&>td]:align-middle"
                  >
                    <td>
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
                        <Link
                          to={reviewPath(row)}
                          className="text-fg-strong hover:text-accent-text focus-visible:outline-accent min-w-0 rounded-sm font-semibold break-words focus-visible:outline-2"
                        >{row.name}</Link>
                        {row.serviceLabel && <span className="text-fg-muted text-xs">{row.serviceLabel}</span>}
                        {row.isReapplication && <span className="bg-sunken text-fg-muted rounded px-1.5 py-0.5 text-xs">{t('reapplication')}</span>}
                      </div>
                    </td>
                    {showStage && (
                      <td className="text-fg-muted">
                        <span>{t(row.gate === 'GATE_1' ? 'gate1' : 'gate2')}</span>
                      </td>
                    )}
                    <td className="text-fg-muted">
                      <time dateTime={row.submittedAt} className="text-fg-strong whitespace-nowrap">{formatDate(row.submittedAt)}</time>
                    </td>
                    <td className="text-fg-muted">
                      {row.open && Number.isFinite(waitedDays(row.submittedAt)) ? (
                        <span
                          title={overdue ? t('overdue', { days: slaDays }) : undefined}
                          className={`inline-flex items-center gap-1 ${overdue ? 'text-warning' : 'text-fg-muted'}`}
                        >
                          {overdue && <Clock3 size={13} aria-hidden="true" className="shrink-0" />}
                          {t('waitingDays', { count: waitedDays(row.submittedAt) })}
                        </span>
                      ) : <span aria-label={t('notApplicable')}>—</span>}
                    </td>
                    <td className="">
                      <ReviewerStatusBadge code={row.status} gate={row.gate} fallback={row.statusMeta} />
                    </td>
                    {!history && (
                      <td>
                        <span title={holder(row)} className={`inline-flex max-w-full items-center gap-1.5 ${row.heldByMe ? 'text-fg-strong font-medium' : 'text-fg-muted'}`}>
                          {row.heldByMe && <UserRound size={14} aria-hidden="true" className="text-accent-text shrink-0" />}
                          <span className="truncate">{holder(row)}</span>
                        </span>
                      </td>
                    )}
                    <td className="">
                      <div className="flex items-center justify-end gap-2 whitespace-nowrap">
                        {!history && row.claimable && !row.held && (
                          <Button
                            type="button"
                            disabled={take.isPending}
                            title={t('claimHint')}
                            onClick={() => take.mutate(row)}
                            aria-label={`${t('claimAction')}: ${row.name}`}
                            variant="outline"
                            className="border-border-subtle text-fg-muted hover:text-accent-text h-9 min-w-0 gap-1.5 rounded-lg px-2 text-[13px] shadow-none"
                          >
                            {take.isPending && take.variables?.id === row.id && take.variables.gate === row.gate
                              ? <RefreshCw size={14} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
                              : <Hand size={14} aria-hidden="true" />}
                            {t('claimAction')}
                          </Button>
                        )}
                        <Link
                          to={reviewPath(row)}
                          aria-label={`${t(history ? 'viewDecision' : row.heldByMe && row.open ? 'openReview' : 'viewReview')}: ${row.name}`}
                          className="text-accent-text! hover:bg-accent/10 focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center justify-center gap-2 px-3 text-sm font-semibold no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                        >
                          <span>{t(history ? 'viewDecision' : row.heldByMe && row.open ? 'openReview' : 'viewReview')}</span>
                          <ArrowRight size={15} aria-hidden="true" />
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
              pageSize={pageSize}
              total={total}
              onPageChange={(value) => updateView('page', value === 1 ? '' : String(value), false)}
              onPageSizeChange={(size) => updateView('size', String(size))}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              label={t('queuePagination')}
            />
            </div>
          </>
        ) : (
          <div className="rounded-surface border-border-subtle bg-paper border py-4">
            <EmptyState
              appearance="accent"
              icon={
                <span className="rounded-surface bg-accent-soft text-accent-text inline-flex size-12 items-center justify-center">
                  {hasFilters ? (
                    <SearchX size={23} strokeWidth={1.75} aria-hidden />
                  ) : (
                    <Inbox size={23} strokeWidth={1.75} aria-hidden />
                  )}
                </span>
              }
              title={hasFilters ? t('noReviews') : history ? t('emptyHistory') : t('emptyQueue')}
              actions={hasFilters && <Button variant="outline" onClick={clear}>{t('clearFilters')}</Button>}
            >
              {hasFilters && t('noReviewsBody')}
            </EmptyState>
          </div>
        )}
      </section>
      {toast && <Toast message={toast} onDone={clearToast} />}
    </div>
  )
}
