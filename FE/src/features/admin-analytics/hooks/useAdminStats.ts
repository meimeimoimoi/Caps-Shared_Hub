import { useQueries } from '@tanstack/react-query'
import { getBillingStats, getUserStats, statsKeys } from '../api/statsApi'
import type { Granularity } from '../types'
import { toMonths, toQuarters } from '../utils/periods'

/** Quarters need two years of months so that four full quarters survive dropping the incomplete first one */
const MONTHS = 24

/** Both views share one dataset so switching periods never remounts the loading state. */
export function useAdminStats(granularity: Granularity, enabled = true) {
  const months = MONTHS
  return useQueries({
    queries: [
      {
        queryKey: statsKeys.users(months),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          getUserStats(months, signal),
        enabled,
      },
      {
        queryKey: statsKeys.billing(months),
        queryFn: ({ signal }: { signal: AbortSignal }) =>
          getBillingStats(months, signal),
        enabled,
      },
    ],
    combine: ([users, billing]) => {
      const monthly =
        users.data && billing.data
          ? toMonths(users.data, billing.data)
          : undefined
      return {
        data:
          monthly &&
          (granularity === 'month' ? monthly.slice(-12) : toQuarters(monthly)),
        isLoading: users.isLoading || billing.isLoading,
        isFetching: users.isFetching || billing.isFetching,
        isPlaceholderData: users.isPlaceholderData || billing.isPlaceholderData,
        error: users.error ?? billing.error,
      }
    },
  })
}
