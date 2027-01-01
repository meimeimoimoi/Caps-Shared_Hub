import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useDebouncedValue } from "@/hooks/useDebouncedValue"
import { ListFilter, ListSearchInput, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { paginate } from '@/lib/pagination'
import { AdminLoadError, EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { createPortal, flushSync } from 'react-dom'
import { useRef, useState, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useBlocker, useSearchParams } from 'react-router-dom'
import {
  BookOpen,
  ArrowLeft,
  FilePlus2,
  ChevronRight,
  CloudUpload,
  RefreshCw,
  FilterX,
  TriangleAlert,
  Check,
  Download,
  ExternalLink,
  FileText,
  FileUp,
  History,
  LoaderCircle,
  PanelRight,
  Plus,
  Printer,
  Save,
  Send,
} from 'lucide-react'
import { Records, Register, legalFilterHeader, legalFilterProps } from '@/features/legal/LegalRecords'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { useAuthStore } from '@/features/auth'
import {
  kinds,
  legalRefreshOptions,
  readLibrary,
  legalStatuses,
  standalone,
  type DocumentKey,
  type LibraryItem,
  legalPath,
  original,
  readLegal,
  saveLegal,
  scanWord,
  downloadSource,
  type Kind,
  type Snapshot,
  type Copy,
  type LegalText,
} from '@/features/legal/api/legal'
import { WordEditor } from '@/features/legal/WordEditor'
import { LegalPaper } from '@/features/legal/LegalPaper'
import { toMarkup, importWord } from '@/features/legal/word'
import { Button } from '@/components/ui/actions/button'
import { PageHeader } from '@/components/ui/layout/page-header'
import { useTranslation } from 'react-i18next'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { formControlClassName } from '@/components/ui/forms/form-control'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { ApiError } from '@/lib/api-client'

const documentAction =
  'h-11 rounded-lg transition-colors action-hover'

const titles: Record<string, string> = {
  documents: 'Quản lý văn bản',
  appendices: 'Phụ lục hợp đồng',
  versions: 'Lịch sử phiên bản',
  audit: 'Nhật ký thay đổi',
  consents: 'Lịch sử xác nhận',
  signed: 'Hợp đồng đã ký',
}
type Lang = 'vi' | 'en'
type Dialog = 'import' | 'new' | 'save' | 'publish' | 'change' | 'restore'
const stamp = (s: string) =>
  new Date(s).toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    dateStyle: 'short',
    timeStyle: 'short',
  })
const blank = (title: string): LegalText => ({ title, intro: '', sections: [] })
// The API stores the combined contract, but only the appended sections are editable.
function appendixBase(snapshot: Snapshot) {
  const draft = snapshot.versions[0]
  if (!draft?.appendixTo || draft.publishedAt) return
  return snapshot.versions.find((row) => row.id === draft.appendixTo)?.copy.vi
}

function editableCopy(snapshot: Snapshot): Copy | undefined {
  const copy = snapshot.versions[0]?.copy
  const base = appendixBase(snapshot)
  if (!base || !copy) return copy
  const [heading, ...sections] = copy.vi.sections.slice(base.sections.length)
  if (!heading) return copy
  return { ...copy, vi: { title: heading.title, intro: heading.body, sections } }
}

function combineAppendix(base: LegalText, amendment: LegalText): LegalText {
  return {
    title: base.title,
    intro: base.intro,
    sections: [
      ...base.sections,
      { title: amendment.title, body: amendment.intro },
      ...amendment.sections,
    ],
  }
}
const complete = (t: LegalText) =>
  !!t.title.trim() &&
  t.title.length <= 250 &&
  (!!t.intro.trim() || t.sections.some((s) => s.body.trim()))
const failure = (e: unknown) => {
  if (e instanceof ApiError) {
    if (e.status === 429) {
      const seconds = Math.max(1, Math.ceil(((e.retryAt ?? Date.now() + 60_000) - Date.now()) / 1000))
      return `Quá nhiều yêu cầu. Vui lòng thử lại sau ${seconds} giây. Nội dung đang soạn vẫn được giữ lại.`
    }
    if (e.code === 'FILE_SCAN_UNAVAILABLE' || e.status === 503)
      return 'Bộ quét hoặc dịch vụ xác minh chưa sẵn sàng. Vui lòng thử lại.'
    if (e.code === 'FILE_SCAN_REJECTED')
      return 'Tệp không vượt qua kiểm tra an toàn.'
    if (e.status === 409)
      return 'Đã có phiên bản mới. Hãy kiểm tra lịch sử trước khi tiếp tục.'
    if (e.status === 403)
      return 'Bạn chưa có quyền thực hiện thao tác này. Hãy kiểm tra quyền quản trị và phiên đăng nhập.'
    if (e.code === 'LEGAL_WORD_INVALID')
      return 'Tệp không hợp lệ hoặc phiên tải lên đã hết hạn. Vui lòng chọn lại tệp.'
    if (e.status === 413) return 'Nội dung vượt giới hạn cho phép.'
    if (e.code === 'LEGAL_INVALID')
      return 'Kiểm tra nội dung, phần gốc của phụ lục và ngày hiệu lực.'
  }
  return 'Không thể hoàn tất thao tác. Nội dung đang soạn vẫn được giữ lại.'
}
export default function AdminLegalPage() {
  const nav = useAdminNav()
  const scope = useAuthStore((s) => s.sessionScope)
  const [params, setParams] = useSearchParams()
  const requestedView = params.get('view') ?? 'documents'
  const view = requestedView === 'audit' && params.get('log') === 'consents' ? 'consents' : requestedView
  const { i18n } = useTranslation()
  const versions = view === 'versions'
  const consentLog = view === 'consents'
  const recordsView = versions || view === 'audit' || consentLog
  const english = versions && i18n.language.startsWith('en')
  const appendix = view === 'appendices'
  const options = appendix
    ? kinds.filter((k) => ['contract', 'expert-agreement', 'nda'].includes(k))
    : kinds
  const requested = params.get('kind') ?? ''
  const [editing, setEditing] = useState(false)
  const library = useQuery({
    ...legalRefreshOptions,
    // Direct schedule edits can bypass SignalR and invalidate the local timer.
    refetchOnWindowFocus: ({ state }) =>
      state.data?.some((row) => row.status === 'scheduled') || state.status === 'error'
        ? 'always'
        : false,
    queryKey: ['private', 'legal-library', scope],
    queryFn: readLibrary,
    enabled: view !== 'signed',
    gcTime: 0,
    retry: false,
  })
  const receiptKind = consentLog ? options.find((k) => k === requested) : undefined
  const draftKey =
    !consentLog &&
    !appendix &&
    /^draft-[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(requested)
      ? (requested as DocumentKey)
      : null
  const directory =
    view === 'documents' && !draftKey && !options.some((k) => k === requested)
  const appliedTo = library.data?.find((d) => d.kind === draftKey)?.appliedTo
  const kind =
    draftKey ?? options.find((k) => k === params.get('kind')) ?? options[0]
  const history = useQuery({
    queryKey: ['private', 'legal-history', scope, kind],
    queryFn: () => readLegal(kind, '/history'),
    enabled: !directory && view !== 'signed' && !consentLog,
    gcTime: 0,
    retry: false,
    ...legalRefreshOptions,
  })
  // A scheduled revision can take effect without a new write or hub event.
  const libraryRows = library.data
  const historyRows = history.data?.versions
  const refreshLibrary = library.refetch
  const refreshHistory = history.refetch
  useEffect(() => {
    if (consentLog || view === 'signed') return
    const refreshDue = () => {
      if (document.hidden) return
      document.removeEventListener('visibilitychange', refreshDue)
      void refreshLibrary({ cancelRefetch: false })
      if (!directory) void refreshHistory({ cancelRefetch: false })
    }
    const schedule = () => {
      const now = Date.now()
      let next = Infinity
      for (const row of [...(libraryRows ?? []), ...(historyRows ?? [])]) {
        const at = row.effectiveAt && Date.parse(row.effectiveAt)
        if (at && at > now) next = Math.min(next, at)
      }
      if (!Number.isFinite(next)) return
      timer = setTimeout(() => {
        if (Date.now() >= next) {
          if (document.hidden) document.addEventListener('visibilitychange', refreshDue)
          else refreshDue()
        }
        schedule()
      }, Math.min(next - now + 500, 2_147_483_647))
    }
    let timer: ReturnType<typeof setTimeout> | undefined
    schedule()
    return () => {
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', refreshDue)
    }
  }, [consentLog, view, directory, libraryRows, historyRows, refreshLibrary, refreshHistory])
  const back = (
    <Button
      variant="ghost"
      className={documentAction}
      onClick={() => setParams({ view: 'documents' })}
    >
      <ArrowLeft size={16} />
      Danh sách văn bản
    </Button>
  )
  const select = standalone(kind) ? (
    back
  ) : (
    <CustomSelect
      label={english ? 'Document type' : 'Loại văn bản'}
      {...legalFilterProps}
      value={consentLog ? receiptKind ?? "all" : kind}
      options={[
        ...(consentLog ? [{ value: "all", label: "Tất cả văn bản" }] : []),
        ...options.map((k) => ({ value: k, label: original(k)[english ? 'en' : 'vi'].title })),
      ]}
      onChange={(k) => {
        if (consentLog) {
          setParams(k === "all" ? { view } : { view, kind: k }, { preventScrollReset: true })
          return
        }
        if (k !== kind) setParams({ view, kind: k }, { preventScrollReset: recordsView })
      }}
    />
  )
  const title = english ? 'Version history' : titles[view] ?? titles.documents
  const logView = consentLog || view === 'audit'
  const [filters, setFilters] = useState({ view, requested, search: '', version: '', action: '' })
  const empty = { view, requested, search: '', version: '', action: '' }
  const current = filters.view === view && filters.requested === requested ? filters : empty
  const debounced = useDebouncedValue(current.search.trim())
  const search = current.search.trim() ? debounced : ''
  const versionOptions = [...new Set(consentLog
    ? libraryRows?.filter(item => item.publishedAt && (!receiptKind || item.kind === receiptKind)).map(item => item.version)
    : historyRows?.map(row => row.version)
  )].sort((a, b) => b - a)
  const paramsForLog = new URLSearchParams()
  if (search) paramsForLog.set('search', search)
  if (current.version) paramsForLog.set('version', current.version)
  const queryString = paramsForLog.size ? '&' + paramsForLog.toString() : ''
  const shared = (
    <>
    <PageHeader
      title={title}
      actions={view !== 'signed' ? select : null}
      className={!standalone(kind) ? legalFilterHeader : undefined}
    />
    {logView && (
      <ListToolbar className="mt-5 items-end">
        <ListSearchInput
          className="basis-64"
          placeholder={consentLog ? 'Tìm theo tên người xác nhận' : 'Tìm người thực hiện hoặc lý do thay đổi'}
          value={current.search}
          maxLength={150}
          onChange={(e) => setFilters({ ...current, search: e.target.value })}
        />
        {!consentLog && (
          <ListFilter
            label="Thao tác"
            className="w-full sm:w-44 [&>span:first-child]:sr-only"
            value={current.action}
            options={[
              { value: '', label: 'Tất cả thao tác' },
              { value: 'published', label: 'Công bố' },
              { value: 'draft', label: 'Lưu nháp' },
              { value: 'pause', label: 'Tạm dừng' },
              { value: 'resume', label: 'Khôi phục' },
              { value: 'revoke', label: 'Thu hồi' },
            ]}
            onChange={(action) => setFilters({ ...current, action })}
          />
        )}
        <ListFilter
          label="Phiên bản"
          className="w-full sm:w-52 [&>span:first-child]:sr-only"
          value={current.version}
          options={[
            { value: '', label: 'Tất cả phiên bản' },
            ...versionOptions.map(version => ({ value: String(version), label: 'Phiên bản ' + version })),
          ]}
          onChange={(version) => setFilters({ ...current, version })}
        />
        <button type="button" title="Xóa bộ lọc" aria-label="Xóa bộ lọc"
          className="bg-paper border-border-control text-fg-muted action-hover grid size-11 cursor-pointer place-items-center rounded-lg border transition-colors"
          onClick={() => {
            setFilters(empty)
            if (consentLog && receiptKind) setParams({ view }, { preventScrollReset: true })
          }}>
          <FilterX size={18} />
        </button>
      </ListToolbar>
    )}
    </>
  )
  return (
    <AdminLayout {...nav} section="legal" activeView={view} breadcrumb={title}>
      {directory ? (
        <Library
          items={library.data}
          failed={library.isError && !library.data}
          busy={library.isFetching}
          retry={() => void library.refetch()}
        />
      ) : view === 'signed' ? (
        <Register />
      ) : consentLog ? (
        <>
          {shared}
          <Register key={(receiptKind ?? "all") + queryString} filters={queryString} audit kind={receiptKind} />
        </>
      ) : history.isError && !history.data ? (
        <>
          {shared}
          <div className="bg-paper border-border-subtle mt-5 rounded-2xl border py-4">
            <AdminLoadError
              title="Không tải được văn bản"
              busy={history.isFetching}
              retry={() => void history.refetch()}
            />
          </div>
        </>
      ) : !history.data ? (
        <>
          {shared}
          {recordsView ? (
            <div
              className="bg-paper border-border-subtle mt-5 overflow-hidden rounded-2xl border motion-safe:animate-fade motion-safe:[animation-delay:120ms]"
            >
              <table className="w-full table-fixed">
                <tbody>
                  <SkeletonRows cols={versions ? 2 : 5} rows={versions ? 7 : 4} />
                </tbody>
              </table>
            </div>
          ) : (
            <p role="status" className="mt-5">
              Đang tải văn bản…
            </p>
          )}
        </>
      ) : view === 'audit' || view === 'versions' ? (
        <>
          {shared}
          {appliedTo && (
            <Button
              className="mt-3"
              variant="ghost"
              onClick={() => setParams({ view, kind: appliedTo })}
            >
              <ArrowLeft size={16} />
              Lịch sử công bố
            </Button>
          )}
          <div key={kind + view + params.get('revision')} className="motion-safe:animate-enter">
            <Records key={logView ? queryString + current.action : view} filters={{ search, version: current.version, action: current.action }} kind={kind} data={history.data} audit={view === 'audit'} revision={params.get('revision')} />
          </div>
          {!versions && library.data
            ?.filter((d) => d.appliedTo === kind)
            .map((d) => (
              <Button
                key={d.id}
                className="mt-3 max-w-full text-sm"
                variant="ghost"
                onClick={() => setParams({ view, kind: d.kind })}
              >
                <History size={16} />
                <span className="truncate">
                  Xem bản nháp gốc · {stamp(d.createdAt)}
                </span>
              </Button>
            ))}
        </>
      ) : appliedTo && !editing ? (
        <div className="paper p-5">
          {back}
          <Button onClick={() => setParams({ kind: appliedTo })}>
            Mở văn bản đã công bố
          </Button>
        </div>
      ) : appendix && !editing &&
        !history.data.versions[0]?.publishedAt &&
        !history.data.versions[0]?.appendixTo ? (
        <>
          {shared}
          <div className="paper mt-5 p-6">
            <EmptyState
              appearance="accent"
              title="Cần công bố văn bản gốc trước khi thêm phụ lục"
              actions={
                <Button onClick={() => setParams({ view: 'documents', kind })}>
                  Mở văn bản gốc
                </Button>
              }
            />
          </div>
        </>
      ) : (
        <Editor
          key={scope + kind + view}
          title={title}
          selector={appendix ? select : back}
          items={library.data}
          importing={params.get('action') === 'upload'}
          kind={kind}
          initial={history.data}
          onEditing={setEditing}
          appendix={appendix}
        />
      )}
    </AdminLayout>
  )
}

function Library({
  items,
  failed,
  retry,
  busy,
}: {
  items?: LibraryItem[]
  failed: boolean
  retry: () => void
  busy: boolean
}) {
  const [, go] = useSearchParams()
  const create = (upload: boolean) =>
    go({
      kind: 'draft-' + crypto.randomUUID(),
      ...(upload ? { action: 'upload' } : {}),
    })
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const [documentType, setDocumentType] = useState('all')
  const filtered = !!query.trim() || !!status || documentType !== 'all'
  const [page, setPage] = useState(1)
  const [size, setSize] = useState(12)
  const search = query.trim().toLocaleLowerCase('vi')
  const matches = items?.filter((item) => {
    if (item.appliedTo) return false
    const type = standalone(item.kind) ? 'unassigned' : item.kind
    if (documentType !== 'all' && documentType !== type) return false
    if (status && status !== item.status) return false
    return item.title.toLocaleLowerCase('vi').includes(search)
  })
  const library = paginate(matches ?? [], page - 1, size)

  return (
    <>
      <PageHeader
        title="Quản lý văn bản"
        actions={
          <>
            <Button
              className="h-11"
              variant="outline"
              onClick={() => create(false)}
            >
              <Plus size={17} />
              Tạo mới
            </Button>
            <Button className="h-11" onClick={() => create(true)}>
              <FileUp size={17} />
              Tải tệp lên
            </Button>
          </>
        }
      />
      <ListToolbar className="mt-6 mb-5">
        <ListSearchInput
          label="Tìm văn bản"
          placeholder="Tìm theo tên văn bản"
          className="min-w-0 flex-1 sm:min-w-60"
          value={query}
          onChange={(event) => {
            setQuery(event.target.value)
            setPage(1)
          }}
        />
        <CustomSelect
          {...legalFilterProps}
          label="Loại văn bản"
          value={documentType}
          options={[
            { value: 'all', label: 'Tất cả văn bản' },
            ...kinds.map((kind) => ({ value: kind, label: original(kind).vi.title })),
            { value: 'unassigned', label: 'Chưa gán' },
          ]}
          onChange={(value) => {
            setDocumentType(value)
            setPage(1)
          }}
        />
        <ListFilter
          label="Trạng thái"
          className="w-full sm:w-56 [&>span:first-child]:sr-only"
          value={status}
          onChange={(value) => {
            setStatus(value)
            setPage(1)
          }}
          options={[
            { value: '', label: 'Tất cả trạng thái' },
            ...Object.entries(legalStatuses).map(([value, labels]) => ({ value, label: labels[0] })),
          ]}
        />
      </ListToolbar>
      <section aria-label="Thư viện văn bản" className="@container">
        {failed ? (
          <AdminLoadError title="Không tải được danh sách văn bản" busy={busy} retry={retry} />
        ) : !matches ? (
          <p role="status" className="p-6">Đang tải văn bản…</p>
        ) : !library.total ? (
          <EmptyState
            appearance="accent"
            title={filtered ? 'Không có văn bản phù hợp' : 'Chưa có văn bản nào được lưu'}
            actions={filtered && (
              <Button onClick={() => {
                setQuery('')
                setStatus('')
                setDocumentType('all')
                setPage(1)
              }}>Xóa bộ lọc</Button>
            )}
          />
        ) : (
          <>
            <ul className="grid grid-cols-1 gap-5 @min-[32rem]:grid-cols-2 @min-[49rem]:grid-cols-3 @min-[66rem]:grid-cols-4">
              {library.rows.map((d) => (
                <li key={d.id} className="min-w-0">
                  <button
                    type="button"
                    title={d.title}
                    className="group bg-paper border-border-subtle hover:border-accent/40 focus-visible:outline-accent flex h-full w-full cursor-pointer flex-col overflow-hidden rounded-xl border text-left shadow-sm transition-shadow hover:shadow-md focus-visible:outline-2 focus-visible:outline-offset-2"
                    onClick={() => go(
                      d.publishedAt && items?.some((item) => item.kind === d.kind && item.version > d.version)
                        ? { view: 'versions', kind: d.kind, revision: d.id }
                        : { kind: d.kind }
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={`relative flex aspect-[4/3] w-full items-end justify-center overflow-hidden ${d.status === 'revoked' || d.status === 'replaced' ? 'bg-sunken' : d.status === 'active' ? 'bg-[#d8e8e4]' : 'bg-[#f2e5d9]'}`}
                    >
                      <span className="absolute bottom-[-7%] h-[88%] w-[65%] rotate-6 rounded-t bg-white/60 shadow-sm" />
                      <span className="relative flex h-[86%] w-[68%] flex-col items-center gap-3 rounded-t bg-white px-[6%] pt-[7%] text-center shadow-lg transition-transform duration-300 ease-out group-hover:-translate-y-1 motion-reduce:transition-none">
                        <FileText size={21} className="text-accent-text shrink-0" />
                        <span className="line-clamp-3 font-serif text-xs leading-relaxed font-semibold text-stone-800">{d.title}</span>
                        <span className="w-full border-y border-stone-200 py-1 before:block before:border-t before:border-stone-200" />
                        <span className="w-2/3 self-start border-t border-stone-200" />
                      </span>
                    </span>
                    <span className="flex w-full flex-1 flex-col gap-2 p-4">
                      <span className="flex items-center justify-between gap-2 text-xs font-medium">
                        <span className={`rounded-md px-2 py-1 ${d.status === 'revoked' ? 'bg-red-50 text-red-800' : d.status === 'paused' ? 'bg-amber-50 text-amber-900' : d.status === 'replaced' ? 'bg-sunken text-fg-muted' : d.status === 'active' ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent-text'}`}>
                          {legalStatuses[d.status][0]}
                        </span>
                        <span className="text-fg-muted">Phiên bản {d.version}</span>
                      </span>
                      <span className="text-fg-strong group-hover:text-accent-text line-clamp-3 text-sm leading-relaxed font-semibold break-words">{d.title}</span>
                      <span className="text-fg-muted line-clamp-2 text-xs">{standalone(d.kind) ? 'Chưa gán' : original(d.kind).vi.title}</span>
                      <span className="mt-auto pt-2">
                        <span className="border-border-subtle text-fg-muted flex items-center justify-between border-t pt-3 text-xs tabular-nums">
                          <time dateTime={d.createdAt}>Tạo lúc {stamp(d.createdAt)}</time>
                          <ChevronRight size={16} aria-hidden className="text-accent-text" />
                        </span>
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
            {library.total > 12 && (
              <div className="mt-5">
                <Pagination
                  label="Phân trang văn bản"
                  page={library.pageIndex + 1}
                  pageSize={size}
                  total={library.total}
                  pageSizeOptions={[12, 24, 48]}
                  onPageChange={setPage}
                  onPageSizeChange={(value) => {
                    setSize(value)
                    setPage(1)
                  }}
                />
              </div>
            )}
          </>
        )}
      </section>
    </>
  )
}
export function Editor({
  onEditing,
  items,
  importing,
  kind,
  initial,
  appendix,
  selector,
  title,
}: {
  items?: LibraryItem[]
  importing?: boolean
  kind: DocumentKey
  onEditing?: (editing: boolean) => void
  initial: Snapshot
  appendix: boolean
  selector: React.ReactNode
  title: string
}) {
  const client = useQueryClient()
  const [, setParams] = useSearchParams()
  const [snapshot, setSnapshot] = useState(initial)
  const head = snapshot.versions[0]
  const independent = standalone(kind)
  const [destination, choose] = useState<Kind | ''>('')
  const target = items?.find((d) => d.kind === destination)
  const blockedTarget =
    independent && (!destination || !items || (!!target && !target.publishedAt))
  const [adding, setAdding] = useState(appendix && !!head?.publishedAt)
  const [copy, setCopy] = useState<Copy>(() =>
    adding
      ? { vi: blank('Phụ lục'), en: blank('Appendix') }
      : (editableCopy(initial) ??
        (standalone(kind) ? { vi: blank(''), en: blank('') } : original(kind)))
  )
  const [sources, setSources] = useState<Record<Lang, string | null>>({
    vi: adding ? null : (head?.sourceViId ?? null),
    en: adding ? null : (head?.sourceEnId ?? null),
  })
  const lang = 'vi' as const
  const [notice, setNotice] = useState<ToastContent | null>(null)
  const [dialog, show] = useState<Dialog | null>(
    importing && !head ? 'import' : null
  )
  const [dirty, mark] = useState(false)
  const [creatingVersion, setCreatingVersion] = useState(false)
  const [printing, setPrinting] = useState(false)
  useEffect(() => {
    const prepare = () => flushSync(() => setPrinting(true))
    const finish = () => setPrinting(false)
    window.addEventListener('beforeprint', prepare)
    window.addEventListener('afterprint', finish)
    return () => {
      window.removeEventListener('beforeprint', prepare)
      window.removeEventListener('afterprint', finish)
    }
  }, [])
  const [side, toggleSide] = useState(true)
  const [key, refresh] = useState(0)
  const [reason, setReason] = useState('')
  const [required, setRequired] = useState(false)
  const [date, setDate] = useState('')
  const [fee, setFee] = useState(false)
  const [busy, setBusy] = useState(false)
  const [candidate, setCandidate] = useState<{
    id: string
    name: string
    bytes: number
    text: LegalText
  } | null>(null)
  const [restore, setRestore] = useState(0)
  const fileInput = useRef<HTMLInputElement>(null)
  const doc = useRef<HTMLDivElement>(null)
  const blocker = useBlocker(dirty || busy)
  useEffect(() => {
    if (!dirty) return
    const warn = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])
  const text = copy[lang]
  const draftBase = appendixBase(snapshot)
  const replace = (next: LegalText, id: string | null) => {
    setCopy({ ...copy, [lang]: next })
    setSources({ ...sources, [lang]: id })
    mark(true)
    refresh((x) => x + 1)
    show(null)
    setCandidate(null)
  }
  const standardDays = 7
  const feeChangeDays = 20
  const days = fee ? feeChangeDays : standardDays
  const last =
    target?.effectiveAt ??
    snapshot.versions.find((v) => v.effectiveAt)?.effectiveAt
  const min = new Date(
    Math.max(Date.now() + days * 86400000, last ? Date.parse(last) : 0) +
      31 * 3600000
  )
    .toISOString()
    .slice(0, 10)
  const effectiveAt = date + 'T00:00:00+07:00'
  const ready = complete(copy.vi)
  const mutation = useMutation({
    mutationFn: async (publish: boolean) => {
      await saveLegal(
        kind,
        head?.id ?? null,
        publish
          ? {
              ...(independent && destination
                ? { destination, destinationHead: target?.id ?? null }
                : {}),
              effectiveAt,
              feeChange: fee,
              reason,
              requireAcceptance: required,
            }
          : {
              // Keep the existing API shape and preserve the signed base of older appendices.
              copy: {
                vi: draftBase ? combineAppendix(draftBase, text) : text,
                en:
                  head?.appendixTo && !adding && !head.publishedAt
                    ? copy.en
                    : text,
              },
              reason,
              appendix: adding,
              sourceViId: sources.vi,
              sourceEnId:
                head?.appendixTo && !adding && !head.publishedAt
                  ? sources.en
                  : null,
            }
      )
      return readLegal(publish && destination ? destination : kind, '/history')
    },
    onSuccess: (data, publish) => {
      void client.invalidateQueries({ queryKey: ['private', 'legal-library'] })
      if (publish && destination) {
        void client.invalidateQueries({ queryKey: ['legal', destination] })
        void client.invalidateQueries({
          queryKey: ['private', 'legal-notices'],
        })
        setParams({ kind: destination }, { replace: true })
        return
      }
      const current = data.versions[0]
      setSnapshot(data)
      setCopy(editableCopy(data) ?? current.copy)
      setAdding(false)
      setCreatingVersion(false)
      mark(false)
      refresh((x) => x + 1)
      show(null)
      setReason('')
      setRequired(false)
      setDate('')
      setFee(false)
      setSources({ vi: current.sourceViId, en: current.sourceEnId })
      setNotice(
        publish
          ? 'Đã công bố phiên bản thử nghiệm.'
          : 'Đã lưu bản nháp phiên bản ' + current.version + '.'
      )
      void client.invalidateQueries({ queryKey: ['legal', kind] })
      void client.invalidateQueries({ queryKey: ['private', 'legal-history'] })
      void client.invalidateQueries({ queryKey: ['private', 'legal-notices'] })
    },
    onError: (e) => setNotice(errorToast(failure(e))),
  })
  async function inspect(file?: File) {
    if (!file || busy) return
    if (!/\.docx$/i.test(file.name) || file.size > 10485760 || !file.size) {
      setNotice(errorToast('Chọn tệp .docx có dung lượng tối đa 10 MB.'))
      return
    }
    setBusy(true)
    try {
      const source = await scanWord(kind, lang, file)
      const imported = await importWord(file)
      setCandidate({
        ...source,
        name: file.name,
        bytes: file.size,
        text: imported,
      })
    } catch (e) {
      setNotice(
        errorToast(
          e instanceof ApiError
            ? failure(e)
            : 'Không đọc được tệp. Hãy kiểm tra tệp không bị khóa hoặc hỏng.'
        )
      )
    } finally {
      setBusy(false)
    }
  }
  const close = () => {
    if (!busy && !mutation.isPending) {
      show(null)
      setCandidate(null)
    }
  }
  const sourceRow = snapshot.versions.find(
    (v) =>
      sources[lang] &&
      (lang === 'vi' ? v.sourceViId : v.sourceEnId) === sources[lang]
  )
  const published = !!head?.publishedAt
  const isAppendix = appendix && (adding || !!head?.appendixTo)
  let baseContract = head
  let appendixNumber = adding ? 1 : 0
  if (isAppendix) {
    // Follow the linked revisions so numbering restarts for each base contract.
    for (const revision of snapshot.versions) {
      if (baseContract.appendixTo === revision.id) {
        baseContract = revision
        appendixNumber++
      }
    }
  }
  const readOnly = published && !creatingVersion && !adding
  const label = standalone(kind)
    ? text.title || 'Văn bản mới'
    : original(kind)[lang].title
  const replacing = Boolean(
    head ||
    dirty ||
    text.intro.trim() ||
    text.sections.some((section) => section.body.trim())
  )
  const locked = busy || mutation.isPending
  const editing = dirty || locked || creatingVersion || !!dialog || printing
  useEffect(() => {
    onEditing?.(editing)
    return () => onEditing?.(false)
  }, [editing, onEditing])

  // Only adopt fresh server snapshots when no local work is in progress.
  const lastInitial = useRef(initial)
  useEffect(() => {
    if (editing || lastInitial.current === initial) return
    lastInitial.current = initial
    const next = initial.versions[0]
    if (!next || (head && next.version < head.version)) return
    setSnapshot(initial)
    if (adding || next === head) return
    setCopy(editableCopy(initial) ?? next.copy)
    setSources({ vi: next.sourceViId, en: next.sourceEnId })
    refresh((x) => x + 1)
  }, [initial, editing, adding, head])
  return (
    <>
      <PageHeader
        title={title}
        badge={readOnly && head && (
          <span className={`ml-1 inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-medium ${
            head.status === 'active' ? 'bg-success-soft text-success'
              : head.status === 'scheduled' ? 'bg-blue-50 text-blue-800'
              : head.status === 'paused' ? 'bg-amber-50 text-amber-900'
              : head.status === 'revoked' ? 'bg-danger-soft text-danger'
              : 'bg-sunken text-fg-muted'
          }`}>
            <span aria-hidden className="size-1.5 rounded-full bg-current" />
            {legalStatuses[head.status][0]}
          </span>
        )}
        help={readOnly
          ? 'Văn bản đã công bố chỉ cho phép xem. Chọn “Tạo phiên bản mới” để soạn bản nháp từ nội dung này.'
          : 'Chọn “Tải tệp lên” để thay nội dung đang soạn. Lưu nháp để giữ tệp gốc cùng phiên bản.'}
        actions={
          readOnly ? (
            <Button
              className="h-11 gap-2.5 rounded-lg px-4 font-semibold shadow-sm hover:shadow-md motion-safe:transition-[background-color,box-shadow,transform] motion-safe:active:scale-[0.98]"
              disabled={locked}
              onClick={() => setCreatingVersion(true)}
            >
              <FilePlus2 size={18} aria-hidden />
              Tạo phiên bản mới
            </Button>
          ) : (
          <>
            <Button
              variant="outline"
              className="h-11"
              disabled={locked}
              onClick={() => show('import')}
            >
              <FileUp size={17} />
              Tải tệp lên
            </Button>
            {dirty || !head || creatingVersion || adding ? (
              <Button
                className="h-11 min-w-32 rounded-lg"
                disabled={locked || (published && !dirty)}
                onClick={() => show('save')}
              >
                <Save size={17} />
                Lưu nháp
              </Button>
            ) : (
              <Button
                className="h-11 min-w-32 rounded-lg"
                title={
                  !ready ? 'Cần tiêu đề và nội dung để công bố' : undefined
                }
                disabled={!ready || locked}
                onClick={() => show('publish')}
              >
                <Send size={17} />
                Công bố
              </Button>
            )}
          </>
          )
        }
      />
      <div className="my-5 flex flex-wrap items-end gap-3">
        {selector}
        <div className="ml-auto flex flex-wrap items-center gap-2 [&>button]:h-11 [&>button]:rounded-lg">
          <Button
            variant="ghost"
            className={documentAction}
            onClick={() => window.print()}
          >
            <Printer size={17} />
            In / Lưu PDF
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label="Thông tin phiên bản và mục lục"
            title={
              side ? 'Ẩn thông tin và mục lục' : 'Hiện thông tin và mục lục'
            }
            aria-expanded={side}
            aria-controls="legal-details"
            className={documentAction + ' w-11'}
            onClick={() => toggleSide(!side)}
          >
            <PanelRight size={19} aria-hidden="true" />
          </Button>
        </div>
      </div>
      <div
        className={
          'grid items-start transition-[grid-template-columns,column-gap] duration-[var(--motion-exit)] ease-[var(--motion-ease-enter)] motion-reduce:transition-none ' +
          (side
            ? 'gap-5 xl:grid-cols-[minmax(0,1fr)_290px]'
            : 'gap-0 xl:grid-cols-[minmax(0,1fr)_0px]')
        }
      >
        <div ref={doc} className="min-w-0">
          {printing &&
            createPortal(
              <div
                className="legal-print fixed top-0 -left-[300mm] w-[210mm] print:static print:w-auto"
                aria-hidden="true"
              >
                <LegalPaper label={label} html={toMarkup(text)} />
              </div>,
              document.body
            )}
          {readOnly ? (
            <LegalPaper label={label} html={toMarkup(text)} />
          ) : (
          <WordEditor
            key={lang + key}
            value={text}
            label={label}
            onChange={(next) => {
              setCopy((c) => ({ ...c, [lang]: next }))
              mark(true)
            }}
          />
          )}
        </div>
        <aside
          id="legal-details"
          inert={!side}
          className={
            'min-w-0 transition-opacity duration-[var(--motion-feedback)] motion-reduce:transition-none xl:sticky xl:top-3 ' +
            (side ? 'opacity-100' : 'hidden overflow-hidden opacity-0 xl:block')
          }
        >
          <div className="space-y-4 xl:w-[290px]">
            <section className="paper p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">
                  {isAppendix
                    ? baseContract.appendixTo ? 'Phụ lục' : `Phụ lục ${String(appendixNumber).padStart(2, '0')}`
                    : `Phiên bản ${(head?.version ?? 1) + (published && creatingVersion ? 1 : 0)}`}
                </h2>
                <span className="bg-accent-soft text-accent-text rounded-md px-2 py-1 text-xs font-semibold">
                  {creatingVersion && !dirty ? 'Đang soạn' : dirty
                    ? 'Chưa lưu'
                    : adding
                      ? 'Đang soạn'
                      : !head
                        ? 'Mặc định'
                        : !published
                          ? 'Bản nháp'
                          : legalStatuses[head.status][0]}
                </span>
              </div>
              <div className="my-4 space-y-3 text-sm">
                {isAppendix && !baseContract.appendixTo && (
                  <p className="flex justify-between gap-2">
                    <span>Hợp đồng gốc</span>
                    <span className="font-medium">Phiên bản {baseContract.version}</span>
                  </p>
                )}
                {head && !creatingVersion && !adding && (
                  <p className="flex justify-between gap-2">
                    <span>Cập nhật</span>
                    {stamp(head.createdAt)}
                  </p>
                )}
                {head?.effectiveAt && !creatingVersion && !adding && (
                  <p className="flex justify-between gap-2">
                    <span>Hiệu lực</span>
                    {stamp(head.effectiveAt)}
                  </p>
                )}
              </div>
              <div className="border-border border-t pt-3">
                {sourceRow && (
                  <Button
                    variant="ghost"
                    onClick={() =>
                      downloadSource(kind, sourceRow, lang).catch((e) =>
                        setNotice(errorToast(failure(e)))
                      )
                    }
                  >
                    <Download size={16} />
                    Tải tệp gốc
                  </Button>
                )}
                <Button
                  variant="ghost"
                  onClick={() => setParams({ kind, view: 'versions' })}
                >
                  <History size={16} />
                  Lịch sử phiên bản
                </Button>
                {!standalone(kind) && (
                  <a
                    href={legalPath(kind)}
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent-text flex items-center gap-2 px-4 py-2 text-sm font-medium"
                  >
                    <ExternalLink size={16} />
                    Xem trang công khai
                  </a>
                )}
              </div>
            </section>
            <section className="paper p-4">
              <h2 className="mb-3 flex items-center gap-2 font-semibold">
                <BookOpen size={17} />
                Mục lục
              </h2>
              <div className="max-h-[38vh] space-y-1 overflow-y-auto">
                {[text.title, ...text.sections.map((s) => s.title)].map(
                  (line, i) => (
                    <button
                      key={i}
                      className="hover:bg-surface-muted flex w-full items-start gap-2 rounded-lg px-2 py-2 text-left text-sm"
                      onClick={() =>
                        doc.current
                          ?.querySelectorAll(
                            '.legal-typeset :is(h1,h2,h3,h4,h5,h6)'
                          )
                          [i]?.scrollIntoView({
                            block: 'center',
                            behavior: 'smooth',
                          })
                      }
                    >
                      <ChevronRight size={14} className="mt-1 shrink-0" />
                      {line || 'Chưa đặt tên'}
                    </button>
                  )
                )}
              </div>
            </section>
            {snapshot.versions.length > 1 && !adding && !readOnly && !draftBase && (
              <section className="paper p-4">
                <h2 className="mb-3 font-semibold">Mở phiên bản cũ</h2>
                <CustomSelect
                  label="Phiên bản"
                  value=""
                  options={snapshot.versions.slice(1).map((v) => ({
                    value: v.id,
                    label: 'Phiên bản ' + v.version + ' · ' + stamp(v.createdAt),
                  }))}
                  placeholder="Chọn phiên bản"
                  onChange={(id) => {
                    setRestore(snapshot.versions.findIndex((v) => v.id === id))
                    show('restore')
                  }}
                />
              </section>
            )}
          </div>
        </aside>
      </div>
      {dialog === 'import' && (
        <Modal
          title={candidate ? 'Xem trước văn bản' : 'Tải tệp lên'}
          size={candidate ? 'xl' : 'md'}
          onClose={close}
          preventClose={busy}
          footer={
            <>
              {candidate && replacing && (
                <div className="mr-auto flex items-center gap-2 self-center text-sm max-sm:w-full">
                  <TriangleAlert
                    size={16}
                    className="text-accent-text shrink-0"
                  />
                  {draftBase || adding
                    ? 'Chỉ thay nội dung phụ lục. Hợp đồng gốc được giữ nguyên.'
                    : 'Nội dung đang soạn sẽ được thay thế.'}
                </div>
              )}
              <Button variant="outline" disabled={busy} onClick={close}>
                Hủy
              </Button>
              {candidate && (
                <Button
                  disabled={busy}
                  onClick={() => replace(candidate.text, candidate.id)}
                >
                  <Check size={17} />
                  {replacing ? 'Thay nội dung' : 'Nhập văn bản'}
                </Button>
              )}
            </>
          }
        >
          <input
            type="file"
            accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            ref={fileInput}
            hidden
            onChange={(e) => {
              void inspect(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          {candidate ? (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-lg">
                  <FileText size={21} />
                </span>
                <div className="min-w-0 flex-1 basis-36">
                  <p
                    title={candidate.name}
                    className="text-text-strong truncate text-sm font-semibold"
                  >
                    {candidate.name}
                  </p>
                  <span
                    role="status"
                    className="text-text-muted flex items-center gap-1.5 text-xs"
                  >
                    {busy ? (
                      <>
                        <LoaderCircle size={14} className="animate-spin" />
                        Đang kiểm tra tệp…
                      </>
                    ) : (
                      <>
                        DOCX ·{' '}
                        {new Intl.NumberFormat('vi-VN', {
                          maximumFractionDigits: 1,
                        }).format(
                          candidate.bytes >= 1048576
                            ? candidate.bytes / 1048576
                            : Math.max(1, candidate.bytes / 1024)
                        )}{' '}
                        {candidate.bytes >= 1048576 ? 'MB' : 'KB'}
                      </>
                    )}
                  </span>
                </div>
                <Button
                  className="ml-auto h-9 px-3"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => fileInput.current?.click()}
                >
                  <RefreshCw size={15} />
                  Đổi tệp
                </Button>
              </div>
              <div className="bg-desk border-border -mx-5 mt-4 -mb-5 overflow-x-auto border-t p-3 md:-mx-6 md:-mb-6 md:p-6">
                <LegalPaper
                  html={toMarkup(candidate.text)}
                  label={candidate.text.title || label}
                />
              </div>
            </>
          ) : (
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault()
                if (e.dataTransfer.files.length === 1)
                  void inspect(e.dataTransfer.files[0])
                else setNotice(errorToast('Mỗi lần chỉ được tải lên một tệp.'))
              }}
              className="bg-accent-soft mt-5 flex flex-col items-center gap-4 rounded-xl px-6 py-12 text-center"
            >
              {busy ? (
                <>
                  <LoaderCircle
                    className="text-accent-text animate-spin"
                    size={32}
                  />
                  <p role="status">Đang quét và đọc tệp…</p>
                </>
              ) : (
                <>
                  <span className="bg-paper border-border grid size-14 place-items-center rounded-xl border">
                    <CloudUpload size={28} className="text-accent-text" />
                  </span>
                  <strong>Kéo thả tệp vào đây</strong>
                  <Button onClick={() => fileInput.current?.click()}>
                    <FileUp size={16} />
                    Chọn tệp
                  </Button>
                  <span className="text-text-muted text-sm">
                    DOCX · Tối đa 10 MB
                  </span>
                </>
              )}
            </div>
          )}
        </Modal>
      )}
      {(dialog === 'save' || dialog === 'publish') && (
        <Modal
          title={dialog === 'save' ? 'Lưu bản nháp' : 'Công bố văn bản'}
          titleAddon={dialog === 'publish' && (
            <HelpTip label="Công bố văn bản">
              Văn bản được công bố ngay khi bạn xác nhận và bắt đầu áp dụng từ 00:00 ngày hiệu lực theo giờ Việt Nam.
            </HelpTip>
          )}
          onClose={close}
          preventClose={mutation.isPending}
          footer={
            <>
              <Button
                variant="outline"
                disabled={mutation.isPending}
                onClick={close}
              >
                Hủy
              </Button>
              <Button
                disabled={
                  mutation.isPending ||
                  !reason.trim() ||
                  (dialog === 'publish' ? blockedTarget || date < min : !ready)
                }
                onClick={() => {
                  if (dialog === 'save' && head?.appendixTo && !head.publishedAt && !draftBase) {
                    setNotice(errorToast('Không tìm thấy hợp đồng gốc. Hãy mở lại phụ lục.'))
                    return
                  }
                  mutation.mutate(dialog === 'publish')
                }}
              >
                {mutation.isPending ? (
                  <LoaderCircle size={16} aria-hidden className="animate-spin motion-reduce:animate-none" />
                ) : dialog === 'save' ? (
                  <Save size={16} aria-hidden />
                ) : (
                  <Send size={16} aria-hidden />
                )}
                {mutation.isPending
                  ? 'Đang xử lý…'
                  : dialog === 'save'
                    ? 'Lưu nháp'
                    : 'Xác nhận công bố'}
              </Button>
            </>
          }
        >
          <div className="mt-4 space-y-4">
            <div className="bg-surface-muted flex items-center gap-3 rounded-xl p-3">
              <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-lg">
                <FileText size={20} aria-hidden />
              </span>
              <span className="text-fg-strong min-w-0 text-sm leading-relaxed font-semibold break-words">
                {text.title || label}
              </span>
            </div>
            {dialog === 'save' && !ready && (
              <p>Cần điền tiêu đề và nội dung để lưu.</p>
            )}
            {dialog === 'publish' && independent && (
              <>
                <div className="flex items-center gap-1.5 text-sm font-semibold">
                  Nơi áp dụng <RequiredMark />
                  <HelpTip label="Nơi áp dụng">
                    Chọn mục trên nền tảng mà văn bản này sẽ thay thế khi có hiệu lực. Nếu mục đó đang có bản nháp, hãy xử lý bản nháp trước.
                  </HelpTip>
                </div>
                <CustomSelect
                  className="-mt-2 [&>span:first-child]:sr-only"
                  label="Nơi áp dụng"
                  placeholder="Chọn văn bản trên nền tảng"
                  value={destination}
                  options={kinds.map((k) => ({
                    value: k,
                    label: original(k).vi.title,
                  }))}
                  onChange={(v) => {
                    choose(v as Kind)
                    setDate('')
                  }}
                />
                {target && (
                  <p role="status" className="text-sm leading-relaxed break-words">
                    {target.publishedAt
                      ? 'Bản mới sẽ thay thế khi có hiệu lực'
                      : 'Nơi này đang có bản nháp. Hãy xử lý bản nháp trước khi công bố.'}{' '}
                    · {target.title} (phiên bản {target.version})
                  </p>
                )}
              </>
            )}
            {dialog === 'publish' && (
              <>
                <div className="border-border-subtle divide-border-subtle divide-y overflow-hidden rounded-2xl border text-sm">
                  <div className="flex items-center gap-2 px-3 transition-colors has-checked:bg-accent-soft">
                    <label className="flex min-h-11 flex-1 cursor-pointer items-center gap-3 py-2 has-focus-visible:underline underline-offset-4">
                      <input
                        className="app-custom-checkbox shrink-0 outline-none!"
                        type="checkbox"
                        checked={fee}
                        onChange={(e) => setFee(e.target.checked)}
                      />
                      Thay đổi phí nền tảng
                    </label>
                    <HelpTip label="Thay đổi phí nền tảng">
                      Chọn khi phiên bản này điều chỉnh phí. Thời gian chờ tối thiểu tăng từ {standardDays} lên {feeChangeDays} ngày.
                    </HelpTip>
                  </div>
                  <div role="radiogroup" aria-label="Cách áp dụng văn bản" className="flex flex-wrap items-center gap-x-4 px-3">
                    {[false, true].map((value) => (
                      <label key={String(value)} className="flex min-h-11 cursor-pointer items-center gap-2 py-2">
                        <input
                          className="accent-accent size-4"
                          type="radio"
                          name="acceptanceMode"
                          checked={required === value}
                          onChange={() => setRequired(value)}
                        />
                        {value ? 'Yêu cầu người dùng đồng ý' : 'Chỉ thông báo'}
                      </label>
                    ))}
                    <HelpTip label="Cách áp dụng văn bản">
                      Văn bản có hiệu lực đúng lịch. Nếu cần sự đồng ý, hệ thống ghi nhận riêng từng tài khoản từ ngày có hiệu lực.
                    </HelpTip>
                  </div>
                </div>
                <div>
                  <div className="mb-2 flex flex-wrap items-center gap-1.5 text-sm">
                    <label className="font-semibold" htmlFor="legal-date">
                      Ngày hiệu lực <RequiredMark />
                    </label>
                    <HelpTip label="Ngày hiệu lực">
                      Theo giờ Việt Nam (UTC+7), ngày hiệu lực phải cách thời điểm công bố ít nhất {days} ngày và sau ngày hiệu lực của phiên bản trước.
                    </HelpTip>
                    <span aria-live="polite" className="text-accent-text ml-auto text-xs font-medium tabular-nums">
                      Sớm nhất {min.split('-').reverse().join('/')}
                    </span>
                  </div>
                  <DatePicker
                    key={min}
                    initialDate={min}
                    id="legal-date"
                    value={date}
                    onChange={setDate}
                    min={min}
                    max={null}
                    name="effectiveAt"
                    floating
                  />
                  {date && date < min && (
                    <p role="alert" className="text-danger mt-2 text-sm">Hãy chọn lại ngày hiệu lực từ mốc sớm nhất ở trên.</p>
                  )}
                </div>
              </>
            )}
            <label className="block text-sm">
              <span className="flex items-center justify-between gap-3">
                <span className="font-semibold">Lý do thay đổi <RequiredMark /></span>
                <span aria-hidden className="text-fg-muted text-xs tabular-nums">{reason.length}/500</span>
              </span>
              <textarea
                className={formControlClassName + ' mt-2 min-h-20 resize-y rounded-xl! font-normal outline-none! transition-shadow focus:border-accent! focus:ring-3! focus:ring-accent/15!'}
                placeholder="Ví dụ: Cập nhật điều khoản thanh toán"
                required
                maxLength={500}
                rows={dialog === 'publish' ? 2 : 3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
          </div>
        </Modal>
      )}
      {(dialog === 'new' ||
        dialog === 'restore' ||
        blocker.state === 'blocked') && (
        <Modal
          title={
            blocker.state === 'blocked'
              ? 'Rời trang khi chưa lưu?'
              : dialog === 'new'
                ? 'Tạo nội dung mới?'
                : 'Mở phiên bản cũ?'
          }
          onClose={() => {
            if (blocker.state === 'blocked') blocker.reset()
            else close()
          }}
          footer={
            <>
              <Button
                variant="outline"
                onClick={() => {
                  if (blocker.state === 'blocked') blocker.reset()
                  else close()
                }}
              >
                Hủy
              </Button>
              <Button
                onClick={() => {
                  if (blocker.state === 'blocked') {
                    blocker.proceed()
                    return
                  }
                  if (dialog === 'new') replace(blank(label), null)
                  else {
                    const v = snapshot.versions[restore]
                    setCopy(v.copy)
                    setSources({ vi: v.sourceViId, en: v.sourceEnId })
                    mark(true)
                    refresh((x) => x + 1)
                    show(null)
                  }
                }}
              >
                Tiếp tục
              </Button>
            </>
          }
        >
          <p className="mt-4">
            {dialog === 'new' ? 'Nội dung sẽ được thay bằng trang mới. ' : ''}
            Thay đổi chưa lưu sẽ mất. Các phiên bản đã lưu vẫn được giữ nguyên.
          </p>
        </Modal>
      )}
      {notice && <Toast message={notice} onDone={() => setNotice(null)} />}
    </>
  )
}
