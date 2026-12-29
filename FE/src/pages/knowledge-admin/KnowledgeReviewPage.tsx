import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { useCallback, useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Pencil,
  Save,
  RotateCcw,
  TriangleAlert,
} from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { DecisionBar } from '@/components/ui/actions/decision-bar'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { ArticleContent } from '../../features/knowledgeAdmin-review-approval/components/ArticleContent'
import { CrosscheckPanel } from '../../features/knowledgeAdmin-review-approval/components/CrosscheckPanel'
import { MetaFields } from '../../features/knowledgeAdmin-review-approval/components/MetaFields'
import { RejectDialog } from '../../features/knowledgeAdmin-review-approval/components/RejectDialog'
import {
  CROSSCHECK,
  UNIT_STATUS,
  type CrosscheckKey,
} from '../../features/knowledgeAdmin-review-approval/constants'
import { useDocumentReview } from '../../features/knowledgeAdmin-review-approval/hooks/useDocumentReview'
import type { DocumentReview } from '../../features/knowledgeAdmin-review-approval/types'
import { isKnowledgeDemo } from '@/lib/knowledge-data-source'
import { articleStatus } from '../../features/knowledgeAdmin-review-approval/utils/review'
import { openOriginal } from '../../features/knowledgeAdmin-review-approval/utils/openOriginal'
import {
  loadCrosscheck,
  saveCrosscheck,
  saveReviewReady,
} from '../../features/knowledgeAdmin-review-approval/utils/crosscheckDraft'

const queueLink = (
  <Link to="/knowledge/queue" className="text-fg-muted hover:text-fg-strong">
    Hàng đợi duyệt
  </Link>
)
const CHECK_TOTAL = Object.keys(CROSSCHECK).length

export default function KnowledgeReviewPage() {
  const { t } = useTranslation(['knowledge', 'common'])
  const { id = '' } = useParams()
  const nav = useKnowledgeNav()
  const state = useDocumentReview(id)
  const { review } = state

  return (
    <KnowledgeLayout
      className={KNOWLEDGE_WORKSPACE_CLASS}
      {...nav}
      section="queue"
      title={review ? `Rà soát ${review.meta.number}` : undefined}
      breadcrumb={
        <>
          {queueLink}
          {review && (
            <>
              {' '}
              <span aria-hidden="true">/</span>{' '}
              <span className="text-fg-strong num" aria-current="page">
                {review.meta.number}
              </span>
            </>
          )}
        </>
      }
    >
      {review ? (
        <ReviewWorkspace review={review} state={state} />
      ) : state.isLoading ? (
        <p role="status">{t('common:loading')}</p>
      ) : (
        <EmptyState
          title={t('errors.review')}
          actions={
            <Link
              to="/knowledge/queue"
              className="btn btn-secondary no-underline"
            >
              {t('actions.backQueue')}
            </Link>
          }
        >
          <p role={state.error ? 'alert' : undefined}>
            {state.error?.message ?? t('errors.reviewMissing')}
          </p>
        </EmptyState>
      )}
    </KnowledgeLayout>
  )
}

/** Initialize editable metadata and checklist from the loaded document. */
function ReviewWorkspace({
  review,
  state,
}: {
  review: DocumentReview
  state: ReturnType<typeof useDocumentReview>
}) {
  const navigate = useNavigate()
  const { articles, reviewedArticles, warnings } = state
  const [selectedId, setSelectedId] = useState(
    () =>
      articles.find((a) => articleStatus(a) !== 'REVIEWED')?.id ??
      articles[0]?.id
  )
  const [editing, setEditing] = useState(false)
  const [edits, setEdits] = useState<Record<string, string>>({})
  const [checked, setChecked] = useState<CrosscheckKey[]>(() =>
    loadCrosscheck(review.documentId)
  )
  // Article the admin asked to open while unsaved edits are pending
  const [leaving, setLeaving] = useState<string | null>(null)
  const [meta, setMeta] = useState(review.meta)
  const sidebarId = useId()
  const [sideTab, setSideTab] = useState<'crosscheck' | 'metadata'>(() =>
    Object.values(review.meta).some((value) => !value?.trim())
      ? 'metadata'
      : 'crosscheck'
  )
  const [rejecting, setRejecting] = useState(false)
  const [reprocessing, setReprocessing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])

  const article = articles.find((a) => a.id === selectedId)
  const chapter = review.chapters.find((c) =>
    c.articles.some((a) => a.id === selectedId)
  )
  const articleIndex = articles.findIndex((item) => item.id === selectedId)
  const chapterIndex = review.chapters.findIndex((item) => item === chapter)
  const fail = (e: Error) => setToast(errorToast(e.message))

  // Find the next unreviewed article, wrapping once through the document.
  const goNext = () => {
    const i = articles.findIndex((a) => a.id === selectedId)
    const next = [...articles.slice(i + 1), ...articles.slice(0, i)].find(
      (a) => articleStatus(a) !== 'REVIEWED'
    )
    if (next) select(next.id)
    else setToast('Đã rà soát hết các Điều')
  }

  const open = (id: string) => {
    setEditing(false)
    setEdits({})
    setSelectedId(id)
  }
  // Switching article drops the edit buffer, so ask first when it holds changes
  const select = (id: string) => {
    if (id === selectedId) return
    if (editing && Object.keys(edits).length) setLeaving(id)
    else open(id)
  }
  const toggleCheck = (k: CrosscheckKey) =>
    setChecked((c) => {
      const next = c.includes(k) ? c.filter((x) => x !== k) : [...c, k]
      saveCrosscheck(review.documentId, next)
      return next
    })
  // A decided document needs no saved ticks
  const done = () => {
    saveCrosscheck(review.documentId, [])
    saveReviewReady(review.documentId, false)
  }

  const total = articles.length
  const metaMissing = Object.values(meta).some((v) => !v?.trim())
  const blockers = [
    warnings > 0 && {
      text: `${warnings} mục cần kiểm tra chưa xử lý`,
      tone: 'warning' as const,
    },
    reviewedArticles < total && {
      text: `${total - reviewedArticles}/${total} Điều chưa rà soát`,
    },
    checked.length < CHECK_TOTAL && {
      text: `Đối chiếu ${checked.length}/${CHECK_TOTAL} mục`,
    },
    metaMissing && { text: 'Thông tin văn bản còn thiếu' },
    editing &&
      Object.keys(edits).length > 0 && { text: 'Có nội dung sửa chưa lưu' },
  ].filter((b) => !!b)
  const ready = blockers.length === 0
  useEffect(() => {
    saveReviewReady(review.documentId, ready)
  }, [review.documentId, ready])

  return (
    <>
      <Link
        to="/knowledge/queue"
        className="text-fg-muted hover:text-fg-strong mb-3 inline-flex min-h-11 items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Về hàng đợi duyệt
      </Link>
      <header className="border-border-subtle flex flex-wrap items-start justify-between gap-4 border-b pb-6">
        <div className="min-w-0 basis-full sm:flex-1 sm:basis-0">
          <div className="flex items-start gap-2">
            <h1 className="text-fg-strong max-w-4xl font-sans text-2xl leading-tight font-semibold break-words sm:text-[28px]">
              {review.title}
            </h1>
            <HelpTip label="Về rà soát văn bản">
              Đối chiếu từng điều với tài liệu gốc, xác nhận nội dung và hoàn
              tất các mục kiểm tra trước khi duyệt. Nội dung được lập chỉ mục để
              AI/RAG sử dụng sau khi duyệt thành công.
            </HelpTip>
          </div>
          <p className="num text-fg-muted mt-2 text-sm font-medium break-all">
            {review.meta.number}
          </p>
          {review.isIndirectTndnMatch && (
            <p
              role="status"
              className="bg-warning-soft text-warning mt-3 flex items-start gap-2 rounded-lg px-3 py-2 text-sm"
            >
              <TriangleAlert size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
              Văn bản liên quan gián tiếp đến thuế TNDN. Kiểm tra các điều khoản áp dụng cho doanh nghiệp trước khi duyệt và lập chỉ mục.
            </p>
          )}
          {!!review.offTopicTerms?.length && (
            <p
              role="status"
              className="text-warning mt-3 inline-flex items-start gap-1.5 text-sm"
            >
              <TriangleAlert
                size={16}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              {`Nội dung không nhắc tới ${review.offTopicTerms.map((x) => `“${x}”`).join(' hoặc ')}. Văn bản có thể ngoài phạm vi kho tri thức; kiểm tra trước khi duyệt.`}
            </p>
          )}
        </div>
        <StatusBadge
          status={
            ready
              ? { label: 'Sẵn sàng duyệt', tone: 'success' }
              : { label: 'Đang rà soát', tone: 'warning' }
          }
        />
      </header>

      <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px] xl:items-stretch">
        <section className="paper min-w-0 overflow-hidden p-4 shadow-none sm:p-6 xl:flex xl:h-[38rem] xl:flex-col">
          <div className="shrink-0">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <h2 className="text-fg-strong text-base font-semibold">
                  Nội dung rà soát
                </h2>
                <HelpTip label="Về nội dung bóc tách">
                  Nội dung được bóc tách tự động. Mỗi đoạn cần được đối chiếu
                  với bản gốc. Các đoạn có cảnh báo phải được kiểm tra và xác
                  nhận riêng.
                </HelpTip>
              </div>
              <div className="flex items-center gap-3">
                <span
                  className={`num text-xs font-medium ${reviewedArticles === total ? 'text-success' : 'text-fg-muted'}`}
                  aria-live="polite"
                >
                  {reviewedArticles === total && (
                    <CheckCheck
                      size={15}
                      aria-hidden="true"
                      className="mr-1.5 inline-block"
                    />
                  )}
                  {reviewedArticles}/{total} điều đã rà soát
                </span>
                <progress
                  value={reviewedArticles}
                  max={Math.max(1, total)}
                  aria-label="Tiến độ rà soát các điều"
                  className={`bg-sunken [&::-webkit-progress-bar]:bg-sunken h-1.5 w-20 appearance-none overflow-hidden rounded-full sm:w-28 ${reviewedArticles === total ? '[&::-moz-progress-bar]:bg-success [&::-webkit-progress-value]:bg-success' : '[&::-moz-progress-bar]:bg-accent [&::-webkit-progress-value]:bg-accent'}`}
                />
              </div>
            </div>
            <div className="bg-sunken/70 mt-5 rounded-lg p-4">
              <div className="grid min-w-0 gap-4 sm:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
                <CustomSelect
                  floating
                  label="Chương"
                  value={String(chapterIndex)}
                  onChange={(value) => {
                    const first = review.chapters[Number(value)]?.articles[0]
                    if (first) select(first.id)
                  }}
                  options={review.chapters
                    .map((item, index) => ({
                      value: String(index),
                      label: item.title || `Phần ${index + 1}`,
                    }))
                    .filter(
                      (option) =>
                        review.chapters[Number(option.value)].articles.length >
                        0
                    )}
                  className="min-w-0 text-sm font-semibold"
                  triggerClassName="border-border-subtle bg-paper mt-1.5 text-sm font-normal"
                />
                <CustomSelect
                  floating
                  label="Điều"
                  value={selectedId ?? ''}
                  onChange={select}
                  options={(chapter?.articles ?? []).map((item) => ({
                    value: item.id,
                    label: `Điều ${item.number}. ${item.title} · ${UNIT_STATUS[articleStatus(item)].short}`,
                  }))}
                  className="min-w-0 text-sm font-semibold"
                  triggerClassName="border-border-subtle bg-paper mt-1.5 text-sm font-normal"
                  menuClassName="[&_[role=option]>span]:min-w-0 [&_[role=option]>span]:break-words"
                />
              </div>
              {(warnings > 0 || reviewedArticles < total) && (
                <div className="border-border-subtle mt-3 flex flex-wrap items-center gap-2 border-t pt-3">
                  {warnings > 0 && (
                    <span className="bg-warning-soft text-warning rounded px-2 py-1 text-xs font-medium">
                      {warnings} mục cần kiểm tra
                    </span>
                  )}

                  {!editing && (
                    <MarkUnitsButton
                      units={articles.flatMap((a) => a.units)}
                      label="Đánh dấu toàn bộ"
                      className="border-border-subtle! h-10! rounded-lg px-3! text-xs! shadow-none!"
                      onMark={(ids) =>
                        state
                          .markManyReviewed(ids)
                          .then(() => setToast('Đã đánh dấu cả văn bản'))
                          .catch(fail)
                      }
                    />
                  )}
                  {reviewedArticles < total && (
                    <button
                      type="button"
                      onClick={goNext}
                      disabled={busy || reviewedArticles === total}
                      className="btn btn-press border-accent/15 bg-accent-soft text-accent-text hover:bg-accent/15 ml-auto h-10! rounded-lg border px-3 text-xs shadow-none"
                    >
                      Điều chưa rà soát tiếp{' '}
                      <ChevronRight size={15} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>
            <div className="border-border-subtle mt-3 flex flex-wrap items-center justify-between gap-2 border-b pb-3 lg:flex-nowrap">
              <nav
                aria-label="Chuyển điều rà soát"
                className="flex shrink-0 items-center gap-1"
              >
                <span
                  className="text-fg-muted num bg-sunken rounded-lg px-2.5 py-2 text-xs"
                  aria-live="polite"
                >
                  {articleIndex + 1} / {total}
                </span>
                <button
                  type="button"
                  aria-label="Điều trước"
                  disabled={busy || articleIndex <= 0}
                  onClick={() => select(articles[articleIndex - 1].id)}
                  className="btn btn-ghost h-10! w-10! rounded-lg px-0!"
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="Điều tiếp"
                  disabled={busy || articleIndex >= total - 1}
                  onClick={() => select(articles[articleIndex + 1].id)}
                  className="btn btn-ghost h-10! w-10! rounded-lg px-0!"
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              </nav>
              <div className="flex flex-wrap items-center gap-2 lg:flex-nowrap">
                {/* Crawled documents have no stored file: sourceUrl falls back to the web page */}
                {review.sourceUrl && review.sourceUrl !== review.webUrl && (
                  <button
                    type="button"
                    onClick={() =>
                      openOriginal(review.sourceUrl, review.meta.number).catch(
                        fail
                      )
                    }
                    className="btn btn-secondary h-10! rounded-lg px-3 text-sm shadow-none"
                  >
                    <Eye size={16} aria-hidden="true" />
                    Bản gốc
                  </button>
                )}
                {review.webUrl && (
                  <a
                    href={review.webUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-secondary h-10! rounded-lg px-3 text-sm shadow-none"
                  >
                    <ExternalLink size={16} aria-hidden="true" />
                    Xem trên trang web
                  </a>
                )}
                {editing ? (
                  <>
                    <button
                      type="button"
                      disabled={busy || Object.keys(edits).length === 0}
                      onClick={() => {
                        setBusy(true)
                        state
                          .saveEdits(edits)
                          .then(() => {
                            setEditing(false)
                            setEdits({})
                            setToast('Đã lưu đoạn đã sửa')
                          })
                          .catch(fail)
                          .finally(() => setBusy(false))
                      }}
                      className="btn btn-press btn-primary h-10! rounded-lg px-3 text-sm shadow-none!"
                    >
                      <Save size={16} aria-hidden="true" />
                      {busy ? 'Đang lưu…' : 'Lưu thay đổi'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditing(false)
                        setEdits({})
                      }}
                      className="btn btn-ghost h-10! rounded-lg px-3 text-sm"
                    >
                      Hủy
                    </button>
                  </>
                ) : isKnowledgeDemo && (
                  // ingestion cannot save edited text yet, so the button would only lead to lost work
                  <button
                    type="button"
                    onClick={() => setEditing(true)}
                    className="btn border-accent/15 bg-accent-soft text-accent-text hover:bg-accent/15 h-10! rounded-lg border px-3 text-sm transition-colors"
                  >
                    <Pencil size={16} aria-hidden="true" />
                    Sửa nội dung
                  </button>
                )}
              </div>
            </div>
          </div>
          <div
            role="region"
            aria-label="Nội dung điều đang rà soát"
            tabIndex={0}
            className="focus-visible:outline-fg-muted min-h-0 [scrollbar-gutter:stable] focus-visible:outline-2 focus-visible:-outline-offset-2 xl:flex-1 xl:overflow-y-auto xl:overscroll-y-auto"
          >
            {article && (
              <h3 className="text-fg-strong mt-6 mb-1 max-w-prose text-lg leading-snug font-semibold break-words">
                Điều {article.number}. {article.title}
              </h3>
            )}
            {article && !editing && (
              <MarkArticleReviewed
                article={article}
                onMark={(ids) => state.markManyReviewed(ids).catch(fail)}
              />
            )}
            {article && (
              <div className="mt-3">
                <ArticleContent
                  article={article}
                  editing={editing}
                  disabled={busy}
                  edits={edits}
                  onEdit={(unitId, text) =>
                    setEdits((previous) => {
                      const next = { ...previous }
                      const original = article.units.find(
                        (unit) => unit.id === unitId
                      )?.text
                      if (text === original) delete next[unitId]
                      else next[unitId] = text
                      return next
                    })
                  }
                  onMarkReviewed={(unitId) =>
                    state.markReviewed(unitId).catch(fail)
                  }
                />
              </div>
            )}
          </div>
        </section>

        <aside
          className="paper min-w-0 overflow-hidden shadow-none"
          aria-label="Kiểm tra trước khi duyệt"
        >
          <div
            role="tablist"
            aria-label="Kiểm tra văn bản"
            className="border-border-subtle flex border-b px-5"
            onKeyDown={(event) => {
              if (
                !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
              )
                return
              event.preventDefault()
              const next =
                event.key === 'Home'
                  ? 'crosscheck'
                  : event.key === 'End'
                    ? 'metadata'
                    : sideTab === 'crosscheck'
                      ? 'metadata'
                      : 'crosscheck'
              setSideTab(next)
              document.getElementById(`${sidebarId}-${next}-tab`)?.focus()
            }}
          >
            {(['crosscheck', 'metadata'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                role="tab"
                id={`${sidebarId}-${tab}-tab`}
                aria-controls={`${sidebarId}-${tab}-panel`}
                aria-selected={sideTab === tab}
                tabIndex={sideTab === tab ? 0 : -1}
                onClick={() => setSideTab(tab)}
                className={`focus-visible:bg-sunken flex min-h-12 flex-1 items-center justify-center gap-2 border-b-2 px-2 text-sm font-medium transition-colors focus-visible:outline-none ${sideTab === tab ? 'border-accent text-fg-strong' : 'text-fg-muted hover:text-fg-strong border-transparent'}`}
              >
                {tab === 'crosscheck' ? 'Đối chiếu' : 'Thông tin'}
                {tab === 'crosscheck' ? (
                  <span
                    className={`num rounded px-1.5 py-0.5 text-xs ${checked.length === CHECK_TOTAL ? 'bg-success-soft text-success' : 'bg-sunken text-fg-muted'}`}
                  >
                    {checked.length}/{CHECK_TOTAL}
                  </span>
                ) : metaMissing ? (
                  <span className="text-danger text-xs">Còn thiếu</span>
                ) : null}
              </button>
            ))}
          </div>
          <div
            role="tabpanel"
            id={`${sidebarId}-crosscheck-panel`}
            aria-labelledby={`${sidebarId}-crosscheck-tab`}
            hidden={sideTab !== 'crosscheck'}
          >
            <CrosscheckPanel checked={checked} onToggle={toggleCheck} />
          </div>
          <div
            role="tabpanel"
            id={`${sidebarId}-metadata-panel`}
            aria-labelledby={`${sidebarId}-metadata-tab`}
            hidden={sideTab !== 'metadata'}
          >
            <h2 className="text-fg-strong px-5 py-4 text-base font-semibold">
              Thông tin văn bản
            </h2>
            {metaMissing && (
              <p className="text-danger px-5 pb-3 text-xs font-medium">
                Cần bổ sung thông tin trước khi duyệt
              </p>
            )}
            <div className="border-border-subtle mx-5 mb-5 border-t pt-5">
              <MetaFields value={meta} onChange={setMeta} narrow />
            </div>
          </div>
        </aside>
      </div>

      <DecisionBar
        className="border-border-subtle bg-paper static! mt-4 gap-3! rounded-xl border p-3! shadow-none sm:px-4! [&_button.btn]:h-10! [&_button.btn]:rounded-lg [&_button.btn]:text-sm [&_button.btn]:shadow-none! [&>div]:max-w-full [&>div]:min-w-0 [&>div]:items-center [&>ul]:min-w-0 [&>ul]:flex-1 [&>ul]:basis-full [&>ul]:gap-x-3 [&>ul]:text-xs xl:[&>ul]:basis-auto"
        blockers={blockers}
        ready={`Sẵn sàng duyệt · ${total}/${total} điều · ${CHECK_TOTAL}/${CHECK_TOTAL} đối chiếu`}
        danger={
          <button
            type="button"
            onClick={() => setRejecting(true)}
            disabled={busy}
            className="btn btn-press border-danger/20 text-danger hover:bg-danger-soft border bg-transparent"
          >
            Từ chối
          </button>
        }
        secondary={
          // Ingestion re-parses uploads only (REPROCESS_UPLOAD_ONLY)
          !review.crawled && (
            <button
              type="button"
              onClick={() => setReprocessing(true)}
              disabled={busy}
              title="Chạy lại bước bóc tách cho tài liệu đã tải lên"
              className="btn btn-press btn-secondary border-border-subtle text-fg-muted hover:bg-sunken"
            >
              <RotateCcw size={15} aria-hidden="true" />
              Bóc tách lại
            </button>
          )
        }
        primary={{
          label: busy ? 'Đang duyệt…' : 'Duyệt và lập chỉ mục',
          disabled: blockers.length > 0 || busy,
          onClick: () => {
            setBusy(true)
            state
              .approve({ meta, crosscheck: checked })
              .then(() => {
                done()
                navigate(`/knowledge/documents/${review.documentId}`, {
                  state: { toast: `Đã duyệt ${meta.number}, đang lập chỉ mục` },
                })
              })
              .catch((e: Error) => {
                setBusy(false)
                fail(e)
              })
          },
        }}
      />

      {rejecting && (
        <RejectDialog
          title={`Từ chối ${review.meta.number}?`}
          description="Văn bản bị loại khỏi hàng đợi và không được dùng cho AI/RAG."
          confirmLabel="Từ chối văn bản"
          onClose={() => setRejecting(false)}
          onConfirm={(reason) =>
            state.reject(reason).then(() => {
              done()
              navigate('/knowledge/queue', {
                state: { toast: `Đã từ chối ${review.meta.number}` },
              })
            })
          }
        />
      )}
      {reprocessing && (
        <RejectDialog
          title={`Bóc tách lại ${review.meta.number}?`}
          description="Chạy lại đúng tài liệu đã tải lên khi lần trước lỗi tạm thời hoặc bộ bóc tách đã được cập nhật. Văn bản sẽ trở lại hàng đợi để rà soát. Nếu tài liệu sai, hãy từ chối và tải tài liệu khác."
          confirmLabel="Yêu cầu bóc tách lại"
          reasonLabel="Lý do bóc tách lại (bắt buộc)"
          onClose={() => setReprocessing(false)}
          onConfirm={(reason) =>
            state.reprocess(reason).then(() => {
              done()
              navigate('/knowledge/queue', {
                state: {
                  toast: `Đã gửi ${review.meta.number} về bước bóc tách`,
                },
              })
            })
          }
        />
      )}
      {leaving && (
        <Modal
          title="Bỏ đoạn đã sửa chưa lưu?"
          description={`Chuyển sang Điều khác sẽ mất ${Object.keys(edits).length} đoạn đã sửa nhưng chưa lưu.`}
          onClose={() => setLeaving(null)}
          footer={
            <>
              <button
                type="button"
                onClick={() => setLeaving(null)}
                className="btn btn-press btn-secondary"
              >
                Ở lại sửa tiếp
              </button>
              <button
                type="button"
                onClick={() => {
                  open(leaving)
                  setLeaving(null)
                }}
                className="btn btn-press bg-danger text-paper"
              >
                Bỏ thay đổi
              </button>
            </>
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </>
  )
}

/* Ticks every AUTO unit in one call; WARNING units still need their own check */
function MarkUnitsButton({
  units,
  label,
  onMark,
  className = '',
}: {
  className?: string
  units: DocumentReview['chapters'][number]['articles'][number]['units']
  label: string
  onMark: (unitIds: string[]) => Promise<unknown>
}) {
  const [busy, setBusy] = useState(false)
  const auto = units.filter((u) => u.status === 'AUTO')
  if (auto.length === 0) return null
  return (
    <button
      type="button"
      disabled={busy}
      onClick={() => {
        setBusy(true)
        onMark(auto.map((u) => u.id)).finally(() => setBusy(false))
      }}
      className={`btn btn-press btn-secondary text-sm font-medium ${className}`}
    >
      <CheckCheck size={16} aria-hidden="true" />
      {busy ? 'Đang đánh dấu…' : `${label} (${auto.length} đoạn)`}
    </button>
  )
}

function MarkArticleReviewed({
  article,
  onMark,
}: {
  article: DocumentReview['chapters'][number]['articles'][number]
  onMark: (unitIds: string[]) => Promise<unknown>
}) {
  const warnings = article.units.filter((u) => u.status === 'WARNING').length
  if (!article.units.some((u) => u.status === 'AUTO')) return null
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <MarkUnitsButton
        units={article.units}
        label="Đánh dấu điều này"
        onMark={onMark}
      />
      {warnings > 0 && (
        <span className="text-warning text-sm">
          {warnings} đoạn cần kiểm tra phải xác nhận riêng
        </span>
      )}
    </div>
  )
}
