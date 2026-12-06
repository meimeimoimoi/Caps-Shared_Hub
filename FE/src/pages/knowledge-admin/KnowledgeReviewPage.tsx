import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  Pencil,
  Save,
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
import { useFitViewport } from '../../features/knowledgeAdmin-review-approval/hooks/useFitViewport'
import { MetaFields } from '../../features/knowledgeAdmin-review-approval/components/MetaFields'
import { RejectDialog } from '../../features/knowledgeAdmin-review-approval/components/RejectDialog'
import {
  CROSSCHECK,
  UNIT_STATUS,
  type CrosscheckKey,
} from '../../features/knowledgeAdmin-review-approval/constants'
import { useDocumentReview } from '../../features/knowledgeAdmin-review-approval/hooks/useDocumentReview'
import type { DocumentReview } from '../../features/knowledgeAdmin-review-approval/types'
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
  const sideRef = useFitViewport<HTMLDivElement>()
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
        className="text-fg-muted hover:text-fg-strong mb-5 inline-flex min-h-11 items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        Về hàng đợi duyệt
      </Link>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2">
            <h1 className="text-h1 max-w-4xl break-words">{review.title}</h1>
            <HelpTip label="Về rà soát văn bản">
              Đối chiếu từng điều với tài liệu gốc, xác nhận nội dung và hoàn
              tất các mục kiểm tra trước khi duyệt. Nội dung được lập chỉ mục để
              AI/RAG sử dụng sau khi duyệt thành công.
            </HelpTip>
          </div>
          <p className="text-accent-text num mt-3 text-sm font-medium break-words">
            {review.meta.number}
          </p>
        </div>
        <StatusBadge
          status={
            ready
              ? { label: 'Sẵn sàng duyệt', tone: 'success' }
              : { label: 'Đang rà soát', tone: 'warning' }
          }
        />
      </header>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="paper min-w-0 p-5 shadow-none md:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <h2 className="text-fg-strong text-base font-semibold">
                Nội dung rà soát
              </h2>
              <HelpTip label="Về nội dung bóc tách">
                Nội dung được bóc tách tự động. Mỗi đoạn cần được đối chiếu với
                bản gốc. Các đoạn có cảnh báo phải được kiểm tra và xác nhận
                riêng.
              </HelpTip>
            </div>
            <span className="text-fg-muted num text-sm" aria-live="polite">
              {reviewedArticles}/{total} điều đã rà soát
            </span>
          </div>
          <progress
            value={reviewedArticles}
            max={Math.max(1, total)}
            aria-label="Tiến độ rà soát các điều"
            className="accent-success bg-sunken mt-3 h-1.5 w-full overflow-hidden rounded-full"
          />
          <div className="mt-5 grid min-w-0 gap-3 sm:grid-cols-2">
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
                    review.chapters[Number(option.value)].articles.length > 0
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
          <div className="border-border-subtle mt-3 flex flex-wrap items-center justify-between gap-2 border-b pb-4">
            <span
              className={`${warnings > 0 ? 'text-warning' : 'text-fg-muted'} text-xs font-medium`}
            >
              {warnings > 0
                ? `${warnings} mục cần kiểm tra`
                : 'Không có cảnh báo bóc tách'}
            </span>
            <div className="flex gap-1">
              <button
                type="button"
                aria-label="Điều trước"
                disabled={busy || articleIndex <= 0}
                onClick={() => select(articles[articleIndex - 1].id)}
                className="btn btn-ghost px-3"
              >
                <ChevronLeft size={16} aria-hidden="true" />
              </button>
              <button
                type="button"
                aria-label="Điều tiếp"
                disabled={busy || articleIndex >= total - 1}
                onClick={() => select(articles[articleIndex + 1].id)}
                className="btn btn-ghost px-3"
              >
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {!editing && (
              <MarkUnitsButton
                units={articles.flatMap((a) => a.units)}
                label="Đánh dấu toàn bộ"
                onMark={(ids) =>
                  state
                    .markManyReviewed(ids)
                    .then(() => setToast('Đã đánh dấu cả văn bản'))
                    .catch(fail)
                }
              />
            )}
            <button
              type="button"
              onClick={goNext}
              disabled={busy || reviewedArticles === total}
              className="btn btn-press btn-secondary text-sm"
            >
              Điều chưa rà soát tiếp{' '}
              <ChevronRight size={15} aria-hidden="true" />
            </button>
            {/* Crawled documents have no stored file: sourceUrl falls back to the web page */}
            {review.sourceUrl && review.sourceUrl !== review.webUrl && (
              <button
                type="button"
                onClick={() =>
                  openOriginal(review.sourceUrl, review.meta.number).catch(fail)
                }
                className="btn btn-ghost"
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
                className="btn btn-ghost"
              >
                <ExternalLink size={16} aria-hidden="true" />
                Xem trên trang web
              </a>
            )}
            {editing ? (
              <>
                <button
                  type="button"
                  disabled={busy}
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
                  className="btn btn-press btn-primary"
                >
                  <Save size={16} aria-hidden="true" />
                  Lưu thay đổi
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditing(false)
                    setEdits({})
                  }}
                  className="btn btn-ghost"
                >
                  Hủy
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="btn btn-ghost"
              >
                <Pencil size={16} aria-hidden="true" />
                Sửa nội dung
              </button>
            )}
          </div>

          {article && (
            <h3 className="text-fg-strong mt-6 text-lg font-semibold break-words">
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
                edits={edits}
                onEdit={(unitId, text) =>
                  setEdits((e) => ({ ...e, [unitId]: text }))
                }
                onMarkReviewed={(unitId) =>
                  state.markReviewed(unitId).catch(fail)
                }
              />
            </div>
          )}
        </section>

        <div
          ref={sideRef}
          className="min-w-0 space-y-4 lg:sticky lg:top-20 lg:overflow-y-auto lg:overscroll-y-contain"
        >
          <section className="paper p-5 shadow-none">
            <CrosscheckPanel checked={checked} onToggle={toggleCheck} />
          </section>
          <details className="paper group min-w-0 p-5 shadow-none">
            <summary className="text-fg-strong focus-visible:outline-accent rounded-control flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 text-base font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
              Thông tin văn bản{' '}
              <ChevronDown
                size={17}
                aria-hidden="true"
                className="shrink-0 transition-transform group-open:rotate-180"
              />
            </summary>
            {metaMissing && (
              <p className="text-danger text-xs font-medium">
                Cần bổ sung thông tin trước khi duyệt
              </p>
            )}
            <div className="border-border-subtle mt-3 border-t pt-4">
              <MetaFields value={meta} onChange={setMeta} narrow />
            </div>
          </details>
        </div>
      </div>

      <DecisionBar
        className="border-border-subtle -mx-4 mt-8 -mb-12 border-t shadow-none md:-mx-6 lg:-mx-8"
        blockers={blockers}
        ready={`Đã rà soát ${total}/${total} Điều và đối chiếu đủ ${CHECK_TOTAL} mục`}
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
            <span className="inline-flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setReprocessing(true)}
                disabled={busy}
                className="btn btn-press btn-secondary"
              >
                Bóc tách lại
              </button>
              <HelpTip label="Khi nào nên bóc tách lại">
                Chạy lại đúng tài liệu đã tải lên nên chỉ có tác dụng khi lần
                trước lỗi tạm thời hoặc bộ bóc tách đã được cập nhật. Nếu tài
                liệu sai, hãy từ chối và tải tài liệu khác.
              </HelpTip>
            </span>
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
          description="Văn bản quay về bước bóc tách. Bóc tách xong, văn bản trở lại hàng đợi Chờ duyệt để rà soát lại."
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
}: {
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
      className="btn btn-press btn-secondary text-sm font-medium"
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
