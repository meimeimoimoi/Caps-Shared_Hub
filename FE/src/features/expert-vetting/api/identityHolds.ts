import { api } from '@/lib/api-client'

export interface IdentityHold {
  id: string
  caseCode: string
  reason?: string | null
  placedAt: string
  placedBy: string
  releasedAt: string | null
  releasedBy: string | null
}

export interface IdentityVersion {
  documentId: string
  kind: 'IDENTITY_FRONT' | 'IDENTITY_BACK' | 'PASSPORT' | 'RESIDENCE'
  uploadedAt: string
  submittedAt: string | null
  erasedAt: string | null
  holds: IdentityHold[]
}

const base = '/api/v1/admin/experts/identity-holds'

export async function listIdentityHolds(
  applicationId: string,
  signal: AbortSignal
) {
  const response = await api.get<{ data: IdentityVersion[] }>(
    `${base}/${applicationId}`,
    { signal }
  )
  return response.data
}

export async function changeIdentityHold(
  applicationId: string,
  documentId: string,
  value: string,
  releaseId?: string
) {
  const action = releaseId ? `/${releaseId}/release` : ''
  await api.post(
    `${base}/${applicationId}/${documentId}${action}`,
    releaseId ? { caseCode: value } : { reason: value }
  )
}
