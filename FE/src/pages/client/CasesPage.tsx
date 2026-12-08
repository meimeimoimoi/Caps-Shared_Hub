import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowDownUp,
  ListFilter,
  FolderSearch,
  Search,
  Store,
  UserRound,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Input } from '@/components/ui/forms/input'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Pagination } from '@/components/ui/navigation/pagination'
import type { Tone } from '@/lib/constants'
import { cn, foldVietnamese } from '@/lib/utils'
import { useCaseUnread } from '@/features/review-case/hooks/useCaseChat'
import { useClientCases } from '@/features/review-case/hooks/useReviewCases'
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

const PAGE_SIZE_OPTIONS = [10, 20, 50] as const

// The list shows a short label in a soft colour per kind: waiting on you, in progress, done, closed
const LIST_TONE: Record<CaseStatus, Exclude<Tone, 'plain'>> = {
  AWAITING_PAYMENT: 'warning',
  AWAITING_USER_INFORMATION: 'warning',
  AWAITING_ACCEPTANCE: 'warning',
  DISPUTED: 'warning',
  PENDING_EXPERT_RESPONSE: 'accent',
  PAYMENT_CONFIRMED: 'accent',
  IN_REVIEW: 'accent',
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

const FILTERS = ['all', 'action', 'active', 'closed'] as const
type Filter = (typeof FILTERS)[number]

const match = (f: Filter, c: ReviewCase) =>
  f === 'all' ||
  (f === 'action' && ACTION_STATUSES.includes(c.status)) ||
  (f === 'closed' && CLOSED_STATUSES.includes(c.status)) ||
  (f === 'active' &&
    !ACTION_STATUSES.includes(c.status) &&
    !CLOSED_STATUSES.includes(c.status))

/* Lịch sử yêu cầu thẩm định; bộ lọc nằm trên URL để Back/chia sẻ link giữ đúng tab */
export default function CasesPage() {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const raw = params.get('filter')
  const filter: Filter = FILTERS.includes(raw as Filter)
    ? (raw as Filter)
    : 'all'
  // ponytail: the API returns every case and the filters run here; add server paging if lists grow past a few hundred
  const { cases, isPending, isError, refetch } = useClientCases()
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
          foldVietnamese([c.title, c.expert.name].join(' ')).includes(needle))
    )
    .sort(compare[sort])
  const sorting = useTableSort(filteredCases, {
    title: (item) => item.title,
    expert: (item) => item.expert.name,
    status: (item) => item.status,
    updated: updatedAt,
    fee: (item) => item.amount,
  })
  const shown = sorting.rows
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState<number>(PAGE_SIZE_OPTIONS[0])
  // Clamp when the list shrinks (filter change, a case closing) so the pager never points past the end
  const current = Math.min(
    page,
    Math.max(1, Math.ceil(shown.length / pageSize))
  )
  const pageRows = shown.slice((current - 1) * pageSize, current * pageSize)

  usePageTitle(t('nav.cases'))

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="font-serif text-2xl leading-tight">
            {t('nav.cases')}
          </h1>
          <HelpTip label={t('nav.cases')}>{t('cases.lead')}</HelpTip>
        </div>
        <Link
          to="/marketplace"
          className="btn btn-press btn-primary !h-10 !px-4 !text-sm"
        >
          <Store size={17} aria-hidden="true" />
          {t('cases.new')}
        </Link>
      </div>

      {/* Search first, then compact dropdowns; the result count sits at the far end */}
      {cases.length > 0 && (
        <div className="mt-8 flex flex-wrap items-center gap-2">
          <div className="relative min-w-0 flex-1 basis-full sm:max-w-sm sm:basis-auto">
            <label htmlFor={searchId} className="sr-only">
              {t('cases.searchLabel')}
            </label>
            <Search
              size={15}
              aria-hidden="true"
              className="text-fg-muted pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2"
            />
            <Input
              id={searchId}
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              placeholder={t('cases.searchPlaceholder')}
              className="h-8 rounded-md pl-8 text-sm shadow-none"
            />
          </div>
          <CustomSelect
            label={t('cases.filterLabel')}
            value={filter}
            options={FILTERS.map((k) => ({
              value: k,
              label: `${t(`cases.filters.${k}`)} (${cases.filter((c) => match(k, c)).length})`,
            }))}
            onChange={(k) => {
              // The status stays in the URL so Back and shared links keep it
              setParams(k === 'all' ? {} : { filter: k }, { replace: true })
              setPage(1)
            }}
            triggerLeading={
              <ListFilter
                size={14}
                aria-hidden="true"
                className="text-fg-muted"
              />
            }
            className="flex min-w-0 flex-col text-xs [&>span]:sr-only"
            size="sm"
            triggerClassName="w-auto px-2.5"
            menuClassName="right-auto w-max min-w-full [&_li]:whitespace-nowrap"
          />
          {experts.length > 1 && (
            <CustomSelect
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
              triggerLeading={
                <UserRound
                  size={14}
                  aria-hidden="true"
                  className="text-fg-muted"
                />
              }
              className="flex min-w-0 flex-col text-xs [&>span]:sr-only"
              size="sm"
              triggerClassName="w-auto min-w-52 px-2.5"
              menuClassName="right-auto w-max min-w-full [&_li]:whitespace-nowrap"
            />
          )}
          <CustomSelect
            label={t('cases.sortLabel')}
            value={sort}
            options={SORTS.map((value) => ({
              value,
              label: t(`cases.sorts.${value}`),
            }))}
            onChange={(value) => { setSort(value); sorting.reset(); setPage(1) }}
            triggerLeading={
              <ArrowDownUp
                size={14}
                aria-hidden="true"
                className="text-fg-muted"
              />
            }
            className="flex min-w-0 flex-col text-xs [&>span]:sr-only"
            size="sm"
            triggerClassName="w-auto px-2.5"
          />
          <p
            aria-live="polite"
            className="text-fg-muted ml-auto text-sm tabular-nums"
          >
            {t('cases.resultCount', { count: shown.length })}
          </p>
        </div>
      )}

      {isPending ? (
        <div
          role="status"
          aria-label={t('live.loading')}
          className="bg-sunken mt-6 h-40 rounded motion-safe:animate-pulse"
        />
      ) : isError ? (
        <div className="paper mt-6">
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
        <div className="paper mt-6">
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
          />
        </div>
      ) : (
        <div className="paper mt-6">
          {/* Only the table clips to the corners: clipping the card would cut off the page-size menu */}
          <div className="overflow-x-auto rounded-t-[inherit]">
            <table className="w-full text-sm md:min-w-[46rem]">
              <thead className="bg-sunken text-fg-muted text-left">
                <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                  <SortableTh column="title" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setPage(1) }}>{t('cases.cols.case')}</SortableTh>
                  <SortableTh column="expert" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setPage(1) }} className="max-md:hidden">{t('cases.cols.expert')}</SortableTh>
                  <SortableTh column="status" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setPage(1) }} className="max-md:hidden">{t('cases.cols.status')}</SortableTh>
                  <SortableTh column="updated" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setPage(1) }} className="max-md:hidden">{t('cases.cols.updated')}</SortableTh>
                  <SortableTh column="fee" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setPage(1) }} className="text-right">{t('cases.cols.fee')}</SortableTh>
                </tr>
              </thead>
              <tbody>
                {pageRows.map((c) => (
                  <tr
                    key={c.id}
                    // The whole row opens the case; the title link keeps it reachable by keyboard
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('a')) return
                      navigate(`/cases/${c.id}`)
                    }}
                    className="border-border-subtle hover:bg-sunken/60 cursor-pointer border-t [&>td]:px-4 [&>td]:py-3.5"
                  >
                    <td className="max-w-[24rem] max-md:max-w-[14rem]">
                      {/* Clients know a case by its title and service, not its internal code */}
                      <Link
                        to={`/cases/${c.id}`}
                        className="group flex min-w-0 flex-col"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <span className="text-fg-strong group-hover:text-accent-text truncate font-semibold">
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
                      <span className="mt-1.5 block md:hidden">
                        <CaseStatusPill status={c.status} />
                      </span>
                    </td>
                    <td className="text-fg whitespace-nowrap max-md:hidden">
                      {c.expert.name}
                    </td>
                    <td className="max-md:hidden">
                      <CaseStatusPill status={c.status} />
                    </td>
                    <td className="num text-fg-muted whitespace-nowrap max-md:hidden">
                      {f.at(c.timeline[0].at)}
                    </td>
                    <td className="num text-fg-strong text-right font-semibold whitespace-nowrap">
                      {f.money(c.amount)}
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
    </>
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
        'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        toneClass[LIST_TONE[status]]
      )}
    >
      <span aria-hidden="true" className="size-1.5 rounded-full bg-current" />
      <span aria-hidden="true">{t(`cases.statusShort.${status}`)}</span>
      <span className="sr-only">{full}</span>
    </span>
  )
}
