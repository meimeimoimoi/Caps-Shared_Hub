import { api, ApiError } from '@/lib/api-client'
import { isExpertDemo } from '@/lib/expert-data-source'
import { CURRENT_ADMIN } from '@/features/expert-vetting/constants'
import { i18n } from '@/lib/i18n'
import { DISPUTE_OUTCOME } from '../constants'
import { getPublicExpert } from '@/features/marketplace/api/marketplaceApi'
import type {
  Dispute,
  DisputeDecisionInput,
  DisputeSplit,
  Escrow,
} from '../types'
import { toEscrow, type EscrowDto } from './escrowMappers'
import { caseCode } from '@/features/review-case/mapper'

/* The demo reads fixtures (cloned so React Query sees new data) and its mutations edit them in place.
 * Disputes use the workflow service, escrows the billing service. */
const fixtures = () => import('./fixtures')
const CASES = '/api/v1/admin/review-cases'
const ESCROWS = '/api/v1/admin/billing/escrows'

interface Envelope<T> {
  success: boolean
  data: T
  message?: string
}

type SettleKey =
  | 'escrow.settle.notHeld'
  | 'escrow.settle.notFound'
  | 'escrow.settle.invalidFee'
  | 'escrow.settle.unavailable'

// Billing errors release and refund can hit; other errors keep the server message
const SETTLE_ERRORS: Record<string, SettleKey> = {
  ESCROW_NOT_HELD: 'escrow.settle.notHeld',
  ESCROW_NOT_FOUND: 'escrow.settle.notFound',
  INVALID_PLATFORM_FEE: 'escrow.settle.invalidFee',
  SESSION_CHECK_UNAVAILABLE: 'escrow.settle.unavailable',
}

async function settle(call: Promise<unknown>) {
  try {
    await call
  } catch (e) {
    const key =
      e instanceof ApiError && e.code ? SETTLE_ERRORS[e.code] : undefined
    if (!key || !(e instanceof ApiError)) throw e
    throw new ApiError(String(i18n.t(key, { ns: 'admin' })), e.status, e.code)
  }
}

const notConnected = () =>
  new Error(String(i18n.t('escrow.notConnected', { ns: 'admin' })))

interface SettlementDto {
  clientRefund: number
  platformFee: number
  expertAmount: number
}

const toSplit = (s?: SettlementDto | null): DisputeSplit | undefined =>
  s
    ? {
        client: s.clientRefund,
        expert: s.expertAmount,
        platform: s.platformFee,
      }
    : undefined

/** AdminDisputeResponse of the workflow service */
interface AdminDisputeDto {
  reviewCaseId: string
  /** Only admins see it; the expert never learns the client's contact */
  requesterEmail: string | null
  requesterUserId: string
  expertProfileId: string
  fee: number
  platformFeePct: number
  /** ReviewSettlement for each decision; only for the assigned admin of an open dispute */
  ifUpheld?: SettlementDto | null
  ifRejected?: SettlementDto | null
  result: string | null
  reviewSummary: string | null
  overdue: boolean
  assignedToMe?: boolean
  /** The uploaded document's name; null for a draft written in the app */
  sourceFileName?: string | null
  dispute: {
    id: string
    reason: string
    description: string
    status: string
    openedAt: string
    decideBy: string
    /** The admin already used the one extension */
    extended: boolean
    expertStatement: string | null
    statementDueBy: string
    /** Set once the dispute is closed (RESOLVED or WITHDRAWN) */
    closedAt: string | null
    refundPct: number | null
    resolutionNote: string | null
  }
}

/**
 * An upheld dispute refunds 50% (at least the late refund); under contract 1.4 the platform takes its booked share
 * of the rest and the expert the remainder (ReviewCase.UpheldSplit). A rejected one splits as booked.
 */
const REFUND_PCT = {
  RESOLVE_REFUND_USER: 50,
  RESOLVE_PAY_EXPERT: 0,
} as const

/** ReviewDispute.Reasons on the server */
const REASON_KEY = {
  DELIVERABLE_INCOMPLETE: 'disputes.reason.DELIVERABLE_INCOMPLETE',
  OBLIGATION_NOT_MET: 'disputes.reason.OBLIGATION_NOT_MET',
  PROFESSIONAL_JUDGMENT: 'disputes.reason.PROFESSIONAL_JUDGMENT',
  SERIOUS_BREACH: 'disputes.reason.SERIOUS_BREACH',
  FIX_NOT_DELIVERED: 'disputes.reason.FIX_NOT_DELIVERED',
  // No longer accepted (the late rule refunds lateness); kept so older disputes still read
  SLA_BREACH: 'disputes.reason.SLA_BREACH',
} as const

function toDispute(x: AdminDisputeDto, expert: string): Dispute {
  const d = x.dispute
  // An unknown code from a newer server is shown as sent rather than hidden
  const reason =
    d.reason in REASON_KEY
      ? i18n.t(REASON_KEY[d.reason as keyof typeof REASON_KEY], { ns: 'admin' })
      : d.reason
  return {
    id: x.reviewCaseId,
    code: caseCode(x.reviewCaseId),
    kind: 'DELIVERY_ISSUE',
    assignedToMe: x.assignedToMe,
    client: x.requesterEmail ?? undefined,
    clientUserId: x.requesterUserId,
    expert: expert || undefined,
    expertProfileId: x.expertProfileId,
    ground: reason,
    openedAt: d.openedAt,
    decideBy: d.decideBy,
    escalatedAt: d.extended ? d.decideBy : undefined,
    fee: x.fee,
    platformFeePct: x.platformFeePct,
    ifUpheld: toSplit(x.ifUpheld),
    ifRejected: toSplit(x.ifRejected),
    expertStatement: d.expertStatement ?? undefined,
    statementDueBy: d.statementDueBy,
    reviewSummary: x.reviewSummary ?? undefined,
    sourceFileName: x.sourceFileName,
    resolvedAt: d.closedAt ?? undefined,
    complaint: { issue: reason, description: d.description },
    history: d.closedAt ? [closingEntry(d, d.closedAt)] : [],
  }
}

/** What closed the dispute: the admin's decision with its note, or the client's withdrawal */
function closingEntry(d: AdminDisputeDto['dispute'], at: string) {
  const ns = { ns: 'admin' } as const
  if (d.status === 'WITHDRAWN')
    return {
      at,
      actor: i18n.t('disputes.closed.client', ns),
      text: i18n.t('disputes.closed.withdrawn', ns),
    }
  const outcome =
    (d.refundPct ?? 0) > 0 ? 'RESOLVE_REFUND_USER' : 'RESOLVE_PAY_EXPERT'
  return {
    at,
    actor: i18n.t('disputes.closed.admin', ns),
    text: [i18n.t(DISPUTE_OUTCOME[outcome].label, ns), d.resolutionNote]
      .filter(Boolean)
      .join('. '),
  }
}

// Navigation needs deadlines only, never closed history or marketplace profiles.
export async function getDisputeDeadlines(signal?: AbortSignal) {
  if (isExpertDemo) return (await fixtures()).mockDisputes.filter(d => !d.resolvedAt)
  const { data } = await api.get<Envelope<AdminDisputeDto[]>>(`${CASES}/disputes`, {
    params: { closed: false },
    signal,
  })
  return data.filter(x => !x.dispute.closedAt).map(({ dispute: d }) => ({
    openedAt: d.openedAt,
    decideBy: d.decideBy,
    escalatedAt: d.extended ? d.decideBy : undefined,
  }))
}

// Open queue first, then the closed history, in one list: the page filters by status locally
async function openDisputes(signal?: AbortSignal) {
  const [open, closed] = await Promise.all(
    [false, true].map((closed) =>
      api.get<Envelope<AdminDisputeDto[]>>(`${CASES}/disputes`, {
        params: { closed },
        signal,
      })
    )
  )
  const response = { data: [...open.data, ...closed.data] }
  const names = await expertNames(
    response.data.map((x) => x.expertProfileId),
    signal
  )
  return response.data.map((x) =>
    toDispute(x, names.get(x.expertProfileId) ?? '')
  )
}

/**
 * Expert display names by profile id, for staff lists that only hold the id. A suspended expert is no longer
 * listed, so their name comes back empty and the caller shows a dash.
 * ponytail: one marketplace call per distinct expert; add the name to the APIs if the lists grow large
 */
async function expertNames(ids: string[], signal?: AbortSignal) {
  return new Map(
    await Promise.all(
      [...new Set(ids)].map(
        async (id) =>
          [
            id,
            await getPublicExpert(id, signal)
              .then((e) => e.displayName ?? '')
              .catch(() => ''),
          ] as const
      )
    )
  )
}

/** Workflow's GET /admin/review-cases/parties row: who the client and the expert of a case are */
interface CasePartiesDto {
  reviewCaseId: string
  requesterEmail: string | null
  expertProfileId: string
  status: string
  /** When the case's current step runs out; null when nothing runs out */
  nextDeadline: string | null
  /** The document type code the client booked; null for cases booked before types were kept */
  documentType?: string | null
}

// What a held fee waits for, by case status; awaiting acceptance keeps the HELD label (auto-confirm)
const HELD_NEXT_LABEL: Record<string, Escrow['nextLabel']> = {
  PENDING_EXPERT_RESPONSE: 'escrow.nextLabel.respond',
  IN_REVIEW: 'escrow.nextLabel.deliver',
}

// The client's email and the expert of each case on one escrow page; empty until the endpoint exists
export const caseParties = (ids: string[], signal?: AbortSignal) =>
  api
    .get<Envelope<CasePartiesDto[]>>(`${CASES}/parties`, {
      params: { ids },
      // ASP.NET binds arrays as ?ids=a&ids=b, not axios' default ids[]=a
      paramsSerializer: { indexes: null },
      signal,
    })
    .then((r) => r.data)
    .catch(() => [] as CasePartiesDto[])

/* ── Khiếu nại ── */
export async function getDisputes(signal?: AbortSignal) {
  if (isExpertDemo) return structuredClone((await fixtures()).mockDisputes)
  return openDisputes(signal)
}

export async function getDispute(
  id: string,
  signal?: AbortSignal
): Promise<Dispute | null> {
  if (isExpertDemo) {
    const d = (await fixtures()).mockDisputes.find((x) => x.id === id)
    return d ? structuredClone(d) : null
  }
  // No single-dispute endpoint: look it up among the open and closed lists
  return (await openDisputes(signal)).find((x) => x.id === id) ?? null
}

export async function decideDispute(id: string, body: DisputeDecisionInput) {
  if (isExpertDemo) {
    const d = (await fixtures()).mockDisputes.find((x) => x.id === id)
    if (!d) return
    d.resolvedAt = new Date().toISOString()
    d.history.unshift({
      at: d.resolvedAt,
      actor: CURRENT_ADMIN,
      text: `${i18n.t('disputes.decision.done', { ns: 'admin' })}: ${i18n.t(DISPUTE_OUTCOME[body.outcome].label, { ns: 'admin' })}. ${body.reason}`,
    })
    return
  }
  await api.post(`${CASES}/${id}/dispute/decision`, {
    refundPct: REFUND_PCT[body.outcome],
    note: body.reason,
  })
}

/** Escalate a professional-judgment dispute; allowed once and adds 2 working days to the deadline */
export async function escalateDispute(id: string, reason: string) {
  if (isExpertDemo) {
    const d = (await fixtures()).mockDisputes.find((x) => x.id === id)
    if (!d || d.escalatedAt || d.resolvedAt) return
    d.escalatedAt = new Date().toISOString()
    d.history.unshift({
      at: d.escalatedAt,
      actor: CURRENT_ADMIN,
      text: i18n.t('disputes.escalation.logged', { ns: 'admin' }),
    })
    return
  }
  await api.post(`${CASES}/${id}/dispute/extend`, { reason })
}

/* ── Escrow ── */
async function escrowRows(signal?: AbortSignal, byCase?: Map<string, CasePartiesDto>) {
  const rows = new Map<string, EscrowDto>()
  let page = 1
  let total = 0
  do {
    const res = await api.get<Envelope<{ items: EscrowDto[]; total: number }>>(
      ESCROWS,
      {
        params: { page, pageSize: 100 },
        signal,
      }
    )
    for (const row of res.data.items) rows.set(row.id, row)
    if (byCase && res.data.items.length) {
      const parties = await caseParties(res.data.items.map(e => e.reviewCaseId), signal)
      for (const p of parties) byCase.set(p.reviewCaseId, p)
    }
    total = res.data.total
    if (res.data.items.length < 100) break
    page++
  } while ((page - 1) * 100 < total)
  return [...rows.values()]
}

export async function getEscrowStatuses(signal?: AbortSignal) {
  if (isExpertDemo) return (await fixtures()).mockEscrows
  return (await escrowRows(signal)).map(row => ({ status: toEscrow(row).status }))
}

export async function getEscrows(signal?: AbortSignal): Promise<Escrow[]> {
  if (isExpertDemo) return structuredClone((await fixtures()).mockEscrows)
  const byCase = new Map<string, CasePartiesDto>()
  const rows = await escrowRows(signal, byCase)
  const names = await expertNames(
    [...byCase.values()].map((p) => p.expertProfileId),
    signal
  )
  return rows.map((e) => {
    const p = byCase.get(e.reviewCaseId)
    return {
      ...toEscrow(e),
      // Cases booked before the email was kept have none: the account id still identifies the payer
      client: p?.requesterEmail ?? e.userId,
      expert: (p && names.get(p.expertProfileId)) || '—',
      // Billing only knows when the escrow last changed; the case knows when it moves on
      ...(e.status === 'HELD' &&
        p?.nextDeadline && {
          nextAt: p.nextDeadline,
          nextLabel: HELD_NEXT_LABEL[p.status],
        }),
    }
  })
}

/** Pays a HELD escrow to the expert minus the platform fee; billing creates a PENDING payout (API mode only) */
export async function releaseEscrow(
  caseId: string,
  expertUserId: string,
  platformFeePct: number
) {
  await settle(
    api.post(`${ESCROWS}/${encodeURIComponent(caseId)}/release`, {
      expertUserId,
      platformFeePct,
    })
  )
}

/** Returns a HELD escrow to the payer's credits (API mode only) */
export async function refundEscrow(caseId: string) {
  await settle(api.post(`${ESCROWS}/${encodeURIComponent(caseId)}/refund`))
}

/** Chi trả lại khoản bị lỗi (PAYOUT_FAILED) */
export async function retryPayout(caseId: string, actor: string) {
  if (isExpertDemo) {
    const e = (await fixtures()).mockEscrows.find((x) => x.caseId === caseId)
    if (!e) return
    // MOCK: lỗi tạm thời (ngân hàng không phản hồi) thì thành công; tài khoản sai thì vẫn lỗi
    if (e.failure && !e.failure.retryable)
      throw new Error(i18n.t('escrow.retryBlocked', { ns: 'admin' }))
    const at = new Date().toISOString()
    Object.assign(e, { status: 'PAID', nextAt: at, failure: undefined })
    e.history.unshift({
      at,
      actor,
      text: i18n.t('escrow.retried', { ns: 'admin', id: caseId }),
    })
    return
  }
  // Billing does not make the transfers yet, so there is nothing to retry
  throw notConnected()
}

/** Đánh dấu đã hoàn tiền cho Client, kèm mã giao dịch ngân hàng để đối soát.
 * ponytail: hoàn tay vì chưa rõ PayOS có API hoàn tiền; nếu có, BE tự chuyển trạng thái và nút này chỉ còn dùng cho ca lỗi */
export async function markRefunded(caseId: string, ref: string, actor: string) {
  if (isExpertDemo) {
    const e = (await fixtures()).mockEscrows.find((x) => x.caseId === caseId)
    if (!e) return
    const at = new Date().toISOString()
    Object.assign(e, {
      status: 'REFUNDED',
      nextAt: at,
      refundRef: ref,
      failure: undefined,
    })
    e.history.unshift({
      at,
      actor,
      text: i18n.t('escrow.refund.logged', { ns: 'admin', ref }),
    })
    return
  }
  // A billing refund goes back to the payer's credits (refundEscrow); bank refunds are not built yet
  throw notConnected()
}

/** A client's or the system's report about the expert of a case; staff close it with what they did */
export interface ExpertReport {
  id: string
  reviewCaseId: string
  expertUserId: string
  reporterUserId: string
  reason: string
  createdAt: string
  closedBy: string | null
  closedAt: string | null
  outcome: string | null
}

/** Open reports newest first, or the closed ones most recently closed first */
export async function getExpertReports(
  closed: boolean,
  signal?: AbortSignal
): Promise<ExpertReport[]> {
  if (isExpertDemo) return []
  const res = await api.get<Envelope<ExpertReport[]>>(`${CASES}/reports`, {
    params: { closed },
    signal,
  })
  return res.data
}

/** Closes the report with the outcome told to the reporter */
export async function closeExpertReport(report: ExpertReport, outcome: string) {
  await api.post(`${CASES}/${report.reviewCaseId}/report/close`, {
    reportId: report.id,
    outcome,
  })
}
