import { api } from '@/lib/api-client'

export type Rule = {
  key: string
  group: number
  label: string
  minimum: number
  maximum: number
  defaultValue: number
  unit: string
  anchor: string
}
export type Entry = {
  rule: Rule
  current: number
  publishedVersion: number
  effectiveAt: string | null
  updatedBy: string | null
  approvedBy: string | null
}
export type Proposal = {
  key: string
  value: number
  version: number
  effectiveAt: string
  reason: string
  retroactive: boolean
}
type Change = {
  input: Proposal
  previous: number
  inventory?: Impact | null
  author: string
  reviewer: string | null
  createdAt: string
  reviewedAt: string | null
  rejected: boolean
}
type Snapshot = {
  version: number
  actor: string
  canOperate: boolean
  canEdit: boolean
  canApprove: boolean
  rules: Entry[]
  changes: Change[]
  warnings: { version: number; key: string; reviewBy: string; noApprover: boolean; late: boolean }[]
}
type Impact = {
  users: number
  records: number
  files: number
  due: number
  protected: number
  dueAtEffective: number
}
const base = '/api/v1/admin/review-cases/local-privacy'
export const readPolicy = async (signal: AbortSignal) =>
  (await api.get<{ data: Snapshot }>(base, { signal })).data
export const previewPolicy = async (proposal: Proposal) =>
  (await api.post<{ data: Impact }>(base + '/preview', proposal)).data
export const proposePolicy = (proposal: Proposal) =>
  api.post(base + '/propose', proposal)
export const reviewPolicy = (decision: { id: number; version: number; approve: boolean }) =>
  api.post(base + '/review', decision)

type PolicyNotice = Pick<Proposal, 'version' | 'key' | 'value' | 'effectiveAt' | 'retroactive'> &
  Pick<Rule, 'label' | 'unit'> & { previous: number }
export const readPolicyNotices = async (signal: AbortSignal) =>
  (await api.get<{ data: PolicyNotice[] }>('/api/v1/chat/policy-notices', { signal })).data

type Operation = { id: string; kind: string; at: string; deadline: string | null }
export type Erasure = {
  id: string
  documentTitle?: string | null
  requestedAt: string
  isComplete: boolean
  isFullyComplete: boolean
  held: number
  retained: number
  pending: number
  manual: boolean
  nextAttempt: string | null
}
type Schedule = {
  demo: boolean
  publishedAt: string | null
  configuredAt: string | null
  effectiveAt: string | null
  recordedAt: string | null
  transitionUntil: string | null
  automatic: boolean
  noticeDays: number
  active: boolean
  mismatch: boolean
}
type Dashboard = { events: Operation[]; requests: Erasure[]; schedule?: Schedule | null }
export const readOperations = async (signal: AbortSignal) =>
  (await api.get<{ data: Dashboard }>(base + '/operations', { signal })).data
export type Evidence = {
  location: 'Chatbox' | 'Backup' | 'Recipient' | 'Download'
  state: 'Pending' | 'Confirmed' | 'NotPresent' | 'Retained' | 'OutsideControl'
  referenceId: string
}
export type ScopeReview = {
  absent?: Evidence['location'][]
  caseFileOpened?: boolean
  review: number
  inventoryRevision: number
  isFullyComplete: boolean
  copies: Evidence[]
}
const scopeUrl = (id: string) => `/api/v1/admin/review-cases/d03/documents/${id}/external-scope`
export const readScope = (id: string, signal: AbortSignal) =>
  api.get<ScopeReview>(scopeUrl(id), { signal })
export const runSweep = () => api.post(base + '/sweep', {})
export const readNotices = async (signal: AbortSignal) =>
  (await api.get<{ data: Operation[] }>('/api/v1/chat/retention-notices', { signal })).data

type Telemetry = {
  policyUnavailable: boolean
  backup?: { verified: boolean; at: string; bytes: number; next: string; expires: string; nextDrill: string; warning: boolean } | null
  dropped: number
  warning: boolean
  rows: { at: string; service: string; operation: string; status: number; trace: string; elapsedMs: number }[]
}
export const readTelemetry = async (signal: AbortSignal) =>
  (await api.get<{ data: Telemetry }>(base + '/telemetry', { signal })).data

export type IdentityReview = {
  application: string
  version: string
  kind: 'IDENTITY_FRONT' | 'IDENTITY_BACK' | 'PASSPORT'
  stage: 'pending' | 'pending-warning' | 'review-required' | 'response-required' | 'awaiting-response' | 'response-ended'
  anchor: string
  deadline: string | null
  held: boolean
  canRecord: boolean
}
const experts = '/api/v1/admin/experts'
export const readIdentityQueue = async (signal: AbortSignal) =>
  (await api.get<{ data: IdentityReview[] }>(experts + '/identity/response-windows', { signal })).data

export const recordResponseWindow = (input: { item: IdentityReview; end: string }) => {
  const { application, kind, version, anchor } = input.item
  const path = [application, 'identity', kind, version, 'response-window'].map(encodeURIComponent).join('/')
  return api.post(experts + '/applications/' + path, { decisionAt: anchor, end: input.end })
}
