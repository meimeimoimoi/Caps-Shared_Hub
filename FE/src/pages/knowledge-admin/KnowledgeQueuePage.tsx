import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import {
  FilterX,
  ArrowRight,
  BadgeCheck,
  CircleCheck,
  CircleX,
  Database,
  Inbox,
  ListChecks,
  ScanLine,
  Search,
  Upload,
} from 'lucide-react'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { useNavToast } from '@/hooks/useNavToast'
import { Toast } from '@/components/ui/feedback/toast'
import { errorToast } from '@/components/ui/feedback/toast-content'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { DocumentsTable } from '../../features/knowledgeAdmin-review-approval/components/DocumentsTable'
import { FailureDrawer } from '../../features/knowledgeAdmin-review-approval/components/FailureDrawer'
import { UploadDialog } from '../../features/knowledgeAdmin-review-approval/components/UploadDialog'
import { PipelineSteps } from '../../features/knowledgeAdmin-review-approval/components/PipelineSteps'
import {
  PIPELINE,
  type QueueFilter,
} from '../../features/knowledgeAdmin-review-approval/constants'
import { useReviewQueue } from '../../features/knowledgeAdmin-review-approval/hooks/useReviewQueue'

const FILTERS = [...PIPELINE.map((p) => p.key), 'failed'] as const
const EMPTY_STAGE = {
  collect: { title: 'Chưa có văn bản được thu thập', icon: Inbox },
  parse: { title: 'Không có văn bản đang bóc tách', icon: ScanLine },
  review: { title: 'Chưa có văn bản chờ duyệt', icon: ListChecks },
  index: { title: 'Chưa có văn bản chờ lập chỉ mục', icon: Database },
  indexed: { title: 'Chưa có văn bản được lập chỉ mục', icon: BadgeCheck },
  failed: { title: 'Không có văn bản lỗi cần xử lý', icon: CircleCheck },
} as const

export default function KnowledgeQueuePage() {
  const { t } = useTranslation('knowledge')
  // Keep the stage in the URL so notifications and browser Back restore the filter.
  const [params, setParams] = useSearchParams()
  const raw = params.get('stage')
  const stage: QueueFilter = FILTERS.includes(raw as QueueFilter)
    ? (raw as QueueFilter)
    : 'review'
  const setStage = (s: QueueFilter) =>
    setParams(s === 'review' ? {} : { stage: s })

  const queue = useReviewQueue(stage)
  const [source, setSource] = useState('')
  const [warnings, setWarnings] = useState('')
  const filteredRows = queue.rows.filter(
    (document) =>
      (!source || document.source === source) &&
      (!warnings ||
        (warnings === 'warning'
          ? document.parseWarnings > 0 || document.isIndirectTndnMatch
          : document.parseWarnings === 0 && !document.isIndirectTndnMatch))
  )
  const sorting = useTableSort(filteredRows, {
    number: (document) => document.number,
    title: (document) => document.title,
    status: (document) => document.status ?? document.stage,
    version: (document) => document.version?.no,
    warnings: (document) =>
      document.parseWarnings + Number(!!document.isIndirectTndnMatch),
    effectiveAt: (document) => document.effectiveAt,
    queuedAt: (document) => document.queuedAt,
  })
  const paged = usePagination(
    sorting.rows,
    JSON.stringify([stage, queue.query.trim(), source, warnings, sorting.sort])
  )
  const hasFilters = Boolean(queue.query.trim() || source || warnings)
  const clearFilters = () => {
    queue.setQuery('')
    setSource('')
    setWarnings('')
  }
  const navigate = useNavigate()
  const nav = useKnowledgeNav()
  const [uploadOpen, setUploadOpen] = useState(false)
  const [openId, setOpenId] = useState<string | null>(null)
  // Màn khác điều hướng về kèm { toast } (vd. sau khi duyệt phiên bản)
  const { toast, setToast, clearToast } = useNavToast()

  const failedCount =
    (queue.summary?.indexFailed ?? 0) + (queue.summary?.parseFailed ?? 0)
  const failed = stage === 'failed'
  const openDoc = queue.rows.find((d) => d.id === openId)
  const EmptyIcon = hasFilters ? Search : EMPTY_STAGE[stage].icon
  const needsReview = stage === 'index' || stage === 'indexed' || failed

  return (
    <KnowledgeLayout className={KNOWLEDGE_WORKSPACE_CLASS}
      {...nav}
      section="queue"
      breadcrumb={
        failed ? (
          <>
            <Link
              to="/knowledge/queue"
              className="text-fg-muted hover:text-fg-strong"
            >
              Hàng đợi duyệt
            </Link>{' '}
            <span aria-hidden="true">/</span>{' '}
            <span className="text-fg-strong" aria-current="page">
              Lỗi
            </span>
          </>
        ) : (
          'Hàng đợi duyệt'
        )
      }
    >
      <div className="tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]! [&_h2]:font-sans">
        <PageHeader
          title="Hàng đợi duyệt"
          help="Văn bản chỉ được AI/RAG truy vấn sau khi bạn duyệt và lập chỉ mục thành công. Bấm một bước để xem văn bản đang ở đó."
          actions={
            <>
              {/* Lối vào lại trang kết quả; trước đây chỉ tới được ngay sau khi tải lên */}
              <Link
                to="/knowledge/uploads"
                className="btn btn-press btn-secondary no-underline"
              >
                Kết quả tải lên
              </Link>
              <button
                type="button"
                onClick={() => setUploadOpen(true)}
                className="btn btn-press btn-primary"
              >
                <Upload size={16} aria-hidden="true" />
                Tải tài liệu lên
              </button>
            </>
          }
        />

        <div className="mt-6">
          <PipelineSteps
            summary={queue.summary}
            selected={stage}
            onSelect={setStage}
          />
        </div>

        {failedCount > 0 && !failed && (
          <div className="border-danger/20 bg-paper rounded-surface mt-3 flex flex-wrap items-center gap-3 border px-4 py-2 text-sm">
            <span className="bg-danger-soft text-danger rounded-control inline-flex size-8 shrink-0 items-center justify-center">
              <CircleX size={17} aria-hidden="true" />
            </span>
            <div className="flex flex-1 items-center gap-1.5">
              <span className="text-fg-strong font-semibold">
                <span className="num">{failedCount}</span> văn bản cần xử lý lỗi
              </span>
              <HelpTip label="Về văn bản lỗi">
                Các văn bản bị lỗi bóc tách hoặc lập chỉ mục chưa thể được
                AI/RAG sử dụng. Mở danh sách lỗi để xem nguyên nhân và thử xử lý
                lại.
              </HelpTip>
            </div>
            <button
              type="button"
              onClick={() => setStage('failed')}
              className="text-danger hover:bg-danger-soft focus-visible:outline-danger rounded-control inline-flex min-h-11 items-center justify-center gap-2 px-3 font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              Xem văn bản lỗi <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="mt-8 flex flex-wrap items-center gap-2">
          <h2 className="text-fg-strong font-sans text-xl font-semibold">
            {failed
              ? 'Văn bản lỗi'
              : PIPELINE.find((p) => p.key === stage)?.heading}
          </h2>
          {!queue.isLoading && !queue.error && (
            <span className="bg-accent-soft text-accent-text rounded-lg px-3 py-1.5 text-sm font-semibold">
              {filteredRows.length} văn bản
            </span>
          )}
          <HelpTip label="Về danh sách văn bản">
            {queue.isLoading
              ? 'Đang tải danh sách văn bản.'
              : `${filteredRows.length} văn bản${hasFilters ? ` khớp bộ lọc trên tổng số ${queue.total} văn bản` : ''}.`}{' '}
            Bấm tiêu đề cột để đổi thứ tự sắp xếp.
          </HelpTip>
        </div>
        <ListToolbar className="mt-4 mb-4">
          <ListSearchInput label="Tìm văn bản trong hàng đợi" className="min-w-0 basis-full sm:basis-60 sm:flex-1"
              value={queue.query}
              onChange={(event) => queue.setQuery(event.target.value)}
              placeholder="Tìm theo tên hoặc số hiệu văn bản"
             />
          <ListFilter
            label="Nguồn tài liệu"
            value={source}
            onChange={setSource}
            options={[
              { value: '', label: 'Tất cả nguồn' },
              { value: 'UPLOAD', label: 'Tải lên' },
              { value: 'CRAWL', label: 'Thu thập tự động' },
            ]}
            className="w-full sm:w-48 [&>span:first-child]:sr-only"
          />
          <ListFilter
            label="Cảnh báo bóc tách"
            value={warnings}
            onChange={setWarnings}
            options={[
              { value: '', label: 'Tất cả cảnh báo' },
              { value: 'warning', label: 'Cần kiểm tra' },
              { value: 'none', label: 'Không có cảnh báo' },
            ]}
            className="w-full sm:w-52 [&>span:first-child]:sr-only"
          />
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              aria-label="Xóa bộ lọc"
              title="Xóa bộ lọc"
              className="text-fg-muted hover:text-accent-text hover:bg-accent-soft focus-visible:outline-accent rounded-control inline-flex size-11 shrink-0 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <FilterX size={19} aria-hidden="true" />
            </button>
          )}
        </ListToolbar>
        <DocumentsTable
          rows={paged.rows}
          sort={sorting.sort}
          onSort={sorting.onSort}
          queueView
          caption={false}
          // Collection includes all stages; show each document status.
          showStage={failed || stage === 'collect'}
          // Failed documents open the failure drawer.
          onOpen={failed ? (d) => setOpenId(d.id) : undefined}
          onApprove={(d) =>
            queue
              .approve(d.id)
              .then(() => setToast(`Đã duyệt và lập chỉ mục ${d.number}`))
              .catch((e: Error) => setToast(errorToast(e.message)))
          }
          loading={queue.isLoading}
          empty={
            queue.error?.message ?? (
              <EmptyState
                appearance="accent"
                title={
                  hasFilters
                    ? 'Không có văn bản phù hợp với bộ lọc'
                    : EMPTY_STAGE[stage].title
                }
                icon={
                  <span
                    className={`rounded-surface inline-flex size-12 items-center justify-center ${failed && !hasFilters ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent-text'}`}
                  >
                    <EmptyIcon
                      size={23}
                      strokeWidth={1.75}
                      aria-hidden="true"
                    />
                  </span>
                }
                actions={
                  hasFilters ? (
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="btn btn-secondary"
                    >
                      Xóa bộ lọc
                    </button>
                  ) : (
                    <div className="flex flex-col items-center gap-2">
                      {needsReview ? (
                        <button
                          type="button"
                          onClick={() => setStage('review')}
                          className="btn btn-press btn-primary"
                        >
                          Xem hàng đợi duyệt{' '}
                          <ArrowRight size={16} aria-hidden="true" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setUploadOpen(true)}
                          className="btn btn-press btn-primary"
                        >
                          <Upload size={16} aria-hidden="true" />
                          {t('actions.upload')}
                        </button>
                      )}
                      <Link
                        to={
                          needsReview
                            ? '/knowledge/documents'
                            : '/knowledge/sources'
                        }
                        className="text-fg-muted hover:text-accent-text focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center gap-1.5 px-3 text-sm font-medium no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
                      >
                        {needsReview
                          ? 'Về phiên bản trong kho'
                          : t('actions.sources')}{' '}
                        <ArrowRight size={14} aria-hidden="true" />
                      </Link>
                    </div>
                  )
                }
              />
            )
          }
        />

        {!queue.isLoading && !queue.error && filteredRows.length > 0 && (
          <Pagination
            page={paged.page}
            pageSize={paged.pageSize}
            total={paged.total}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
            label="Phân trang hàng đợi duyệt"
          />
        )}

        {openDoc?.failure && (
          <FailureDrawer
            doc={{ ...openDoc, failure: openDoc.failure }}
            onClose={() => setOpenId(null)}
            onRetry={() =>
              queue.retry(openDoc.id).then(() => {
                setOpenId(null)
                setToast(`Đang thử lại ${openDoc.number}`)
              })
            }
          />
        )}
        {uploadOpen && (
          <UploadDialog
            onClose={() => setUploadOpen(false)}
            onUpload={(file, meta, onProgress) =>
              queue.upload(file, meta, onProgress).then(() =>
                navigate('/knowledge/uploads', {
                  state: { toast: `Đã tải lên ${file.name}` },
                })
              )
            }
          />
        )}
        {toast && <Toast message={toast} onDone={clearToast} />}
      </div>
    </KnowledgeLayout>
  )
}
