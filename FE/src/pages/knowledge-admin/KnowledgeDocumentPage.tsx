import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { useId, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  Database,
  Clock3,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { cn, formatDate, formatDateTime } from '@/lib/utils'
import { DOCUMENT_STATUS } from '@/lib/constants'
import { useNavToast } from '@/hooks/useNavToast'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Toast } from '@/components/ui/feedback/toast'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { DatePicker } from '@/components/ui/forms/date-picker'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { HistoryTab } from '../../features/expert-vetting/components/HistoryTab'
import { RejectDialog } from '../../features/knowledgeAdmin-review-approval/components/RejectDialog'
import { ArticleContent } from '../../features/knowledgeAdmin-review-approval/components/ArticleContent'
import { DeleteDocumentDialog } from '../../features/knowledgeAdmin-review-approval/components/DeleteDocumentDialog'
import { DocumentTimeline } from '../../features/knowledgeAdmin-review-approval/components/DocumentTimeline'
import {
  LIFECYCLE_STATUSES,
  SOURCE_LABEL,
  STORE_STATUS,
} from '../../features/knowledgeAdmin-review-approval/constants'
import { useDocumentDetail } from '../../features/knowledgeAdmin-review-approval/hooks/useDocumentDetail'
import type {
  DocumentDetail,
  MetadataInput,
} from '../../features/knowledgeAdmin-review-approval/types'

const tabs = [
  { key: 'content', label: 'Nội dung' },
  { key: 'versions', label: 'Phiên bản' },
  { key: 'chunks', label: 'Đoạn đã lập chỉ mục' },
  { key: 'history', label: 'Lịch sử' },
] as const
type Tab = (typeof tabs)[number]['key']

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'
const rowCls =
  'border-border-subtle data-row border-t [&>td]:px-4 [&>td]:py-4'

export default function KnowledgeDocumentPage() {
  const { t } = useTranslation(['knowledge', 'common'])
  const { id = '' } = useParams()
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const {
    data: doc,
    isLoading,
    error,
    retire,
    retry,
    updateMetadata,
    remove,
    openFile,
  } = useDocumentDetail(id)

  return (
    <KnowledgeLayout
      className={KNOWLEDGE_WORKSPACE_CLASS}
      {...nav}
      section="documents"
      title={doc?.number}
      breadcrumb={
        <>
          <Link to="/knowledge/documents" className="hover:text-fg-strong">
            Phiên bản trong kho
          </Link>
          {doc && (
            <>
              {' '}
              <span aria-hidden="true">/</span>{' '}
              <span className="text-fg-strong num" aria-current="page">
                {doc.number}
              </span>
            </>
          )}
        </>
      }
    >
      {doc ? (
        <DocumentView
          doc={doc}
          onRetire={retire}
          onRetry={retry}
          onUpdateMetadata={updateMetadata}
          onOpenFile={openFile}
          onDelete={(reason) =>
            remove(reason).then((vectors) =>
              navigate('/knowledge/documents', {
                state: {
                  toast: `Đã xoá ${doc.number} (${vectors} mục chỉ mục)`,
                },
              })
            )
          }
        />
      ) : isLoading ? (
        <p role="status">{t('common:loading')}</p>
      ) : (
        <EmptyState
          title={t('errors.document')}
          actions={
            <Link
              to="/knowledge/documents"
              className="btn btn-secondary no-underline"
            >
              {t('actions.backDocuments')}
            </Link>
          }
        >
          <p role={error ? 'alert' : undefined}>
            {error?.message ?? t('errors.documentMissing')}
          </p>
        </EmptyState>
      )}
    </KnowledgeLayout>
  )
}

function DocumentView({
  doc,
  onRetire,
  onRetry,
  onUpdateMetadata,
  onDelete,
  onOpenFile,
}: {
  doc: DocumentDetail
  onRetire: (reason: string) => Promise<unknown>
  onRetry: (effectiveFrom?: string) => Promise<unknown>
  onUpdateMetadata: (input: MetadataInput) => Promise<unknown>
  onDelete: (reason: string) => Promise<unknown>
  onOpenFile: () => Promise<unknown>
}) {
  const [tab, setTab] = useState<Tab>('versions')
  // The review page navigates here after approval with a toast.
  const { toast, clearToast } = useNavToast()
  const [retiring, setRetiring] = useState(false)
  const [retireToast, setRetireToast] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [fileError, setFileError] = useState<string | null>(null)
  // Only an indexed current version can be retired
  const sorted = useTableSort(doc.versions, {
    version: (v) => v.no,
    collected: (v) => Date.parse(v.collectedAt),
    source: (v) => SOURCE_LABEL[v.source],
    reviewer: (v) => v.reviewer,
    status: (v) => DOCUMENT_STATUS[v.status].label,
  })
  const current = doc.versions.find((v) => v.no === doc.currentVersion)
  const articles = doc.chapters.flatMap((c) => c.articles)
  const [articleId, setArticleId] = useState(articles[0]?.id)
  const article = articles.find((a) => a.id === articleId) ?? articles[0]
  const articleIndex = articles.findIndex((item) => item.id === article?.id)
  const chapterIndex = doc.chapters.findIndex((chapter) =>
    chapter.articles.some((item) => item.id === article?.id)
  )
  const chapter = doc.chapters[chapterIndex]

  // Arrow keys and Home/End move both selection and keyboard focus.
  const onTabKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const i = tabs.findIndex((t) => t.key === tab)
    const next = {
      ArrowRight: i + 1,
      ArrowLeft: i - 1,
      Home: 0,
      End: tabs.length - 1,
    }[e.key]
    if (next === undefined) return
    e.preventDefault()
    const key = tabs[(next + tabs.length) % tabs.length].key
    setTab(key)
    document.getElementById(`tab-${key}`)?.focus()
  }

  return (
    <>
      <Link
        to="/knowledge/documents"
        className="text-fg-muted hover:text-fg-strong mb-3 inline-flex min-h-11 items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Về danh sách phiên bản
      </Link>
      <header className="border-border-subtle flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <div className="flex items-start gap-2">
            <h1 className="text-fg-strong max-w-4xl font-sans text-2xl leading-tight font-semibold break-words sm:text-[28px]">
              {doc.title}
            </h1>
            <HelpTip label="Về phiên bản văn bản">
              Theo dõi nội dung, các phiên bản và tiến trình xử lý của văn bản.
              Văn bản chỉ được AI/RAG sử dụng sau khi được duyệt và lập chỉ mục
              thành công.
            </HelpTip>
          </div>
          <p className="num text-fg-muted mt-2 text-sm font-medium break-all">
            {doc.number}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {current && <StatusBadge status={DOCUMENT_STATUS[current.status]} />}
          <HelpTip label="Về quản lý phiên bản">
            Ngừng sử dụng giữ lại bản ghi và lịch sử nhưng không cho AI tra cứu.
            Xóa văn bản cần xác nhận và nhập lý do.
          </HelpTip>
          {current?.status === 'INDEXED' && (
            <button
              type="button"
              onClick={() => setRetiring(true)}
              className="btn btn-secondary"
            >
              Ngừng sử dụng phiên bản
            </button>
          )}
          {doc.status === 'PENDING' && doc.chapters.length > 0 && (
            <Link to={`/knowledge/documents/${doc.id}/review`} className="btn btn-primary no-underline">
              Rà soát văn bản
            </Link>
          )}
          {doc.hasFile && (
            <button
              type="button"
              onClick={() => {
                setFileError(null)
                onOpenFile().catch((error: Error) =>
                  setFileError(error.message)
                )
              }}
              className="btn btn-secondary"
            >
              <FileText size={16} aria-hidden="true" />
              Mở tài liệu gốc
            </button>
          )}
          {doc.sourceUrl && (
            <Link
              to="/knowledge/templates/new"
              state={{ crawledSource: { page: doc.sourceUrl, files: doc.wordFiles ?? [] } }}
              className="btn btn-secondary"
            >
              Dùng làm mẫu soạn thảo
            </Link>
          )}
        </div>
      </header>
      {fileError && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {fileError}
        </p>
      )}
      <section
        className="paper mt-5 overflow-hidden p-5 shadow-none md:p-6"
        aria-label="Tiến trình xử lý văn bản"
      >
        <div className="border-border-subtle mb-5 flex items-center gap-2 border-b pb-4">
          <Clock3 size={18} aria-hidden="true" className="text-fg-muted" />
          <h2 className="text-fg-strong text-base font-semibold">
            Tiến trình xử lý
          </h2>
        </div>
        <DocumentTimeline
          timeline={doc.timeline}
          currentStep={
            doc.indexError || doc.status === 'APPROVED'
              ? 4
              : doc.status === 'PENDING'
                ? doc.chapters.length
                  ? 3
                  : 2
                : doc.status
                  ? -1
                  : undefined
          }
          failedStep={doc.indexError ? 4 : undefined}
        />
      </section>

      <div className="mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="paper min-w-0 overflow-hidden shadow-none">
          <div
            role="tablist"
            aria-label="Thông tin văn bản"
            onKeyDown={onTabKey}
            className="border-border-subtle flex gap-4 overflow-x-auto border-b px-5 sm:gap-6"
          >
            {tabs.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`tab-${key}`}
                // Only the open tab's panel is in the page
                aria-controls={tab === key ? `panel-${key}` : undefined}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                onClick={() => setTab(key)}
                className={cn(
                  'focus-visible:outline-accent min-h-12 border-b-2 px-1 text-sm whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2',
                  tab === key
                    ? 'border-indicator text-fg-strong font-semibold'
                    : 'text-fg-muted hover:text-fg-strong border-transparent'
                )}
              >
                {label}
                {key === 'versions' && (
                  <span className="bg-sunken text-fg-muted num ml-2 rounded px-1.5 py-0.5 text-xs">
                    {doc.versions.length}
                  </span>
                )}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`panel-${tab}`}
            aria-labelledby={`tab-${tab}`}
            tabIndex={0}
            className="focus-visible:outline-fg-muted focus-visible:outline-2 focus-visible:-outline-offset-2 [&_.paper]:rounded-none! [&_.paper]:border-0! [&_.paper]:shadow-none!"
          >
            {tab === 'content' &&
              (article ? (
                <section className="paper min-w-0 shadow-none">
                  <div className="border-border-subtle space-y-4 border-b p-4 md:p-5">
                    <div className="flex items-center gap-2">
                      <h2 className="text-fg-strong text-base font-semibold">
                        Tra cứu nội dung
                      </h2>
                      <HelpTip label="Cách chuyển giữa các điều">
                        Chọn chương để thu hẹp danh sách điều. Dùng Điều trước
                        và Điều tiếp để đọc liên tục qua các chương.
                      </HelpTip>
                    </div>
                    <div className="grid min-w-0 gap-3 sm:grid-cols-2">
                      <CustomSelect
                        floating
                        label="Chương"
                        value={String(chapterIndex)}
                        onChange={(value) => {
                          const firstArticle =
                            doc.chapters[Number(value)]?.articles[0]
                          if (firstArticle) setArticleId(firstArticle.id)
                        }}
                        options={doc.chapters
                          .map((item, index) => ({
                            value: String(index),
                            label: item.title || `Phần ${index + 1}`,
                          }))
                          .filter(
                            (item) =>
                              doc.chapters[Number(item.value)].articles.length >
                              0
                          )}
                        className="min-w-0 text-sm font-semibold"
                        triggerClassName="border-border-subtle bg-paper mt-1.5 text-sm font-normal"
                      />
                      <CustomSelect
                        floating
                        label="Điều"
                        value={article.id}
                        onChange={setArticleId}
                        options={(chapter?.articles ?? []).map((item) => ({
                          value: item.id,
                          label: `Điều ${item.number}. ${item.title}`,
                        }))}
                        className="min-w-0 text-sm font-semibold"
                        triggerClassName="border-border-subtle bg-paper mt-1.5 text-sm font-normal"
                        menuClassName="[&_[role=option]>span]:min-w-0 [&_[role=option]>span]:break-words"
                      />
                    </div>
                    <nav
                      aria-label="Chuyển điều"
                      className="flex flex-wrap items-center justify-between gap-3"
                    >
                      <span
                        className="text-fg-muted text-sm"
                        aria-live="polite"
                      >
                        {articleIndex + 1} / {articles.length} điều
                      </span>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={articleIndex <= 0}
                          onClick={() =>
                            setArticleId(articles[articleIndex - 1].id)
                          }
                          className="btn btn-secondary text-sm"
                        >
                          <ChevronLeft size={16} aria-hidden="true" /> Điều
                          trước
                        </button>
                        <button
                          type="button"
                          disabled={articleIndex >= articles.length - 1}
                          onClick={() =>
                            setArticleId(articles[articleIndex + 1].id)
                          }
                          className="btn btn-secondary text-sm"
                        >
                          Điều tiếp{' '}
                          <ChevronRight size={16} aria-hidden="true" />
                        </button>
                      </div>
                    </nav>
                  </div>
                  <div className="mx-auto max-w-4xl p-5 md:p-8">
                    <h3 className="text-fg-strong mb-5 text-lg font-semibold break-words">
                      Điều {article.number}. {article.title}
                    </h3>
                    <ArticleContent article={article} />
                  </div>
                </section>
              ) : (
                <Empty>Chưa có nội dung bóc tách.</Empty>
              ))}

            {tab === 'versions' && (
              <section className="paper overflow-x-auto shadow-none">
                <table className="w-full min-w-150 text-sm">
                  <thead>
                    <tr className={headCls}>
                      <SortableTh column="version" sort={sorted.sort} onSort={sorted.onSort} className="text-left">Phiên bản</SortableTh>
                      <SortableTh column="collected" sort={sorted.sort} onSort={sorted.onSort} className="text-right">Thu thập</SortableTh>
                      <SortableTh column="source" sort={sorted.sort} onSort={sorted.onSort} className="text-left">Nguồn</SortableTh>
                      <SortableTh column="reviewer" sort={sorted.sort} onSort={sorted.onSort} className="text-left">Người duyệt</SortableTh>
                      <SortableTh column="status" sort={sorted.sort} onSort={sorted.onSort} className="text-left">Trạng thái xử lý</SortableTh>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.versions.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="text-fg-muted px-5 py-10 text-center"
                        >
                          Chưa có phiên bản được ghi nhận.
                        </td>
                      </tr>
                    )}
                    {sorted.rows.map((v) => (
                      <tr key={v.no} className={rowCls}>
                        <td className="text-fg-strong font-medium">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="num whitespace-nowrap">
                              Phiên bản {v.no}
                            </span>
                            {v.no === doc.currentVersion && (
                              <span className="bg-accent-soft text-accent-text rounded px-2 py-0.5 text-xs font-medium">
                                Phiên bản hiện tại
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="num text-right">
                          {formatDate(v.collectedAt)}
                        </td>
                        <td>{SOURCE_LABEL[v.source]}</td>
                        <td>
                          {v.reviewer && v.reviewedAt ? (
                            <>
                              {v.reviewer} ·{' '}
                              <span className="num">
                                {formatDate(v.reviewedAt)}
                              </span>
                            </>
                          ) : (
                            <span className="text-fg-muted">Chưa duyệt</span>
                          )}
                        </td>
                        <td>
                          <StatusBadge status={DOCUMENT_STATUS[v.status]} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </section>
            )}

            {tab === 'chunks' &&
              (doc.rag ? (
                <section className="paper">
                  <p className="text-fg-muted px-4 py-3 text-sm">
                    {doc.chunks.length > 0 && (
                      <>
                        Hiển thị{' '}
                        <span className="num">{doc.chunks.length}</span>{' '}
                        trên{' '}
                      </>
                    )}
                    <span className="num">{doc.rag.chunkCount}</span> đoạn đã
                    lập chỉ mục
                  </p>
                  <ul className="divide-border-subtle border-border-subtle divide-y border-t">
                    {doc.chunks.map((c) => (
                      <li
                        key={c.id}
                        className="grid gap-x-6 gap-y-1 px-4 py-3 text-sm sm:grid-cols-[180px_1fr]"
                      >
                        <span>
                          <span className="text-fg-strong block font-semibold">
                            {c.path}
                          </span>
                        </span>
                        <span>{c.text}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <Empty>Văn bản chưa được lập chỉ mục.</Empty>
              ))}

            {tab === 'history' && (
              <HistoryTab title="Lịch sử" history={doc.history} />
            )}
          </div>
        </div>
        <aside
          aria-label="Thông tin và trạng thái văn bản"
          className="min-w-0 space-y-5"
        >
          <section className="paper min-w-0 p-5 shadow-none">
            <div className="flex items-center gap-2">
              <h2 className="text-fg-strong text-base font-semibold">
                Thông tin văn bản
              </h2>
              <HelpTip label="Về thông tin văn bản">
                Thông tin nhận diện và hiệu lực của phiên bản hiện tại trong kho.
                Xem quan hệ sửa đổi, bổ sung tại Văn bản pháp luật.
              </HelpTip>
            </div>
            <dl className="border-border-subtle mt-4 grid gap-x-6 gap-y-4 border-t pt-4 text-sm sm:grid-cols-2">
              {[
                ['Loại văn bản', doc.docType],
                ['Cơ quan ban hành', doc.issuer],
                ['Phiên bản hiện tại trong kho', String(doc.currentVersion)],
                [
                  'Hiệu lực từ',
                  doc.effectiveFrom
                    ? formatDate(doc.effectiveFrom)
                    : 'Chưa xác định',
                ],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-fg-muted text-xs">{label}</dt>
                  <dd className="text-fg-strong num mt-1 font-medium break-words">
                    {value || 'Chưa có thông tin'}
                  </dd>
                </div>
              ))}
            </dl>
            {doc.legalSourceId && (
              <Link
                to={`/knowledge/legal-sources/${doc.legalSourceId}`}
                className="text-accent-text border-border-subtle mt-4 inline-flex min-h-11 w-full items-center gap-2 border-t pt-3 text-sm font-semibold no-underline"
              >
                Xem văn bản pháp luật và quan hệ sửa đổi{' '}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            )}
            {doc.status && EDITABLE.includes(doc.status) && (
              <details className="group border-border-subtle mt-4 border-t pt-2">
                <summary className="text-accent-text focus-visible:outline-accent rounded-control flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
                  Cập nhật hiệu lực và trạng thái
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className="transition-transform group-open:rotate-180"
                  />
                </summary>
                <MetadataEditor
                  key={`${doc.status}-${doc.effectiveFrom}`}
                  doc={doc}
                  onSave={onUpdateMetadata}
                  onSaved={setRetireToast}
                />
              </details>
            )}
          </section>
          <RagStatus
            rag={doc.rag}
            indexError={doc.indexError}
            onRetry={onRetry}
          />
          <button
            type="button"
            onClick={() => setDeleting(true)}
            aria-label={`Xóa văn bản ${doc.number}`}
            className="text-danger hover:bg-danger-soft focus-visible:outline-danger rounded-control inline-flex min-h-11 items-center gap-2 px-3 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <Trash2 size={16} aria-hidden="true" />
            Xóa văn bản
          </button>
        </aside>
      </div>
      {retiring && (
        <RejectDialog
          title={`Ngừng sử dụng ${doc.number}?`}
          description="Văn bản chuyển sang Ngừng sử dụng và không còn được dùng làm căn cứ cho AI/RAG."
          confirmLabel="Ngừng sử dụng"
          reasonLabel="Lý do ngừng sử dụng"
          onClose={() => setRetiring(false)}
          onConfirm={(reason) =>
            onRetire(reason).then(() => {
              setRetiring(false)
              setRetireToast(`Đã ngừng sử dụng ${doc.number}`)
            })
          }
        />
      )}
      {deleting && (
        <DeleteDocumentDialog
          number={doc.number}
          onClose={() => setDeleting(false)}
          onConfirm={onDelete}
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
      {retireToast && (
        <Toast message={retireToast} onDone={() => setRetireToast(null)} />
      )}
    </>
  )
}

// The metadata endpoint accepts indexed documents and the lifecycle statuses after them
const EDITABLE: readonly string[] = LIFECYCLE_STATUSES

const inputCls =
  'border-border-subtle rounded-control bg-paper h-11 w-full border px-3 text-sm font-normal focus:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/20'

/** Effective period and lifecycle status; ingestion syncs the payload of the indexed vectors */
function MetadataEditor({
  doc,
  onSave,
  onSaved,
}: {
  doc: DocumentDetail
  onSave: (input: MetadataInput) => Promise<unknown>
  onSaved: (message: string) => void
}) {
  const [from, setFrom] = useState(doc.effectiveFrom ?? '')
  const [to, setTo] = useState('')
  const [clearTo, setClearTo] = useState(false)
  const [status, setStatus] = useState(doc.status ?? 'INDEXED')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)

  const statusChanged = status !== doc.status
  const input: MetadataInput = {
    ...(from && from !== doc.effectiveFrom ? { effectiveFrom: from } : {}),
    ...(to && !clearTo ? { effectiveTo: to } : {}),
    ...(clearTo ? { clearEffectiveTo: true } : {}),
    ...(statusChanged
      ? { status: status as MetadataInput['status'], reason: reason.trim() }
      : {}),
  }
  const changed = Object.keys(input).length > 0

  return (
    <form
      className="space-y-3 pt-3"
      onSubmit={(e) => {
        e.preventDefault()
        if (from && to && !clearTo && to < from)
          return setError('Ngày hết hiệu lực phải sau ngày bắt đầu.')
        setBusy(true)
        setError(null)
        onSave(input)
          .then(() => onSaved(`Đã cập nhật ${doc.number}`))
          .catch((err: Error) => setActionError(err.message))
          .finally(() => setBusy(false))
      }}
    >
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Hiệu lực từ
        <input
          type="date"
          value={from}
          onChange={(e) => setFrom(e.target.value)}
          className={`${inputCls} num`}
        />
      </label>
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Hết hiệu lực
        <input
          type="date"
          value={to}
          disabled={clearTo}
          onChange={(e) => setTo(e.target.value)}
          className={`${inputCls} num`}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={clearTo}
          onChange={(e) => setClearTo(e.target.checked)}
        />
        Bỏ ngày hết hiệu lực
      </label>
      <CustomSelect
        label="Trạng thái"
        value={status}
        onChange={setStatus}
        options={LIFECYCLE_STATUSES.map((value) => ({
          value,
          label: STORE_STATUS[value],
        }))}
        triggerClassName={inputCls}
      />
      {statusChanged && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          <span>Lý do đổi trạng thái<RequiredMark /></span>
          <textarea
            required
            rows={3}
            maxLength={1000}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className="border-border-control rounded-control shadow-control bg-paper resize-y border px-3 py-2 text-sm font-normal"
          />
        </label>
      )}
      {actionError && <Toast message={{ tone: 'error', text: actionError }} onDone={() => setActionError(null)} />}
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy || !changed || (statusChanged && !reason.trim())}
        className="btn btn-press btn-primary w-full"
      >
        {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
      </button>
    </form>
  )
}

/** Processing status after a document has been approved. */
function RagStatus({
  rag,
  indexError,
  onRetry,
}: {
  rag: DocumentDetail['rag']
  indexError?: DocumentDetail['indexError']
  onRetry: (effectiveFrom?: string) => Promise<unknown>
}) {
  const dateId = useId()
  const [effectiveFrom, setEffectiveFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [retryError, setRetryError] = useState<string | null>(null)
  // Indexing fails on a missing effective date, so ask for one before retrying
  const needsDate = !!indexError && !indexError.effectiveFrom
  const retry = () => {
    setBusy(true)
    setRetryError(null)
    onRetry(needsDate ? effectiveFrom : undefined)
      .catch((e: Error) => setRetryError(e.message))
      .finally(() => setBusy(false))
  }
  const steps = rag && [
    {
      label: 'Duyệt',
      detail: formatDateTime(rag.approvedAt),
    },
    {
      label: 'Chia đoạn',
      detail: `${rag.chunkCount} đoạn theo Điều, Khoản, Điểm`,
    },
    {
      label: 'Chuẩn bị dữ liệu tra cứu',
      detail: `${rag.vectorCount} mục dữ liệu kèm thông tin văn bản và hiệu lực`,
    },
    {
      label: 'Lập chỉ mục vào kho tri thức',
      detail: `Hoàn tất ${formatDateTime(rag.indexedAt)}`,
    },
  ]
  return (
    <section className="paper min-w-0 p-5 shadow-none">
      <div className="flex items-center gap-2">
        <h2 className="text-fg-strong text-base font-semibold">
          Trạng thái tra cứu AI
        </h2>
        <HelpTip label="Về trạng thái tra cứu AI">
          Văn bản chỉ được AI/RAG truy xuất sau khi được duyệt và lập chỉ mục
          thành công.
        </HelpTip>
      </div>
      {steps ? (
        <>
          <div className="bg-success-soft/60 mt-4 flex items-center gap-2 rounded-lg px-3 py-3 text-sm">
            <Check
              size={16}
              aria-hidden="true"
              className="text-success shrink-0"
            />
            <span className="text-success font-medium">Đã lập chỉ mục</span>
            <span className="text-fg-muted num ml-auto text-xs">
              {rag?.chunkCount} đoạn
            </span>
          </div>
          <details className="group mt-2">
            <summary className="text-fg-muted hover:text-fg-strong focus-visible:outline-fg-muted flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded text-sm focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
              Chi tiết xử lý
              <ChevronDown
                size={16}
                aria-hidden="true"
                className="transition-transform group-open:rotate-180"
              />
            </summary>
            <ul className="border-border-subtle grid gap-x-5 gap-y-2 border-t pt-2 text-sm">
              {steps.map((s) => (
                <li key={s.label} className="flex gap-2 py-2.5">
                  <Check
                    size={16}
                    aria-hidden="true"
                    className="text-success mt-0.5 shrink-0"
                  />
                  <div>
                    <p className="text-fg-strong font-semibold">{s.label}</p>
                    <p className="text-fg-muted num text-caption">{s.detail}</p>
                  </div>
                </li>
              ))}
            </ul>
          </details>
        </>
      ) : indexError ? (
        <div role="alert" className="mt-4 space-y-3 text-sm">
          <p className="text-danger bg-danger-soft rounded-control inline-flex px-2 py-1 text-xs font-medium">
            Cần xử lý lỗi lập chỉ mục
          </p>
          {indexError.approvedAt && (
            <p className="text-fg-muted num text-caption">
              Duyệt lúc {formatDateTime(indexError.approvedAt)} · đã thử lại{' '}
              {indexError.retries} lần
            </p>
          )}
          <p className="text-fg-strong break-words">
            {indexError.message || 'Không rõ nguyên nhân'}
          </p>
          {needsDate && (
            <div className="max-w-xs space-y-1.5 pt-2">
              <label htmlFor={dateId} className="text-fg-strong font-semibold">
                Ngày hiệu lực<RequiredMark />
                <span className="sr-only"> (bắt buộc)</span>
              </label>
              <DatePicker
                floating
                id={dateId}
                name="retryEffectiveFrom"
                value={effectiveFrom}
                onChange={setEffectiveFrom}
                min="0100-01-01"
                max={null}
                initialDate={new Date().toISOString().slice(0, 10)}
              />
            </div>
          )}
          {retryError && (
            <p className="text-danger break-words">{retryError}</p>
          )}
          <button
            type="button"
            disabled={busy || (needsDate && !effectiveFrom)}
            onClick={retry}
            className="btn btn-press btn-primary mt-3"
          >
            <RotateCcw
              size={16}
              aria-hidden="true"
              className={
                busy ? 'animate-spin motion-reduce:animate-none' : undefined
              }
            />
            {busy ? 'Đang lập chỉ mục lại…' : 'Thử lập chỉ mục lại'}
          </button>
        </div>
      ) : (
        <div className="bg-sunken mt-4 flex items-start gap-3 rounded-lg p-4">
          <Database
            size={18}
            aria-hidden="true"
            className="text-fg-muted mt-0.5 shrink-0"
          />
          <p className="text-fg-muted text-sm leading-relaxed">
            Phiên bản này chưa có dữ liệu sẵn sàng cho AI/RAG tra cứu.
          </p>
        </div>
      )}
    </section>
  )
}

function Empty({ children }: { children: ReactNode }) {
  return (
    <p className="paper text-fg-muted px-4 py-10 text-center text-sm">
      {children}
    </p>
  )
}
