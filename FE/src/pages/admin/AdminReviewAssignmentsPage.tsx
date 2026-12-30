import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useSortState } from '@/hooks/useTableSort'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { FilterX, RefreshCw, UserRoundCog, FolderSearch, IdCard } from 'lucide-react'
import { ApiError } from '@/lib/api-client'
import { APPLICATION_STATUS, QUALIFICATION_STATUS } from '@/lib/constants'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  reassignReview,
  searchAssignments,
} from '../../features/expert-vetting/api/assignmentApi'
import { adminKeys } from '../../features/expert-vetting/api/queryKeys'
import type {
  ClaimFilter,
  ReviewQueueRow,
} from '../../features/expert-vetting/api/reviewQueueApi'
import { IdentityHoldsDialog } from '../../features/expert-vetting/components/IdentityHoldsDialog'
import { ReassignDialog } from '../../features/expert-vetting/components/ReassignDialog'
import {
  formatDate,
  formatDateTime,
} from '../../features/expert-vetting/utils/applications'
import { PageHeader } from '@/components/ui/layout/page-header'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { LoadError } from '@/components/ui/feedback/load-error'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'

// Open reviews of both gates: waiting for a reviewer or for the expert's supplement
const GATES = {
  ALL: {
    applicationStatuses: ['SUBMITTED', 'NEED_MORE_INFORMATION'],
    qualificationStatuses: ['COMPETENCY_REVIEW', 'NEED_MORE_INFORMATION'],
  },
  GATE_1: {
    applicationStatuses: ['SUBMITTED', 'NEED_MORE_INFORMATION'],
    qualificationStatuses: [],
  },
  GATE_2: {
    applicationStatuses: [],
    qualificationStatuses: ['COMPETENCY_REVIEW', 'NEED_MORE_INFORMATION'],
  },
} as const
type GateFilter = keyof typeof GATES
const CLAIMS = ['ALL', 'UNCLAIMED'] as const
const rowActionClass =
  'inline-flex h-10 min-w-10 items-center justify-center gap-2 rounded-lg px-2.5 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-50 @5xl:h-9 @5xl:px-3'

const REASSIGN_ERRORS = [
  'CLAIM_REASSIGN_REASON_REQUIRED',
  'CLAIM_REASSIGN_REASON_TOO_LONG',
  'REVIEWER_NOT_FOUND',
  'SELF_REVIEW_NOT_ALLOWED',
  'APPLICATION_NOT_IN_REVIEW',
  'QUALIFICATION_NOT_IN_REVIEW',
] as const
type ReassignError = (typeof REASSIGN_ERRORS)[number]
const isReassignError = (code?: string): code is ReassignError =>
  (REASSIGN_ERRORS as readonly (string | undefined)[]).includes(code)

/** System Admin: who works on each open Gate 1 and Gate 2 review, and handing a review to another reviewer */
export default function AdminReviewAssignmentsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation(['admin', 'common'])
  const qc = useQueryClient()
  const sorting = useSortState({ key: 'queue', direction: 'asc' })
  const [gate, setGate] = useState<GateFilter>('ALL')
  const [claim, setClaim] = useState<ClaimFilter>('ALL')
  const [paging, setPaging] = useState({ key: '', page: 1, pageSize: DEFAULT_PAGE_SIZE })
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 300)
  const filterKey = JSON.stringify([
    gate,
    claim,
    debouncedSearch.trim(),
    sorting.sort,
  ])
  const page = paging.key === filterKey ? paging.page : 1
  const [holdTarget, setHoldTarget] = useState<ReviewQueueRow | 'search' | null>(null)
  const [target, setTarget] = useState<ReviewQueueRow | null>(null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  const params = {
    ...GATES[gate],
    search: debouncedSearch.trim(),
    page,
    pageSize: paging.pageSize,
    claim,
    sortBy: sorting.sort.key,
    sortDescending: sorting.sort.direction === 'desc',
  }
  const list = useQuery({
    queryKey: adminKeys.queue('assignment', params),
    queryFn: ({ signal }) => searchAssignments(params, signal),
    placeholderData: keepPreviousData,
  })
  const reassign = useMutation({
    mutationFn: (input: {
      row: ReviewQueueRow
      reviewerUserId: string
      reason: string
    }) =>
      reassignReview(input.row.gate, input.row.id, {
        reviewerUserId: input.reviewerUserId,
        reason: input.reason,
      }),
    onSuccess: async () => {
      setTarget(null)
      setToast(t('admin:assignments.done'))
      await qc.invalidateQueries({ queryKey: adminKeys.queueAll() })
    },
    onError: (e: unknown) =>
      setToast(
        errorToast(
          e instanceof ApiError && isReassignError(e.code)
            ? t(`admin:assignments.errors.${e.code}`)
            : t('admin:assignments.errors.failed')
        )
      ),
  })

  const rows = list.data?.items ?? []
  const total = list.data?.total ?? 0
  const status = (row: ReviewQueueRow) =>
    row.gate === 'GATE_1'
      ? APPLICATION_STATUS[row.status as keyof typeof APPLICATION_STATUS]
      : QUALIFICATION_STATUS[row.status as keyof typeof QUALIFICATION_STATUS]
  const name = (row: ReviewQueueRow) =>
    row.displayName || t('admin:listUi.unnamed')
  const filtered = !!search || gate !== 'ALL' || claim !== 'ALL'
  const clearFilters = () => {
    setSearch('')
    setGate('ALL')
    setClaim('ALL')
  }

  return (
    <AdminLayout
      {...nav}
      section="assignments"
      breadcrumb={t('admin:navigation.assignments')}
    >
      <PageHeader
        title={t('admin:assignments.title')}
        help={t('admin:assignments.help')}
        helpLabel={t('admin:assignments.helpLabel')}
        actions={
          <>
            <button
              type="button"
              onClick={() => void list.refetch()}
              disabled={list.isFetching}
              aria-busy={list.isFetching}
              className="btn btn-secondary h-11"
            >
              <RefreshCw
                size={16}
                className={list.isFetching ? 'animate-spin motion-reduce:animate-none' : undefined}
                aria-hidden="true"
              />
              {t('admin:listUi.refresh')}
            </button>
            <button
              type="button"
              className="btn btn-primary h-11"
              onClick={() => setHoldTarget('search')}
            >
              <FolderSearch size={16} aria-hidden="true" />
              {t('admin:identityHolds.searchTitle')}
            </button>
          </>
        }
      />

      {holdTarget !== null && (
        <IdentityHoldsDialog
          initialRow={holdTarget === 'search' ? null : holdTarget}
          onClose={() => setHoldTarget(null)}
        />
      )}

      <ListToolbar className="mt-6 mb-5">
        <ListSearchInput label={t('admin:assignments.searchLabel')} className="min-w-56 flex-1"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('admin:assignments.searchLabel')}
           />
        <ListFilter
          label={t('admin:assignments.gateFilter')}
          value={gate}
          options={(Object.keys(GATES) as GateFilter[]).map((value) => ({
            value,
            label: t(`admin:assignments.gates.${value}`),
          }))}
          onChange={(value) => setGate(value as GateFilter)}
          className="w-full sm:w-52 [&>span]:sr-only"
        />
        <ListFilter
          label={t('admin:assignments.claimFilter')}
          value={claim}
          options={CLAIMS.map((value) => ({
            value,
            label: t(`admin:assignments.claims.${value}`),
          }))}
          onChange={(value) => setClaim(value as ClaimFilter)}
          className="w-full sm:w-52 [&>span]:sr-only"
        />
        {filtered && (
          <button
            type="button"
            onClick={clearFilters}
            aria-label={t('admin:listUi.clear')}
            title={t('admin:listUi.clear')}
            className="text-fg-muted hover:text-accent-text hover:bg-accent-soft grid size-11 shrink-0 place-items-center rounded-lg"
          >
            <FilterX size={19} aria-hidden="true" />
          </button>
        )}
      </ListToolbar>
      {list.isFetching && !list.isLoading && (
        <p
          role="status"
          className="text-fg-muted mb-3 flex items-center gap-2 text-sm"
        >
          <RefreshCw size={14} className="animate-spin" aria-hidden="true" />
          {t('admin:listUi.updating')}
        </p>
      )}
      {list.isError && rows.length > 0 && (
        <p
          role="alert"
          className="bg-warning-soft text-warning mb-3 rounded-lg px-4 py-3 text-sm"
        >
          {t('admin:listUi.stale')}
        </p>
      )}
      <div className="paper @container overflow-x-auto">
        <table className="w-full min-w-200 text-sm">
          <caption className="sr-only">{t('admin:assignments.title')}</caption>
          <thead className="bg-sunken text-fg-muted text-left">
            <tr className="[&>th]:whitespace-nowrap">
              <SortableTh
                className="px-4 py-3 font-semibold"
                column="name"
                sort={sorting.sort}
                onSort={sorting.onSort}
              >
                {t('admin:assignments.columns.expert')}
              </SortableTh>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('admin:assignments.columns.gate')}
              </th>
              <SortableTh
                className="px-4 py-3 font-semibold"
                column="submittedAt"
                sort={sorting.sort}
                onSort={sorting.onSort}
              >
                {t('admin:assignments.columns.submitted')}
              </SortableTh>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('admin:assignments.columns.status')}
              </th>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('admin:assignments.columns.holder')}
              </th>
              <th
                scope="col"
                className="bg-sunken sticky right-0 w-px px-4 py-3 text-center font-semibold"
              >
                {t('admin:assignments.columns.actions')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr
                key={`${row.gate}:${row.id}`}
                onClick={(event) => {
                  if (
                    list.isPlaceholderData ||
                    event.defaultPrevented ||
                    event.button !== 0 ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return
                  if (
                    event.target instanceof Element &&
                    event.target.closest(
                      'button, a, input, select, textarea, summary, [role="button"]'
                    )
                  )
                    return
                  if (window.getSelection()?.toString()) return
                  setTarget(row)
                }}
                className="border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 group cursor-pointer border-b transition-colors last:border-b-0 [&>td]:py-4"
              >
                <td className="text-fg-strong px-4 py-3 font-semibold">
                  <button
                    type="button"
                    disabled={list.isPlaceholderData}
                    onClick={() => setTarget(row)}
                    className="hover:text-accent-text focus-visible:outline-fg-muted text-left font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
                  >
                    {name(row)}
                  </button>
                </td>
                <td className="px-4 py-3">
                  <StatusBadge
                    showIndicator={false}
                    className="font-medium"
                    status={{
                      label: t(`admin:listUi.steps.${row.gate}`),
                      tone: row.gate === 'GATE_1' ? 'info' : 'accent',
                    }}
                  />
                </td>
                <td className="px-4 py-3 tabular-nums">
                  {row.submittedAt ? formatDate(row.submittedAt) : '—'}
                </td>
                <td className="px-4 py-3">
                  <StatusBadge
                    showIndicator={false}
                    className="font-medium"
                    status={{
                      ...status(row),
                      tone:
                        row.status === 'SUBMITTED' ? 'info' : status(row).tone,
                    }}
                  />
                </td>
                <td className="px-4 py-3">
                  {row.claimedByUserId ? (
                    <div className="flex items-center gap-2">
                      <span
                        className="text-fg-strong block max-w-44 truncate 2xl:max-w-72"
                        title={row.claimedByEmail ?? undefined}
                      >
                        {row.claimedByEmail ?? t('admin:listUi.assigned')}
                      </span>
                      {row.claimExpiresAt && (
                        <HelpTip label={t('admin:listUi.holdDetails')}>
                          {t('admin:assignments.until', {
                            time: formatDateTime(row.claimExpiresAt),
                          })}
                        </HelpTip>
                      )}
                    </div>
                  ) : (
                    <span className="text-fg-muted whitespace-nowrap">
                      {t('admin:listUi.unclaimed')}
                    </span>
                  )}
                </td>
                <td className="bg-paper sticky right-0 px-4 py-3 text-right transition-colors group-focus-within:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))] group-hover:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))]">
                  <div className="flex items-center justify-center gap-2">
                    {row.gate === 'GATE_1' && (
                      <button
                        type="button"
                        className={`${rowActionClass} bg-sunken text-fg hover:bg-desk-2`}
                        disabled={list.isPlaceholderData}
                        onClick={() => setHoldTarget(row)}
                        aria-label={`${t('admin:identityHolds.manage')} · ${name(row)}`}
                        title={t('admin:identityHolds.manage')}
                      >
                        <IdCard size={17} aria-hidden="true" />
                        <span className="hidden @5xl:inline">
                          {t('admin:identityHolds.manage')}
                        </span>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setTarget(row)}
                      aria-label={`${t('admin:assignments.reassign')}: ${name(row)}`}
                      title={t('admin:assignments.reassign')}
                      disabled={list.isPlaceholderData}
                      className={`${rowActionClass} bg-accent-soft text-accent-text hover:bg-accent/15`}
                    >
                      <UserRoundCog size={17} aria-hidden="true" />
                      <span className="hidden @5xl:inline">
                        {t('admin:assignments.reassign')}
                      </span>
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {list.isLoading && <SkeletonRows cols={6} />}
            {!list.isLoading && !rows.length && (
              <tr>
                <td
                  colSpan={6}
                  className="text-fg-muted px-4 py-10 text-center"
                >
                  {list.error ? (
                    <LoadError
                      error={list.error}
                      className="[&_.btn-secondary]:bg-accent [&_.btn-secondary]:text-on-accent [&_.btn-secondary]:border-transparent"
                    />
                  ) : (
                    <EmptyState appearance="accent"
                      title={t(filtered ? 'admin:assignments.noResults' : 'admin:assignments.empty')}
                      actions={
                        filtered ? (
                          <button
                            type="button"
                            onClick={clearFilters}
                            className="btn btn-primary btn-press"
                          >
                            {t('admin:listUi.clear')}
                          </button>
                        ) : undefined
                      }
                    />
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      {total > 0 && (
        <div className="mt-3">
          <Pagination
            page={page}
            pageSize={paging.pageSize}
            total={total}
            onPageChange={(value) =>
              setPaging({ ...paging, key: filterKey, page: value })
            }
            onPageSizeChange={(size) =>
              setPaging({ key: filterKey, page: 1, pageSize: size })
            }
            pageSizeOptions={PAGE_SIZE_OPTIONS}
            label={t('admin:assignments.pagination')}
          />
        </div>
      )}

      {target && (
        <ReassignDialog
          expertName={name(target)}
          currentHolderId={target.claimedByUserId ?? null}
          submitting={reassign.isPending}
          onCancel={() => setTarget(null)}
          onConfirm={(reviewerUserId, reason) =>
            reassign.mutate({ row: target, reviewerUserId, reason })
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
