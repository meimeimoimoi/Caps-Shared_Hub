import { useEffect } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { creditsKeys, getTopupStatus } from '../api/creditsApi'
import type { Topup } from '../types'

/** Keep checking a pending payment while visible, including a transfer confirmed after link expiry. */
export function useTopupStatus(topup: Topup | null) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: creditsKeys.topup(topup?.paymentId ?? ''),
    queryFn: ({ signal }) => getTopupStatus(topup!.paymentId, signal),
    enabled: Boolean(topup),
    refetchInterval: (q) =>
      topup && (q.state.data?.status ?? 'PENDING') === 'PENDING' ? 3000 : false,
  })
  const status = query.data?.status
  useEffect(() => {
    if (status === 'SUCCEEDED')
      void qc.invalidateQueries({ queryKey: creditsKeys.overview() })
  }, [status, qc])
  return query
}
