import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { StatusRail } from '@/components/ui/navigation/status-rail'
import {
  ListToolbar,
  ListSearchInput,
  ListFilter,
} from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { usePagination } from '@/hooks/usePagination'
import { foldVietnamese } from '@/lib/utils'
import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronDown,
  Ban,
  LoaderCircle,
  FileCheck2,
  Check,
  ArrowRight,
} from 'lucide-react'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { formatDateTime } from '@/lib/utils'
import {
  crawlErrorText,
  STAGE,
} from '../../features/knowledgeAdmin-sources/api/mappers'
import { useCrawlRun } from '../../features/knowledgeAdmin-sources/hooks/useCrawlRun'
import { CancelRunDialog } from '../../features/knowledgeAdmin-sources/components/CancelRunDialog'

const STAGES = Object.keys(STAGE)

const RUN_STATUS = {
  RUNNING: { label: 'Đang chạy', tone: 'accent' },
  SUCCEEDED: { label: 'Hoàn tất', tone: 'success' },
  FAILED: { label: 'Thất bại', tone: 'danger' },
  CANCELLED: { label: 'Đã hủy', tone: 'neutral' },
} as const

const SOURCE_NAME: Record<string, string> = {
  vbpl: 'vbpl.vn',
  mof: 'vbpq.mof.gov.vn',
}

/** "1 phút 05 giây" style duration between two ISO times */
function duration(from: string, to: string) {
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  if (h) return `${h} giờ ${m} phút`
  if (m) return `${m} phút ${String(sec).padStart(2, '0')} giây`
  return `${sec} giây`
}

const stageLabel = (stage: string) =>
  (STAGE[stage] ?? stage)
    .replace(/^Đang /, '')
    .replace(/^./, (c) => c.toUpperCase())

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap'
const rowCls =
  'border-border-subtle data-row border-t [&>td]:px-4 [&>td]:py-4'

/* One crawl run: worker milestones while it runs, then the documents it sent to ingestion */
export default function KnowledgeCrawlRunPage() {
  const { id = '' } = useParams()
  const nav = useKnowledgeNav()
  const { data: job, isLoading, error, cancel } = useCrawlRun(id)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')

  const progress = job?.detail?.progress
  const result = job?.detail?.result
  const docs = result?.documents ?? []
  const needle = foldVietnamese(query.trim())
  const filteredDocs = docs.filter(
    (document) =>
      (!needle || foldVietnamese(document.documentNumber).includes(needle)) &&
      (filter === 'all' ||
        (filter === 'new' && !document.skipped && document.imported) ||
        (filter === 'unchanged' && !document.skipped && !document.imported) ||
        (filter === 'skipped' && !!document.skipped) ||
        (filter === 'error' && !document.skipped && document.parseStatus !== 'PARSED'))
  )
  const sorted = useTableSort(filteredDocs, {
    number: (d) => d.documentNumber,
    parse: (d) => d.parseStatus,
    skipped: (d) => Number(Boolean(d.skipped)),
  })
  const paged = usePagination(sorted.rows, JSON.stringify([id, query, filter, sorted.sort]))
  const clearFilters = () => {
    setQuery('')
    setFilter('all')
  }
  const request = job?.detail?.request
  // A cancelled run is stored as FAILED with cancelledBy (CancelCrawlJobHandler)
  const cancelled = job?.status === 'FAILED' && !!result?.cancelledBy
  const summary = [
    {
      key: 'new',
      label: 'Mới',
      count: docs.filter((d) => !d.skipped && d.imported).length,
      cls: 'text-success',
    },
    {
      key: 'unchanged',
      label: 'Không đổi',
      count: docs.filter((d) => !d.skipped && !d.imported).length,
      cls: 'text-fg',
    },
    {
      key: 'skipped',
      label: 'Bỏ qua',
      count: docs.filter((d) => d.skipped).length,
      cls: 'text-fg-muted',
    },
    {
      key: 'error',
      label: 'Lỗi bóc tách',
      count: docs.filter((d) => !d.skipped && d.parseStatus !== 'PARSED').length,
      cls: 'text-warning',
    },
  ]
  const [added, unchanged, skipped] = summary
  const completedMessage = request?.vbplDocumentIds
    ? `Đã thêm ${added.count} văn bản vào hàng đợi duyệt. Không đổi ${unchanged.count}, bỏ qua ${skipped.count}.`
    : 'Thu thập hoàn tất. Kiểm tra văn bản mới tại hàng đợi duyệt.'
  const log = job?.detail?.progressLog ?? []
  // The worker may skip RELATIONS; an unknown stage counts as the first one
  const stages = request?.vbplDocumentIds
    ? ['DETAILS', 'EXPORTING', 'POSTING']
    : STAGES
  const current =
    job?.status === 'SUCCEEDED'
      ? stages.length
      : Math.max(0, stages.indexOf(progress?.stage ?? ''))
  const percent =
    progress?.total && job?.status === 'RUNNING'
      ? Math.min(100, Math.round(((progress.done ?? 0) / progress.total) * 100))
      : null

  return (
    <KnowledgeLayout
      {...nav}
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="sources"
      title="Lượt thu thập"
      breadcrumb={
        <>
          <Link
            to="/knowledge/sources"
            className="text-fg-muted hover:text-fg-strong"
          >
            Nguồn thu thập
          </Link>{' '}
          <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong" aria-current="page">
            Lượt thu thập
          </span>
        </>
      }
    >
      <Link
        to="/knowledge/sources"
        className="text-fg-muted hover:text-fg-strong mb-3 inline-flex min-h-11 items-center gap-2 text-sm no-underline"
      >
        <ArrowLeft size={16} aria-hidden="true" /> Về nguồn thu thập
      </Link>
      {!job ? (
        isLoading ? (
          <p role="status" className="paper p-6 text-sm">
            Đang tải lượt thu thập…
          </p>
        ) : (
          <EmptyState title="Không thể hiển thị lượt thu thập">
            <p role={error ? 'alert' : undefined}>
              {error?.message ?? 'Không tìm thấy lượt thu thập.'}
            </p>
          </EmptyState>
        )
      ) : (
        <>
          <header className="border-border-subtle flex flex-wrap items-center gap-3 border-b pb-5">
            <h1 className="text-fg-strong font-sans text-2xl leading-tight font-semibold sm:text-[28px]">
              Lượt thu thập
            </h1>
            <StatusBadge
              status={RUN_STATUS[cancelled ? 'CANCELLED' : job.status]}
              showIndicator={false}
            />
            {job.status === 'RUNNING' && (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="btn btn-press btn-secondary text-danger ml-auto h-10! rounded-lg text-sm shadow-none"
              >
                <Ban size={16} aria-hidden="true" />
                Hủy lượt thu thập
              </button>
            )}
          </header>
          <div className="mt-7 pb-2 [&_.rail-dot]:size-5 [&_.rail-dot-current]:-mt-1 [&_.rail-dot-current]:size-7 [&_.rail-track]:top-0.5">
            <StatusRail
              steps={stages.map(stageLabel)}
              current={current}
              size="sm"
              label="Tiến trình thu thập"
              pulseCurrent={job.status === 'RUNNING'}
            />
          </div>
          <div className="mt-6 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_20rem]">
            <div className="min-w-0 space-y-5">
              <section
                className="paper min-w-0 overflow-hidden shadow-none"
                aria-labelledby="run-docs"
              >
                <div className="px-5 pt-5 pb-4 sm:px-6">
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={`grid size-10 shrink-0 place-items-center rounded-xl ${job.status === 'SUCCEEDED' ? 'bg-success-soft text-success' : job.status === 'FAILED' && !cancelled ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-text'}`}
                    >
                      <FileCheck2 size={21} aria-hidden="true" />
                    </span>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                      <h2
                        id="run-docs"
                        className="text-fg-strong text-lg font-semibold"
                      >
                        Kết quả thu thập
                      </h2>
                      <button
                        type="button"
                        onClick={clearFilters}
                        aria-label="Hiển thị tất cả văn bản"
                        className="bg-sunken text-fg-muted hover:text-fg-strong focus-visible:outline-fg-muted num rounded px-2 py-1 text-xs focus-visible:outline-2"
                      >
                        {docs.length} văn bản
                      </button>
                    </div>
                    <Link
                      to="/knowledge/queue"
                      className="btn btn-secondary h-10! rounded-lg px-3 text-sm no-underline shadow-none"
                    >
                      Xem hàng đợi duyệt{' '}
                      <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </div>
                  <div
                    className={`mt-4 rounded-lg px-3 py-2.5 text-sm leading-relaxed ${job.status === 'SUCCEEDED' ? 'bg-success-soft/50 text-success' : job.status === 'FAILED' && !cancelled ? 'bg-danger-soft/50 text-danger' : 'bg-sunken text-fg'}`}
                    role={
                      job.status === 'FAILED' && !cancelled ? 'alert' : 'status'
                    }
                  >
                    {job.status === 'SUCCEEDED'
                      ? completedMessage
                      : cancelled
                        ? 'Lượt thu thập đã hủy. Các văn bản đã gửi vẫn được giữ trong hàng đợi duyệt.'
                        : job.status === 'FAILED'
                          ? crawlErrorText(result?.error)
                          : progress?.message ||
                            'Đang thu thập văn bản. Kết quả sẽ được cập nhật tự động.'}
                  </div>
                </div>
                {docs.length > 0 && (
                  <div
                    role="group"
                    aria-label="Lọc nhanh kết quả thu thập"
                    className="grid grid-cols-2 gap-2 px-5 pb-4 sm:grid-cols-4 sm:px-6"
                  >
                    {summary.map((item) => (
                      <button
                        key={item.key}
                        type="button"
                        aria-pressed={filter === item.key}
                        onClick={() =>
                          setFilter(filter === item.key ? 'all' : item.key)
                        }
                        className={`focus-visible:outline-accent flex min-h-11 items-center justify-between gap-2 rounded-lg border px-3 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${filter === item.key ? 'border-accent/25 bg-accent-soft text-accent-text' : 'bg-sunken text-fg-muted hover:border-border border-transparent'}`}
                      >
                        <span>{item.label}</span>
                        <span
                          className={`num text-sm font-semibold ${item.count > 0 ? item.cls : 'text-fg-muted'}`}
                        >
                          {item.count}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
                {docs.length > 0 && (
                  <ListToolbar className="border-border-subtle border-t border-b px-5 py-3 sm:px-6">
                    <ListSearchInput
                      label="Tìm văn bản trong lượt thu thập"
                      placeholder="Tìm theo số hiệu văn bản"
                      value={query}
                      onChange={(event) => setQuery(event.target.value)}
                      className="basis-full sm:basis-56"
                    />
                    <ListFilter
                      label="Kết quả văn bản"
                      value={filter}
                      onChange={setFilter}
                      options={[
                        { value: 'all', label: 'Tất cả kết quả' },
                        { value: 'new', label: 'Mới' },
                        { value: 'unchanged', label: 'Không đổi' },
                        { value: 'skipped', label: 'Bỏ qua' },
                        { value: 'error', label: 'Lỗi bóc tách' },
                      ]}
                    />
                    {(query.trim() || filter !== 'all') && (
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="btn btn-ghost text-sm"
                      >
                        Xóa bộ lọc
                      </button>
                    )}
                  </ListToolbar>
                )}
                {docs.length === 0 ? (
                  <p className="text-fg-muted px-5 pb-5">
                    {job.status === 'RUNNING'
                      ? 'Danh sách văn bản có khi lượt thu thập xong.'
                      : 'Không có văn bản nào.'}
                  </p>
                ) : filteredDocs.length === 0 ? (
                  <EmptyState
                    title="Không có văn bản phù hợp"
                    actions={
                      <button
                        type="button"
                        onClick={clearFilters}
                        className="btn btn-secondary"
                      >
                        Xóa bộ lọc
                      </button>
                    }
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[36rem] table-fixed text-left text-sm">
                      <colgroup>
                        <col />
                        <col className="w-36" />
                        <col className="w-36" />
                      </colgroup>
                      <thead>
                        <tr className={headCls}>
                          <SortableTh column="number" {...sorted}>Số hiệu</SortableTh>
                          <SortableTh column="parse" {...sorted}>Bóc tách</SortableTh>
                          <SortableTh column="skipped" {...sorted}>Kết quả</SortableTh>
                        </tr>
                      </thead>
                      <tbody>
                        {paged.rows.map((d, i) => (
                          <tr
                            key={`${d.documentNumber}-${i}`}
                            className={`${rowCls} [&>td]:py-3`}
                          >
                            <td className="num min-w-0">
                              {d.documentId ? (
                                <Link
                                  to={`/knowledge/documents/${d.documentId}`}
                                  title={d.documentNumber}
                                  className="text-accent-text block truncate font-medium underline underline-offset-4"
                                >
                                  {d.documentNumber}
                                </Link>
                              ) : (
                                <span
                                  title={d.documentNumber}
                                  className="block truncate"
                                >
                                  {d.documentNumber}
                                </span>
                              )}
                            </td>
                            <td
                              className={
                                d.parseStatus === 'PARSED'
                                  ? 'text-fg'
                                  : 'text-warning'
                              }
                            >
                              {d.skipped?.includes('OUT_OF_SCOPE') ? (
                                <span className="text-fg-muted">Không áp dụng</span>
                              ) : d.parseStatus === 'PARSED' ? (
                                <span className="text-fg-muted inline-flex items-center gap-1.5 text-xs">
                                  <Check
                                    size={14}
                                    aria-hidden="true"
                                    className="text-success shrink-0"
                                  />
                                  Đã bóc tách
                                </span>
                              ) : (
                                <StatusBadge
                                  status={{
                                    label: 'Chưa hoàn tất',
                                    tone: 'warning',
                                  }}
                                  showIndicator={false}
                                  className="text-xs"
                                />
                              )}
                            </td>
                            <td>
                              {d.skipped ? (
                                <span
                                  title={d.skipped
                                    .map(
                                      (reason) =>
                                        (
                                          ({
                                            OUT_OF_SCOPE:
                                              'Toàn văn hoặc thông tin văn bản ngoài phạm vi thuế TNDN',
                                            DETAIL_FAILED:
                                              'Không lấy được chi tiết từ VBPL',
                                            NO_TEXT:
                                              'Không có nội dung văn bản',
                                            NO_CHUNKS:
                                              'Không có đoạn nội dung để bóc tách',
                                          }) as Record<string, string>
                                        )[reason] ?? reason
                                    )
                                    .join(', ')}
                                >
                                  <StatusBadge
                                    status={{
                                      label: d.skipped.includes('OUT_OF_SCOPE')
                                        ? 'Ngoài phạm vi'
                                        : 'Bỏ qua',
                                      tone: 'neutral',
                                    }}
                                    showIndicator={false}
                                    className="text-xs"
                                  />
                                </span>
                              ) : d.imported ? (
                                <StatusBadge
                                  status={{ label: 'Mới', tone: 'success' }}
                                  showIndicator={false}
                                  className="text-xs"
                                />
                              ) : (
                                <StatusBadge
                                  status={{
                                    label: 'Không đổi',
                                    tone: 'neutral',
                                  }}
                                  showIndicator={false}
                                  className="text-xs"
                                />
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
                {filteredDocs.length > 0 && (
                  <Pagination
                    page={paged.page}
                    pageSize={paged.pageSize}
                    total={paged.total}
                    onPageChange={paged.setPage}
                    onPageSizeChange={paged.setPageSize}
                    label="Phân trang văn bản thu thập"
                  />
                )}
              </section>
              {log.length > 0 && (
                <details
                  className="paper group overflow-hidden shadow-none"
                  aria-labelledby="run-log"
                >
                  <summary
                    id="run-log"
                    className="text-fg-strong data-row focus-visible:bg-sunken flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 text-base font-semibold focus-visible:outline-none [&::-webkit-details-marker]:hidden"
                  >
                    <span>
                      Nhật ký xử lý{' '}
                      <span className="text-fg-muted num ml-2 text-xs font-normal">
                        {log.length} bước ghi nhận
                      </span>
                    </span>
                    <ChevronDown
                      size={17}
                      aria-hidden="true"
                      className="transition-transform group-open:rotate-180"
                    />
                  </summary>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[60rem] table-fixed text-left text-sm">
                      <colgroup>
                        <col className="w-44" />
                        <col className="w-44" />
                        <col className="w-28" />
                        <col className="w-40" />
                        <col />
                      </colgroup>
                      <thead>
                        <tr className={headCls}>
                          <th>Bắt đầu</th>
                          <th>Bước</th>
                          <th>Đã xử lý</th>
                          <th>Thời gian</th>
                          <th>Chi tiết cuối</th>
                        </tr>
                      </thead>
                      <tbody>
                        {log.map((e, i) => {
                          const last = i === log.length - 1
                          // A stage ends when the next one starts; the last ends with the job
                          const end =
                            log[i + 1]?.startedAt ??
                            (last && job.finishedAt
                              ? job.finishedAt
                              : e.updatedAt)
                          return (
                            <tr
                              key={`${e.stage}-${e.startedAt}`}
                              className={rowCls}
                            >
                              <td className="num whitespace-nowrap">
                                {formatDateTime(e.startedAt)}
                              </td>
                              <td>{stageLabel(e.stage)}</td>
                              <td className="num">
                                {e.total != null
                                  ? `${e.done ?? 0}/${e.total}`
                                  : (e.done ?? '—')}
                              </td>
                              <td className="num whitespace-nowrap">
                                {duration(e.startedAt, end)}
                                {last && job.status === 'RUNNING' && ' …'}
                              </td>
                              <td
                                title={e.message ?? undefined}
                                className="text-fg-muted truncate"
                              >
                                {e.message ?? '—'}
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </details>
              )}
            </div>
            <aside
              className="min-w-0 space-y-5"
              aria-label="Thông tin lượt thu thập"
            >
              <section className="paper p-5 shadow-none">
                <h2 className="text-fg-strong text-lg font-semibold">
                  Thông tin lượt chạy
                </h2>
                <dl className="border-border-subtle mt-4 grid gap-4 border-t pt-4 text-sm sm:grid-cols-2 xl:grid-cols-1">
                  <div>
                    <dt className="text-fg-muted text-xs">Bắt đầu: </dt>
                    <dd className="text-fg-strong num mt-1 font-medium break-words">
                      {formatDateTime(job.startedAt)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted text-xs">Kết thúc: </dt>
                    <dd className="text-fg-strong num mt-1 font-medium break-words">
                      {job.finishedAt ? formatDateTime(job.finishedAt) : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-fg-muted text-xs">Kiểu chạy: </dt>
                    <dd className="text-fg-strong mt-1 font-medium break-words">
                      {job.triggerType === 'MANUAL' ? 'Thủ công' : 'Định kỳ'}
                    </dd>
                  </div>
                  {request && (
                    <>
                      <div>
                        <dt className="text-fg-muted text-xs">Nguồn: </dt>
                        <dd className="text-fg-strong mt-1 font-medium break-words">
                          {(request.sources ?? [])
                            .map((s) => SOURCE_NAME[s] ?? s)
                            .join(', ') || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-fg-muted text-xs">Số văn bản: </dt>
                        <dd className="text-fg-strong num mt-1 font-medium break-words">
                          {request.vbplDocumentIds
                            ? request.vbplDocumentIds.length + ' văn bản đã chọn'
                            : request.keywordSet
                              ? `Bộ từ khoá đầy đủ (${request.searchCount ?? '?'} lượt tìm, toàn bộ kết quả)`
                              : request.all
                                ? 'Toàn bộ kết quả'
                                : `${request.topN ?? 3} mới nhất mỗi loại`}
                        </dd>
                      </div>
                    </>
                  )}
                  <div>
                    <dt className="text-fg-muted text-xs">Thời gian chạy: </dt>
                    <dd className="text-fg-strong num mt-1 font-medium break-words">
                      {duration(
                        job.startedAt,
                        // Re-rendered by the 3 s poll, so a running job keeps counting
                        job.finishedAt ?? new Date().toISOString()
                      )}
                    </dd>
                  </div>
                  {job.status === 'RUNNING' && progress?.updatedAt && (
                    <div>
                      <dt className="text-fg-muted text-xs">Cập nhật lúc: </dt>
                      <dd className="text-fg-strong num mt-1 font-medium break-words">
                        {formatDateTime(progress.updatedAt)}
                      </dd>
                    </div>
                  )}
                </dl>
              </section>
              {job.status === 'RUNNING' && (
                <section
                  className="paper p-5 shadow-none"
                  aria-label="Tiến trình hiện tại"
                >
                  <div className="flex items-center gap-2">
                    <LoaderCircle
                      size={17}
                      aria-hidden="true"
                      className="text-accent-text animate-spin motion-reduce:animate-none"
                    />
                    <h2 className="text-fg-strong text-base font-semibold">
                      {stageLabel(progress?.stage ?? stages[0])}
                    </h2>
                  </div>
                  {percent !== null && (
                    <div className="mt-4">
                      <progress
                        aria-label="Tiến độ bước hiện tại"
                        value={percent}
                        max={100}
                        className="accent-accent h-1.5 w-full"
                      />
                      <p className="text-fg-muted num mt-2 text-xs">
                        {progress?.done ?? 0}/{progress?.total} · {percent}%
                      </p>
                    </div>
                  )}
                  {!progress && (
                    <p role="status" className="text-fg-muted mt-3 text-sm">
                      Đang chờ cập nhật tiến trình.
                    </p>
                  )}
                </section>
              )}
            </aside>
          </div>
        </>
      )}
      {confirmCancel && (
        <CancelRunDialog
          onConfirm={cancel}
          onClose={() => setConfirmCancel(false)}
        />
      )}
    </KnowledgeLayout>
  )
}
