import type { AnswerReportReason } from '@/features/ai-assistant/types'

export type ChatReportStatus = 'OPEN' | 'CONFIRMED' | 'NOT_AN_ERROR'

export type ReportedCitation = {
  docNumber: string
  docTitle: string
  article: string | null
  clause: string | null
  point: string | null
  text: string | null
}

/** A user's report about a wrong AI answer, as listed in the admin queue */
export type ChatReportSummary = {
  id: string
  messageId: string
  conversationId: string
  reporterUserId: string
  reason: AnswerReportReason
  reasonNote: string | null
  /** Zero-based index of the citation the user marked as wrong */
  citationIndex: number | null
  quotedText: string | null
  status: ChatReportStatus
  createdAt: string
  resolvedAt: string | null
}

/** One chat message as it was when the report was made */
export type ChatReportSnapshotMessage = {
  id: string
  sender: 'USER' | 'AI'
  content: string
  citations: ReportedCitation[] | null
  createdAt: string
}

export type ChatReportDetail = {
  report: ChatReportSummary
  suggestedSource: string | null
  resolvedBy: string | null
  adminReply: string | null
  snapshot: ChatReportSnapshotMessage[]
}
