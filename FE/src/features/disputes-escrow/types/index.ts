import type { ESCROW_STATUS } from '@/lib/constants'
import type { HistoryEntry } from '@/features/expert-vetting/types'
import type { DisputeOutcome, TerminationReason } from '../constants'

export interface Escrow {
  caseId: string
  client: string
  expert: string
  amount: number // VND
  status: keyof typeof ESCROW_STATUS
  /** Chỉ có khi hoàn tiền do chấm dứt hồ sơ */
  termination?: TerminationReason
  /** Hạn quyết định / tự xác nhận, hoặc ngày hoàn tất */
  nextAt: string
  /** i18n key naming nextAt when it is not the status's usual one */
  nextLabel?: 'escrow.nextLabel.respond' | 'escrow.nextLabel.deliver'
  /** Lúc Client thanh toán vào Escrow */
  paidAt: string
  /** Mã giao dịch PayOS, dùng để đối soát */
  payosRef: string
  /** Tài khoản nhận chi trả của chuyên gia, đã che số */
  payoutAccount: string
  /** Tài khoản nhận hoàn của Client (đã che số); chỉ có với khoản phải hoàn */
  refundAccount?: string
  /** Mã giao dịch ngân hàng của lần hoàn, nhập khi đánh dấu đã hoàn */
  refundRef?: string
  /** Chỉ có khi PAYOUT_FAILED / REFUND_FAILED. retryable = false: thử lại vô ích tới khi sửa thông tin nhận tiền */
  failure?: { reason: string; retryable: boolean }
  /** Billing's settled split (VND); null while the fee is held. Absent in demo data, which estimates it */
  split?: { client: number; expert: number; platform: number } | null
  history: HistoryEntry[]
}

export interface DisputeDecisionInput {
  outcome: DisputeOutcome
  reason: string
}

/** Một đoạn văn bản bằng chứng; `change` là phần bị xóa (bản nháp) hoặc được thêm (bản sửa) */
export interface EvidenceExcerpt {
  label: string
  text: string
  change: string
}

/** DELIVERY_ISSUE: the case is DISPUTED. USER_NON_RESPONSE_CHALLENGE: the case stays TERMINATED. */
export type DisputeKind = 'DELIVERY_ISSUE' | 'USER_NON_RESPONSE_CHALLENGE'

/** VND each party receives from one dispute decision */
export interface DisputeSplit {
  client: number
  expert: number
  platform: number
}

export interface Dispute {
  assignedToMe?: boolean
  id: string // review case under dispute
  /** Short form of the id for display; the server id is a UUID */
  code?: string
  kind: DisputeKind
  /** The server sends no title or party names yet; the demo fixtures do */
  title?: string
  client?: string
  /** The client's account id: tells the arbiter which files are the client's */
  clientUserId?: string
  /** The uploaded document's name (null: a draft written in the app; undefined: unknown) */
  sourceFileName?: string | null
  expert?: string
  /** The expert profile id: finds the expert's email on the admin expert list */
  expertProfileId?: string
  /** Server deadline; when set it replaces the 48-hour rule computed here */
  decideBy?: string
  /** Fee held for the case (VND) and the platform fee frozen at booking */
  fee?: number
  platformFeePct?: number
  /** What each decision pays, computed by the server from the rules frozen at booking (open disputes only) */
  ifUpheld?: DisputeSplit
  ifRejected?: DisputeSplit
  /** The expert's reply to the complaint */
  expertStatement?: string
  /** End of the expert's statement window; the admin cannot decide before it without a statement */
  statementDueBy?: string
  /** The expert's delivered summary, to weigh against the complaint */
  reviewSummary?: string
  /** Căn cứ khiếu nại của Client */
  ground: string
  openedAt: string
  /** Set once when escalated to a professional reviewer; extends the deadline by 48 hours */
  escalatedAt?: string
  /** Có giá trị = đã ra quyết định trọng tài */
  resolvedAt?: string
  /** Draft versus revision excerpts; a USER_NON_RESPONSE challenge has none */
  evidence?: {
    draft: EvidenceExcerpt
    revision: EvidenceExcerpt
    note: string
  }
  complaint: {
    issue: string
    description: string
    attachment?: string
  }
  history: HistoryEntry[]
}
