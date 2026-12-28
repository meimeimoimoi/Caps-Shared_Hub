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
  taxYear: number
  requiresChecklist: boolean | null
  checklistId: string | null
  expertFields: string[]
  /** Tax years a review can be booked for, newest first; empty while nothing is published */
  openTaxYears: number[]
  /** Those of them whose form asks first filing or Nth supplement */
  filingYears?: number[] | null
}

/** The document types of a booking and of its checklist. A paused template stays here with no open year, so it shows as closed */
export async function getDocumentTypes(signal?: AbortSignal) {
  const res = await api.get<{ data: DocumentType[] }>(
    '/api/v1/templates?includeSuspended=true',
    { signal }
  )
  return res.data
}
