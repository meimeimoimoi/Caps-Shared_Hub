import type { Qualification } from './types'

export const COMPETENCY_CODES = ['C1', 'C2', 'C3', 'C4', 'C5'] as const
export type CompetencyCode = (typeof COMPETENCY_CODES)[number]

export const isQualificationUnderReview = (status: string) => status === 'COMPETENCY_REVIEW' || status === 'PENDING_FINAL_APPROVAL'

/** Mirrors the existing supplement prerequisites; the server still validates every write. */
export function supplementBlocker(data: Qualification, note: string, dirty: boolean, busy: boolean) {
  if (busy) return 'busy'
  if (!data.canSupplement) return 'permission'
  if (dirty) return 'unsaved'
  const addedFiles = data.evidence.some((file) => file.code === 'COMPETENCY' && Date.parse(file.uploadedAt) > Date.parse(data.submittedAt))
  if (data.awaitsNewEvidence && (!addedFiles || data.newEvidenceRequiredFor.length > 0)) return 'newEvidence'
  if (!addedFiles && !note.trim()) return 'explanation'
  return null
}

/** Final approval and its return are internal, including when older responses contain them. */
export function applicantQualificationHistory(data: Qualification) {
  return data.history.filter((event) => event.toStatus !== 'PENDING_FINAL_APPROVAL' && !(event.fromStatus === 'PENDING_FINAL_APPROVAL' && event.toStatus === 'COMPETENCY_REVIEW'))
}

