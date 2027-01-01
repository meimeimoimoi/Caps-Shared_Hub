import { RowAction } from '@/components/ui/actions/row-action'
import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useCallback, useId, useState } from 'react'
import { Toast } from '@/components/ui/feedback/toast'
import { useQuery } from '@tanstack/react-query'
import { getErasureAvailability, getMyDocuments } from '@/features/review-case/api/reviewCaseApi'
import { DocumentErasureDialog } from '@/features/review-case/components/DocumentErasureDialog'
import { isExpertDemo } from '@/lib/expert-data-source'
import { useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { FilterX, RefreshCw, FolderSearch, Trash2, Store } from 'lucide-react'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { PageHeader } from '@/components/ui/layout/page-header'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { Pagination } from '@/components/ui/navigation/pagination'
import type { Tone } from '@/lib/constants'
import { cn, foldVietnamese } from '@/lib/utils'
import { useCaseUnread } from '@/features/review-case/hooks/useCaseChat'
import { useClientCases } from '@/features/review-case/hooks/useReviewCases'
import { useApprovedExpert } from '@/features/expert-context'
import {
  ACTION_STATUSES,
  CLOSED_STATUSES,
  useCaseFormat,
} from '@/features/review-case/ui'
import type {
  CaseStatus,
  CaseUnread,
  ReviewCase,
} from '@/features/review-case/types'

const unreadOf = (list: CaseUnread[] | undefined, id: string) =>
  list?.find((u) => u.reviewCaseId === id)?.unreadCount ?? 0

// The list shows a short label in a soft colour per kind: waiting on you, in progress, done, closed
const LIST_TONE: Record<CaseStatus, Exclude<Tone, 'plain'>> = {
  AWAITING_PAYMENT: 'warning',
  AWAITING_USER_INFORMATION: 'warning',
  AWAITING_ACCEPTANCE: 'warning',
  DISPUTED: 'warning',
  PENDING_EXPERT_RESPONSE: 'accent',
  PAYMENT_CONFIRMED: 'info',
  IN_REVIEW: 'info',
  AWAITING_FIX: 'info',
  COMPLETED: 'success',
  RESOLVED: 'success',
  CANCELLED_UNPAID: 'neutral',
  CANCELLED: 'neutral',
  WITHDRAWN: 'neutral',
  DECLINED_BY_EXPERT: 'neutral',
  EXPERT_RESPONSE_TIMEOUT: 'neutral',
  TERMINATED: 'neutral',
}
const toneClass: Record<Exclude<Tone, 'plain'>, string> = {
  info: 'bg-info-soft text-info border-transparent',
  neutral: 'bg-sunken text-fg-muted',
  accent: 'bg-accent-soft text-accent-text',
  warning: 'bg-warning-soft text-warning',
  success: 'bg-success-soft text-success',
  danger: 'bg-danger-soft text-danger',
}

const SORTS = ['newest', 'oldest', 'feeHigh', 'feeLow'] as const
type Sort = (typeof SORTS)[number]
const updatedAt = (c: ReviewCase) => c.timeline[0]?.at ?? ''
const compare: Record<Sort, (a: ReviewCase, b: ReviewCase) => number> = {
  newest: (a, b) => updatedAt(b).localeCompare(updatedAt(a)),
  oldest: (a, b) => updatedAt(a).localeCompare(updatedAt(b)),
  feeHigh: (a, b) => b.amount - a.amount,
  feeLow: (a, b) => a.amount - b.amount,
}

const STATUS_FILTERS = Object.keys(LIST_TONE) as CaseStatus[]
const GROUP_FILTERS = ['action', 'active', 'closed'] as const
type Filter = 'all' | CaseStatus | (typeof GROUP_FILTERS)[number]

const match = (f: Filter, c: ReviewCase) =>
  f === 'all' ||
  (STATUS_FILTERS.includes(f as CaseStatus) && c.status === f) ||
  (f === 'action' && ACTION_STATUSES.includes(c.status)) ||
  (f === 'closed' && CLOSED_STATUSES.includes(c.status)) ||
  (f === 'active' &&
    !ACTION_STATUSES.includes(c.status) &&
    !CLOSED_STATUSES.includes(c.status))

/** Client case history; URL filters preserve the selected view on shared links. */
export default function CasesPage() {
  const { t } = useTranslation('reviewCase')
  // An approved expert only follows the cases booked before; new bookings are closed to them
  const approvedExpert = useApprovedExpert()
  const f = useCaseFormat()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const raw = params.get('filter')
  const filter: Filter =
    raw === 'all' ||
    STATUS_FILTERS.includes(raw as CaseStatus) ||
    GROUP_FILTERS.includes(raw as (typeof GROUP_FILTERS)[number])
      ? (raw as Filter)
      : 'all'
  // ponytail: the API returns every case and the filters run here; add server paging if lists grow past a few hundred
  const { cases, isPending, isError, refetch } = useClientCases()
  const [refreshing, setRefreshing] = useState(false)
  const [erasureOpen, setErasureOpen] = useState(false)
  const [deleted, setDeleted] = useState(false)
  const clearDeleted = useCallback(() => setDeleted(false), [])
  const availability = useQuery({
    queryKey: ['private', 'erasure-availability'],
    queryFn: ({ signal }) => getErasureAvailability(signal),
    enabled: import.meta.env.DEV && !isExpertDemo,
    staleTime: 300_000,
    retry: false,
  })
  const documents = useQuery({
    queryKey: ['private', 'my-documents'],
    queryFn: ({ signal }) => getMyDocuments(signal),
    enabled: erasureOpen,
  })
  const refresh = async () => {
    setRefreshing(true)
    try {
      await refetch()
    } finally {
      setRefreshing(false)
    }
  }
  const unread = useCaseUnread().data
  const searchId = useId()
  const [query, setQuery] = useState('')
  const [expert, setExpert] = useState('all')
  const [sort, setSort] = useState<Sort>('newest')
  const experts = [...new Set(cases.map((c) => c.expert.name))].sort((a, b) =>
    a.localeCompare(b)
  )
  const needle = foldVietnamese(query.trim())
  const filteredCases = cases
    .filter(
      (c) =>
        match(filter, c) &&
        (expert === 'all' || c.expert.name === expert) &&
        (!needle ||
          foldVietnamese(
            [c.title, c.serviceName, c.expert.name].join(' ')
          ).includes(needle))
    )
    .sort(compare[sort])
  const sorting = useTableSort(filteredCases, {
    title: (item) => item.title,
    expert: (item) => item.expert.name,
    status: (item) => t(`status.${item.status}`),
    updated: updatedAt,
    fee: (item) => item.amount,
  })
  const shown = sorting.rows
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE)
  // Clamp when the list shrinks (filter change, a case closing) so the pager never points past the end
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(shown.length / pageSize))
  )
  const pageRows = shown.slice((current - 1) * pageSize, current * pageSize)

  usePageTitle(t('nav.cases'))

  return (
    <div className="tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[24px]!">
      <PageHeader
        title={t('nav.cases')}
        help={t('cases.lead')}
        badge={
          !isPending && (!isError || cases.length) ? (
            <span
              role="status"
              className="bg-sunken text-fg-muted rounded-lg px-2.5 py-1 text-xs font-medium"
            >
              {t('cases.resultCount', { count: shown.length })}
            </span>
          ) : undefined
        }
        actions={
          <>
            {!approvedExpert && (
              <Link to="/marketplace" className="btn btn-primary">
                <Store size={17} aria-hidden="true" />
                {t('cases.new')}
              </Link>
            )}
            {import.meta.env.DEV && !isExpertDemo && availability.data?.enabled && (
              <button type="button" className="btn btn-secondary" onClick={() => setErasureOpen(true)}>
                <Trash2 size={16} aria-hidden />
                {t('request.erasure.open')}
              </button>
            )}
            <button
              type="button"
              className="btn btn-secondary min-w-32"
              onClick={() => void refresh()}
              disabled={refreshing}
              aria-busy={refreshing}
            >
              <RefreshCw
                size={16}
                aria-hidden="true"
                className={
                  refreshing
                    ? 'animate-spin motion-reduce:animate-none'
                    : undefined
                }
              />
              {t('dashboard.ui.refresh')}
            </button>
          </>
        }
      />
      {deleted && <Toast message={t('request.erasure.personalDone')} onDone={clearDeleted} />}
      {erasureOpen && (
        <DocumentErasureDialog
          initialDocumentId=""
          documents={documents.data ?? []}
          documentsLoading={documents.isPending}
          documentsError={documents.isError}
          onRefreshDocuments={() => void documents.refetch()}
          onDeleted={() => setDeleted(true)}
          onClose={() => setErasureOpen(false)}
        />
      )}
      {/* Search first, then compact dropdowns; the result count sits at the far end */}
      {/* Shown while loading too, so the list does not jump down when the toolbar appears */}
      {(isPending || cases.length > 0) && (
        <ListToolbar className="mt-6 mb-5">
          <ListSearchInput label={t('cases.searchLabel')} className="min-w-56 flex-1"
              id={searchId}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              placeholder={t('cases.searchPlaceholder')}
             />
          <ListFilter
            label={t('cases.filterLabel')}
            value={filter}
            options={[
              { value: 'all' as Filter, label: t('cases.allStatuses') },
              ...STATUS_FILTERS.filter(
                (status) =>
                  status === filter ||
                  cases.some((item) => item.status === status)
              ).map((status) => ({
                value: status as Filter,
                label: t(`status.${status}`),
              })),
              ...(GROUP_FILTERS.includes(
                filter as (typeof GROUP_FILTERS)[number]
              )
                ? [
                    {
                      value: filter,
                      label: t('cases.groupFilter', {
                        group: t(
                          `cases.filters.${filter as (typeof GROUP_FILTERS)[number]}`
                        ),
                      }),
                    },
                  ]
                : []),
            ]}
            onChange={(k) => {
              // The status stays in the URL so Back and shared links keep it
              setParams(k === 'all' ? {} : { filter: k }, { replace: true })
              setPage(1)
            }}
            className="w-full sm:w-64 [&>span]:sr-only"
          />
          {experts.length > 1 && (
            <ListFilter
              label={t('cases.expertFilter')}
              value={expert}
              options={[
                { value: 'all', label: t('cases.allExperts') },
                ...experts.map((name) => ({ value: name, label: name })),
              ]}
              onChange={(value) => {
                setExpert(value)
                setPage(1)
              }}
              className="w-full sm:w-52 [&>span]:sr-only"
            />
          )}
          <ListFilter
            label={t('cases.sortLabel')}
            value={sort}
            options={SORTS.map((value) => ({
              value,
              label: t(`cases.sorts.${value}`),
            }))}
            onChange={(value) => {
              setSort(value)
              sorting.reset()
              setPage(1)
            }}
            className="w-full sm:w-52 xl:hidden [&>span]:sr-only"
          />
          {(needle ||
            expert !== 'all' ||
            filter !== 'all' ||
            sort !== 'newest' ||
            sorting.sort.key) && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                setQuery('')
                setExpert('all')
                setSort('newest')
                sorting.reset()
                setParams({}, { replace: true })
                setPage(1)
              }}
            >
              <FilterX size={16} aria-hidden="true" />
              {t('cases.resetFilters')}
            </button>
          )}
        </ListToolbar>
      )}

      <div
        className={cn(
          'border-border-subtle bg-paper rounded-2xl border',
          !cases.length && 'mt-6'
        )}
      >
        {isError && cases.length > 0 && (
          <div
            role="alert"
            className="border-danger/30 bg-danger-soft text-danger flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3 text-sm"
          >
            <span>{t('errors.failed')}</span>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void refetch()}
            >
              {t('retry')}
            </button>
          </div>
        )}
        {isPending ? (
          <div
            role="status"
            aria-label={t('live.loading')}
            className="bg-sunken m-5 h-40 rounded-lg motion-safe:animate-pulse"
          />
        ) : isError && cases.length === 0 ? (
          <div className="min-w-0">
            <EmptyState
              tone="error"
              title={t('errors.failed')}
              actions={
                <button
                  type="button"
                  onClick={() => void refetch()}
                  className="btn btn-secondary"
                >
                  {t('retry')}
                </button>
              }
            />
          </div>
        ) : shown.length === 0 ? (
          <div className="min-w-0">
            <EmptyState
              icon={
                <FolderSearch
                  size={28}
                  aria-hidden="true"
                  className="text-fg-muted"
                />
              }
              title={
                !cases.length
                  ? t('cases.emptyAll')
                  : needle || expert !== 'all'
                    ? t('cases.emptySearch')
                    : t('cases.empty')
              }
              actions={
                cases.length ? (
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => {
                      setQuery('')
                      setExpert('all')
                      setParams({}, { replace: true })
                      setPage(1)
                    }}
                  >
                    {t('cases.resetFilters')}
                  </button>
                ) : approvedExpert ? undefined : (
                  <Link to="/marketplace" className="btn btn-primary">
                    {t('cases.new')}
                  </Link>
                )
              }
            />
          </div>
        ) : (
          <div className="min-w-0">
            {/* Only the table clips to the corners: clipping the card would cut off the page-size menu */}
            <div className="overflow-x-auto rounded-t-2xl">
              <table className="w-full table-fixed text-[13px] max-xl:block">
                <thead className="bg-sunken text-fg-muted text-left max-xl:sr-only">
                  <tr className="[&>th]:px-3 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <SortableTh
                      column="title"
                      className="w-[29%]"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                    >
                      {t('cases.cols.case')}
                    </SortableTh>
                    <SortableTh
                      column="expert"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[13%]"
                    >
                      {t('cases.cols.expert')}
                    </SortableTh>
                    <SortableTh
                      column="status"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[16%]"
                    >
                      {t('cases.cols.status')}
                    </SortableTh>
                    <SortableTh
                      column="updated"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[15%]"
                    >
                      {t('cases.cols.updated')}
                    </SortableTh>
                    <SortableTh
                      column="fee"
                      sort={sorting.sort}
                      onSort={(key) => {
                        sorting.onSort(key)
                        setPage(1)
                      }}
                      className="w-[13%] text-right"
                    >
                      {t('cases.cols.fee')}
                    </SortableTh>
                    <th scope="col" className="w-[14%] text-right">
                      {t('cases.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="max-xl:block">
                  {pageRows.map((c) => (
                    <tr
                      key={c.id}
                      // The whole row opens the case; the title link keeps it reachable by keyboard
                      onClick={(event) =>
                        activateTableRow(event, () =>
                          navigate(`/cases/${c.id}`)
                        )
                      }
                      className="border-border-subtle data-row cursor-pointer border-t max-xl:grid max-xl:grid-cols-2 max-xl:gap-x-4 max-xl:p-4 [&>td]:px-3 [&>td]:py-[18px] max-xl:[&>td]:px-0 max-xl:[&>td]:py-2"
                    >
                      <td className="max-xl:col-span-2">
                        {/* Clients know a case by its title and service, not its internal code */}
                        <Link
                          to={`/cases/${c.id}`}
                          className="group flex min-w-0 flex-col"
                        >
                          <span className="flex min-w-0 items-center gap-2">
                            <span
                              className="text-fg-strong group-hover:text-accent-text line-clamp-2 font-semibold"
                              title={c.title}
                            >
                              {c.title}
                            </span>
                            {unreadOf(unread, c.id) > 0 && (
                              <span className="num bg-ink text-paper shrink-0 rounded-full px-2 text-xs">
                                {t('live.unread', {
                                  count: unreadOf(unread, c.id),
                                })}
                              </span>
                            )}
                          </span>
                        </Link>
                      </td>
                      <td className="text-fg-muted truncate max-xl:col-span-2">
                        {c.expert.name}
                      </td>
                      <td>
                        <CaseStatusPill status={c.status} />
                      </td>
                      <td className="text-fg-muted whitespace-nowrap max-xl:text-right">
                        {c.timeline[0] ? f.at(c.timeline[0].at) : '—'}
                      </td>
                      <td className="num text-fg-strong text-right font-semibold whitespace-nowrap max-xl:text-left">
                        {f.money(c.amount)}
                      </td>
                      <td className="text-right">
                        <RowAction
                          label={t('cases.viewDetails')}
                          to={`/cases/${c.id}`}
                          aria-label={t('cases.openCase', { title: c.title })}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pagination
              page={current}
              pageSize={pageSize}
              total={shown.length}
              pageSizeOptions={PAGE_SIZE_OPTIONS}
              onPageChange={(next) => {
                setPage(next)
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              onPageSizeChange={(size) => {
                setPageSize(size)
                setPage(1)
              }}
              label={t('cases.pagination')}
            />
          </div>
        )}
      </div>
    </div>
  )
}

/** A short status in a soft colour; the full wording stays in the tooltip and for screen readers */
function CaseStatusPill({ status }: { status: CaseStatus }) {
  const { t } = useTranslation('reviewCase')
  const full = t(`status.${status}`)
  return (
    <span
      title={full}
      className={cn(
        'inline-flex items-center gap-1.5 rounded px-2.5 py-1.5 text-xs font-medium whitespace-nowrap max-xl:max-w-full max-xl:whitespace-normal',
        toneClass[LIST_TONE[status]]
      )}
    >
      {full}
    </span>
  )
}
