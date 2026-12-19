import type { ChecklistItem, ChecklistLevel } from './api/reviewChecklistApi'

/** Limit the workflow service checks again (ReviewDossier.cs) */
export const MAX_DOSSIER_FILES = 30

export interface DossierFile {
  documentId: string
  versionId: string
  fileName: string
  /** Already sent with an earlier booking, so the server keeps it and it can only leave this list */
  sent?: boolean
}

export interface RowAnswer {
  files: DossierFile[]
  uploading?: boolean
}

/** The client's answers by row code */
export type DossierAnswers = Record<string, RowAnswer>

export interface BookingAnswer {
  code: string
  status: 'ATTACHED' | 'NOT_APPLICABLE'
  fileVersionIds: string[]
}

/** The dossier a booked case keeps */
export interface CaseDossier {
  checklistId: string
  documentType: string
  taxYear: number
  rows: {
    code: string
    name: string
    level: ChecklistLevel
    status: 'ATTACHED' | 'NOT_APPLICABLE'
    files: DossierFile[]
  }[]
}

/** The row as the booking sends it; null while a file is uploading or a REQUIRED row has none. */
export function toBookingAnswer(
  { code, level }: Pick<ChecklistItem, 'code' | 'level'>,
  answer: RowAnswer | undefined
): BookingAnswer | null {
  if (answer?.uploading) return null
  if (answer?.files.length)
    return {
      code,
      status: 'ATTACHED',
      fileVersionIds: answer.files.map((f) => f.versionId),
    }
  return level !== 'REQUIRED'
    ? { code, status: 'NOT_APPLICABLE', fileVersionIds: [] }
    : null
}

/** The answers of an earlier booking, so sending it to another expert needs no new upload. */
export const answersOf = (dossier: CaseDossier): DossierAnswers =>
  Object.fromEntries(
    dossier.rows.map((row) => [
      row.code,
      { files: row.files.map((f) => ({ ...f, sent: true })) },
    ])
  )
