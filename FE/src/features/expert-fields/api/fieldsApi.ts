import { api } from '@/lib/api-client'
import { isExpertDemo } from '@/lib/expert-data-source'
import type { ExcuseFile } from '@/features/expert-vetting/types'

export type FieldChangeStatus =
  | 'PENDING_REVIEW'
  | 'NEED_MORE_INFORMATION'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
export type FieldResult = 'PASS' | 'NEED_MORE_INFORMATION' | 'FAIL'
/** The Gate 2 competencies that depend on the field: knowledge, and applying its rules */
export const FIELD_CRITERIA = ['C1', 'C4'] as const
export type FieldCriterion = (typeof FIELD_CRITERIA)[number]

/** One request to add a field, or to swap `replacesField` for it */
export interface FieldChange {
  id: string
  field: string
  replacesField: string | null
  status: FieldChangeStatus
  explanation: string
  results: { code: FieldCriterion; result: FieldResult; note: string }[]
  files: ExcuseFile[]
  submittedAt: string
  decidedAt: string | null
  earliestReapplyAt: string | null
}

export interface MyFields {
  fields: string[]
  /** Needed by an approved service: they can be neither removed nor replaced */
  requiredFields: string[]
  maxFields: number
  /** False until a service is approved */
  canChange: boolean
  requests: FieldChange[]
}

/** A request in the reviewers' queue, with who asked */
export interface PendingFieldChange {
  request: FieldChange
  expertName: string | null
  expertEmail: string | null
  yearsExperience: number | null
  currentFields: string[]
  /** False once the information rounds are used up */
  canAskForInformation: boolean
  previousRejection: FieldChange | null
}

type Envelope<T> = { data: T }
const MINE = '/api/v1/experts/me/fields'
const QUEUE = '/api/v1/admin/experts/field-changes'
const UPLOAD = { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 120_000 }

// 'expert-fields' is the part the realtime stream refetches
export const fieldKeys = {
  mine: ['private', 'expert-fields', 'mine'] as const,
  pending: ['private', 'expert-fields', 'pending'] as const,
}

export async function getMyFields(signal?: AbortSignal): Promise<MyFields> {
  if (isExpertDemo)
    return { fields: ['CORPORATE_INCOME_TAX'], requiredFields: [], maxFields: 3, canChange: false, requests: [] }
  return (await api.get<Envelope<MyFields>>(MINE, { signal })).data
}

/** Takes effect at once; getting the field back needs a reviewed request */
export async function removeField(field: string) {
  return (await api.del<Envelope<MyFields>>(`${MINE}/${encodeURIComponent(field)}`)).data
}

export async function requestField(input: {
  field: string
  replaces: string
  explanation: string
  files: File[]
}) {
  const form = new FormData()
  form.append('field', input.field)
  if (input.replaces) form.append('replaces', input.replaces)
  form.append('explanation', input.explanation)
  for (const file of input.files) form.append('files', file)
  return (await api.post<Envelope<MyFields>>(`${MINE}/requests`, form, UPLOAD)).data
}

export async function supplementField(id: string, note: string, files: File[]) {
  const form = new FormData()
  form.append('note', note)
  for (const file of files) form.append('files', file)
  return (await api.post<Envelope<MyFields>>(`${MINE}/requests/${id}/supplement`, form, UPLOAD)).data
}

export async function cancelFieldRequest(id: string) {
  return (await api.post<Envelope<MyFields>>(`${MINE}/requests/${id}/cancel`)).data
}

/** One evidence file as a blob the page opens; `as` picks the owner's or the reviewer's endpoint */
export function getFieldFile(as: 'expert' | 'reviewer', requestId: string, fileId: string) {
  const base = as === 'expert' ? `${MINE}/requests` : QUEUE
  return api.get<Blob>(`${base}/${requestId}/files/${fileId}`, { responseType: 'blob', timeout: 60_000 })
}

/** Requests waiting for a reviewer, oldest first */
export async function getPendingFieldChanges(signal?: AbortSignal): Promise<PendingFieldChange[]> {
  if (isExpertDemo) return []
  return (await api.get<Envelope<PendingFieldChange[]>>(QUEUE, { signal })).data
}

/** `submittedAt` is the version the reviewer read: a supplement sent since then refuses the decision */
export async function decideFieldChange(
  { id, submittedAt }: Pick<FieldChange, 'id' | 'submittedAt'>,
  competencies: { code: FieldCriterion; result: FieldResult; note: string }[]
) {
  await api.post(`${QUEUE}/${id}/decision`, { competencies, submittedAt })
}
