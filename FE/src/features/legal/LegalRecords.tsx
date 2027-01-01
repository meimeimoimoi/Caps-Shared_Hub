import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useStaffPasskeyEnabled } from '@/features/auth/hooks/useStaffState'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Modal } from '@/components/ui/feedback/modal'
import { Pagination } from '@/components/ui/navigation/pagination'
import { DEFAULT_PAGE_SIZE, paginate } from '@/lib/pagination'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { PageHeader } from '@/components/ui/layout/page-header'
import {
  AdminLoadError,
  EmptyState,
} from '@/components/ui/feedback/empty-state'
import { Button } from '@/components/ui/actions/button'
import {
  Download,
  History,
  CalendarDays,
  UserRound,
  GitCompare,
  FileText,
  CirclePause,
  CirclePlay,
  Ban,
} from 'lucide-react'
import { Toast } from '@/components/ui/feedback/toast'
import { errorToast } from '@/components/ui/feedback/toast-content'
import { ApiError } from '@/lib/api-client'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { useTranslation } from 'react-i18next'
import { cleanMarkup } from './word'
import './legal.css'
import { useState } from 'react'
import { useMutation, useQueryClient, useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth'
import {
  legalRefreshOptions,
  legalStatuses,
  changeLegalStatus,
  downloadSource,
  type DocumentKey,
  register,
  receipts,
  type Kind,
  original,
  type Snapshot,
  type Revision,
} from './api/legal'
const stamp = (v: string) =>
  new Date(v).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })
export const legalFilterHeader =
  '[&>div:last-child]:w-full [&>div:last-child]:min-w-0 sm:[&>div:last-child]:w-[19rem]'

export const legalFilterProps = {
  className: 'w-full min-w-0 sm:w-[19rem] max-w-full [&>span:first-child]:sr-only',
  triggerClassName: 'border-border hover:border-accent/60 focus-visible:ring-accent/20 aria-expanded:ring-accent/15 gap-2.5 text-sm font-medium focus-visible:ring-2 aria-expanded:ring-2 [&>span]:whitespace-normal [&>span]:wrap-anywhere',
  menuClassName: 'border-border-subtle rounded-xl p-1.5 [&>li]:rounded-lg',
  triggerLeading: <FileText aria-hidden size={18} className="text-accent-text shrink-0" />,
}

export function Register({ audit = false, kind, filters = "" }: { filters?: string; audit?: boolean; kind?: Kind }) {
  const [source, setSource] = useState<'experts' | 'review-cases'>('experts')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const scope = useAuthStore((s) => s.sessionScope)
  const q = useQuery({
    queryKey: ['private', audit ? 'legal.receipts' : `legal.${source}`, scope, page, kind, pageSize, filters],
    queryFn: async () =>
      audit ? await receipts(page, pageSize, kind, filters) : { items: await register(source, page), total: 0 },
    ...legalRefreshOptions,
    retry: false,
    gcTime: 0,
  })
  return (
    <>
      {' '}
      {!audit && (
        <PageHeader
          title="Hợp đồng đã ký"
          className={legalFilterHeader}
          actions={
            <CustomSelect
              label="Nguồn hợp đồng"
              {...legalFilterProps}
              value={source}
              onChange={(v) => {
                setSource(v as typeof source)
                setPage(1)
              }}
              options={[
                { value: 'experts', label: 'Hợp tác chuyên gia và bảo mật' },
                { value: 'review-cases', label: 'Dịch vụ rà soát hồ sơ thuế' },
              ]}
            />
          }
        />
      )}{' '}
      <section className="bg-paper border-border-subtle mt-5 overflow-hidden rounded-2xl border motion-safe:animate-fade">
        {q.isError && !q.data ? (
          <AdminLoadError
            title={
              audit
                ? 'Không tải được danh sách xác nhận'
                : 'Không tải được hợp đồng đã ký'
            }
            busy={q.isFetching}
            retry={() => void q.refetch()}
          />
        ) : q.isLoading ? (
          <table className="w-full"><tbody><SkeletonRows cols={audit ? 5 : 4} /></tbody></table>
        ) : !q.data?.items.length ? (
          <EmptyState
            appearance="accent"
            title={
              page > 1
                ? 'Trang này không còn bản ghi'
                : audit ? (filters || kind ? 'Không có xác nhận phù hợp' : 'Chưa có người dùng xác nhận văn bản') : 'Chưa có hợp đồng nào được ký'
            }
          />
        ) : (
          <div className="overflow-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-sunken text-fg-muted">
                <tr>
                  {(audit
                    ? ['Người xác nhận', 'Văn bản', 'Phiên bản', 'Ngôn ngữ', 'Thời gian xác nhận']
                    : ['Mã hồ sơ', 'Phiên bản gốc', 'Phương thức', 'Ký lúc']
                  ).map((h) => (
                    <th key={h} className="px-4 py-3 text-left font-semibold">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {q.data.items.map((r) => (
                  <tr
                    key={r.id + ('userId' in r ? r.userId : r.version)}
                    className="border-border-subtle data-row border-t"
                  >
                    {('kind' in r
                      ? [
                          r.userName || 'Chưa có thông tin',
                          original(r.kind).vi.title,
                          r.version,
                          r.language === 'vi' ? 'Tiếng Việt' : r.language === 'en' ? 'Tiếng Anh' : '—',
                          stamp(r.acceptedAt!),
                        ]
                      : [
                          r.id,
                          r.otherVersion
                            ? 'Khách ' +
                              r.version +
                              ' · Chuyên gia ' +
                              r.otherVersion
                            : r.version,
                          r.method,
                          stamp(r.signedAt),
                        ]
                    ).map((v, i) => (
                      <td key={i} className="px-4 py-4 first:font-semibold">
                        {i === 1 && 'otherVersion' in r && r.otherVersion ? (
                          <a
                            className="text-accent-text underline"
                            target="_blank"
                            rel="noreferrer"
                            href={
                              '/contract?signed=' +
                              encodeURIComponent(r.version)
                            }
                          >
                            {v}
                          </a>
                        ) : (
                          v
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {audit && q.data && q.data.total > 0 && (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={q.data.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
          />
        )}
        {!audit && (page > 1 || q.data?.items.length === 30) && (
          <div className="border-border-subtle flex items-center gap-3 border-t p-4">
            <button
              className="btn btn-secondary"
              disabled={page === 1}
              onClick={() => setPage(page - 1)}
            >
              Trước
            </button>
            {page}
            <button
              className="btn btn-secondary"
              disabled={q.data?.items.length !== 30}
              onClick={() => setPage(page + 1)}
            >
              Sau
            </button>
          </div>
        )}
      </section>
    </>
  )
}
function lines(v: Revision | undefined, lang: 'vi' | 'en') {
  if (!v) return []
  const text = v.copy[lang]
  return [
    text.title,
    text.intro,
    ...text.sections.map((s) => s.title + '\n' + s.body),
  ]
}
const auditTones = {
  published: 'info',
  draft: 'neutral',
  pause: 'warning',
  resume: 'success',
  revoke: 'danger',
} as const

export function Records({
  data,
  audit,
  kind,
  revision,
  filters,
}: {
  filters: { search: string; version: string; action: string }
  data: Snapshot
  audit: boolean
  kind: DocumentKey
  revision?: string | null
}) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  if (!audit) return <VersionBrowser data={data} kind={kind} revision={revision} />
  const rows = [...data.versions, ...(data.draftHistory ?? [])].flatMap((v) => [
    {
      v, at: v.publishedAt ?? v.createdAt, action: v.publishedAt ? 'published' as const : 'draft' as const,
      title: v.publishedAt ? 'Công bố' : 'Lưu nháp', actor: v.authorName, reason: v.reason,
    },
    ...v.changes.map((change) => ({
      v, at: change.changedAt, action: change.action, title: actions[change.action][0],
      actor: change.actorName, reason: change.reason,
    })),
  ]).filter(({ v, action, actor, reason }) =>
    (!filters.version || String(v.version) === filters.version) &&
    (!filters.action || filters.action === action) &&
    [actor, reason].join(' ').toLowerCase().includes(filters.search.toLowerCase())
  ).sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
  const paged = paginate(rows, page - 1, pageSize)
  const format = (date: string, time = false) =>
    new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      ...(time ? { timeStyle: 'medium' } : { day: '2-digit', month: '2-digit', year: 'numeric' }),
    }).format(new Date(date))
  return (
    <section aria-label="Nhật ký thay đổi" className="bg-paper border-border-subtle mt-5 overflow-hidden rounded-2xl border">
      {!rows.length ? (
        <EmptyState appearance="accent" title={data.versions.length ? "Không có thay đổi phù hợp" : "Chưa ghi nhận thay đổi nào"} />
      ) : (
        <div className="@container">
          <table className="block w-full text-left text-sm @min-[64rem]:table @min-[64rem]:table-fixed">
            <thead className="bg-sunken text-fg-muted hidden @min-[64rem]:table-header-group">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
                <th scope="col" className="w-32">Thời điểm</th>
                <th scope="col" className="w-44">Người thực hiện</th>
                <th scope="col" className="w-32">Thao tác</th>
                <th scope="col" className="w-28">Phiên bản</th>
                <th scope="col">Lý do thay đổi</th>
                <th scope="col" className="w-32">Hiệu lực từ</th>
                <th scope="col" className="w-36">Xác nhận</th>
              </tr>
            </thead>
            <tbody className="divide-border-subtle block divide-y @min-[64rem]:table-row-group">
              {paged.rows.map(({ v, at, action, title, actor, reason }) => {
                const parent = v.appendixTo && data.versions.find(row => row.id === v.appendixTo)
                const timestamp = (value: string) => (
                  <time dateTime={value} className="block tabular-nums">
                    {format(value)}
                    <span className="text-fg-muted mt-1 block text-xs">{format(value, true)}</span>
                  </time>
                )
                const label = 'text-fg-muted mb-1 block text-xs font-medium @min-[64rem]:hidden'
                return (
                  <tr
                    key={v.id + action + at}
                    className="data-row grid grid-cols-1 gap-4 p-4 align-middle wrap-anywhere @min-[24rem]:grid-cols-2 @min-[64rem]:table-row @min-[64rem]:[&>td]:px-4 @min-[64rem]:[&>td]:py-4"
                  >
                    <td><span className={label}>Thời điểm</span>{timestamp(at)}</td>
                    <td>
                      <span className={label}>Người thực hiện</span>
                      <span className="text-fg-strong font-semibold">{actor || 'Chưa có thông tin'}</span>
                    </td>
                    <td>
                      <span className={label}>Thao tác</span>
                      <StatusBadge
                        status={{ label: title, tone: auditTones[action] }}
                        className="rounded-md text-xs font-medium"
                        showIndicator={false}
                      />
                    </td>
                    <td>
                      <span className={label}>Phiên bản</span>
                      <span>Phiên bản {v.version}</span>
                      {parent && <span className="text-fg-muted block text-xs">Phụ lục của phiên bản {parent.version}</span>}
                    </td>
                    <td className="col-span-full">
                      <span className={label}>Lý do thay đổi</span>
                      <p className="leading-relaxed whitespace-pre-line">{reason || '—'}</p>
                      {(action === 'draft' || action === 'published') && v.feeChange && <span className="text-accent-text mt-1 block text-xs font-medium">Thay đổi phí</span>}
                    </td>
                    <td>
                      <span className={label}>Hiệu lực từ</span>
                      {v.effectiveAt ? timestamp(v.effectiveAt) : '—'}
                    </td>
                    <td>
                      <span className={label}>Xác nhận</span>
                      {v.publishedAt ? (
                        <StatusBadge
                          status={v.requireAcceptance
                            ? { label: 'Cần xác nhận', tone: 'accent' }
                            : { label: 'Chỉ thông báo', tone: 'neutral' }}
                          className="rounded-md text-xs font-medium"
                          showIndicator={false}
                        />
                      ) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Pagination
            page={paged.pageIndex + 1}
            pageSize={pageSize}
            total={paged.total}
            onPageChange={setPage}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1) }}
          />
        </div>
      )}
    </section>
  )
}

function VersionBrowser({ data, kind, revision }: { data: Snapshot; kind: DocumentKey; revision?: string | null }) {
  const { i18n } = useTranslation()
  const vi = i18n.language.startsWith('vi')
  const rows = data.versions
  const status = (v: Revision) => legalStatuses[v.status][vi ? 0 : 1]
  const [selected, select] = useState(revision ?? rows[0]?.id)
  const lang = vi ? 'vi' : 'en'
  const [compare, setCompare] = useState(false)
  const [before, setBefore] = useState(rows[1]?.id)
  const [failed, setFailed] = useState(false)
  const current = rows.find((v) => v.id === selected) ?? rows[0]
  if (!current)
    return (
      <div className="paper mt-5">
        <EmptyState
          title={
            vi ? 'Chưa có phiên bản nào được lưu' : 'No saved versions yet'
          }
        />
      </div>
    )
  const right = current.id
  const previous =
    rows.find((v) => v.id === before && v.id !== right) ??
    rows.find((v) => v.id !== right)
  const left = previous?.id ?? right
  const label = (id: string) => {
    const item = rows.find((v) => v.id === id)
    return item ? (vi ? 'Phiên bản ' : 'Version ') + item.version : '—'
  }
  const date = (value: string) =>
    new Date(value).toLocaleString(vi ? 'vi-VN' : 'en-GB', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Asia/Ho_Chi_Minh',
    })
  const a = lines(previous, lang),
    b = lines(current, lang)
  const content = current.copy[lang]
  const comparing = compare && !!previous
  return (
    <div className="@container mt-5">
      <div className="grid items-start gap-5 @min-[60rem]:grid-cols-[20rem_minmax(0,1fr)]">
        <aside className="bg-paper border-border-subtle overflow-hidden rounded-2xl border">
          <h2 className="border-border-subtle flex items-center gap-2 border-b px-5 py-4 text-base font-semibold">
            <History size={18} className="text-accent-text" />
            {vi ? 'Các phiên bản' : 'Versions'}
            <span className="bg-sunken text-fg-muted ml-auto rounded-md px-2 text-sm">
              {rows.length}
            </span>
          </h2>
          <div className="grid max-h-72 overflow-y-auto p-2 @min-[60rem]:max-h-96">
            {rows.map((v) => (
              <button
                type="button"
                key={v.id}
                aria-pressed={v.id === right}
                onClick={() => {
                  if (v.id !== right) {
                    select(v.id)
                    setBefore(v.previousId ?? right)
                  }
                }}
                className="aria-[pressed=false]:data-row aria-pressed:bg-sunken aria-pressed:border-accent grid cursor-pointer gap-1.5 rounded-r-lg border-l-2 border-transparent p-3 text-left focus:outline-none! focus-visible:ring-2 focus-visible:ring-accent/50 focus-visible:ring-inset"
              >
                <span className="flex flex-wrap items-center justify-between gap-2">
                  <strong className="text-fg-strong text-sm">
                    {label(v.id)}
                  </strong>
                  <span className="text-fg inline-flex items-center gap-1.5 text-xs font-medium">
                    <span
                      aria-hidden="true"
                      className={`size-1.5 rounded-full ${v.id === data.currentId ? 'bg-success' : 'bg-fg-muted'}`}
                    />
                    {status(v)}
                  </span>
                </span>
                <span className="text-fg-muted text-sm tabular-nums">
                  {date(v.publishedAt ?? v.createdAt)}
                </span>
              </button>
            ))}
          </div>
          <div className="border-border-subtle grid gap-4 border-t p-5 text-sm">
            <div className="flex items-center gap-3">
              <UserRound size={17} className="text-fg-muted shrink-0" />
              <div>
                <div className="text-fg-muted">
                  {vi ? 'Người thực hiện' : 'Author'}
                </div>
                <strong className="wrap-anywhere">
                  {current.authorName || (vi ? 'Chưa có thông tin' : 'Unknown')}
                </strong>
              </div>
            </div>
            {current.effectiveAt && (
              <div className="flex items-center gap-3">
                <CalendarDays size={17} className="text-fg-muted shrink-0" />
                <div>
                  <div className="text-fg-muted">
                    {vi ? 'Ngày hiệu lực' : 'Effective date'}
                  </div>
                  <strong>{date(current.effectiveAt)}</strong>
                </div>
              </div>
            )}
            <div>
              <h3 className="mb-1 text-sm font-semibold">
                {vi ? 'Lý do thay đổi' : 'Reason for change'}
              </h3>
              <p className="text-fg-muted leading-relaxed wrap-anywhere">
                {current.reason || '—'}
              </p>
            </div>
            <StatusControls key={current.id + current.lastChangeId} row={current} kind={kind} vi={vi} />
            {current.feeChange && (
              <span>{vi ? 'Thay đổi phí' : 'Fee change'}</span>
            )}
            {current.appendixTo && (
              <span>
                {vi ? 'Phụ lục của ' : 'Appendix to '}
                {label(current.appendixTo)}
              </span>
            )}
            {(['vi', 'en'] as const).map(
              (l) =>
                (l === 'vi' ? current.sourceViId : current.sourceEnId) && (
                  <Button
                    key={l}
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      downloadSource(kind, current, l).catch(() =>
                        setFailed(true)
                      )
                    }
                  >
                    <Download size={16} />
                    {vi ? 'Word gốc' : 'Original Word file'} · {l.toUpperCase()}
                  </Button>
                )
            )}
          </div>
        </aside>
        <section className="bg-paper border-border-subtle min-w-0 overflow-hidden rounded-2xl border">
          <div className="border-border-subtle flex flex-wrap items-center gap-3 border-b px-5 py-3">
            <h2 className="mr-auto flex items-center gap-2 text-base font-semibold">
              <FileText size={18} className="text-accent-text" />
              {comparing
                ? vi
                  ? 'So sánh nội dung'
                  : 'Compare content'
                : label(right)}
            </h2>
            {previous && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setCompare(!compare)}
              >
                <GitCompare size={16} />
                {comparing
                  ? vi
                    ? 'Xem nội dung'
                    : 'View content'
                  : vi
                    ? 'So sánh'
                    : 'Compare'}
              </Button>
            )}
          </div>
          <div
            key={right + lang + comparing}
            className="motion-safe:animate-fade p-5 sm:p-7"
          >
            {!comparing ? (
              <article
                lang={lang}
                className="mx-auto max-w-[72ch] space-y-4 py-3 text-base leading-8 wrap-anywhere [&_h1]:mb-6 [&_h1]:text-center [&_h1]:text-xl [&_h1]:font-bold [&_h2]:font-semibold [&_table]:w-full [&_td]:border [&_td]:p-2"
              >
                {content.markup ? (
                  <div
                    className="legal-typeset min-h-0! overflow-x-auto [&_p]:min-h-1"
                    dangerouslySetInnerHTML={{
                      __html: cleanMarkup(content.markup),
                    }}
                  />
                ) : (
                  b.map(
                    (line, index) =>
                      line.trim() &&
                      (index === 0 ? (
                        <h1 key={index}>{line}</h1>
                      ) : (
                        <p key={index} className="whitespace-pre-wrap">
                          {line}
                        </p>
                      ))
                  )
                )}
              </article>
            ) : (
              <>
                <div className="mb-5 grid gap-4 sm:grid-cols-2">
                  {[left, right].map((id, i) => (
                    <CustomSelect
                      key={i}
                      label={
                        i
                          ? vi
                            ? 'Bản sau'
                            : 'After'
                          : vi
                            ? 'Bản trước'
                            : 'Before'
                      }
                      className="grid min-w-0 gap-2 text-sm font-medium"
                      value={id}
                      onChange={(id) => {
                        if (i) {
                          if (id === left) setBefore(right)
                          select(id)
                        } else {
                          if (id === right) select(left)
                          setBefore(id)
                        }
                      }}
                      options={rows.map((v) => ({
                        value: v.id,
                        label: label(v.id),
                      }))}
                    />
                  ))}
                </div>
                {a.length === b.length &&
                a.every((line, i) => line === b[i]) ? (
                  <p className="bg-sunken rounded-lg p-4 text-center text-sm">
                    {vi ? 'Nội dung giống nhau.' : 'The content is identical.'}
                  </p>
                ) : (
                  <div className="divide-border-subtle divide-y">
                    {Array.from(
                      { length: Math.max(a.length, b.length) },
                      (_, i) =>
                        a[i] !== b[i] && (
                          <div
                            className="grid gap-4 py-4 text-sm leading-relaxed md:grid-cols-2"
                            key={i}
                          >
                            {[a[i], b[i]].map(
                              (line, side) =>
                                line?.trim() && (
                                  <div
                                    key={side}
                                    className={`min-w-0 border-l-2 pl-4 ${side ? 'border-success' : 'border-danger'} ${!a[i]?.trim() || !b[i]?.trim() ? 'md:col-span-2' : ''}`}
                                  >
                                    <p className="text-fg-muted mb-2 text-xs font-semibold">
                                      {label(side ? right : left)} ·{' '}
                                      {side
                                        ? vi
                                          ? 'Nội dung sau'
                                          : 'After'
                                        : vi
                                          ? 'Nội dung trước'
                                          : 'Before'}
                                    </p>
                                    <p className="break-words whitespace-pre-wrap">
                                      {line}
                                    </p>
                                  </div>
                                )
                            )}
                          </div>
                        )
                    )}
                  </div>
                )}
              </>
            )}
          </div>
        </section>
      </div>
      {failed && (
        <Toast
          message={errorToast(
            vi
              ? 'Không tải được tệp Word. Vui lòng kiểm tra bộ quét.'
              : 'Could not download the Word file. Check the scanner.'
          )}
          onDone={() => setFailed(false)}
        />
      )}
    </div>
  )
}

const actions = {
  pause: ['Tạm dừng', 'Pause'],
  resume: ['Khôi phục', 'Resume'],
  revoke: ['Thu hồi', 'Revoke'],
} as const

function StatusControls({ row, kind, vi }: { row: Revision; kind: DocumentKey; vi: boolean }) {
  const passkey = useStaffPasskeyEnabled()
  type Action = keyof typeof actions
  const [action, setAction] = useState<Action | null>(null)
  const [reason, setReason] = useState('')
  const client = useQueryClient()
  const change = useMutation({
    mutationFn: (value: Action) => changeLegalStatus(kind, row, value, reason.trim()),
    onSuccess: () => {
      setAction(null)
      setReason('')
      for (const key of ['legal-library', 'legal-history', 'legal-notices'])
        void client.invalidateQueries({ queryKey: ['private', key] })
      void client.invalidateQueries({ queryKey: ['legal', kind] })
    },
  })
  const options: Action[] = row.status === 'active' ? ['pause', 'revoke']
    : row.status === 'paused' ? ['resume', 'revoke']
    : row.status === 'scheduled' ? ['revoke'] : []
  if (!options.length) return null
  const close = () => {
    if (!change.isPending) {
      change.reset()
      setReason('')
      setAction(null)
    }
  }
  const ActionIcon = action === 'revoke' ? Ban : action === 'resume' ? CirclePlay : CirclePause
  const hint = {
    pause: ['Bạn có thể khôi phục phiên bản này sau khi rà soát.', 'You can resume this version after review.'],
    resume: ['Phiên bản này sẽ được áp dụng trở lại.', 'This version will be active again.'],
    revoke: ['Không thể khôi phục phiên bản sau khi thu hồi.', 'Revocation is permanent.'],
  }
  const tone = action === 'resume' ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent-text'
  const lang = vi ? 0 : 1
  return (
    <div className="border-border-subtle flex flex-wrap gap-2 border-t pt-4">
      {options.map(value => {
        const Icon = { pause: CirclePause, resume: CirclePlay, revoke: Ban }[value]
        const tone = {
          pause: 'bg-accent-soft text-accent-text action-hover',
          resume: 'bg-success-soft text-success hover:bg-success hover:text-white',
          revoke: 'bg-danger-soft text-danger hover:bg-danger hover:text-white',
        }[value]
        return (
          <Button key={value} variant="ghost" className={`h-10 flex-1 rounded-lg px-3 font-semibold motion-safe:transition-colors ${tone}`} onClick={() => setAction(value)}>
            <Icon size={16} aria-hidden />
            {actions[value][lang]}
          </Button>
        )
      })}
      {action && (
        <Modal
          title={actions[action][lang] + (vi ? ' phiên bản ' : ' version ') + row.version}
          onClose={close}
          preventClose={change.isPending}
          footer={
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={change.isPending} onClick={close}>{vi ? 'Hủy' : 'Cancel'}</Button>
              <Button
                variant="default"
                disabled={!reason.trim() || change.isPending}
                onClick={() => change.mutate(action)}
              >
                <ActionIcon size={16} aria-hidden />
                {change.isPending ? (vi ? 'Đang xử lý…' : 'Updating…') : action === 'revoke' ? (vi ? 'Xác nhận thu hồi' : 'Confirm revocation') : actions[action][lang]}
              </Button>
            </div>
          }
        >
          {action === 'revoke' ? (
            <div className="mt-5 mb-5 space-y-4">
              <div className="flex items-center gap-3">
                <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-lg">
                  <FileText size={20} aria-hidden />
                </span>
                <p className="text-fg-strong min-w-0 text-sm leading-snug font-semibold wrap-anywhere">
                  {row.copy[vi ? 'vi' : 'en'].title}
                </p>
              </div>
              <div role="note" className="bg-danger-soft flex items-start gap-2.5 rounded-lg px-3 py-3 text-sm">
                <Ban size={17} aria-hidden className="text-danger mt-0.5 shrink-0" />
                <div className="space-y-1">
                  <p className="text-danger font-semibold">{hint.revoke[lang]}</p>
                  <p className="text-fg">{vi ? 'Lịch sử xác nhận vẫn được giữ lại.' : 'Existing receipts are retained.'}</p>
                </div>
              </div>
            </div>
          ) : (
            <div className="bg-sunken mb-5 flex items-start gap-3 rounded-xl p-4">
              <span className={`grid size-10 shrink-0 place-items-center rounded-lg ${tone}`}>
                <ActionIcon size={20} aria-hidden />
              </span>
              <div className="min-w-0 space-y-1">
                <p className="text-fg-strong text-sm font-semibold wrap-anywhere">{row.copy[vi ? 'vi' : 'en'].title}</p>
                <p className="text-fg-muted text-sm leading-relaxed">{hint[action][lang]}</p>
              </div>
            </div>
          )}
          <label className="block text-sm">
            <span className="mb-2 flex items-center justify-between gap-3">
              <span className="font-semibold">{action === 'revoke' ? (vi ? 'Lý do thu hồi' : 'Reason for revocation') : (vi ? 'Lý do' : 'Reason')} <RequiredMark /></span>
              <span className="text-fg-muted text-xs tabular-nums">{reason.length}/500</span>
            </span>
            <textarea required maxLength={500} rows={action === 'revoke' ? 3 : 4} value={reason} disabled={change.isPending}
              placeholder={vi ? 'Nhập lý do để lưu vào nhật ký thay đổi' : 'Enter a reason for the change log'}
              onChange={event => setReason(event.target.value)}
              className="bg-paper border-border focus:border-accent focus:ring-accent/15 block w-full resize-y rounded-lg border p-3 leading-relaxed focus:ring-2 focus:!outline-none motion-safe:transition-shadow" />
          </label>
          {change.isError && (
            <Toast
              message={errorToast(
                passkey && change.error instanceof ApiError &&
                (change.error.code === 'STAFF_ACTION_VERIFICATION_REQUIRED' ||
                  change.error.code === 'STAFF_VERIFICATION_REQUIRED')
                  ? vi
                    ? 'Chưa hoàn tất xác minh bằng khóa truy cập. Vui lòng thử lại để thay đổi trạng thái phiên bản.'
                    : 'Passkey verification was not completed. Try again to change the version status.'
                  : vi
                    ? 'Chưa cập nhật được trạng thái. Hãy tải lại phiên bản và thử lại.'
                    : 'Could not update the status. Reload the version and try again.'
              )}
              onDone={() => change.reset()}
            />
          )}
        </Modal>
      )}
    </div>
  )
}
