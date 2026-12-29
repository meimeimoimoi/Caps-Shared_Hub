import type { CollectionRun } from '../types'

/** A crawl job as ingestion returns it (GET /api/v1/knowledge/crawl-jobs) */
export interface CrawlJobDto {
  id: string
  triggerType: string
  triggeredBy: string | null
  status: 'RUNNING' | 'SUCCEEDED' | 'FAILED'
  docsFound: number
  detail: {
    /** What the admin asked for (TriggerCrawlHandler) */
    request?: {
      sources?: string[]
      topN?: number | null
      all?: boolean
      keywordSet?: boolean
      vbplDocumentIds?: string[] | null
      searchCount?: number | null
    }
    progress?: {
      stage?: string
      done?: number
      total?: number | null
      message?: string | null
      updatedAt?: string
    }
    /** One entry per stage run, oldest first (ingestion keeps the newest 50) */
    progressLog?: {
      stage: string
      done?: number
      total?: number | null
      message?: string | null
      startedAt: string
      updatedAt: string
    }[]
    result?: {
      error?: string
      /** Set when an admin cancelled the run */
      cancelledBy?: string
      documents?: {
        documentNumber: string
        parseStatus: string
        imported?: boolean
        documentId?: string
        /** The worker could not retrieve or extract this document. */
        skipped?: string[]
      }[]
    } | null
  } | null
  startedAt: string
  finishedAt: string | null
}

// Milestones the crawler worker reports (ReportCrawlProgressRequest.Stage)
export const STAGE: Record<string, string> = {
  SEARCHING: 'Đang tìm văn bản',
  DETAILS: 'Đang lấy chi tiết',
  RELATIONS: 'Đang lấy quan hệ sửa đổi',
  EXPORTING: 'Đang bóc tách',
  POSTING: 'Đang đưa vào hàng đợi',
}

/** Turns the worker's raw error (exception text) into a message for the admin; details stay in worker logs */
export function crawlErrorText(raw?: string | null): string {
  const text = raw ?? ''
  if (text === 'VBPL_OUT_OF_SCOPE')
    return 'Các văn bản đã chọn đều ngoài phạm vi thuế TNDN. Không có văn bản nào được đưa vào hàng đợi duyệt.'
  if (text === 'VBPL_SELECTION_EMPTY')
    return 'Không lấy được nội dung các văn bản đã chọn. Kiểm tra bản gốc trên VBPL rồi thử lại.'
  if (/No result from the crawler worker/i.test(text))
    return 'Trình thu thập không phản hồi. Lượt chạy đã bị đánh dấu thất bại, vui lòng chạy lại.'
  if (/stopped during the crawl/i.test(text))
    return 'Trình thu thập bị dừng giữa chừng. Vui lòng chạy lại.'
  if (/playwright|BrowserType|Executable doesn't exist/i.test(text))
    return 'Trình thu thập chưa sẵn sàng (thiếu trình duyệt). Vui lòng liên hệ kỹ thuật.'
  if (/timeout|timed out/i.test(text))
    return 'Nguồn dữ liệu phản hồi quá chậm. Vui lòng thử lại sau.'
  if (/connection|HTTPError|\b5\d\d\b|resolve/i.test(text))
    return 'Không kết nối được tới nguồn dữ liệu. Vui lòng thử lại sau.'
  return 'Thu thập thất bại do lỗi hệ thống. Vui lòng thử lại hoặc liên hệ kỹ thuật.'
}

/** One row of the crawl history; a document already stored (same file) counts as unchanged */
export function toCollectionRun(job: CrawlJobDto): CollectionRun {
  const docs = job.detail?.result?.documents ?? []
  const progress = job.detail?.progress
  const steps =
    progress?.total != null ? `${progress.done ?? 0}/${progress.total}` : ''
  const note =
    job.status === 'RUNNING'
      ? progress?.stage
        ? `${STAGE[progress.stage] ?? progress.stage} ${steps}`.trim()
        : undefined
      : job.status === 'FAILED'
        ? crawlErrorText(job.detail?.result?.error)
        : undefined
  return {
    id: job.id,
    at: job.startedAt,
    trigger: job.triggerType === 'MANUAL' ? 'MANUAL' : 'SCHEDULED',
    status: job.status,
    note,
    newDocs: docs.filter((d) => d.imported).length,
    unchanged: docs.filter((d) => !d.imported && !d.skipped).length,
    errors: docs.filter((d) => !d.skipped && d.parseStatus !== 'PARSED').length,
  }
}

/** Result text of a run, shared by the sources page and the dashboard */
export function runResult(r: CollectionRun) {
  if (r.status === 'RUNNING')
    return r.note ? `Đang chạy · ${r.note}` : 'Đang chạy'
  if (r.status === 'FAILED') return 'Thất bại'
  const versions =
    r.newVersions === undefined ? '' : ` · ${r.newVersions} phiên bản mới`
  return `${r.newDocs} văn bản mới${versions} · ${r.unchanged} không đổi`
}
