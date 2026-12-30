import { i18n } from '@/lib/i18n'
import type { SettlementRule } from './settlement'
import type {
  Actor,
  CaseStatus,
  DisputeDto,
  IssueCode,
  ReviewCase,
  ReviewCaseDto,
  TimelineEvent,
} from './types'

// Server statuses the case page names differently; the rest are shared
const STATUS: Record<string, CaseStatus> = {
  EXPERT_DECLINED: 'DECLINED_BY_EXPERT',
  EXPERT_TIMEOUT: 'EXPERT_RESPONSE_TIMEOUT',
  AUTO_CONFIRMED: 'COMPLETED',
  DELIVERY_OVERDUE: 'TERMINATED',
}

// ponytail: only the last step is known (the API has no status history); expose it if the full log is needed
const LAST_EVENT: Record<string, [Actor, TimelineEvent]> = {
  PENDING_EXPERT_RESPONSE: ['USER', 'paid'],
  IN_REVIEW: ['EXPERT', 'accepted'],
  AWAITING_ACCEPTANCE: ['EXPERT', 'delivered'],
  COMPLETED: ['USER', 'userAccepted'],
  AUTO_CONFIRMED: ['SYSTEM', 'autoConfirmed'],
  DISPUTED: ['USER', 'disputed'],
  RESOLVED: ['ADMIN', 'resolved'],
  EXPERT_DECLINED: ['EXPERT', 'declined'],
  EXPERT_TIMEOUT: ['SYSTEM', 'responseTimeout'],
  WITHDRAWN: ['USER', 'withdrawn'],
  CANCELLED_UNPAID: ['SYSTEM', 'paymentExpired'],
  TERMINATED: ['SYSTEM', 'terminated'],
  DELIVERY_OVERDUE: ['SYSTEM', 'terminated'],
}

/**
 * Mirrors ReviewCase.Claimable: the case ended with a result, or without one by the expert's fault (never
 * delivered, or withdrew after accepting), which can make the client miss a tax deadline.
 */
export const claimable = (d: ReviewCaseDto) =>
  ['COMPLETED', 'AUTO_CONFIRMED', 'RESOLVED', 'DELIVERY_OVERDUE'].includes(
    d.status
  ) ||
  (d.status === 'EXPERT_DECLINED' &&
    Boolean(d.acceptedAt) &&
    !returnOf(d.declineReason))

export const caseCode = (id: string) => `RC-${id.slice(-8).toUpperCase()}`

/** The client's description is the only title a case has until the documents API exists. */
export function caseTitle(problem: string) {
  const line = problem.trim().split('\n')[0]
  return line.length > 90 ? `${line.slice(0, 90)}…` : line
}

export const outcomeOf = (refundPct: number | null) =>
  refundPct === 100
    ? 'RESOLVE_REFUND_USER'
    : refundPct === 0
      ? 'RESOLVE_PAY_EXPERT'
      : 'RESOLVE_PARTIAL'

function ruleOf(d: ReviewCaseDto, dispute?: DisputeDto | null): SettlementRule {
  switch (d.status) {
    case 'COMPLETED':
    case 'AUTO_CONFIRMED':
      // Only a late delivery refunds part of an accepted case
      if ((d.settlement?.clientRefund ?? 0) > 0) return 'LATE_DELIVERY'
      return d.status === 'COMPLETED' ? 'USER_ACCEPTED' : 'AUTO_CONFIRMED'
    case 'RESOLVED':
      return outcomeOf(dispute?.refundPct ?? null)
    case 'TERMINATED':
      return 'USER_NON_RESPONSE'
    case 'DELIVERY_OVERDUE':
      return 'EXPERT_ABANDON'
    default:
      return 'FULL_REFUND'
  }
}

/** Reasons an expert may hand a case back within 2 hours of accepting (ReviewCase.ReturnReasons) */
export const RETURN_REASONS = [
  'WRONG_DOCUMENT_TYPE',
  'FILES_UNREADABLE',
  'CONFLICT_OF_INTEREST',
] as const

/** The listed reason and details of a case handed back; the backend stores them as "CODE: details" */
export function returnOf(declineReason: string | null | undefined) {
  const m = declineReason?.match(/^([A-Z_]+): ([\s\S]*)$/)
  return m && (RETURN_REASONS as readonly string[]).includes(m[1])
    ? { code: m[1], detail: m[2] }
    : null
}

function timelineOf(d: ReviewCaseDto): ReviewCase['timeline'] {
  const asked = d.infoRequests ?? []
  const entries: ReviewCase['timeline'] = [
    {
      at: d.createdAt,
      actor: 'USER',
      event: 'requested',
      ...(d.agreedContractVersion
        ? { contractVersion: d.agreedContractVersion }
        : {}),
    },
  ]
  if (d.paidAt) entries.push({ at: d.paidAt, actor: 'USER', event: 'paid' })
  if (d.acceptedAt)
    entries.push({
      at: d.acceptedAt,
      actor: 'EXPERT',
      event: 'accepted',
      ...(d.expertContractVersion
        ? { contractVersion: d.expertContractVersion }
        : {}),
    })
  for (const q of asked) {
    entries.push({ at: q.createdAt, actor: 'EXPERT', event: 'infoRequested' })
    if (q.respondedAt)
      entries.push({ at: q.respondedAt, actor: 'USER', event: 'infoAnswered' })
  }
  for (const at of d.draftSavedAt ?? [])
    entries.push({ at, actor: 'EXPERT', event: 'draftSaved' })
  if (d.deliveredAt)
    entries.push({ at: d.deliveredAt, actor: 'EXPERT', event: 'delivered' })
  const fix = d.fixRequest
  const fixExpired = !!fix && !fix.answeredAt && d.status !== 'AWAITING_FIX'
  if (fix) {
    entries.push({ at: fix.requestedAt, actor: 'USER', event: 'fixRequested' })
    if (fix.answeredAt)
      entries.push({ at: fix.answeredAt, actor: 'EXPERT', event: 'fixed' })
    if (fixExpired)
      entries.push({ at: fix.dueAt, actor: 'SYSTEM', event: 'fixExpired' })
  }
  // The step that ended the case has no time of its own: the last update is it
  const last = LAST_EVENT[d.status]
  // An unanswered fix request opened the dispute, not the client
  if (
    last &&
    !(fixExpired && d.status === 'DISPUTED') &&
    !entries.some((e) => e.event === last[1])
  )
    entries.push({ at: d.updatedAt, actor: last[0], event: last[1] })
  return entries.sort((a, b) => b.at.localeCompare(a.at))
}

function resultOf(d: ReviewCaseDto): ReviewCase['result'] {
  if (!d.result) return undefined
  const deliveredAt = d.deliveredAt ?? d.updatedAt
  const cites = (d.citations ?? []).map((ref) => ({ ref, note: '' }))
  return d.result === 'VERIFIED'
    ? {
        outcome: 'VERIFIED',
        conclusion: d.reviewSummary ?? '',
        notes: cites,
        deliveredAt,
      }
    : {
        outcome: 'CANNOT_VERIFY',
        summary: d.reviewSummary ?? '',
        rationale: d.cannotVerifyReason ?? '',
        findings: cites,
        deliveredAt,
      }
}

function disputeOf(dispute?: DisputeDto | null): ReviewCase['dispute'] {
  if (!dispute) return undefined
  return {
    kind: 'DELIVERY_ISSUE',
    issue: dispute.reason as IssueCode,
    description: dispute.description,
    openedAt: dispute.openedAt,
    decisionLate:
      dispute.status === 'OPEN' &&
      new Date(dispute.decideBy).getTime() < Date.now(),
    decideBy: dispute.decideBy,
    statementDueBy: dispute.statementDueBy,
    expertStatement: dispute.expertStatement,
    expertStatementAt: dispute.expertStatementAt,
    extended: dispute.extended,
    extensionReason: dispute.extensionReason,
    decision:
      dispute.status === 'RESOLVED' &&
      dispute.closedAt &&
      dispute.refundPct != null
        ? {
            outcome: outcomeOf(dispute.refundPct),
            reason: dispute.resolutionNote ?? '',
            decidedBy: '',
            decidedAt: dispute.closedAt,
          }
        : undefined,
  }
}

/** Turns the API's case into the shape the case page renders. */
export function toReviewCase(
  d: ReviewCaseDto,
  extras: {
    expertName?: string
    serviceName?: string
    dispute?: DisputeDto | null
  } = {}
): ReviewCase {
  const status = STATUS[d.status] ?? (d.status as CaseStatus)
  const open = d.infoRequests?.find((q) => q.status === 'OPEN')
  const answered = d.infoRequests?.findLast((q) => q.response)
  const code = caseCode(d.id)
  return {
    id: d.id,
    code,
    live: true,
    clientTerms: d.clientTerms ?? undefined,
    title: caseTitle(d.problemDescription),
    status,
    expert: {
      name: extras.expertName ?? i18n.t('live.theExpert', { ns: 'reviewCase' }),
      initials: '',
      color: '',
      role: '',
    },
    serviceName: extras.serviceName ?? d.serviceCode ?? '',
    slaDays: Math.ceil(d.turnaroundHours / 24),
    amount: d.fee,
    requestedAt: d.createdAt,
    problemDescription: d.problemDescription,
    expectedOutcome: d.expectedOutcome,
    // Set only by an expert's own words: EXPERT_FULL and SERVICE_SUSPENDED are system codes
    declineReason:
      d.declineReason &&
      !/^[A-Z_]+$/.test(d.declineReason) &&
      !returnOf(d.declineReason)
        ? d.declineReason
        : undefined,
    // A decline before accepting has no delivery deadline; one after it is the expert withdrawing or
    // handing the case back
    expertWithdrew:
      d.status === 'EXPERT_DECLINED' &&
      !!d.deliveryDeadline &&
      !returnOf(d.declineReason),
    expertLocked: d.declineReason === 'EXPERT_LOCKED',
    fieldRevoked: d.declineReason === 'EXPERT_FIELD_REVOKED',
    ratable: claimable(d),
    expertReturned:
      (d.status === 'EXPERT_DECLINED' && returnOf(d.declineReason)) ||
      undefined,
    rebook: {
      expertId: d.expertProfileId,
      service: d.serviceCode ?? undefined,
      document: d.documentId,
      draftVersion: d.sourceVersionId,
    },
    due: {
      payment: ['AWAITING_PAYMENT', 'CANCELLED_UNPAID'].includes(d.status)
        ? (d.paymentDeadline ?? undefined)
        : undefined,
      response:
        d.status === 'PENDING_EXPERT_RESPONSE'
          ? (d.responseDeadline ?? undefined)
          : undefined,
      delivery:
        d.status === 'IN_REVIEW'
          ? (d.deliveryDeadline ?? undefined)
          : undefined,
      info: open?.dueAt,
      acceptance:
        d.status === 'AWAITING_ACCEPTANCE'
          ? (d.acceptanceDeadline ?? undefined)
          : undefined,
      fix: d.status === 'AWAITING_FIX' ? d.fixRequest?.dueAt : undefined,
    },
    termination:
      d.status === 'DELIVERY_OVERDUE'
        ? 'EXPERT_ABANDON'
        : d.status === 'TERMINATED'
          ? 'USER_NON_RESPONSE'
          : undefined,
    tasks: [],
    infoRequest:
      open || answered
        ? {
            message: (open ?? answered)!.message,
            sentAt: (open ?? answered)!.createdAt,
            response: open ? undefined : (answered?.response ?? undefined),
          }
        : undefined,
    result: resultOf(d),
    fixAvailable: d.fixAvailable,
    fixRequest: d.fixRequest ?? undefined,
    dispute: disputeOf(extras.dispute),
    settlement: d.settlement
      ? {
          rule: ruleOf(d, extras.dispute),
          // The backend's settlement time; updatedAt also moves when the client rates later
          settledAt: d.settlement.settledAt ?? d.updatedAt,
          ref: code,
          amounts: d.settlement,
        }
      : undefined,
    rating:
      d.rating != null
        ? {
            stars: d.rating,
            comment: d.ratingComment ?? '',
            at: d.ratedAt ?? d.updatedAt,
          }
        : undefined,
    timeline: timelineOf(d),
    updatedAt: d.updatedAt,
  }
}

// "2026-01-01" -> "01/01/2026"; a tax period is a calendar day, so no time zone is involved
const dayOf = (date: string) => date.split('-').reverse().join('/')

/** A tax period as "2026" when it is one full calendar year, else "01/01/2026 – 31/03/2026". */
export const taxPeriod = (from: string, to: string) =>
  from.slice(0, 4) === to.slice(0, 4) &&
  from.slice(5) === '01-01' &&
  to.slice(5) === '12-31'
    ? from.slice(0, 4)
    : `${dayOf(from)} – ${dayOf(to)}`

/** "Lần đầu", "Bổ sung lần 2": which filing is booked; nothing when the form does not ask. */
export const filingParts = (supplementNo: number | null | undefined) => {
  const opts = { ns: 'reviewCase' } as const
  return [
    supplementNo === 0 && i18n.t('request.filing.first', opts),
    !!supplementNo &&
      i18n.t('request.filing.supplementNo', { ...opts, n: supplementNo }),
  ].filter((x): x is string => typeof x === 'string')
}
