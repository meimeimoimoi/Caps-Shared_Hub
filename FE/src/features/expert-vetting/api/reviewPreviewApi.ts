import { api } from '@/lib/api-client'

export type ReviewGate = 'GATE_1' | 'GATE_2'

export interface ReviewPreview {
  id: string
  status: string
  submittedAt: string | null
  heldByMe: boolean
  heldByOther: boolean
  canClaim: boolean
  expiresAt: string | null
  serviceName?: string | null
  groups?: { code: string; fileCount: number; hasDescription?: boolean | null }[] | null
}

export async function getReviewPreview(gate: ReviewGate, id: string, signal?: AbortSignal) {
  const collection = gate === 'GATE_1' ? 'applications' : 'qualifications'
  const response = await api.get<{ data: ReviewPreview }>(
    `/api/v1/admin/experts/${collection}/${encodeURIComponent(id)}/preview`,
    { signal }
  )
  return response.data
}
