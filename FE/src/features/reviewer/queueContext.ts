import type { ClaimFilter } from '@/features/expert-vetting/api/reviewQueueApi'
import type { ReviewerStatusFilter } from './useReviewerQueue'
import { useAuthStore } from '@/features/auth/store/authStore'

/** The queue view a reviewer opened a review from, so "next review" follows the same filters and order */
export interface QueueContext {
  gate: string
  search: string
  claim: ClaimFilter
  sortBy: string
  sortDescending: boolean
  queueHref?: string
  status?: ReviewerStatusFilter
}

let currentContext: QueueContext | null = null

useAuthStore.subscribe((current, previous) => {
  if (current.sessionScope !== previous.sessionScope) currentContext = null
})

export function saveQueueContext(context: QueueContext) {
  currentContext = context
}

export function readQueueContext(): QueueContext | null {
  return currentContext
}

/** Preserve only internal queue destinations and general filters. */
export function queueBackLink(context: QueueContext | null, gate: string, returnTo?: string | null) {
  const href = returnTo ?? context?.queueHref
  if (href && /^\/reviewer(?:\/gate-[12]|\/history)?(?:\?.*)?$/.test(href)) {
    const [path, query] = href.split('?', 2)
    const params = new URLSearchParams(query)
    params.delete('q')
    const filters = params.toString()
    return filters ? `${path}?${filters}` : path
  }
  return queuePath(context?.gate ?? gate)
}

export function queuePath(gate: string) {
  return gate === 'GATE_1' ? '/reviewer/gate-1' : gate === 'GATE_2' ? '/reviewer/gate-2' : '/reviewer'
}

/** URL state survives reload, tab navigation, and returning from an assessment. */
export function readQueueView(params: URLSearchParams) {
  const claims: ClaimFilter[] = ['MINE_OR_UNCLAIMED', 'MINE', 'UNCLAIMED', 'ALL']
  const claim = params.get('claim') as ClaimFilter
  const sort = params.get('sort') ?? 'queue:asc'
  const positive = (key: string, fallback: number) => {
    const value = Number(params.get(key))
    return Number.isSafeInteger(value) && value > 0 ? value : fallback
  }
  return {
    claim: claims.includes(claim) ? claim : 'MINE_OR_UNCLAIMED' as ClaimFilter,
    sort: /^(queue|submittedAt|waiting|claim|status|name):(asc|desc)$/.test(sort) ? sort : 'queue:asc',
    page: positive('page', 1),
    pageSize: positive('size', 5),
  }
}
