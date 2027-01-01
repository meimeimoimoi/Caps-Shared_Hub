import { api } from '@/lib/api-client'
import { isExpertDemo } from '@/lib/expert-data-source'
import type { BillingStats, ExpertStats, UserStats } from '../types'
import type { RevenuePage, RevenueSummary } from '../utils/revenue'

interface Envelope<T> {
  success: boolean
  data: T
}

const fixtures = () => import('./fixtures')

/* Each service counts its own data over the same calendar months (Vietnam time), oldest first; the
 * current month comes back with partial: true so it is never compared with a full month. */

export const statsKeys = {
  all: ['private', 'admin', 'stats'] as const,
  users: (months: number) => [...statsKeys.all, 'users', months] as const,
  billing: (months: number) => [...statsKeys.all, 'billing', months] as const,
  experts: (months: number) => [...statsKeys.all, 'experts', months] as const,
  revenue: (from: string, to: string) =>
    [...statsKeys.all, 'revenue', from, to] as const,
  revenueSummary: (from: string, to: string) =>
    [...statsKeys.all, 'revenue-summary', from, to] as const,
}

type RevenueCursor = { at: string; id: string } | null

/** Totals of the cases settled in [from, to] (Vietnam days), per service and per outcome, counted in billing (PayoutManage) */
export async function getRevenueSummary(
  from: string,
  to: string,
  signal?: AbortSignal
) {
  if (isExpertDemo) return EMPTY_SUMMARY
  const res = await api.get<Envelope<RevenueSummary>>(
    '/api/v1/admin/billing/stats/revenue/summary',
    { params: { from, to }, signal }
  )
  return res.data
}

/** One page (50) of the cases settled in [from, to], newest first; pass the previous page's cursor for the next */
export async function getRevenuePage(
  from: string,
  to: string,
  before: RevenueCursor,
  signal?: AbortSignal,
  sort?: import('@/lib/table-sort').TableSort
) {
  if (isExpertDemo)
    return { items: [], nextAt: null, nextId: null } as RevenuePage
  const res = await api.get<Envelope<RevenuePage>>(
    '/api/v1/admin/billing/stats/revenue',
    {
      params: { from, to, beforeAt: before?.at, beforeId: before?.id, sortBy: sort?.key, descending: sort?.direction !== 'asc' },
      signal,
    }
  )
  return res.data
}

const EMPTY_SUMMARY: RevenueSummary = {
  cases: 0,
  paid: 0,
  userRefund: 0,
  expertPayout: 0,
  platformFee: 0,
  byService: [],
  byOutcome: [],
}

/** Verified accounts per month (UserManage) */
export async function getUserStats(months: number, signal?: AbortSignal) {
  if (isExpertDemo) return (await fixtures()).mockUserStats(months)
  const res = await api.get<Envelope<UserStats>>('/api/v1/admin/users/stats', {
    params: { months },
    signal,
  })
  return res.data
}

/** Money settled per month and current escrow/payout totals (PayoutManage) */
export async function getBillingStats(months: number, signal?: AbortSignal) {
  if (isExpertDemo) return (await fixtures()).mockBillingStats(months)
  const res = await api.get<Envelope<BillingStats>>(
    '/api/v1/admin/billing/stats',
    {
      params: { months },
      signal,
    }
  )
  return res.data
}

/** New experts per month and experts serving or suspended now (ExpertApprove) */
export async function getExpertStats(months: number, signal?: AbortSignal) {
  if (isExpertDemo) return (await fixtures()).mockExpertStats(months)
  const res = await api.get<Envelope<ExpertStats>>(
    '/api/v1/admin/experts/stats',
    {
      params: { months },
      signal,
    }
  )
  return res.data
}
