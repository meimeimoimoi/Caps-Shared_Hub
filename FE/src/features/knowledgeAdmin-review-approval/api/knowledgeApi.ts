import { api, ApiError } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth/store/authStore'
import { isKnowledgeDemo } from '@/lib/knowledge-data-source'
import {
  rejectedResult,
  uploadedResult,
  type UploadedDocumentDto,
} from './uploadMappers'
import {
  errorText,
  toDocumentDetail,
  toDocumentReview,
  toKnowledgeDocument,
  toPipelineSummary,
  type DocumentPreviewDto,
  type DocumentSummaryDto,
  type KnowledgePipelineDto,
} from './mappers'
import { DOCUMENT_PAGE_SIZE, type QueueFilter } from '../constants'
import type {
  ApproveInput,
  MetadataInput,
  DocumentDetail,
  DocumentReview,
  KnowledgeDocument,
  PipelineSummary,
  UploadMeta,
  UploadResult,
  VersionComparison,
} from '../types'

/* Dev chạy demo thì đọc fixtures; API mode reads ingestion through the gateway. */
const fixtures = () => import('./fixtures')
const DOCUMENTS = '/api/v1/knowledge/documents'

interface Envelope<T> {
  success: boolean
  data: T
  message?: string
}

interface Page<T> {
  items: T[]
  page: number
  pageSize: number
  total: number
}

const notConnected = (what: string) =>
  new Error(`Chức năng ${what} chưa được kết nối với máy chủ.`)

// Errors an admin can hit from the review, queue and upload screens; the API text is English
const CONFLICTS: Record<string, string> = {
  DOCUMENT_NOT_PENDING: 'Văn bản đã được duyệt hoặc từ chối trước đó.',
  DOCUMENT_OUT_OF_SCOPE:
    'Văn bản ngoài phạm vi kho tri thức: tiêu đề không chứa từ khóa của nhóm đang bật và số hiệu không có trong danh sách số hiệu. Nhập đủ tiêu đề trích yếu hoặc bổ sung bộ từ khóa ở Nguồn dữ liệu.',
  DOCUMENT_NOT_PARSED:
    'Văn bản chưa bóc tách xong nên chưa duyệt được. Kiểm tra crawler worker rồi thử lại.',
  DOCUMENT_PARSE_FAILED: 'Văn bản bóc tách lỗi nên không thể index.',
  DOCUMENT_NOT_INDEX_FAILED:
    'Chỉ thử lại được văn bản lỗi index; văn bản lỗi bóc tách cần tải lên lại.',
  INDEX_RETRY_EXCEEDED: 'Đã thử lại index quá số lần cho phép.',
  REPROCESS_UPLOAD_ONLY:
    'Chỉ bóc tách lại được văn bản tải lên; văn bản thu thập cần chạy thu thập lại.',
  DOCUMENT_NOT_INDEXED: 'Chỉ ngừng sử dụng được văn bản đang dùng (đã index).',
  COLLECTION_DOCUMENT_HAS_VERSION:
    'Văn bản này có bản ghi trong kho; xoá ở Phiên bản trong kho để gỡ cả bản ghi lẫn vector.',
}

/** reprocess / retire: both require a reason, kept by ingestion */
async function postWithReason(
  documentId: string,
  action: 'reprocess' | 'retire',
  reason: string
) {
  try {
    await api.post(`${DOCUMENTS}/${encodeURIComponent(documentId)}/${action}`, {
      reason: reason.trim(),
    })
  } catch (e) {
    throw explain(e)
  }
}

const explain = (e: unknown) =>
  e instanceof ApiError && e.code && CONFLICTS[e.code]
    ? new ApiError(CONFLICTS[e.code], e.status, e.code)
    : e

interface DocumentActionDto {
  status: string
  lastError: string | null
}

/** ai-service rejects chunks without an effective date (400), so save it before indexing */
async function saveEffectiveFrom(documentId: string, effectiveFrom: string) {
  try {
    await api.patch(`${DOCUMENTS}/${encodeURIComponent(documentId)}/metadata`, {
      effectiveFrom,
    })
  } catch (e) {
    throw explain(e)
  }
}

/** approve / retry-index: ingestion chunks and embeds in ai-service before it answers */
async function indexDocument(
  documentId: string,
  action: 'approve' | 'retry-index'
) {
  try {
    const res = await api.post<Envelope<DocumentActionDto>>(
      `${DOCUMENTS}/${encodeURIComponent(documentId)}/${action}`,
      undefined,
      // ingestion waits up to 10 min for ai-service; the default 15 s would report a failure that did not happen
      { timeout: 600_000 }
    )
    return res.data
  } catch (e) {
    throw explain(e)
  }
}

// Statuses each table filter reads; REJECTED versions never show in the queue
const STATUSES: Record<QueueFilter, string[]> = {
  collect: ['PENDING', 'APPROVED', 'INDEX_FAILED', 'INDEXED'],
  parse: ['PENDING'],
  review: ['PENDING'],
  index: ['APPROVED', 'INDEX_FAILED'],
  indexed: ['INDEXED'],
  failed: ['PENDING', 'INDEX_FAILED'],
}

// shortcut: the newest 100 versions (the API maximum); page through them when the list grows
async function listDocuments(statuses: string[], signal?: AbortSignal) {
  // Repeated keys (status=A&status=B): axios would send status[]=A, which ASP.NET does not bind
  const params = new URLSearchParams([
    ...statuses.map((s) => ['status', s]),
    ['page', '1'],
    ['pageSize', '100'],
  ])
  const res = await api.get<Envelope<Page<DocumentSummaryDto>>>(DOCUMENTS, {
    params,
    signal,
  })
  return res.data.items.map(toKnowledgeDocument)
}

async function preview(documentId: string, signal?: AbortSignal) {
  const res = await api.get<Envelope<DocumentPreviewDto>>(
    `${DOCUMENTS}/${encodeURIComponent(documentId)}/preview`,
    { signal }
  )
  return res.data
}

export async function getPipelineSummary(
  signal?: AbortSignal
): Promise<PipelineSummary> {
  if (isKnowledgeDemo) return structuredClone((await fixtures()).mockSummary)
  const res = await api.get<
    Envelope<{
      pipeline: KnowledgePipelineDto
      months: { crawled: number; uploaded: number }[]
    }>
  >('/api/v1/knowledge/stats', { params: { months: 1 }, signal })
  const month = res.data.months.at(-1)
  return toPipelineSummary(
    res.data.pipeline,
    month ? month.crawled + month.uploaded : 0
  )
}

/** stage = 'collect' → mọi văn bản đã thu thập; 'failed' → văn bản đang lỗi (bóc tách hoặc index) */
export async function getDocuments(
  stage: QueueFilter,
  signal?: AbortSignal
): Promise<KnowledgeDocument[]> {
  const docs = isKnowledgeDemo
    ? structuredClone((await fixtures()).mockDocuments)
    : await listDocuments(STATUSES[stage], signal)
  if (stage === 'collect') return docs
  if (stage === 'failed') return docs.filter((d) => d.failure)
  return docs.filter((d) => d.stage === stage)
}

/** One server page of the store, optionally one status, as ingestion orders them */
export async function getDocumentPage(
  status: string | null,
  page: number,
  signal?: AbortSignal,
  pageSize = DOCUMENT_PAGE_SIZE
): Promise<{ items: KnowledgeDocument[]; total: number }> {
  if (isKnowledgeDemo) {
    const docs = (await fixtures()).mockDocuments
    return { items: structuredClone(docs.slice((page - 1) * pageSize, page * pageSize)), total: docs.length }
  }
  const params = new URLSearchParams([
    ...(status ? [['status', status]] : []),
    ['page', String(page)],
    ['pageSize', String(pageSize)],
  ])
  const res = await api.get<Envelope<Page<DocumentSummaryDto>>>(DOCUMENTS, {
    params,
    signal,
  })
  return {
    items: res.data.items.map(toKnowledgeDocument),
    total: res.data.total,
  }
}

export interface CollectionDocument {
  knowledgeDocumentId: string
  documentNumber: string | null
  title: string | null
  chunkCount: number
  /** null: the vectors have no version row in ingestion */
  status: string | null
}

/** What the AI vector collection holds, read through ingestion from ai-service */
export async function getCollectionDocuments(
  signal?: AbortSignal
): Promise<CollectionDocument[]> {
  if (isKnowledgeDemo) return []
  const res = await api.get<Envelope<CollectionDocument[]>>(
    `${DOCUMENTS}/collection`,
    // ingestion gives ai-service 30 s; the default 15 s would give up first
    { signal, timeout: 35_000 }
  )
  return res.data
}

export interface CollectionChunk {
  chunkIndex: number | null
  article: string | null
  clause: string | null
  point: string | null
  textContent: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
  status: string | null
}

/** Every chunk the AI holds for one document, in chunk order */
export async function getCollectionChunks(
  documentId: string,
  signal?: AbortSignal
): Promise<CollectionChunk[]> {
  if (isKnowledgeDemo) return []
  const res = await api.get<Envelope<CollectionChunk[]>>(
    `${DOCUMENTS}/collection/${encodeURIComponent(documentId)}/chunks`,
    { signal, timeout: 35_000 }
  )
  return res.data
}

/** Deletes vectors that have no stored version; returns how many went */
export async function deleteCollectionDocument(
  documentId: string,
  reason: string
): Promise<number> {
  if (isKnowledgeDemo) return 0
  try {
    const res = await api.del<Envelope<{ deletedVectorsCount: number }>>(
      `${DOCUMENTS}/collection/${encodeURIComponent(documentId)}`,
      { data: { reason }, timeout: 35_000 }
    )
    return res.data.deletedVectorsCount
  } catch (e) {
    throw explain(e)
  }
}

/** Edits effective dates or lifecycle status; ingestion syncs the payload of indexed vectors */
export async function updateDocumentMetadata(
  documentId: string,
  input: MetadataInput
) {
  if (isKnowledgeDemo) return
  try {
    await api.patch(
      `${DOCUMENTS}/${encodeURIComponent(documentId)}/metadata`,
      input
    )
  } catch (e) {
    throw explain(e)
  }
}

/** Deletes the document with its vectors, chunks and stored file; returns how many vectors went */
export async function deleteDocument(
  documentId: string,
  reason: string
): Promise<number> {
  if (isKnowledgeDemo) {
    const docs = (await fixtures()).mockDocuments
    const i = docs.findIndex((d) => d.id === documentId)
    if (i >= 0) docs.splice(i, 1)
    return 0
  }
  try {
    const res = await api.del<Envelope<{ deletedVectorsCount: number }>>(
      `${DOCUMENTS}/${encodeURIComponent(documentId)}`,
      { data: { reason } }
    )
    return res.data.deletedVectorsCount
  } catch (e) {
    throw explain(e)
  }
}

/** Opens the uploaded original in a new tab; fetched as a blob because the endpoint needs the access token */
export async function openDocumentFile(documentId: string) {
  // Opened before the await so the popup blocker still sees the click
  const tab = window.open('', '_blank')
  try {
    const blob = await api.get<Blob>(
      `${DOCUMENTS}/${encodeURIComponent(documentId)}/file`,
      { responseType: 'blob' }
    )
    const url = URL.createObjectURL(blob)
    if (tab) tab.location.href = url
    else window.open(url, '_blank')
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  } catch (e) {
    tab?.close()
    throw e
  }
}

/** Retry the failed step now; effectiveFrom fills a missing effective date first */
export async function retryDocument(
  documentId: string,
  effectiveFrom?: string
) {
  if (isKnowledgeDemo) {
    const f = await fixtures()
    const d = f.mockDocuments.find((x) => x.id === documentId)
    if (!d?.failure) return
    const index = d.failure.kind === 'INDEX_FAILED'
    f.mockSummary[index ? 'indexFailed' : 'parseFailed'] -= 1
    f.mockSummary[index ? 'indexing' : 'parsing'] += 1
    delete d.failure
    return
  }
  if (effectiveFrom) await saveEffectiveFrom(documentId, effectiveFrom)
  const result = await indexDocument(documentId, 'retry-index')
  if (result.status === 'INDEX_FAILED')
    throw new Error(`Index vẫn lỗi: ${errorText(result.lastError)}`)
}

/* ── Kiểm tra phiên bản ── */
/** null = văn bản không có phiên bản cần so sánh */
export async function getVersionComparison(
  documentId: string,
  _signal?: AbortSignal
): Promise<VersionComparison | null> {
  if (isKnowledgeDemo) {
    const c = (await fixtures()).mockComparisons[documentId]
    return c ? structuredClone(c) : null
  }
  // Ingestion does not compare versions yet; the page then says there is nothing to compare
  return null
}

/** Rời hàng đợi Chờ duyệt: demo bớt số đếm và bỏ/chuyển văn bản trong fixtures */
async function leaveReviewDemo(
  documentId: string,
  nextStage: 'parse' | 'index' | null
) {
  const f = await fixtures()
  const i = f.mockDocuments.findIndex((d) => d.id === documentId)
  if (i < 0) return
  f.mockSummary.pending -= 1
  if (nextStage) {
    f.mockDocuments[i].stage = nextStage
    f.mockSummary[nextStage === 'parse' ? 'parsing' : 'indexing'] += 1
  } else f.mockDocuments.splice(i, 1)
}

/* ── Chi tiết văn bản ── */
/** null = không tìm thấy (demo); API trả 404 thành ApiError */
export async function getDocumentDetail(
  documentId: string,
  signal?: AbortSignal
): Promise<DocumentDetail | null> {
  if (isKnowledgeDemo) {
    const d = (await fixtures()).getMockDetail(documentId)
    const retired = retiredDemo.get(documentId)
    if (!d || !retired) return d
    const current = d.versions.find((v) => v.no === d.currentVersion)
    if (current) current.status = 'RETIRED'
    d.history.unshift({
      at: retired.at,
      actor: 'Bạn',
      text: `Ngừng sử dụng phiên bản ${d.currentVersion}: ${retired.reason}`,
    })
    return d
  }
  return toDocumentDetail(
    await preview(documentId, signal),
    useAuthStore.getState().user?.id
  )
}

/* ── Rà soát nội dung bóc tách ── */
/** null = văn bản chưa có nội dung bóc tách */
export async function getDocumentReview(
  documentId: string,
  signal?: AbortSignal
): Promise<DocumentReview | null> {
  if (isKnowledgeDemo) {
    const r = (await fixtures()).mockReviews[documentId]
    return r ? structuredClone(r) : null
  }
  return toDocumentReview(await preview(documentId, signal))
}

async function findUnitDemo(documentId: string, unitId: string) {
  const r = (await fixtures()).mockReviews[documentId]
  return r?.chapters
    .flatMap((c) => c.articles)
    .flatMap((a) => a.units)
    .find((u) => u.id === unitId)
}

/** Ticks many units in one call (a whole Điều or document); all or nothing on the server */
export async function markUnitsReviewed(documentId: string, unitIds: string[]) {
  if (isKnowledgeDemo) {
    for (const id of unitIds) {
      const u = await findUnitDemo(documentId, id)
      if (u) u.status = 'REVIEWED'
    }
    return
  }
  try {
    await api.post(
      `${DOCUMENTS}/${encodeURIComponent(documentId)}/reviewed-units/batch`,
      { unitIds }
    )
  } catch (e) {
    throw explain(e)
  }
}

export async function markUnitReviewed(documentId: string, unitId: string) {
  if (isKnowledgeDemo) {
    const u = await findUnitDemo(documentId, unitId)
    if (u) u.status = 'REVIEWED'
    return
  }
  try {
    // Kept in ingestion, so the checklist survives a reload and other admins see it
    await api.post(
      `${DOCUMENTS}/${encodeURIComponent(documentId)}/reviewed-units`,
      { unitId }
    )
  } catch (e) {
    throw explain(e)
  }
}

/** Sửa nội dung một đơn vị; sửa xong coi như đã rà soát */
export async function saveUnitText(
  documentId: string,
  unitId: string,
  text: string
) {
  if (isKnowledgeDemo) {
    const u = await findUnitDemo(documentId, unitId)
    if (u) Object.assign(u, { text, status: 'REVIEWED' })
    return
  }
  throw notConnected('sửa nội dung bóc tách')
}

/** Duyệt nội dung → chuyển sang bước Index */
export async function approveDocument(documentId: string, body?: ApproveInput) {
  if (isKnowledgeDemo) return leaveReviewDemo(documentId, 'index')
  // The review form edits the effective date, but approve takes no body
  if (body?.meta.effectiveAt)
    await saveEffectiveFrom(documentId, body.meta.effectiveAt)
  const result = await indexDocument(documentId, 'approve')
  // The approval is saved even when indexing fails; say so instead of reporting success
  if (result.status === 'INDEX_FAILED')
    throw new Error(`Đã duyệt nhưng index lỗi: ${errorText(result.lastError)}`)
}

export async function rejectDocument(documentId: string, reason: string) {
  if (isKnowledgeDemo) return leaveReviewDemo(documentId, null)
  try {
    await api.post(`${DOCUMENTS}/${encodeURIComponent(documentId)}/reject`, {
      reason,
    })
  } catch (e) {
    throw explain(e)
  }
}

/** REPROCESS_REQUIRED: send the version back to parsing; it must come back to review (BR-K08) */
export async function reprocessDocument(documentId: string, reason: string) {
  if (!reason.trim()) throw new Error('Vui lòng nhập lý do.')
  if (isKnowledgeDemo) return leaveReviewDemo(documentId, 'parse')
  await postWithReason(documentId, 'reprocess', reason)
}

// Demo only: documents retired in this browser session
const retiredDemo = new Map<string, { at: string; reason: string }>()

/** Stop using an indexed version; RAG no longer retrieves it (FR-054) */
export async function retireDocument(documentId: string, reason: string) {
  if (!reason.trim()) throw new Error('Vui lòng nhập lý do.')
  if (isKnowledgeDemo) {
    retiredDemo.set(documentId, { at: new Date().toISOString(), reason })
    return
  }
  await postWithReason(documentId, 'retire', reason)
}

/** Chấp nhận phiên bản mới, chuyển sang bước Bóc tách */
export async function continueVersionReview(documentId: string) {
  if (isKnowledgeDemo) return leaveReviewDemo(documentId, 'parse')
  throw notConnected('kiểm tra phiên bản')
}

export async function rejectVersion(documentId: string, _reason: string) {
  if (isKnowledgeDemo) return leaveReviewDemo(documentId, null)
  throw notConnected('kiểm tra phiên bản')
}

/* ── Tải lên ── */
// shortcut: uploads made in this tab only; read them from the API once ingestion lists past uploads
const sessionUploads: UploadResult[] = []

/** Kết quả các lần tải lên gần đây của người dùng, mới nhất trước */
export async function getUploads(): Promise<UploadResult[]> {
  if (isKnowledgeDemo) return structuredClone((await fixtures()).mockUploads)
  return [...sessionUploads]
}

/** onProgress nhận 0–100 theo số byte đã gửi */
export async function uploadDocument(
  file: File,
  meta: UploadMeta,
  onProgress: (percent: number) => void
) {
  if (isKnowledgeDemo) {
    onProgress(100)
    // MOCK: file mới luôn vào hàng đợi; BE mới biết trùng/phiên bản mới/lỗi bóc tách
    ;(await fixtures()).mockUploads.unshift({
      id: `up-${Date.now()}`,
      fileName: file.name,
      number: meta.number,
      result: 'QUEUED',
      documentId: null,
      uploadedAt: new Date().toISOString(),
    })
    return
  }
  const body = new FormData()
  body.append('file', file)
  body.append('documentNumber', meta.number)
  body.append('docType', meta.docType)
  body.append('issuingAuthority', meta.issuer)
  body.append('title', meta.title ?? '')
  if (meta.issuedAt) body.append('issuedDate', meta.issuedAt)
  if (meta.effectiveAt) body.append('effectiveFrom', meta.effectiveAt)
  const at = new Date().toISOString()
  try {
    // apiClient mặc định gửi JSON; FormData cần header multipart
    const res = await api.post<Envelope<UploadedDocumentDto>>(
      `${DOCUMENTS}/upload`,
      body,
      {
        headers: { 'Content-Type': 'multipart/form-data' },
        // A 20 MB file on a slow line outlasts the default 15 s timeout
        timeout: 120_000,
        onUploadProgress: (e) =>
          e.total && onProgress(Math.round((e.loaded / e.total) * 100)),
      }
    )
    sessionUploads.unshift(uploadedResult(file.name, res.data))
  } catch (e) {
    const rejected =
      e instanceof ApiError
        ? rejectedResult(file.name, meta.number, e.code, at)
        : null
    if (!rejected) throw explain(e)
    sessionUploads.unshift(rejected)
  }
}
