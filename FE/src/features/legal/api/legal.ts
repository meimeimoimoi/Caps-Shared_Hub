import { api } from '@/lib/api-client'
import { SERVICE_CONTRACT_VERSION } from '@/features/review-case/api/reviewCaseApi'
import vi from '@/lib/i18n/locales/vi/legal.json'
import en from '@/lib/i18n/locales/en/legal.json'

export const legalRefreshOptions = {
  refetchInterval: false,
  refetchOnWindowFocus: 'always',
} as const

export const kinds = [
  'terms',
  'privacy',
  'contract',
  'expert-agreement',
  'guide',
  'payments',
  'nda',
  'ai-terms',
  'complaints',
] as const
export type Kind = (typeof kinds)[number]
export type LegalText = typeof vi.terms & { markup?: string | null }
export type Copy = { vi: LegalText; en: LegalText }
export const legalStatuses = {
  draft: ['Bản nháp', 'Draft'],
  scheduled: ['Sắp có hiệu lực', 'Upcoming'],
  active: ['Đang có hiệu lực', 'In effect'],
  paused: ['Tạm dừng', 'Paused'],
  replaced: ['Đã thay thế', 'Superseded'],
  revoked: ['Đã thu hồi', 'Revoked'],
} as const
export type Revision = {
  status: keyof typeof legalStatuses
  lastChangeId: string | null
  changes: { action: 'pause' | 'resume' | 'revoke'; reason: string; changedAt: string; actorName: string | null }[]
  id: string
  version: number
  authorId: string | null
  authorName?: string | null
  createdAt: string
  publishedAt: string | null
  effectiveAt: string | null
  feeChange: boolean
  previousId: string | null
  appendixTo: string | null
  reason: string | null
  requireAcceptance: boolean
  sourceViId: string | null
  sourceEnId: string | null
  copy: Copy
}
export type Snapshot = {
  versions: Revision[]
  draftHistory?: Revision[] | null
  currentId: string | null
  acceptedAt: string | null
}
export function original(kind: Kind): Copy {
  const blank = (title: string) => ({
    title,
    intro: '',
    sections: [{ title: '', body: '' }],
  })
  const extra = {
    guide: ['Hướng dẫn pháp lý', 'Legal guide'],
    payments: ['Chính sách thanh toán và hoàn tiền', 'Payments and refunds'],
    nda: ['Thỏa thuận bảo mật thông tin', 'Confidentiality agreement'],
    'ai-terms': ['Điều khoản sử dụng AI', 'AI terms'],
    complaints: ['Quy chế khiếu nại và tranh chấp', 'Complaints and disputes'],
  }
  if (
    kind === 'guide' ||
    kind === 'payments' ||
    kind === 'nda' ||
    kind === 'ai-terms' ||
    kind === 'complaints'
  ) {
    return { vi: blank(extra[kind][0]), en: blank(extra[kind][1]) }
  }
  const copy = structuredClone({ vi: vi[kind], en: en[kind] })
  for (const text of [copy.vi, copy.en])
    text.intro = text.intro.replace('{{version}}', SERVICE_CONTRACT_VERSION)
  return copy
}
export type DocumentKey = Kind | `draft-${string}`
export const standalone = (kind: DocumentKey): kind is `draft-${string}` =>
  kind.startsWith('draft-')
export type LibraryItem = Pick<
  Revision,
  'status' | 'id' | 'version' | 'createdAt' | 'publishedAt' | 'effectiveAt'
> & { kind: DocumentKey; title: string; appliedTo: Kind | null }
export const readLibrary = async () =>
  (await api.get<{ data: LibraryItem[] }>('/api/v1/users/legal/library/items'))
    .data
const path = (kind: DocumentKey) => '/api/v1/users/legal/' + kind
export const readLegal = async (
  kind: DocumentKey,
  mode: '' | '/mine' | '/history' | `/archive/${number}`
) => (await api.get<{ data: Snapshot }>(path(kind) + mode)).data
export const saveLegal = async (
  kind: DocumentKey,
  head: string | null,
  body:
    | {
        copy: Copy
        reason: string
        appendix: boolean
        sourceViId?: string | null
        sourceEnId?: string | null
      }
    | {
        destination?: Kind
        destinationHead?: string | null
        effectiveAt: string
        feeChange: boolean
        reason: string
        requireAcceptance: boolean
      }
) => {
  if ('copy' in body) {
    const { copy, ...meta } = body
    const { data: prepared } = await api.post<{ data: string }>(
      path(kind) + '/prepare',
      copy
    )
    return api.post(path(kind) + '/history', { head, prepared, ...meta })
  }
  return api.post(path(kind) + '/history', { head, ...body })
}
export async function scanWord(
  kind: DocumentKey,
  lang: 'vi' | 'en',
  file: File
) {
  const form = new FormData()
  form.append('file', file)
  return (
    await api.post<{ data: { id: string; name: string } }>(
      path(kind) + '/word/' + lang,
      form,
      { headers: { 'Content-Type': 'multipart/form-data' }, timeout: 45000 }
    )
  ).data
}
export async function downloadSource(
  kind: DocumentKey,
  v: Revision,
  lang: 'vi' | 'en'
) {
  const blob = await api.get<Blob>(path(kind) + '/word/' + v.id + '/' + lang, {
    responseType: 'blob',
    timeout: 45000,
  })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = kind + '-v' + v.version + '-' + lang + '.docx'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 10000)
}
export const acceptLegal = (kind: Kind, revisionId: string, language: string) =>
  api.post(path(kind) + '/accept', { revisionId, language })

export const legalPath = (kind: Kind) =>
  kinds.indexOf(kind) < 4 ? '/' + kind : '/legal/' + kind
export type LegalEvent = {
  kind: Kind
  id: string
  version: number
  effectiveAt: string
  acceptedAt: string | null
  userName?: string | null
  userId: string | null
  language: string | null
  required: boolean
}
export type SignedRow = {
  id: string
  version: string
  otherVersion: string | null
  signedAt: string
  method: string
}
export const notices = async () =>
  (await api.get<{ data: LegalEvent[] }>('/api/v1/users/me/legal-notices')).data
export const receipts = async (page: number, pageSize: number, kind?: Kind, filters = "") =>
  (
    await api.get<{ data: { items: LegalEvent[]; total: number } }>(
      '/api/v1/admin/users/legal-receipts?page=' + page + '&pageSize=' + pageSize + (kind ? '&kind=' + encodeURIComponent(kind) : '') + filters
    )
  ).data
export const register = async (
  source: 'experts' | 'review-cases',
  page: number
) =>
  (
    await api.get<{ data: SignedRow[] }>(
      '/api/v1/admin/' + source + '/signed-register?page=' + page
    )
  ).data

export const changeLegalStatus = (kind: DocumentKey, row: Revision, action: Revision['changes'][number]['action'], reason: string) =>
  api.post(path(kind) + '/status', { revisionId: row.id, expected: row.lastChangeId, action, reason })
