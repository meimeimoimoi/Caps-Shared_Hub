export type Citation = {
  id: string
  /** Document title and legal location, e.g. "96/2015/TT-BTC, Article 4" */
  source: string
  excerpt: string
  docNumber?: string
  docTitle?: string
  article?: string | null
  clause?: string | null
  point?: string | null
  effectiveFrom?: string | null
  effectiveTo?: string | null
}

export type SuggestedActionType =
  | 'TRANSFER_TO_DRAFT'
  | 'PROVIDE_TAX_PERIOD'
  | 'CONTACT_EXPERT'
  | 'CONFIGURE_TAX_PROFILE'

export type SuggestedAction = {
  type: SuggestedActionType
  label: string
  metadata?: Record<string, unknown> | null
}

export type ChatAttachmentInput = {
  fileName: string
  contentType: string | null
  contentBase64: string
}

export type PendingChatAttachment = ChatAttachmentInput & {
  id: string
  sizeBytes: number
}

export type ChatMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
  /** Present on assistant replies; empty array means no cited sources */
  citations?: Citation[]
  periodStart?: string | null
  periodEnd?: string | null
  scopeResult?: string | null
  answerStatus?:
    | 'ANSWERED'
    | 'NEED_CLARIFICATION'
    | 'REJECTED'
    | string
    | null
  suggestedActions?: SuggestedAction[]
  createdAt?: string
}

export type Conversation = {
  id: string
  title: string
  /** ISO timestamp of the latest activity; used for grouping Today / Previous 7 days / Older */
  updatedAt: string
}

export type AssistantAnswer = {
  content: string
  citations: Citation[]
}

export type TransferDraftContext = {
  conversationId: string
  sourceMessageId: string
  suggestedTitle: string
  periodStart: string | null
  periodEnd: string | null
  citations: Citation[]
  initialDataJson: string
}

export type RevenueTier = 'UNDER_3B' | 'FROM_3B_TO_50B' | 'OVER_50B'

export type UserTaxProfile = {
  defaultPeriodStart: string | null
  defaultPeriodEnd: string | null
  revenueTier: RevenueTier | null
  businessSector: string | null
  updatedAt: string | null
}

export type UpdateUserTaxProfileInput = {
  defaultPeriodStart: string | null
  defaultPeriodEnd: string | null
  revenueTier: RevenueTier | null
  businessSector: string | null
}

export type PeriodOverride = {
  periodStart: string
  periodEnd: string
} | null

/** Reasons a user can pick when reporting a wrong AI answer; OTHER needs their own note. */
export const ANSWER_REPORT_REASONS = [
  'OUTDATED_LAW',
  'CITATION_MISMATCH',
  'NO_BASIS',
  'WRONG_FIGURE',
  'OFF_TOPIC',
  'CONTRADICTION',
  'OTHER',
] as const

export type AnswerReportReason = (typeof ANSWER_REPORT_REASONS)[number]

export type AnswerReportInput = {
  reason: AnswerReportReason
  reasonNote?: string
  /** Zero-based index of the wrong citation */
  citationIndex?: number
  quotedText?: string
  suggestedSource?: string
}
