import { useEffect, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth'
import { adminKeys } from '../api/queryKeys'
import { getReviewPreview, type ReviewGate } from '../api/reviewPreviewApi'

export function useReviewAccess(gate: ReviewGate, id: string, enabled = true) {
  const viewer = useAuthStore((state) => state.user?.id)
  const qc = useQueryClient()
  const [elapsedFor, setElapsedFor] = useState<string>()
  const query = useQuery({
    queryKey: [...adminKeys.reviewPreview(gate, id), viewer],
    enabled: enabled && !!id && !!viewer,
    queryFn: ({ signal }) => getReviewPreview(gate, id, signal),
    refetchInterval: 15_000,
  })
  const preview = query.isSuccess && viewer && enabled ? query.data : undefined
  const expiry = preview?.heldByMe ? preview.expiresAt : null
  const expiryKey = expiry ? `${gate}:${id}:${viewer}:${expiry}` : undefined

  useEffect(() => {
    if (!expiry || !expiryKey) return
    const timer = window.setTimeout(() => {
      setElapsedFor(expiryKey)
      void qc.invalidateQueries({ queryKey: adminKeys.reviewPreview(gate, id) })
    }, Math.min(2_147_483_647, Math.max(0, Date.parse(expiry) - Date.now())))
    return () => window.clearTimeout(timer)
  }, [expiry, expiryKey, gate, id, qc])

  const canRead = !!preview?.heldByMe && (!expiryKey || elapsedFor !== expiryKey)
  useEffect(() => {
    if (!enabled || canRead) return
    const detailKey = gate === 'GATE_1'
      ? adminKeys.application(id)
      : adminKeys.qualification('review', id)
    void qc.cancelQueries({ queryKey: detailKey }).then(() => {
      // The claim mutation may have made a new detail request active meanwhile.
      qc.removeQueries({ queryKey: detailKey, type: 'inactive' })
    })
  }, [canRead, enabled, gate, id, qc])

  return { preview, canRead, isLoading: query.isLoading, error: query.error }
}
