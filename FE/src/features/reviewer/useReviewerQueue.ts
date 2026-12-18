import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'
import {
  countOf,
  getReviewQueueCounts,
  searchReviewQueue,
  type ClaimFilter,
  type ReviewQueueRow,
} from '@/features/expert-vetting/api/reviewQueueApi'
import { APPLICATION_STATUS, QUALIFICATION_STATUS } from '@/lib/constants'
import { QUEUE_STATUSES } from '@/features/expert-vetting/constants'

const qualificationStatuses = Object.keys(QUALIFICATION_STATUS)
const openApplications = ['SUBMITTED', 'NEED_MORE_INFORMATION']
const openQualifications = ['COMPETENCY_REVIEW', 'NEED_MORE_INFORMATION']

type Mode = 'OPEN' | 'ALL' | 'HISTORY'
export type ReviewerStatusFilter = 'ALL' | 'PENDING_REVIEW' | 'NEED_MORE_INFORMATION'

const statusesFor = (gate: string, mode: Mode) => ({
  applicationStatuses:
    gate === 'GATE_2'
      ? []
      : mode === 'OPEN'
        ? openApplications
        : mode === 'HISTORY'
          ? QUEUE_STATUSES.filter((status) => status !== 'SUBMITTED')
          : [...QUEUE_STATUSES],
  qualificationStatuses:
    gate === 'GATE_1'
      ? []
      : mode === 'OPEN'
        ? openQualifications
        : mode === 'HISTORY'
          ? // PREPARING: the expert has not sent anything to review yet, so there is no decision to show
            qualificationStatuses.filter((status) => status !== 'COMPETENCY_REVIEW' && status !== 'PREPARING')
          : qualificationStatuses,
})

const toRecord = (row: ReviewQueueRow) => {
  const gate1 = row.gate === 'GATE_1'
  return {
    id: row.id,
    status: row.status,
    gate: row.gate,
    name: row.displayName ?? (row.applicantUserId || `#${row.id.slice(0, 8).toUpperCase()}`),
    years: row.yearsExperience ?? 0,
    fields: row.fields,
    isReapplication: row.isReapplication,
    submittedAt: row.submittedAt ?? '',
    serviceLabel: gate1 ? '' : (row.serviceName ?? row.serviceCode ?? ''),
    statusMeta: gate1
      ? APPLICATION_STATUS[row.status as keyof typeof APPLICATION_STATUS]
      : QUALIFICATION_STATUS[row.status as keyof typeof QUALIFICATION_STATUS],
    open: (gate1 ? openApplications : openQualifications).includes(row.status),
    /** Waits for a decision (not for the expert), so a reviewer can claim it */
    claimable: row.status === (gate1 ? 'SUBMITTED' : 'COMPETENCY_REVIEW'),
    holderEmail: row.claimedByEmail ?? null,
    held: row.isHeld ?? !!row.claimedByUserId,
    heldByMe: !!row.heldByMe,
  }
}

/**
 * One page of the reviewer's queue, filtered, searched and ordered on the server. Only the visible page is
 * loaded; switching back to a page already seen shows it from the cache.
 */
export function useReviewerQueue({
  gate = 'ALL',
  mode = 'OPEN',
  search = '',
  page = 1,
  pageSize = DEFAULT_PAGE_SIZE,
  claim,
  sortBy,
  sortDescending,
  status = 'ALL',
}: {
  status?: ReviewerStatusFilter
  gate?: string
  mode?: Mode
  search?: string
  page?: number
  pageSize?: number
  /** Who holds the reviews to show; history ignores it and shows everything */
  claim?: ClaimFilter
  /** Server order: name, years, submittedAt or waiting */
  sortBy?: string
  sortDescending?: boolean
} = {}) {
  const scoped = statusesFor(gate, mode)
  const matchesStatus = (value: string) => status === 'ALL' || (status === 'PENDING_REVIEW' ? ['SUBMITTED', 'COMPETENCY_REVIEW'].includes(value) : value === status)
  const params = {
    applicationStatuses: scoped.applicationStatuses.filter(matchesStatus),
    qualificationStatuses: scoped.qualificationStatuses.filter(matchesStatus),
    search,
    page,
    pageSize,
    claim: mode === 'HISTORY' ? ('ALL' as const) : claim,
    sortBy,
    sortDescending,
  }
  const query = useQuery({
    queryKey: adminKeys.queue('review', params),
    queryFn: ({ signal }) => searchReviewQueue('review', params, signal),
    placeholderData: keepPreviousData,
  })
  return {
    records: (query.data?.items ?? []).map(toRecord),
    total: query.data?.total ?? 0,
    /** Days a review may wait before it is flagged (policy); undefined until loaded */
    slaDays: query.data?.slaDays,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    error: query.error,
    refresh: () => query.refetch(),
  }
}

/** Open work per gate for the sidebar badges (held by me or by nobody): one grouped count, no rows */
export function useReviewerCounts() {
  const { data } = useQuery({
    queryKey: adminKeys.queueCounts('review'),
    queryFn: ({ signal }) => getReviewQueueCounts('review', signal),
  })
  return {
    GATE_1: countOf(data?.availableApplications ?? data?.applications, openApplications),
    GATE_2: countOf(data?.availableQualifications ?? data?.qualifications, openQualifications),
  }
}
