import { api } from '@/lib/api-client'

export const CHECKLIST_LEVELS = ['REQUIRED', 'REQUIRED_IF_APPLICABLE'] as const
export type ChecklistLevel = (typeof CHECKLIST_LEVELS)[number]

export const LEVEL_TONE = {
  REQUIRED: 'danger',
  REQUIRED_IF_APPLICABLE: 'info',
} as const

/** Limits the workflow service checks again (ReviewChecklist.cs) */
export const MIN_TAX_YEAR = 2025
export const MAX_ITEMS = 30

export interface ChecklistItem {
  code: string
  name: string
  level: ChecklistLevel
  purpose: string
  basis: string
  source: string | null
}

export interface ReviewChecklist {
  id: string
  /** Code of the document template the list belongs to */
  documentType: string
  documentName: string
  taxYear: number
  versionNo: number
  status: 'DRAFT' | 'PUBLISHED' | 'DEPRECATED'
  items: ChecklistItem[]
  updatedAt: string
  publishedAt: string | null
}

export type ChecklistDraftInput = Pick<
  ReviewChecklist,
  'documentType' | 'taxYear' | 'items'
>

const BASE = '/api/v1/admin/review-cases/checklists'

/** Every version, newest first within a document type and tax year */
export async function getReviewChecklists(signal?: AbortSignal) {
  const res = await api.get<{ data: ReviewChecklist[] }>(BASE, { signal })
  return res.data
}

/** The lists clients fill in: one published version per document type and tax year */
export async function getPublishedChecklists(signal?: AbortSignal) {
  const res = await api.get<{ data: ReviewChecklist[] }>(
    '/api/v1/review-cases/checklists',
    { signal }
  )
  return res.data
}

export interface DocumentType {
  id: string
  code: string
  name: string
  /** Expert field codes a reviewer must hold; empty lets any approved expert review */
  expertFields: string[]
  /** Tax years a review can be booked for, newest first; empty while nothing is published */
  openTaxYears: number[]
}

/** The document types of a booking and of its checklist. A suspended template only stops new drafts, so it stays here */
export async function getDocumentTypes(signal?: AbortSignal) {
  const res = await api.get<{ data: DocumentType[] }>(
    '/api/v1/templates?includeSuspended=true',
    { signal }
  )
  return res.data
}

/** Rewrites the newest version while it is a draft, otherwise starts the next one */
export const saveChecklistDraft = (input: ChecklistDraftInput) =>
  api.post(BASE, input)

/** Replaces the fields a reviewer of the document type must hold; new bookings are checked against them */
export const setExpertFields = (input: {
  documentType: string
  fields: string[]
}) =>
  api.put(
    `${BASE}/types/${encodeURIComponent(input.documentType)}/expert-fields`,
    { fields: input.fields }
  )

export const publishChecklist = (id: string) => api.post(`${BASE}/${id}/publish`)
