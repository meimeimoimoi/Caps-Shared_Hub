import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Check } from 'lucide-react'
import { cn, formatDate, formatDateTime } from '@/lib/utils'
import { DOCUMENT_STATUS } from '@/lib/constants'
import { useNavToast } from '@/hooks/useNavToast'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Toast } from '@/components/ui/feedback/toast'
import { CaseHeader } from '@/components/ui/layout/case-header'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { HistoryTab } from '../../features/expert-vetting/components/HistoryTab'
import { RejectDialog } from '../../features/knowledgeAdmin-review-approval/components/RejectDialog'
import { ArticleContent } from '../../features/knowledgeAdmin-review-approval/components/ArticleContent'
import { DeleteDocumentDialog } from '../../features/knowledgeAdmin-review-approval/components/DeleteDocumentDialog'
import { DocumentTimeline } from '../../features/knowledgeAdmin-review-approval/components/DocumentTimeline'
import { StructureTree } from '../../features/knowledgeAdmin-review-approval/components/StructureTree'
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
  { key: 'chunks', label: 'Đoạn đã index' },
  { key: 'history', label: 'Lịch sử' },
] as const
type Tab = (typeof tabs)[number]['key']

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'
const rowCls = 'border-border-subtle border-t [&>td]:px-4 [&>td]:py-3'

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
      {...nav}
      section="documents"
      breadcrumb={
        <>
          Phiên bản trong kho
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
                state: { toast: `Đã xoá ${doc.number} (${vectors} vector)` },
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
  const current = doc.versions.find((v) => v.no === doc.currentVersion)
  const articles = doc.chapters.flatMap((c) => c.articles)
  const [articleId, setArticleId] = useState(articles[0]?.id)
  const article = articles.find((a) => a.id === articleId)

  // Tab ARIA: mũi tên trái/phải, Home/End chuyển tab và chuyển focus theo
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
      <CaseHeader
        code={doc.number}
        title={doc.title}
        meta={[
          ['Phiên bản', `${doc.currentVersion}`],
          ['Cơ quan', doc.issuer],
          [
            'Index lúc',
            doc.rag
              ? formatDateTime(doc.rag.indexedAt)
              : doc.indexError
                ? 'Index lỗi'
                : 'Chưa index',
          ],
          ...(doc.rag
            ? [['Số đoạn', String(doc.rag.chunkCount)] as [string, string]]
            : []),
        ]}
      />
      {doc.legalSourceId && (
        <Link
          to={`/knowledge/legal-sources/${doc.legalSourceId}`}
          className="mt-3 inline-block"
        >
          Xem hiệu lực và quan hệ sửa đổi
        </Link>
      )}
      <div className="mt-8">
        <DocumentTimeline timeline={doc.timeline} />
      </div>

      <div className="mt-10 grid items-start gap-4 md:gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0">
          <div
            role="tablist"
            aria-label="Thông tin văn bản"
            onKeyDown={onTabKey}
            className="mb-4 flex gap-7 overflow-x-auto"
          >
            {tabs.map(({ key, label }) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`tab-${key}`}
                aria-controls={`panel-${key}`}
                aria-selected={tab === key}
                tabIndex={tab === key ? 0 : -1}
                onClick={() => setTab(key)}
                className={cn(
                  'border-b-2 pb-2 whitespace-nowrap',
                  tab === key
                    ? 'border-indicator text-fg-strong font-semibold'
                    : 'text-fg-muted border-transparent'
                )}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`panel-${tab}`}
            aria-labelledby={`tab-${tab}`}
          >
            {tab === 'content' &&
              (article ? (
                <div className="grid items-start gap-6 md:grid-cols-[200px_minmax(0,1fr)]">
                  <StructureTree
                    chapters={doc.chapters}
                    selectedId={articleId}
                    onSelect={setArticleId}
                  />
                  <section className="paper p-5 md:p-6">
                    <ArticleContent article={article} />
                  </section>
                </div>
              ) : (
                <Empty>Chưa có nội dung bóc tách.</Empty>
              ))}

            {tab === 'versions' && (
              <section className="paper overflow-x-auto">
                <table className="w-full min-w-150 text-sm">
                  <thead>
                    <tr className={headCls}>
                      <th className="text-left">Phiên bản</th>
                      <th className="text-right">Thu thập</th>
                      <th className="text-left">Nguồn</th>
                      <th className="text-left">Người duyệt</th>
                      <th className="text-left">Trạng thái</th>
                    </tr>
                  </thead>
                  <tbody>
                    {doc.versions.map((v) => (
                      <tr key={v.no} className={rowCls}>
                        <td className="text-fg-strong num font-semibold">
                          {v.no}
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
                    index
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
                          <span className="text-fg-muted num text-caption">
                            {c.id}
                          </span>
                        </span>
                        <span>{c.text}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <Empty>Văn bản chưa được index.</Empty>
              ))}

            {tab === 'history' && (
              <HistoryTab title="Lịch sử" history={doc.history} />
            )}
          </div>
        </div>

        <div className="space-y-4">
          <RagStatus
            rag={doc.rag}
            indexError={doc.indexError}
            onRetry={onRetry}
          />
          {current?.status === 'INDEXED' && (
            <section className="paper p-5">
              <h2 className="text-h2">Ngừng sử dụng</h2>
              <p className="text-fg-muted mt-2 text-sm">
                AI/RAG không truy xuất văn bản này nữa. Bản ghi và lịch sử được
                giữ nguyên.
              </p>
              <button
                type="button"
                onClick={() => setRetiring(true)}
                className="btn btn-press btn-secondary mt-3 w-full"
              >
                Ngừng sử dụng phiên bản {doc.currentVersion}
              </button>
            </section>
          )}
          <section className="paper p-5">
            <h2 className="text-h2">Metadata</h2>
            <dl className="divide-border-subtle mt-3 divide-y text-sm">
              {[
                ['Số hiệu', doc.number],
                ['Loại', doc.docType],
                ['Cơ quan', doc.issuer],
                ['Phiên bản hiện hành', `${doc.currentVersion}`],
                [
                  'Trạng thái',
                  doc.status ? (STORE_STATUS[doc.status] ?? doc.status) : '—',
                ],
                [
                  'Hiệu lực từ',
                  doc.effectiveFrom ? formatDate(doc.effectiveFrom) : '—',
                ],
              ].map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[110px_1fr] gap-3 py-2"
                >
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="text-fg-strong num">{value}</dd>
                </div>
              ))}
            </dl>
            {doc.hasFile && (
              <button
                type="button"
                onClick={() => {
                  setFileError(null)
                  onOpenFile().catch((e: Error) =>
                    setFileError(e.message)
                  )
                }}
                className="btn btn-press btn-secondary mt-3 w-full"
              >
                Mở file gốc
              </button>
            )}
            {fileError && (
              <p role="alert" className="text-danger mt-2 text-sm">
                {fileError}
              </p>
            )}
          </section>
          {doc.status && EDITABLE.includes(doc.status) && (
            <MetadataEditor
              key={`${doc.status}-${doc.effectiveFrom}`}
              doc={doc}
              onSave={onUpdateMetadata}
              onSaved={setRetireToast}
            />
          )}
          <section className="paper p-5">
            <h2 className="text-h2">Xoá văn bản</h2>
            <button
              type="button"
              onClick={() => setDeleting(true)}
              className="btn btn-press bg-danger text-paper mt-3 w-full"
            >
              Xoá {doc.number}
            </button>
          </section>
        </div>
      </div>
      {retiring && (
        <RejectDialog
          title={`Ngừng sử dụng ${doc.number}?`}
          description="Văn bản chuyển sang Ngừng sử dụng và không còn được dùng làm căn cứ cho AI/RAG."
          confirmLabel="Ngừng sử dụng"
          reasonLabel="Lý do ngừng sử dụng (bắt buộc)"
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
  'border-border-control rounded-control shadow-control bg-paper h-control w-full border px-3 text-sm font-normal'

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
      className="paper space-y-3 p-5"
      onSubmit={(e) => {
        e.preventDefault()
        if (from && to && !clearTo && to < from)
          return setError('Ngày hết hiệu lực phải sau ngày bắt đầu.')
        setBusy(true)
        setError(null)
        onSave(input)
          .then(() => onSaved(`Đã cập nhật ${doc.number}`))
          .catch((err: Error) => setError(err.message))
          .finally(() => setBusy(false))
      }}
    >
      <h2 className="text-h2">Sửa hiệu lực</h2>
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
      <label className="flex flex-col gap-1.5 text-sm font-semibold">
        Trạng thái
        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className={inputCls}
        >
          {LIFECYCLE_STATUSES.map((s) => (
            <option key={s} value={s}>
              {STORE_STATUS[s]}
            </option>
          ))}
        </select>
      </label>
      {statusChanged && (
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Lý do đổi trạng thái (bắt buộc)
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

/* Các bước đưa văn bản vào AI/RAG sau khi duyệt */
function RagStatus({
  rag,
  indexError,
  onRetry,
}: {
  rag: DocumentDetail['rag']
  indexError?: DocumentDetail['indexError']
  onRetry: (effectiveFrom?: string) => Promise<unknown>
}) {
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
      detail: `${rag.approvedBy} · ${formatDateTime(rag.approvedAt)}`,
    },
    {
      label: 'Chia đoạn',
      detail: `${rag.chunkCount} đoạn theo Điều, Khoản, Điểm`,
    },
    {
      label: 'Tạo vector và metadata',
      detail: `${rag.vectorCount} vector · source_id, version_id, article, clause, point, effective_date, status`,
    },
    {
      label: 'Index vào Qdrant Shared KB',
      detail: `Hoàn tất ${formatDateTime(rag.indexedAt)}`,
    },
  ]
  return (
    <section className="paper p-5">
      <h2 className="text-h2">Trạng thái AI/RAG</h2>
      {steps ? (
        <ul className="divide-border-subtle mt-3 divide-y text-sm">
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
      ) : indexError ? (
        <div role="alert" className="mt-3 space-y-1 text-sm">
          <p className="text-danger font-semibold">Index lỗi</p>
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
            <label className="flex flex-col gap-1.5 pt-2 font-semibold">
              Ngày hiệu lực (bắt buộc)
              <input
                type="date"
                required
                value={effectiveFrom}
                onChange={(e) => setEffectiveFrom(e.target.value)}
                className="border-border-control rounded-control shadow-control bg-paper h-control w-full border px-3 text-base font-normal"
              />
            </label>
          )}
          {retryError && (
            <p className="text-danger break-words">{retryError}</p>
          )}
          <button
            type="button"
            disabled={busy || (needsDate && !effectiveFrom)}
            onClick={retry}
            className="btn btn-press btn-primary mt-2 w-full"
          >
            {busy ? 'Đang index lại…' : 'Thử lại index'}
          </button>
        </div>
      ) : (
        <p className="text-fg-muted mt-3 text-sm">
          Chưa được AI/RAG dùng. Văn bản phải được duyệt và index xong.
        </p>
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
