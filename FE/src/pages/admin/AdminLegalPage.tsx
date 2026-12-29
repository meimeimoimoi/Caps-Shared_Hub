import { EmptyState } from '@/components/ui/feedback/empty-state'
import { createPortal, flushSync } from 'react-dom'
import { useRef, useState, useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useBlocker, useSearchParams } from 'react-router-dom'
import {
  BookOpen,
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  CloudUpload,
  RefreshCw,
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
import { Records, Register } from '@/features/legal/LegalRecords'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { useAuthStore } from '@/features/auth'
import {
  kinds,
  readLibrary,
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
  'h-11 rounded-lg hover:bg-accent-soft hover:text-accent-text focus-visible:outline-none'

const titles: Record<string, string> = {
  documents: 'Quản lý văn bản',
  appendices: 'Phụ lục hợp đồng',
  versions: 'Lịch sử phiên bản',
  audit: 'Nhật ký thay đổi',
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
const complete = (t: LegalText) =>
  !!t.title.trim() &&
  t.title.length <= 250 &&
  (!!t.intro.trim() || t.sections.some((s) => s.body.trim()))
const failure = (e: unknown) => {
  if (e instanceof ApiError) {
    if (e.code === 'FILE_SCAN_UNAVAILABLE' || e.status === 503)
      return 'Bộ quét hoặc dịch vụ xác minh chưa sẵn sàng. Vui lòng thử lại.'
    if (e.code === 'FILE_SCAN_REJECTED')
      return 'Tệp không vượt qua kiểm tra an toàn.'
    if (e.status === 409)
      return 'Đã có phiên bản mới. Hãy kiểm tra lịch sử trước khi tiếp tục.'
    if (e.status === 403)
      return 'Kiểm tra quyền quản trị và xác minh bằng passkey.'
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
  const view = params.get('view') ?? 'documents'
  const appendix = view === 'appendices'
  const options = appendix
    ? kinds.filter((k) => ['contract', 'expert-agreement', 'nda'].includes(k))
    : kinds
  const requested = params.get('kind') ?? ''
  const library = useQuery({
    queryKey: ['private', 'legal-library', scope],
    queryFn: readLibrary,
    enabled: view !== 'signed',
    gcTime: 0,
    retry: false,
  })
  const draftKey =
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
    enabled: !directory && view !== 'signed',
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  })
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
      label="Loại văn bản"
      className="w-full max-w-lg"
      triggerLeading={<FileText size={18} />}
      value={kind}
      options={options.map((k) => ({ value: k, label: original(k).vi.title }))}
      onChange={(k) => setParams({ view, kind: k })}
    />
  )
  const title = titles[view] ?? titles.documents
  const shared = (
    <PageHeader title={title} actions={view !== 'signed' ? select : null} />
  )
  return (
    <AdminLayout {...nav} section="legal" activeView={view} breadcrumb={title}>
      {directory ? (
        <Library
          items={library.data}
          failed={library.isError}
          retry={() => void library.refetch()}
        />
      ) : view === 'signed' ? (
        <Register />
      ) : history.isError ? (
        <>
          {shared}
          <div className="paper mt-5 p-6">
            <Button variant="outline" onClick={() => history.refetch()}>
              Không tải được văn bản. Thử lại
            </Button>
          </div>
        </>
      ) : !history.data ? (
        <>
          {shared}
          <p role="status" className="mt-5">
            Đang tải văn bản…
          </p>
        </>
      ) : view === 'audit' || view === 'versions' ? (
        <>
          {shared}
          {library.data
            ?.filter((d) => d.appliedTo === kind)
            .map((d) => (
              <Button
                key={d.id}
                className="mt-3 max-w-full"
                variant="ghost"
                onClick={() => setParams({ view, kind: d.kind })}
              >
                <History size={16} />
                <span className="truncate">
                  Bản nháp trước khi công bố · {d.title} · {stamp(d.createdAt)}
                </span>
              </Button>
            ))}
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
          <Records
            key={kind + view}
            kind={kind}
            data={history.data}
            audit={view === 'audit'}
          />
        </>
      ) : appliedTo ? (
        <div className="paper p-5">
          {back}
          <Button onClick={() => setParams({ kind: appliedTo })}>
            Mở văn bản đã công bố
          </Button>
        </div>
      ) : appendix &&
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
}: {
  items?: LibraryItem[]
  failed: boolean
  retry: () => void
}) {
  const [, go] = useSearchParams()
  const create = (upload: boolean) =>
    go({
      kind: 'draft-' + crypto.randomUUID(),
      ...(upload ? { action: 'upload' } : {}),
    })
  const active = items?.filter((d) => !d.appliedTo)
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
      <section className="paper divide-border mt-5 divide-y">
        {failed ? (
          <Button variant="outline" className="m-4" onClick={retry}>
            Không tải được danh sách. Thử lại
          </Button>
        ) : !active ? (
          <p role="status" className="p-6">
            Đang tải văn bản…
          </p>
        ) : !active.length ? (
          <EmptyState
            appearance="accent"
            title="Chưa có văn bản nào được lưu"
          />
        ) : (
          active.map((d) => (
            <button
              key={d.id}
              className="motion-interactive hover:bg-surface-muted flex w-full items-center gap-4 p-5 text-left"
              onClick={() => go({ kind: d.kind })}
            >
              <FileText size={21} className="text-accent-text shrink-0" />
              <span className="min-w-0 flex-1 font-semibold break-words">
                {d.title}
              </span>
              <span className="hidden max-w-52 shrink-0 text-sm lg:block">
                {standalone(d.kind) ? 'Chưa gán' : original(d.kind).vi.title}
              </span>
              <span className="text-text-muted hidden text-sm sm:block">
                v{d.version} · {stamp(d.createdAt)}
              </span>
              <span
                className={
                  'rounded-md px-2 py-1 text-sm ' +
                  (d.publishedAt
                    ? 'bg-surface-muted'
                    : 'bg-accent-soft text-accent-text')
                }
              >
                {d.publishedAt ? 'Đã công bố' : 'Bản nháp'}
              </span>
              <ChevronRight size={16} />
            </button>
          ))
        )}
      </section>
    </>
  )
}
export function Editor({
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
      : (head?.copy ??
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
  const replace = (next: LegalText, id: string | null) => {
    setCopy({ ...copy, [lang]: next })
    setSources({ ...sources, [lang]: id })
    mark(true)
    refresh((x) => x + 1)
    show(null)
    setCandidate(null)
  }
  const days = fee ? 20 : 7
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
                vi: text,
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
      setCopy(current.copy)
      setAdding(false)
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
          : 'Đã lưu bản nháp v' + current.version + '.'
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
  return (
    <>
      <PageHeader
        title={title}
        help="Chọn “Tải tệp lên” để thay nội dung đang soạn. Lưu nháp để giữ tệp gốc cùng phiên bản."
        actions={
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
            {dirty || !head ? (
              <Button
                className="h-11 min-w-32 rounded-lg"
                disabled={locked}
                onClick={() => show('save')}
              >
                <Save size={17} />
                Lưu nháp
              </Button>
            ) : published ? (
              <span className="text-success inline-flex h-11 items-center gap-2 text-sm font-medium">
                <CheckCircle2 size={17} />
                Đã công bố
              </span>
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
            className={
              documentAction +
              ' group aria-expanded:bg-accent-soft aria-expanded:text-accent-text aria-expanded:hover:bg-accent/15 w-11'
            }
            onClick={() => toggleSide(!side)}
          >
            <PanelRight
              size={19}
              className="transition-transform duration-[var(--motion-feedback)] ease-[var(--motion-ease-enter)] group-hover:scale-110 motion-reduce:transition-none [&_path]:transition-transform [&_path]:duration-[var(--motion-feedback)] group-aria-[expanded=false]:[&_path]:translate-x-[4px] motion-reduce:[&_path]:transition-none"
            />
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
          <WordEditor
            key={lang + key}
            value={text}
            label={label}
            onChange={(next) => {
              setCopy((c) => ({ ...c, [lang]: next }))
              mark(true)
            }}
          />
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
                  Phiên bản {head ? 'v' + head.version : ''}
                </h2>
                <span className="bg-accent-soft text-accent-text rounded-md px-2 py-1 text-xs font-semibold">
                  {dirty
                    ? 'Chưa lưu'
                    : adding
                      ? 'Phụ lục'
                      : !head
                        ? 'Mặc định'
                        : !published
                          ? 'Bản nháp'
                          : snapshot.currentId === head.id
                            ? 'Hiện hành'
                            : 'Đã công bố'}
                </span>
              </div>
              <div className="my-4 space-y-3 text-sm">
                {head && (
                  <p className="flex justify-between gap-2">
                    <span>Cập nhật</span>
                    {stamp(head.createdAt)}
                  </p>
                )}
                {head?.effectiveAt && (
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
            {snapshot.versions.length > 1 && !adding && (
              <section className="paper p-4">
                <h2 className="mb-3 font-semibold">Mở phiên bản cũ</h2>
                <CustomSelect
                  label="Phiên bản"
                  value=""
                  options={snapshot.versions.slice(1).map((v) => ({
                    value: v.id,
                    label: 'v' + v.version + ' · ' + stamp(v.createdAt),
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
                  Nội dung đang soạn sẽ được thay thế.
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
                onClick={() => mutation.mutate(dialog === 'publish')}
              >
                {mutation.isPending
                  ? 'Đang xử lý…'
                  : dialog === 'save'
                    ? 'Lưu nháp'
                    : 'Xác nhận công bố'}
              </Button>
            </>
          }
        >
          <div className="mt-5 space-y-5">
            <div className="bg-surface-muted rounded-lg p-4 font-medium">
              {text.title || label}
            </div>
            {dialog === 'save' && !ready && (
              <p>Cần điền tiêu đề và nội dung để lưu.</p>
            )}
            {dialog === 'publish' && independent && (
              <>
                <CustomSelect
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
                  <p role="status">
                    {target.publishedAt
                      ? 'Bản mới sẽ thay thế khi có hiệu lực'
                      : 'Nơi này đang có bản nháp. Hãy xử lý bản nháp trước khi công bố.'}{' '}
                    · {target.title} (v{target.version})
                  </p>
                )}
              </>
            )}
            {dialog === 'publish' && (
              <>
                <label className="flex items-center gap-2">
                  <input
                    className="accent-accent size-4"
                    type="checkbox"
                    checked={fee}
                    onChange={(e) => setFee(e.target.checked)}
                  />
                  Thay đổi phí nền tảng
                </label>
                <label className="flex items-center gap-2">
                  <input
                    className="accent-accent size-4"
                    type="checkbox"
                    checked={required}
                    onChange={(e) => setRequired(e.target.checked)}
                  />
                  Yêu cầu xác nhận lại khi có hiệu lực
                </label>
                <div>
                  <label
                    className="mb-2 block font-medium"
                    htmlFor="legal-date"
                  >
                    Ngày hiệu lực (UTC+7)
                  </label>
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
                  <p className="mt-2 text-sm">
                    Công bố ngay trên local. Ngày hiệu lực phải cách thời điểm
                    công bố ít nhất {days} ngày và sau phiên bản trước.
                  </p>
                </div>
              </>
            )}
            <label className="block font-medium">
              Lý do thay đổi
              <textarea
                className={formControlClassName + ' mt-2'}
                maxLength={500}
                rows={3}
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
