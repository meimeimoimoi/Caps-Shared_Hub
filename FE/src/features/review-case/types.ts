import type { SchemaField } from '@/features/drafting/types'
import type { CaseDossier } from '@/features/review-checklists/dossier'
import type { CASE_STATUS } from '@/lib/constants'
import type { SettlementRule } from './settlement'

export type CaseStatus = keyof typeof CASE_STATUS
export type TaskCode = 'T1' | 'T2' | 'T3' | 'T4' | 'T5' | 'T6'
export type Actor = 'USER' | 'EXPERT' | 'SYSTEM' | 'ADMIN'

/** Reason a TERMINATED case stopped; kept apart from the settlement (BR-M12). */
export type TerminationReason = Extract<
  SettlementRule,
  'USER_NON_RESPONSE' | 'USER_CANCELLED' | 'EXPERT_ABANDON' | 'SYSTEM_ERROR'
>

/** Review package locked when the request is sent (BR-M05); newer User versions do not replace it. */
export interface ReviewPackage {
  version: string
  lockedAt: string
  aiDraft: string
  snapshot: string
  template: string
  citations: number
  documents: string[]
}

export interface Citation {
  ref: string
  note: string
}

export type ReviewResult =
  | {
      outcome: 'VERIFIED'
      /** Absent until the documents API can store the expert's revision */
      verifiedVersion?: string
      conclusion: string
      notes: Citation[]
      deliveredAt: string
    }
  | {
      outcome: 'CANNOT_VERIFY'
      summary: string
      rationale: string
      findings: Citation[]
      deliveredAt: string
    }

/** DELIVERY_ISSUE moves the case to DISPUTED; a USER_NON_RESPONSE challenge leaves it TERMINATED. */
export type DisputeKind = 'DELIVERY_ISSUE' | 'USER_NON_RESPONSE_CHALLENGE'

/** What the client gets back in each case, in VND (GET /review-cases/{id} → clientTerms; the expert gets null). */
export interface ClientTerms {
  latePenaltyHours: number
  lateCancelHours: number
  noResponseDays: number
  lateRefund: number
  noDeliveryRefund: number
  noResponseRefund: number
  /** Back if the client accepts the delivery as it stands: the late refund, or 0 */
  acceptRefund: number
  disputeRefund: number
  /** Before booking only: the latest result time on the normal path, if paid now */
  dueBy?: string | null
  /** Before booking only: dueBy plus every delay the client causes or agrees to */
  latestBy?: string | null
}

/** What the expert receives in each case, in VND (GET /review-cases/{id} → expertTerms; the client gets null). */
export interface ExpertTerms {
  latePenaltyHours: number
  lateCancelHours: number
  noResponseDays: number
  payout: number
  latePayout: number
  noResponsePayout: number
  /** Paid if the admin upholds the client's dispute (0 under contracts before 1.4) */
  disputePayout: number
}

export interface ReviewCase {
  id: string
  /** Short code shown for a real case, whose id is a UUID */
  code?: string
  /** Comes from the API; the demo's steps that the API does not have are hidden */
  live?: boolean
  clientTerms?: ClientTerms
  problemDescription?: string
  expectedOutcome?: string | null
  declineReason?: string
  /** An admin closed the case of a locked expert */
  expertLocked?: boolean
  /** The client stopped the case after the expert lost a field it needs */
  fieldRevoked?: boolean
  /** The expert gave up the case after accepting it */
  expertWithdrew?: boolean
  /** The client may rate the expert: same cases as a compensation claim (ReviewCase.Rate) */
  ratable?: boolean
  /** The expert handed the case back without fault: the listed reason and their details */
  expertReturned?: { code: string; detail: string }
  /** What a new request needs to book the same expert again with the same document (live cases) */
  rebook?: {
    expertId: string
    service?: string
    document: string
    draftVersion: string
  }
  title: string
  status: CaseStatus
  expert: { name: string; initials: string; color: string; role: string }
  serviceName: string
  slaDays: number
  amount: number
  requestedAt: string
  package?: ReviewPackage
  due?: {
    response?: string
    payment?: string
    start?: string
    delivery?: string
    /** Grace period after the delivery deadline, before EXPERT_ABANDON */
    grace?: string
    info?: string
    acceptance?: string
    /** When the expert must have answered the fix request */
    fix?: string
    /** Window to challenge a USER_NON_RESPONSE termination */
    challenge?: string
  }
  /** Flag on an IN_REVIEW case past its delivery deadline; not a status */
  overdue?: boolean
  termination?: TerminationReason
  tasks: TaskCode[] // các nhiệm vụ Expert đã hoàn thành
  infoRequest?: {
    message: string
    /** Fixture-only checklist; the API sends the question as one message */
    items?: string[]
    sentAt: string
    response?: string
  }
  result?: ReviewResult
  /** The client may still send the result back once */
  fixAvailable?: boolean
  fixRequest?: FixRequestDto
  dispute?: {
    kind: DisputeKind
    issue?: IssueCode
    description: string
    openedAt: string
    /** Past the admin's decision deadline with no decision yet */
    decisionLate?: boolean
    /** When the admin decides by; absent in the demo data */
    decideBy?: string
    /** Evidence closes then, unless the admin extended */
    statementDueBy?: string
    expertStatement?: string | null
    expertStatementAt?: string | null
    extended?: boolean
    extensionReason?: string | null
    decision?: {
      outcome: Extract<SettlementRule, `RESOLVE_${string}`>
      reason: string
      decidedBy: string
      decidedAt: string
    }
  }
  settlement?: {
    rule: SettlementRule
    settledAt: string
    ref: string
    /** Amounts settled by the backend; when present they replace the policy estimate */
    amounts?: SettlementAmounts
  }
  rating?: { stars: number; comment: string; at: string }
  timeline: {
    at: string
    actor: Actor
    event: TimelineEvent
    /** On the booking entry: the service contract version agreed to */
    contractVersion?: string
  }[]
  updatedAt?: string
}

/** The viewer's own part of the final split, in VND: the client's refund or the expert's payout, the other null. */
export interface SettlementAmounts {
  clientRefund: number | null
  expertAmount: number | null
  /** Rule behind the split (ReviewCase.RefundReason); null for a normal completion */
  refundReason?: string | null
  /** When the case reached its last status; only the case detail fills it */
  settledAt?: string | null
}

/** A question the expert asked and the client's answer (GET /review-cases/{id} → infoRequests). */
export interface InfoRequestDto {
  id: string
  message: string
  dueAt: string
  // CLOSED: the case ended while the question waited, no one at fault
  status: 'OPEN' | 'ANSWERED' | 'EXPIRED' | 'CLOSED'
  response: string | null
  respondedAt: string | null
  createdAt: string
}

/** One error the client listed when sending the result back; fixed is null until the expert answers. */
export interface FixItemDto {
  error: string
  fixed: boolean | null
  reply: string | null
}

/** The client's one fix request. */
export interface FixRequestDto {
  items: FixItemDto[]
  requestedAt: string
  dueAt: string
  answeredAt: string | null
}

/** One locked version of the case's document, as it was sent. */
export interface CaseVersionDto {
  /** The client's original, the expert's first result, or the result after the fix request */
  kind: 'ORIGINAL' | 'DELIVERY' | 'FIXED'
  createdAt: string
  fileName: string | null
  content: Record<string, unknown> | null
  result: 'VERIFIED' | 'CANNOT_VERIFY' | null
  summary: string | null
  cannotVerifyReason: string | null
  citations: string[]
  contentHash: string
  /** Null when this version cannot be checked again */
  hashMatches: boolean | null
}

export interface CaseEvidenceDto {
  versions: CaseVersionDto[]
  fix: FixRequestDto | null
  steps: {
    fromStatus: string | null
    toStatus: string
    actor: 'CLIENT' | 'EXPERT' | 'ADMIN' | 'SYSTEM'
    note: string | null
    at: string
  }[]
  fileOpens: { role: 'CLIENT' | 'EXPERT'; fileName: string; openedAt: string }[]
}

export type ClaimStatus =
  'SUBMITTED' | 'REJECTED' | 'AWAITING_EXPERT' | 'NEGOTIATING' | 'CLOSED'

/** A compensation claim of a case that ended; amounts in VND. */
export interface ClaimDto {
  id: string
  status: ClaimStatus
  description: string
  fineAmount: number
  lateInterestAmount: number
  fixingCostAmount: number
  documentId: string
  documentName: string
  submittedAt: string
  /** While the papers wait: when the admin should have checked them (2 working days) */
  checkDueBy?: string | null
  /** On a refused claim: false once the case used all its refusals */
  canSendAgain?: boolean | null
  checkNote: string | null
  replyDueBy: string | null
  expertReply: string | null
  secondOpinion: string | null
  negotiateBy: string | null
  /** Once closed: false means mediation or court, outside the platform */
  agreed: boolean | null
  outcomeNote: string | null
  /** From AdminClaimDto: the same client's claims on other cases, so one damage is not paid twice */
  others?: AdminClaimDto[] | null
}

export interface AdminClaimDto {
  reviewCaseId: string
  requesterEmail: string | null
  requesterUserId: string
  expertUserId: string
  fee: number
  claim: ClaimDto
  /** The same client's claims on other cases; only the admin's detail has them */
  others?: AdminClaimDto[] | null
}

/** A complaint about a delivery (GET /review-cases/{id}/dispute). */
export interface DisputeDto {
  id: string
  reason: string
  description: string
  status: 'OPEN' | 'RESOLVED' | 'WITHDRAWN'
  openedAt: string
  decideBy: string
  /** The admin used the one extension; decideBy is the extended deadline */
  extended: boolean
  /** Why the admin needs more time; both parties read it */
  extensionReason?: string | null
  expertStatement: string | null
  expertStatementAt: string | null
  /** The expert explains before then; the admin waits for it unless the statement came earlier */
  statementDueBy: string
  refundPct: number | null
  resolutionNote: string | null
  closedAt: string | null
}

/** An open dispute in the admin queue. */
export interface AdminDisputeDto {
  reviewCaseId: string
  /** Only admins see it; the expert never learns the client's contact. */
  requesterEmail: string | null
  expertProfileId: string
  fee: number
  platformFeePct: number
  result: string | null
  reviewSummary: string | null
  overdue: boolean
  dispute: DisputeDto
}

/** A file added to a case. */
export interface AttachmentDto {
  id: string
  fileName: string
  contentType: string
  sizeBytes: number
  uploadedBy: string
  uploadedAt: string
  /** The checklist paper this file was sent as with the booking; null for a file added later */
  paperName?: string | null
  /** The client's answer file not sent yet: they may remove it, the expert does not see it */
  draft?: boolean
}

/** A review case as the workflow API returns it (ReviewCaseResponse). */
export interface ReviewCaseDto {
  id: string
  status: string
  result: 'VERIFIED' | 'CANNOT_VERIFY' | null
  reviewSummary: string | null
  cannotVerifyReason: string | null
  /** Legal basis the expert relied on, one reference per entry. */
  citations: string[]
  /** The AI draft under review (detail only; null for uploaded files). */
  sourceContent: Record<string, unknown> | null
  /** Name of the file the client uploaded for review; null for a draft written in the app */
  sourceFileName?: string | null
  canOpenFiles?: boolean | null
  /** The draft's template fields (detail only; null for an upload or a draft without a template version) */
  sourceFields?: DraftField[] | null
  /** The template version those fields come from, whose Word layout the expert types into */
  sourceTemplateVersionId?: string | null
  /** The expert's edited copy of that draft, once delivered. */
  revisedContent: Record<string, unknown> | null
  declineReason: string | null
  /** Only for the client: the expert lost a field this case needs, so they may stop it with a full refund */
  expertFieldRevoked?: boolean | null
  /** Each time the expert pressed "Lưu nháp" */
  draftSavedAt?: string[] | null
  /** Only for the client, once the case closed: the expert's revised version, downloadable as a Word file */
  resultVersionId?: string | null
  documentId: string
  sourceVersionId: string
  expertProfileId: string
  requesterUserId: string
  serviceCode: string | null
  fee: number
  turnaroundHours: number
  problemDescription: string
  expectedOutcome: string | null
  paymentDeadline: string | null
  responseDeadline: string | null
  deliveryDeadline: string | null
  acceptanceDeadline: string | null
  /** When each step really happened; null until it does */
  paidAt: string | null
  acceptedAt: string | null
  deliveredAt: string | null
  rating: number | null
  ratingComment: string | null
  ratedAt: string | null
  /** Null while the case runs or when nothing was paid */
  settlement: SettlementAmounts | null
  /** Only GET /review-cases/{id} loads them; null in lists and action responses */
  infoRequests: InfoRequestDto[] | null
  /** The expert's extension request; null when never asked */
  extension?: ExtensionDto | null
  clientTerms?: ClientTerms | null
  expertTerms?: ExpertTerms | null
  updatedAt: string
  createdAt: string
  /** Service contract version the client agreed to when booking; null for cases booked before it was recorded */
  agreedContractVersion?: string | null
  /** The supporting documents sent with the booking; null when none were asked for */
  dossier?: CaseDossier | null
  /** Contract version the expert signed when accepting; null before */
  expertContractVersion?: string | null
  /** Document type the client booked (template code); null for older cases */
  documentType?: string | null
  /** Tax period of the document under review (yyyy-MM-dd); only the case detail has it */
  periodStart?: string | null
  periodEnd?: string | null
  /** 0 the first filing, N the Nth supplement; null when the form does not ask */
  supplementNo?: number | null
  /**
   * Reporting that the case cannot be completed after this counts as not delivered; only the case detail has it,
   * null under contracts older than 1.3
   */
  noticeDeadline?: string | null
  /** The signed contract includes the fix round and the client has not used it */
  fixAvailable?: boolean
  fixRequest?: FixRequestDto | null
}

export type TimelineEvent =
  | 'requested'
  | 'withdrawn'
  | 'declined'
  | 'responseTimeout'
  | 'accepted'
  | 'paymentExpired'
  | 'paid'
  | 'cancelled'
  | 'startTimeout'
  | 'started'
  | 'infoRequested'
  | 'infoAnswered'
  | 'draftSaved'
  | 'overdue'
  | 'delivered'
  | 'fixRequested'
  | 'fixed'
  | 'fixExpired'
  | 'userAccepted'
  | 'autoConfirmed'
  | 'disputed'
  | 'challenged'
  | 'resolved'
  | 'terminated'
  | 'settled'

// SLA_BREACH is no longer offered (the late rule refunds a late delivery); kept to label older disputes
export type IssueCode =
  | 'DELIVERABLE_INCOMPLETE'
  | 'SLA_BREACH'
  | 'OBLIGATION_NOT_MET'
  | 'PROFESSIONAL_JUDGMENT'
  // Fraud or a confidentiality breach: the only reason that skips the fix round
  | 'SERIOUS_BREACH'
  // Set by the system when the expert leaves the fix request unanswered
  | 'FIX_NOT_DELIVERED'

/** One message of the case chat between the client and the expert. */
export interface CaseChatMessage {
  id: string
  senderUserId: string
  senderRole: 'CLIENT' | 'EXPERT'
  content: string
  createdAt: string
}

/** Messages the signed-in user has not read yet in one case. */
export interface CaseUnread {
  reviewCaseId: string
  unreadCount: number
}

/** The expert asked for 1–2 more working days; decision is null while the client has not answered */
export interface ExtensionDto {
  days: number
  reason: string
  requestedAt: string
  decision: 'EXTENSION_ACCEPTED' | 'EXTENSION_DECLINED' | null
  decidedAt: string | null
}

/** One field of a draft's template (the template's raw schema), as the expert edits it */
export type DraftField = SchemaField
