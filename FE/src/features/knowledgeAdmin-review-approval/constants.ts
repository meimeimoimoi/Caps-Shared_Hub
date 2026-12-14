import { DEFAULT_PAGE_SIZE } from '../../lib/pagination.ts'
import type { CollectionDocument } from './api/knowledgeApi'

/* Các bước của quy trình kho tri thức; bấm một bước để lọc bảng văn bản */
export const PIPELINE = [
  { key: 'collect', label: 'Thu thập', heading: 'Văn bản đã thu thập' },
  { key: 'parse', label: 'Bóc tách', heading: 'Đang bóc tách' },
  { key: 'review', label: 'Chờ duyệt', heading: 'Chờ bạn rà soát' },
  { key: 'index', label: 'Lập chỉ mục', heading: 'Đang lập chỉ mục' },
  { key: 'indexed', label: 'Đã lập chỉ mục', heading: 'Đã lập chỉ mục' },
] as const
export type PipelineStage = (typeof PIPELINE)[number]['key']
/** Bộ lọc bảng hàng đợi: 1 bước quy trình, hoặc 'failed' = văn bản lỗi ở bất kỳ bước nào */
export type QueueFilter = PipelineStage | 'failed'

export const SOURCE_LABEL = {
  UPLOAD: 'Tải lên',
  CRAWL: 'Thu thập tự động',
} as const

export const CHANGE_LABEL = {
  MODIFIED: 'Sửa',
  ADDED: 'Thêm',
  REMOVED: 'Bỏ',
} as const

/* Trạng thái từng Điều/Khoản/Điểm khi rà soát */
export const UNIT_STATUS = {
  REVIEWED: { short: 'Đã rà soát', legend: 'Đã rà soát' },
  AUTO: { short: 'Tự động', legend: 'Bóc tách tự động, chưa rà soát' },
  WARNING: { short: 'Cần kiểm tra', legend: 'Cần kiểm tra' },
} as const

/* Checklist đối chiếu với bản gốc; đủ hết mới được duyệt */
export const CROSSCHECK = {
  STRUCTURE: {
    label: 'Cấu trúc',
    hint: 'Đủ số Điều; không thiếu, trùng Khoản, Điểm; điểm a), b), c) đúng Khoản',
  },
  CONTENT: {
    label: 'Nội dung',
    hint: 'Không mất chữ, lỗi ký tự, lẫn đầu trang hoặc chân trang',
  },
  FIGURES: {
    label: 'Số liệu quan trọng',
    hint: 'Thuế suất, tỷ lệ, thời hạn khớp bản gốc',
  },
  METADATA: {
    label: 'Thông tin văn bản',
    hint: 'Số hiệu, loại, ngày ban hành, hiệu lực',
  },
  RELATIONS: {
    label: 'Quan hệ văn bản',
    hint: 'Văn bản gốc bị sửa đổi và các Điều bị tác động',
  },
} as const
export type CrosscheckKey = keyof typeof CROSSCHECK

/* Kết quả hệ thống kiểm tra một file vừa tải lên → nhãn + việc người dùng cần làm */
export const UPLOAD_RESULT = {
  QUEUED: {
    label: 'Đã vào hàng đợi',
    tone: 'neutral',
    todo: 'Chưa có trong kho. Bóc tách xong, chờ duyệt.',
  },
  NEW_VERSION: {
    label: 'Phiên bản mới',
    tone: 'accent',
    todo: 'Đã có số hiệu, nội dung khác. Kiểm tra lại số hiệu và ngày hiệu lực bạn đã nhập.',
  },
  DUPLICATE: {
    label: 'Trùng hoàn toàn',
    tone: 'neutral',
    todo: 'Cùng số hiệu, cùng nội dung. Hệ thống dừng, không lưu gì.',
  },
  PARSE_FAILED: {
    label: 'Lỗi bóc tách',
    tone: 'danger',
    todo: 'Không bóc tách được: bản scan mờ, sai font hoặc mất trang. Sửa file rồi tải lại.',
  },
  FILE_INVALID: {
    label: 'Lỗi file',
    tone: 'danger',
    todo: 'Sai định dạng. Chỉ nhận PDF hoặc DOCX.',
  },
} as const

export const DOC_TYPES = [
  'Luật',
  'Nghị định',
  'Thông tư',
  'Quyết định',
  'VB hợp nhất',
] as const

/** INDEX_FAILED retries automatically up to 3 times, after 5, 15 and 45 minutes (knowledge.index_retry_limit) */
export const INDEX_RETRY_LIMIT = 3

// ponytail: ngưỡng chờ rà soát do FE tạm đặt; đổi khi nhóm chốt SLA duyệt văn bản
export const REVIEW_SLA_DAYS = 7

/** Every ingestion status, for the store filter and rows past the pipeline */
export const STORE_STATUS: Record<string, string> = {
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đang lập chỉ mục',
  INDEX_FAILED: 'Lỗi lập chỉ mục',
  INDEXED: 'Đã lập chỉ mục',
  REJECTED: 'Từ chối',
  EXPIRED: 'Hết hiệu lực',
  REVOKED: 'Bị thu hồi',
  ARCHIVED: 'Lưu trữ',
}

export const DOCUMENT_PAGE_SIZE = DEFAULT_PAGE_SIZE

/** Lifecycle statuses an indexed document can be moved to */
export const LIFECYCLE_STATUSES = [
  'INDEXED',
  'EXPIRED',
  'REVOKED',
  'ARCHIVED',
] as const

/** Shown before deleting vectors that have no stored version */
export const ORPHAN_DELETE_DESCRIPTION =
  'Nội dung tra cứu AI này chưa liên kết với bản ghi trong kho văn bản và sẽ bị xóa vĩnh viễn. AI sẽ không thể tra cứu nội dung này. Muốn sử dụng lại, bạn cần nạp lại văn bản.'

export const collectionLabel = (d: CollectionDocument) =>
  d.documentNumber ?? d.knowledgeDocumentId

/** The year in a document number ("89/2026/TT-BTC" → "2026"), or '' when it has none */
export const yearOf = (d: Pick<CollectionDocument, 'documentNumber'>) =>
  /\/((?:19|20)\d{2})\//.exec(d.documentNumber ?? '')?.[1] ?? ''

// The code after the last slash names the kind: "89/2026/TT-BTC", "05/VBHN-BTC", "218/2013/NĐ-CP"
const NUMBER_KINDS: Record<string, string> = {
  VBHN: 'VB hợp nhất',
  TTLT: 'Thông tư liên tịch',
  TT: 'Thông tư',
  NĐ: 'Nghị định',
  QĐ: 'Quyết định',
  NQ: 'Nghị quyết',
  CT: 'Chỉ thị',
}
/** Kinds in the order a filter lists them */
export const DOC_TYPE_ORDER = [
  'Luật',
  'Nghị quyết',
  'Nghị định',
  'Thông tư',
  'Thông tư liên tịch',
  'Quyết định',
  'VB hợp nhất',
  'Chỉ thị',
  'Khác',
]

/**
 * A document's kind from its number; a National Assembly number ("67/2025/QH15") is a law unless its
 * title says resolution. shortcut: read from the number, ask the server for doc_type if numbers prove unreliable
 */
export const docTypeOf = (
  d: Pick<CollectionDocument, 'documentNumber' | 'title'>
) => {
  const code = (d.documentNumber ?? '').split('/').at(-1) ?? ''
  if (/^QH\d*$/i.test(code))
    return /^nghị quyết/i.test(d.title ?? '') ? 'Nghị quyết' : 'Luật'
  const head = code
    .split('-')[0]
    .toUpperCase()
    .replace('ND', 'NĐ')
    .replace('QD', 'QĐ')
  return NUMBER_KINDS[head] ?? 'Khác'
}

/** Match the calm canvas and softly outlined panels used by case acceptance. */
export const KNOWLEDGE_WORKSPACE_CLASS =
  "bg-desk-2 [&_main]:mx-auto [&_main]:max-w-[1440px] [&_main]:text-sm [&_main_.paper]:rounded-xl [&_main_.paper]:border [&_main_.paper]:border-border-subtle [&_main_.paper]:shadow-none [&_main_h2]:font-sans [&_main_h2]:text-lg [&_main_h2]:leading-snug [&_main_h3]:font-sans"
