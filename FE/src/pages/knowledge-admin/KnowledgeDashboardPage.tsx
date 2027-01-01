import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { RowAction } from '@/components/ui/actions/row-action'
import { onlineManager } from '@tanstack/react-query'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  ArrowUpRight,
  CircleAlert,
  Clock3,
  CloudOff,
  LoaderCircle,
  RefreshCw,
} from 'lucide-react'
import { useFormatters } from '@/hooks/useFormatters'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { useCollection } from '../../features/knowledgeAdmin-sources/hooks/useCollection'
import { RUN_TRIGGER } from '../../features/knowledgeAdmin-sources/constants'
import { REVIEW_SLA_DAYS } from '../../features/knowledgeAdmin-review-approval/constants'
import { KnowledgeGrowth } from '../../features/knowledgeAdmin-analytics/components/KnowledgeGrowth'
import { useKnowledgeStats } from '../../features/knowledgeAdmin-analytics/hooks/useKnowledgeStats'
import { BarList } from '../../features/admin-analytics/components/BarList'

/** Preserve the last successful snapshot while reporting every request state explicitly. */
export default function KnowledgeDashboardPage() {
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const f = useFormatters()
  const stats = useKnowledgeStats()
  const collection = useCollection()
  const [slow, setSlow] = useState(false)
  const data = stats.data
  const fetching = stats.isFetching
  const online = useSyncExternalStore(
    (notify) => onlineManager.subscribe(notify),
    () => onlineManager.isOnline(),
    () => true
  )
  const paused = !online || stats.fetchStatus === 'paused'
  const initialLoading = !data && !stats.isError

  useEffect(() => {
    setSlow(false)
    if (!fetching) return
    const timer = window.setTimeout(() => setSlow(true), 8_000)
    return () => window.clearTimeout(timer)
  }, [fetching])

  const pipeline = data?.pipeline
  const failed = pipeline
    ? pipeline.indexFailed + pipeline.parseFailed
    : undefined
  const ages = data?.pendingAges ?? []
  const oldestDays = ages.length
    ? Math.max(...ages.map((item) => item.days))
    : null
  const thisMonth = data?.months.at(-1)
  const lastClosed = data?.months.filter((period) => !period.partial).at(-1)
  const runs = data?.recentRuns ?? []
  const unchangedById = new Map(
    collection.data?.runs
      .filter((run) => run.id && run.status === 'SUCCEEDED')
      .map((run) => [run.id, run.unchanged])
  )
  const sorted = useTableSort(runs, {
    started: (run) => Date.parse(run.startedAt),
    trigger: (run) => run.triggerType,
    status: (run) => run.status,
    documents: (run) => run.status === 'SUCCEEDED' ? run.newDocuments : null,
    versions: (run) => run.status === 'SUCCEEDED' ? run.newVersions : null,
    unchanged: (run) => unchangedById.get(run.id),
  })
  const waiting = (min: number, max: number) =>
    ages
      .filter((item) => item.days >= min && item.days <= max)
      .reduce((sum, item) => sum + item.count, 0)
  const timestamp = (value: string) =>
    f.timestamp(value, 'Asia/Ho_Chi_Minh', {
      dateStyle: 'short',
      timeStyle: 'short',
    })
  const updatedAt = stats.dataUpdatedAt
    ? new Date(stats.dataUpdatedAt).toISOString()
    : null
  const refresh = () => {
    void stats.refetch()
    void collection.refetch()
  }
  const statusText = paused
    ? 'Đang ngoại tuyến · sẽ cập nhật khi có kết nối'
    : fetching
      ? data
        ? 'Đang cập nhật dữ liệu…'
        : 'Đang tải dữ liệu từ máy chủ…'
      : stats.isError
        ? data
          ? 'Chưa thể cập nhật · đang hiển thị dữ liệu đã tải'
          : 'Không tải được dữ liệu tổng quan'
        : updatedAt
          ? `Cập nhật lúc ${timestamp(updatedAt)}`
          : 'Dữ liệu đã sẵn sàng'
  const metrics = [
    {
      label: 'Chờ rà soát',
      value: pipeline?.awaitingReview,
      to: '/knowledge/queue?stage=review',
      tone: 'text-warning',
      help:
        oldestDays !== null
          ? `Văn bản chờ lâu nhất: ${oldestDays} ngày. Mở hàng đợi để rà soát và duyệt.`
          : 'Số văn bản đang chờ được rà soát và duyệt.',
    },
    {
      label: 'Cần xử lý lỗi',
      value: failed,
      to: '/knowledge/queue?stage=failed',
      tone: 'text-danger',
      help: pipeline
        ? `${pipeline.indexFailed} lỗi lập chỉ mục và ${pipeline.parseFailed} lỗi bóc tách. Mở danh sách để kiểm tra nguyên nhân và thử lại.`
        : 'Văn bản bị lỗi bóc tách hoặc lập chỉ mục.',
    },
    {
      label: 'Đã lập chỉ mục',
      value: pipeline?.indexed,
      to: '/knowledge/documents',
      tone: 'text-success',
      help: pipeline
        ? `${pipeline.approved} văn bản chờ lập chỉ mục; ${pipeline.awaitingContent} văn bản chờ nội dung. Mở kho để xem các phiên bản.`
        : 'Số phiên bản đã lập chỉ mục trong kho tri thức.',
    },
    {
      label: 'Thu thập tháng này',
      value: data
        ? (thisMonth?.crawled ?? 0) + (thisMonth?.uploaded ?? 0)
        : undefined,
      to: '/knowledge/sources',
      tone: 'text-info',
      help: 'Tổng văn bản thu thập tự động và tải lên trong tháng hiện tại. Mở nguồn thu thập để xem lịch sử.',
    },
  ]

  return (
    <KnowledgeLayout {...nav} section="overview" breadcrumb="Tổng quan">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="text-h1">Tổng quan</h1>
          <HelpTip label="Về trang tổng quan">
            Theo dõi tình trạng kho tri thức, tiến độ xử lý và hoạt động thu
            thập. Khi làm mới, dữ liệu đã tải vẫn được giữ lại đến khi máy chủ
            trả kết quả mới.
          </HelpTip>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={refresh}
            disabled={fetching || paused}
            className="btn btn-press btn-secondary"
            aria-label={
              fetching
                ? 'Đang tải lại dữ liệu tổng quan'
                : 'Tải lại dữ liệu tổng quan'
            }
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              className={
                fetching ? 'animate-spin motion-reduce:animate-none' : undefined
              }
            />
            {fetching ? 'Đang tải…' : stats.isError ? 'Thử tải lại' : 'Làm mới'}
          </button>
          <Link
            to="/knowledge/queue"
            className="btn btn-press btn-primary no-underline"
          >
            Vào hàng đợi duyệt <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </div>

      <div
        className="text-fg-muted mt-4 flex min-h-6 flex-wrap items-center gap-2 text-sm"
        role="status"
        aria-live="polite"
        aria-atomic="true"
      >
        {paused ? (
          <CloudOff size={15} aria-hidden="true" />
        ) : fetching ? (
          <LoaderCircle
            size={15}
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
        ) : stats.isError ? (
          <CircleAlert size={15} className="text-danger" aria-hidden="true" />
        ) : (
          <Clock3 size={15} aria-hidden="true" />
        )}
        <span>{statusText}</span>
      </div>
      {fetching && (slow || stats.failureCount > 0) && (
        <p
          className="border-border-subtle bg-paper text-fg-muted rounded-control mt-3 border px-4 py-3 text-sm"
          role="status"
        >
          {stats.failureCount > 0
            ? 'Kết nối chưa ổn định. Hệ thống đang thử kết nối lại với máy chủ.'
            : 'Máy chủ đang phản hồi lâu hơn bình thường. Bạn có thể tiếp tục chờ, không cần tải lại trang.'}
        </p>
      )}
      {data && stats.isError && (
        <div
          role="alert"
          className="border-warning/20 bg-warning-soft text-warning rounded-control mt-3 flex flex-wrap items-center gap-3 border px-4 py-3 text-sm"
        >
          <CircleAlert size={17} aria-hidden="true" className="shrink-0" />
          <span className="min-w-0 flex-1">
            Không thể lấy dữ liệu mới. Các số liệu bên dưới thuộc lần tải thành
            công trước đó.
          </span>
          <button
            type="button"
            onClick={refresh}
            disabled={fetching || paused}
            className="rounded-control min-h-11 px-3 font-semibold underline underline-offset-4 disabled:opacity-50"
          >
            Thử lại
          </button>
        </div>
      )}

      <section
        aria-label="Số liệu tổng quan"
        aria-busy={fetching || paused}
        className="paper divide-border-subtle mt-5 grid divide-y overflow-hidden shadow-none sm:grid-cols-2 sm:divide-y-0 xl:grid-cols-4"
      >
        {metrics.map((metric, index) => (
          <div
            key={metric.label}
            className={`min-w-0 p-5 ${index > 0 ? 'sm:border-border-subtle sm:border-l' : ''}`}
          >
            <div className="flex items-center gap-1.5">
              <h2 className="text-fg-muted text-sm! font-medium">
                {metric.label}
              </h2>
              <HelpTip label={`Về ${metric.label.toLowerCase()}`}>
                {metric.help}
              </HelpTip>
            </div>
            {initialLoading ? (
              <div
                className="mt-3 flex h-9 items-center gap-2"
                aria-label={`Đang tải ${metric.label.toLowerCase()}`}
              >
                <span
                  className="bg-sunken h-8 w-20 animate-pulse rounded motion-reduce:animate-none"
                  aria-hidden="true"
                />
              </div>
            ) : metric.value === undefined ? (
              <span
                className="text-fg-muted mt-3 block text-2xl"
                aria-label="Số liệu chưa khả dụng"
              >
                —
              </span>
            ) : (
              <Link
                to={metric.to}
                aria-label={`${metric.label}: ${f.number(metric.value)}. Xem chi tiết`}
                className={`group rounded-control focus-visible:outline-accent mt-3 flex min-h-9 items-center justify-between gap-3 no-underline focus-visible:outline-2 ${metric.value > 0 ? metric.tone : 'text-fg-strong'}`}
              >
                <span className="num text-3xl leading-none font-semibold">
                  {f.number(metric.value)}
                </span>
                <ArrowUpRight
                  size={18}
                  aria-hidden="true"
                  className="opacity-60 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5 motion-reduce:transition-none"
                />
              </Link>
            )}
          </div>
        ))}
      </section>

      {!data && stats.isError ? (
        <section className="paper mt-5 p-5 shadow-none">
          <EmptyState
            tone="error"
            title="Không tải được dữ liệu tổng quan"
            actions={
              <button
                type="button"
                onClick={refresh}
                disabled={fetching || paused}
                className="btn btn-primary"
              >
                Thử tải lại
              </button>
            }
          >
            Không thể kết nối với máy chủ hoặc máy chủ chưa phản hồi. Vui lòng
            thử lại. Các số liệu chưa được xác định, không phải bằng 0.
          </EmptyState>
        </section>
      ) : initialLoading ? (
        <DashboardSkeleton />
      ) : (
        data && (
          <div
            aria-busy={fetching || paused}
            className="min-w-0 [&_.paper]:min-w-0 [&_.paper]:shadow-none"
          >
            <section className="mt-8" aria-labelledby="kn-growth">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <h2 id="kn-growth" className="text-h2">
                    Tăng trưởng kho
                  </h2>
                  <HelpTip label="Về tăng trưởng kho">
                    {lastClosed
                      ? `Tháng đã chốt gần nhất: ${f.dateOnly(lastClosed.start, { month: 'numeric', year: 'numeric' })}. `
                      : ''}
                    Biểu đồ gồm cả tháng đang diễn ra. Chỉ so sánh tăng giảm
                    giữa hai tháng đã chốt để tránh sai lệch.
                  </HelpTip>
                </div>
                <span className="text-fg-muted text-sm">
                  {data.months.length} tháng thống kê
                </span>
              </div>
              <KnowledgeGrowth
                months={data.months}
                stale={fetching || paused}
              />
            </section>
            <div className="mt-5 grid items-stretch gap-5 lg:grid-cols-2">
              <BarList
                id="kn-waiting"
                title="Thời gian chờ rà soát"
                empty="Không có văn bản chờ rà soát."
                rows={(ages.length
                  ? [
                      { key: 'fresh', label: 'Dưới 3 ngày', min: 0, max: 2 },
                      {
                        key: 'soon',
                        label: `3–${REVIEW_SLA_DAYS} ngày`,
                        min: 3,
                        max: REVIEW_SLA_DAYS,
                      },
                      {
                        key: 'late',
                        label: `Quá ${REVIEW_SLA_DAYS} ngày`,
                        min: REVIEW_SLA_DAYS + 1,
                        max: Infinity,
                        warn: true,
                      },
                    ]
                  : []
                ).map(({ min, max, ...row }) => {
                  const value = waiting(min, max)
                  return { ...row, value, display: f.number(value) }
                })}
              />
              <BarList
                id="kn-doctype"
                title="Kho theo loại văn bản"
                empty="Chưa có văn bản được lập chỉ mục."
                rows={data.byDocType.map((item) => ({
                  key: item.docType,
                  label: item.docType,
                  value: item.count,
                  display: f.number(item.count),
                }))}
              />
            </div>
            <section
              className="paper mt-5 overflow-hidden shadow-none"
              aria-labelledby="kn-runs"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                <h2
                  id="kn-runs"
                  className="text-fg-strong text-base font-semibold"
                >
                  Lượt thu thập gần đây
                </h2>
                <Link
                  to="/knowledge/sources"
                  className="text-accent-text rounded-control inline-flex min-h-11 items-center gap-2 px-2 text-sm font-semibold no-underline"
                >
                  Xem lịch sử <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </div>
              {runs.length ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-200 text-sm">
                    <thead className="bg-sunken text-fg-muted">
                      <tr className="[&>th]:px-5 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                        <SortableTh column="started" sort={sorted.sort} onSort={sorted.onSort} className="text-left">Thời điểm</SortableTh>
                        <SortableTh column="trigger" sort={sorted.sort} onSort={sorted.onSort} className="text-left">Kiểu chạy</SortableTh>
                        <SortableTh column="status" sort={sorted.sort} onSort={sorted.onSort} className="text-left">Trạng thái</SortableTh>
                        <SortableTh column="documents" sort={sorted.sort} onSort={sorted.onSort} className="text-right">Văn bản mới</SortableTh>
                        <SortableTh column="versions" sort={sorted.sort} onSort={sorted.onSort} className="text-right">Phiên bản mới</SortableTh>
                        <SortableTh column="unchanged" sort={sorted.sort} onSort={sorted.onSort} className="text-right">Không đổi</SortableTh>
                        <th scope="col" className="text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sorted.rows.map((run) => {
                        const unchanged = run.unchanged ?? unchangedById.get(run.id)
                        return (
                          <tr
                            key={run.id}
                            onClick={(event) =>
                              activateTableRow(event, () =>
                                navigate(`/knowledge/sources/runs/${run.id}`)
                              )
                            }
                            className="border-border-subtle data-row focus-within:bg-row-hover cursor-pointer border-t [&>td]:px-5 [&>td]:py-4"
                          >
                            <td className="num whitespace-nowrap">
                              {timestamp(run.startedAt)}
                            </td>
                            <td>
                              {RUN_TRIGGER[
                                run.triggerType as keyof typeof RUN_TRIGGER
                              ] ?? 'Chưa xác định'}
                            </td>
                            <td>
                              <StatusBadge
                                status={
                                  run.status === 'RUNNING'
                                    ? { label: 'Đang chạy', tone: 'info' }
                                    : run.status === 'FAILED'
                                      ? { label: 'Thất bại', tone: 'danger' }
                                      : run.status === 'SUCCEEDED'
                                        ? { label: 'Thành công', tone: 'success' }
                                        : {
                                            label: 'Chưa xác định',
                                            tone: 'neutral',
                                          }
                                }
                                className="text-xs"
                              />
                            </td>
                            <td className="num text-right">
                              {run.status === 'SUCCEEDED' ? f.number(run.newDocuments) : '—'}
                            </td>
                            <td className="num text-right">
                              {run.status === 'SUCCEEDED' ? f.number(run.newVersions) : '—'}
                            </td>
                            <td className="num text-right">
                              {run.status === 'SUCCEEDED' && unchanged != null ? f.number(unchanged) : '—'}
                            </td>
                            <td className="text-right whitespace-nowrap">
                              <RowAction
                                label="Xem chi tiết"
                                to={`/knowledge/sources/runs/${run.id}`}
                                aria-label={`Xem lượt thu thập ${timestamp(run.startedAt)}`}
                              />
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <EmptyState
                  title="Chưa có lượt thu thập nào"
                  actions={
                    <Link
                      to="/knowledge/sources"
                      className="btn btn-secondary no-underline"
                    >
                      Đến nguồn thu thập
                    </Link>
                  }
                />
              )}
            </section>
          </div>
        )
      )}
    </KnowledgeLayout>
  )
}

/** Named placeholders keep the page understandable while the first request is pending. */
function DashboardSkeleton() {
  return (
    <div
      className="mt-8 space-y-5"
      aria-label="Đang tải các khu vực thống kê"
      aria-busy="true"
    >
      <section className="paper p-5 shadow-none">
        <h2 className="text-fg-strong text-base font-semibold">
          Tăng trưởng kho
        </h2>
        <p className="text-fg-muted mt-2 flex items-center gap-2 text-sm">
          <LoaderCircle
            size={15}
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
          Đang tải biểu đồ và số liệu theo tháng…
        </p>
        <div className="mt-5 grid gap-5 lg:grid-cols-2" aria-hidden="true">
          {[0, 1].map((index) => (
            <div
              key={index}
              className="border-border-subtle rounded-control flex h-56 items-end gap-3 border-b px-5 pt-5"
            >
              {[35, 65, 45, 80, 55, 90].map((height, i) => (
                <div
                  key={i}
                  className="bg-sunken w-full animate-pulse rounded-t motion-reduce:animate-none"
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>
          ))}
        </div>
      </section>
      <div className="grid gap-5 lg:grid-cols-2">
        {['Thời gian chờ rà soát', 'Kho theo loại văn bản'].map((title) => (
          <section key={title} className="paper p-5 shadow-none">
            <h2 className="text-fg-strong text-base font-semibold">{title}</h2>
            <div className="mt-4 space-y-4" aria-hidden="true">
              {[0, 1, 2].map((index) => (
                <div
                  key={index}
                  className="bg-sunken h-4 animate-pulse rounded motion-reduce:animate-none"
                />
              ))}
            </div>
          </section>
        ))}
      </div>
      <section className="paper overflow-hidden p-5 shadow-none">
        <h2 className="text-fg-strong text-base font-semibold">
          Lượt thu thập gần đây
        </h2>
        <div className="overflow-hidden" aria-hidden="true">
          <table className="mt-3 w-full text-sm">
            <tbody>
              <SkeletonRows cols={7} rows={3} />
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
