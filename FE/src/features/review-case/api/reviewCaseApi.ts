import { api, apiClient } from '@/lib/api-client'
import type { Topup } from '@/features/credits/types'
import type { BookingAnswer } from '@/features/review-checklists/dossier'
import type {
  AttachmentDto,
  CaseEvidenceDto,
  ClientTerms,
  DisputeDto,
  ReviewCaseDto,
  AdminClaimDto,
  ClaimDto,
} from '../types'

const base = '/api/v1/review-cases'
const adminBase = '/api/v1/admin/review-cases'
// Files go up to 50 MB, which takes minutes on a slow connection
const FILE_TIMEOUT = 5 * 60_000

type Envelope<T> = { data: T }
const unwrap = <T>(p: Promise<Envelope<T>>) => p.then((r) => r.data)
const act = (id: string, path: string, body?: unknown) =>
  unwrap(api.post<Envelope<ReviewCaseDto>>(`${base}/${id}/${path}`, body))

/**
 * Version of the service contract shown at /contract. Bump it with ReviewCase.ContractVersion in the backend
 * whenever the contract text changes; a booking with any other version is refused with CONTRACT_NOT_AGREED.
 */
export const SERVICE_CONTRACT_VERSION = '1.5'

export interface NewReviewCase {
  documentId: string
  sourceVersionId: string
  expertProfileId: string
  serviceCode: string
  problemDescription: string
  expectedOutcome: string | null
  /** The price the client saw; the backend refuses with PRICE_CHANGED when it no longer matches */
  expectedFee?: number | null
  /** The contract version the client ticked to agree to; stored on the case as evidence */
  contractVersion: string
  /** Required once a checklist is published for the document's tax year */
  documentType?: string
  checklistId?: string
  answers?: BookingAnswer[]
  /** 0 the first filing, N the Nth supplement; only when the form asks */
  supplementNo?: number | null
}

export const listReviewCases = (signal?: AbortSignal) =>
  unwrap(api.get<Envelope<ReviewCaseDto[]>>(base, { signal }))

export const getReviewCase = (id: string, signal?: AbortSignal) =>
  unwrap(api.get<Envelope<ReviewCaseDto>>(`${base}/${id}`, { signal }))

/** What booking this expert's service would give the client back in each case, in VND, before booking. */
export const getBookingTerms = (
  expertProfileId: string,
  serviceCode: string,
  documentType?: string,
  signal?: AbortSignal
) =>
  unwrap(
    api.get<Envelope<ClientTerms>>(`${base}/terms`, {
      params: { expertProfileId, serviceCode, documentType },
      signal,
    })
  )

export const createReviewCase = (body: NewReviewCase) =>
  unwrap(api.post<Envelope<ReviewCaseDto>>(base, body))

/** Starts a PayOS bank-transfer payment (QR) for the case fee; the fee is held once PayOS confirms */
export const createCasePayment = (id: string) =>
  unwrap(api.post<Envelope<Topup>>(`${base}/${encodeURIComponent(id)}/payment`))

export const reviewCaseActions = {
  pay: (id: string) => act(id, 'pay'),
  withdraw: (id: string) => act(id, 'withdraw'),
  confirm: (id: string) => act(id, 'confirm'),
  /** The expert signs the contract version the client agreed to, then takes the case */
  accept: (id: string, contractVersion: string) =>
    act(id, 'accept', { contractVersion }),
  decline: (id: string, reason: string) => act(id, 'decline', { reason }),
  expertWithdraw: (id: string, reason: string) =>
    act(id, 'expert-withdraw', { reason }),
  /** Hands an accepted case back without fault, within 2 hours of accepting */
  returnCase: (id: string, reasonCode: string, detail: string) =>
    act(id, 'return', { reasonCode, detail }),
  requestInformation: (id: string, message: string, reason: string) =>
    act(id, 'request-information', { message, reason }),
  provideInformation: (id: string, message: string) =>
    act(id, 'provide-information', { message }),
  requestExtension: (id: string, days: number, reason: string) =>
    act(id, 'extension', { days, reason }),
  decideExtension: (id: string, accept: boolean) =>
    act(id, accept ? 'extension/accept' : 'extension/decline'),
  deliver: (
    id: string,
    body: {
      result: 'VERIFIED' | 'CANNOT_VERIFY'
      summary: string
      cannotVerifyReason: string | null
      citations: string[]
      attested: boolean
      revisedContent: Record<string, unknown> | null
      /** One answer per error the client listed, in their order; only for the fix round */
      fixReplies: { fixed: boolean; reply: string }[] | null
    }
  ) => act(id, 'deliver', body),
  rate: (id: string, stars: number, comment: string) =>
    act(id, 'rating', { stars, comment: comment || null }),
  /** Sends the result back to the expert, once per case, listing every error */
  requestFix: (id: string, errors: string[]) =>
    act(id, 'request-fix', { errors }),
  withdrawDispute: (id: string) => act(id, 'dispute/withdraw'),
  // Client stops a running case after the expert lost a field it needs: full refund
  stopForRevokedField: (id: string) => act(id, 'stop-field-revoked'),
  /** Saves the expert's revised draft; the client sees it only after delivery */
  /** manual: the expert pressed "Lưu nháp", which the case log records; the autosave does not */
  saveRevision: (
    id: string,
    revisedContent: Record<string, unknown> | null,
    manual = false
  ) => act(id, 'revisions', { revisedContent, manual }),
}

export const getCaseDispute = (id: string, signal?: AbortSignal) =>
  unwrap(api.get<Envelope<DisputeDto>>(`${base}/${id}/dispute`, { signal }))

export const openCaseDispute = (
  id: string,
  reason: string,
  description: string
) =>
  unwrap(
    api.post<Envelope<DisputeDto>>(`${base}/${id}/dispute`, {
      reason,
      description,
    })
  )

/** The client reports the case's expert for suspected fraud or abuse; staff review it, the expert is not told */
export const reportCaseExpert = (id: string, reason: string) =>
  api.post(`${base}/${id}/report`, { reason })

export const addDisputeStatement = (id: string, message: string) =>
  unwrap(
    api.post<Envelope<DisputeDto>>(`${base}/${id}/dispute/statement`, {
      message,
    })
  )

/** A document made from a file the client already has; id is the version to book as sourceVersionId. */
export interface UploadedDocument {
  id: string
  documentId: string
}

/** A document the client already has in their workspace. */
export interface ClientDocument {
  id: string
  title: string
  /** TEMPLATE: drafted with AI from a template; EXTERNAL_FILE: uploaded by the client */
  source: string
  /** The template a draft was made from; null for an uploaded file */
  templateId?: string | null
  /** DRAFT, IN_REVIEW or VERIFIED */
  status: string
  periodStart: string | null
  periodEnd: string | null
  createdAt?: string
}

// ponytail: first 50 documents only; add paging or search when clients keep more
export const getMyDocuments = (signal?: AbortSignal) =>
  unwrap(
    api.get<Envelope<{ items: ClientDocument[] }>>('/api/v1/documents', {
      params: { pageSize: 50 },
      signal,
    })
  ).then((page) => page.items)

/** One version of a client's document, as the client picks which one the expert reviews. */
export interface DocumentVersionOption {
  id: string
  versionNo: number
  /** AI_DRAFT or EXTERNAL_FILE */
  versionType: string
  createdAt: string
}

/** A document's versions, newest first, so the exact version is chosen rather than assumed (BR-D19). */
export const getDocumentVersions = (documentId: string, signal?: AbortSignal) =>
  unwrap(
    api.get<Envelope<DocumentVersionOption[]>>(
      `/api/v1/documents/${documentId}/versions`,
      {
        signal,
      }
    )
  ).then((versions) => [...versions].sort((a, b) => b.versionNo - a.versionNo))

/** A version of the caller's own document as a file: a draft filled into its Word template, an uploaded file as stored. */
export const downloadDocumentVersion = (
  documentId: string,
  versionId: string
) =>
  api.get<Blob>(`/api/v1/documents/${documentId}/versions/${versionId}/file`, {
    // Word, not PDF: the filled template needs no LibreOffice on the server, and the viewer renders .docx
    params: { format: 'docx' },
    responseType: 'blob',
    timeout: 60_000,
  })

export interface UploadTemplateOption {
  id: string
  code: string
  name: string
  versionId: string
  fields: import('@/features/drafting/types').SchemaField[]
  /** Has a .docx layout file, so an upload without the form code can still be matched by its title */
  hasFile: boolean
}

/** Published templates; uploaded PDFs/DOCX are mapped into the chosen one. */
export async function listTemplates(
  signal?: AbortSignal
): Promise<UploadTemplateOption[]> {
  const list = await unwrap(
    api.get<
      Envelope<{ id: string; code: string; name: string; versionId: string }[]>
    >('/api/v1/templates', { signal })
  )
  const details = await Promise.all(
    list.map((item) =>
      unwrap(
        api.get<
          Envelope<{
            schema: {
              fieldSchema: import('@/features/drafting/types').SchemaField[]
              hasFile?: boolean
            }
          }>
        >(`/api/v1/templates/versions/${encodeURIComponent(item.versionId)}`, {
          signal,
        })
      ).then((res) => ({
        id: item.id,
        code: item.code,
        name: item.name,
        versionId: item.versionId,
        fields: res.schema.fieldSchema ?? [],
        hasFile: res.schema.hasFile === true,
      }))
    )
  )
  return details
}

/**
 * Uploads the client's own file as a new document so it can be sent for expert review. A supporting file goes
 * along with a booking instead: Excel is allowed and it stays out of the document list.
 */
export function uploadDocument(
  file: File,
  title: string,
  periodStart: string,
  periodEnd: string,
  supporting = false,
  parsedContent?: Record<string, unknown> | null,
  templateId?: string | null
) {
  const form = new FormData()
  form.append('title', title)
  form.append('periodStart', periodStart)
  form.append('periodEnd', periodEnd)
  form.append('supporting', String(supporting))
  form.append('file', file)
  if (parsedContent != null) {
    form.append('parsedContent', JSON.stringify(parsedContent))
  }
  if (templateId) {
    form.append('TemplateId', templateId)
  }
  return unwrap(
    api.post<Envelope<UploadedDocument>>('/api/v1/documents/upload', form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: FILE_TIMEOUT,
    })
  )
}

/** Deletes a client's own document; refused (WORKFLOW_DOCUMENT_IN_USE) once a review case uses it. */
export const deleteDocument = (documentId: string) =>
  api.del(`/api/v1/documents/${documentId}`)

export type ErasureCopyStatus =
  | 'Pending'
  | 'Held'
  | 'NeedsRetry'
  | 'ManualReview'
  | 'Confirmed'
  | 'AwaitingDispute'
  | 'Retained'

export interface DocumentErasureRequest {
  id: string
  requestedAt: string
  isComplete: boolean
  workflowComplete?: boolean
  externalScopeComplete?: boolean
  externalCopies?:
    | {
        location: 'Chatbox' | 'Backup' | 'Recipient' | 'Download'
        state:
          'Pending' | 'Confirmed' | 'NotPresent' | 'Retained' | 'OutsideControl'
      }[]
    | null
  inventoryVerified?: boolean
  copies: { versionId: string; status: ErasureCopyStatus }[]
}

export const getErasureAvailability = (signal: AbortSignal) =>
  api.get<{ enabled: boolean }>('/api/v1/documents/erasure-enabled', { signal })

const erasureUrl = (documentId: string) =>
  `/api/v1/documents/${documentId}/erasure`

export const getDeletionEligibility = (documentId: string, signal: AbortSignal) =>
  api.get<{ direct: boolean }>(`${erasureUrl(documentId)}/eligibility`, { signal })

export const getDocumentErasure = (documentId: string, signal?: AbortSignal) =>
  api.get<DocumentErasureRequest>(erasureUrl(documentId), { signal })

export const requestDocumentErasure = (documentId: string) =>
  api.post<DocumentErasureRequest>(erasureUrl(documentId))

export const retryDocumentErasure = (documentId: string) =>
  api.post<DocumentErasureRequest>(`${erasureUrl(documentId)}/retry`)

/** A system admin reads the same files through its own route. */
export type AttachmentScope = 'party' | 'admin'
const attachmentsUrl = (id: string, scope: AttachmentScope) =>
  `${scope === 'admin' ? adminBase : base}/${id}/attachments`

/** The locked versions a dispute is decided on; an admin also gets the steps and the file openings. */
export const getCaseEvidence = (
  id: string,
  scope: AttachmentScope,
  signal?: AbortSignal
) =>
  unwrap(
    api.get<Envelope<CaseEvidenceDto>>(
      `${scope === 'admin' ? adminBase : base}/${id}/evidence`,
      { signal }
    )
  )

/** The case's compensation claim after acceptance, or null; an admin also gets the client's other claims. */
export const getCaseClaim = (
  id: string,
  scope: AttachmentScope,
  signal?: AbortSignal
): Promise<ClaimDto | null> =>
  scope === 'admin'
    ? unwrap(
        api.get<Envelope<AdminClaimDto | null>>(`${adminBase}/${id}/claim`, {
          signal,
        })
      ).then((x) => x && { ...x.claim, others: x.others })
    : unwrap(
        api.get<Envelope<ClaimDto | null>>(`${base}/${id}/claim`, { signal })
      )

/** The admin queue: running claims, or the refused and ended ones. */
export const listClaims = (closed: boolean, signal?: AbortSignal) =>
  unwrap(
    api.get<Envelope<AdminClaimDto[]>>(`${adminBase}/claims`, {
      params: { closed },
      signal,
    })
  )

export const claimActions = {
  /** Multipart: the amounts, the description and the tax authority's document */
  submit: (id: string, form: FormData) =>
    api.post(`${base}/${id}/claim`, form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: FILE_TIMEOUT,
    }),
  reply: (id: string, reply: string) =>
    api.post(`${base}/${id}/claim/reply`, { reply }),
  check: (id: string, accepted: boolean, note: string) =>
    api.post(`${adminBase}/${id}/claim/check`, { accepted, note }),
  close: (id: string, agreed: boolean, note: string) =>
    api.post(`${adminBase}/${id}/claim/close`, { agreed, note }),
}

export const listCaseAttachments = (
  id: string,
  scope: AttachmentScope,
  signal?: AbortSignal
) =>
  unwrap(
    api.get<Envelope<AttachmentDto[]>>(attachmentsUrl(id, scope), { signal })
  )

/** The uploader takes back a file within 15 minutes of uploading, before any dispute (server rule) */
export const removeCaseAttachment = (id: string, attachmentId: string) =>
  api.del(`${attachmentsUrl(id, 'party')}/${attachmentId}`)

export function addCaseAttachment(id: string, file: File) {
  const form = new FormData()
  form.append('file', file)
  return unwrap(
    api.post<Envelope<AttachmentDto>>(attachmentsUrl(id, 'party'), form, {
      headers: { 'Content-Type': 'multipart/form-data' },
      timeout: FILE_TIMEOUT,
    })
  )
}

/** The uploaded file the case reviews; 404 when the version was built in the app. */
export const downloadSourceFile = (id: string, scope: AttachmentScope) =>
  apiClient
    .get<Blob>(`${scope === 'admin' ? adminBase : base}/${id}/source-file`, {
      responseType: 'blob',
      timeout: FILE_TIMEOUT,
    })
    .then((r) => r.data)

export const downloadCaseAttachment = (
  id: string,
  attachmentId: string,
  scope: AttachmentScope
) =>
  apiClient
    .get<Blob>(`${attachmentsUrl(id, scope)}/${attachmentId}/file`, {
      responseType: 'blob',
      timeout: FILE_TIMEOUT,
    })
    .then((r) => r.data)

/** Saves the CSV of every contract the signed-in expert accepted (E-commerce Law art. 17(2)(đ)) */
export async function downloadMyContractData() {
  const blob = await api.get<Blob>(`${base}/expert/contract-data`, {
    responseType: 'blob',
    timeout: 60_000,
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'du-lieu-hop-dong.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
