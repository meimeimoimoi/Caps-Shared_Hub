import type { SchemaField } from '@/features/drafting/types'
import type { TEMPLATE_STATUS } from '../constants'

/** Một phiên bản đã phát hành; không sửa được, muốn đổi phải tạo phiên bản mới (BR-D22) */
export interface ManagedTemplateVersion {
  revision?: string
  checking?: boolean
  fieldSchema?: unknown
  legalMetadata?: TemplateLegalMetadata
  proposal?: TemplateProposal | null
  /** Trùng id TemplateVersion phía soạn nháp, khớp khu soạn nháp */
  id: string
  version: number
  /** Only set by the API, which also returns drafts and replaced versions */
  status?:
    'PENDING_APPROVAL' | 'REJECTED' | 'DRAFT' | 'PUBLISHED' | 'DEPRECATED'
  publishedAt: string
  publishedBy: string
  changelog: string
  /** File mẫu văn bản (.docx) đã tải lên cho phiên bản này */
  fileName: string
  /** The server holds a sample .docx for this version (API mode only) */
  hasFile?: boolean
  fields: SchemaField[]
  /** Tax year this version's form applies to; users draft only that year from it */
  taxYear?: number
  /** Số bản nháp đang ghim phiên bản này */
  workspaces: number
}

export interface ManagedTemplate {
  id: string
  /** Unique code the server matches templates by, e.g. 03/TNDN */
  code?: string
  title: string
  /** Mô tả người dùng thấy khi chọn mẫu */
  description: string
  category: string
  /** INACTIVE = người dùng không tạo được bản nháp mới (BR-D01) */
  status: keyof typeof TEMPLATE_STATUS
  /** A newer draft waits to be published while users keep the published version */
  draftPending?: boolean
  /** Mới nhất trước; phần tử đầu là phiên bản đang phát hành */
  versions: ManagedTemplateVersion[]
  history: { at: string; actor: string; text: string }[]
}

/** Professional configuration kept with one version until approval. */
export interface TemplateProposal {
  name: string
  description: string | null
  expertFields: string[]
  requiresChecklist: boolean | null
  items:
    | import('@/features/review-checklists/api/reviewChecklistApi').ChecklistItem[]
    | null
  /** A booking says first filing or Nth supplement; null on versions saved before the choice (they ask) */
  asksFiling?: boolean | null
  rejectionReason?: string | null
  submittedAt?: string
  submittedBy?: string
}

export interface NewTemplateInput {
  expectedRevision?: string
  expertFields?: string[]
  requiresChecklist?: boolean | null
  items?: TemplateProposal['items']
  asksFiling?: boolean
  /** Tên file mẫu; file gửi riêng qua multipart */
  fileName: string
  /** Saving again with the same code adds a version to that template */
  code: string
  title: string
  description: string
  category: string
  changelog: string
  /** Tax year the form applies to; documents drafted from this version cover that year */
  taxYear: number
  fields: SchemaField[]
  /** What the AI is told about the form; workflow checks each trigger against the fields */
  legalMetadata?: TemplateLegalMetadata
}

/** A template version's legal setting for AI drafting (workflow `legal_metadata`) */
export interface TemplateLegalMetadata {
  purpose?: string
  topics?: string[]
  anchorDocuments?: string[]
  guidanceUrl?: string
  /** `when` compares fields, e.g. `c3a > 0` or `lien_ket == 'Có'`; a met one warns that an expert should review */
  expertReviewTriggers?: { when: string; message: string }[]
}
