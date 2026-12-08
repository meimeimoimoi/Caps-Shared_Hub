import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate } from 'react-router-dom'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import {
  FilterX,
  CalendarClock,
  Hand,
  ArrowRight,
  ArrowUpRight,
  Play,
  Search,
  TriangleAlert,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { Pagination } from '@/components/ui/navigation/pagination'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { usePagination } from '@/hooks/usePagination'
import { foldVietnamese, formatDateTime } from '@/lib/utils'
import { Toast } from '@/components/ui/feedback/toast'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { ScheduleCard } from '../../features/knowledgeAdmin-sources/components/ScheduleCard'
import { RunDialog } from '../../features/knowledgeAdmin-sources/components/RunDialog'
import { KeywordSetCard } from '../../features/knowledgeAdmin-sources/components/KeywordSetCard'
import { useKeywordSet } from '../../features/knowledgeAdmin-sources/hooks/useKeywordSet'
import type {
  CollectionRun,
  RunInput,
} from '../../features/knowledgeAdmin-sources/types'
import {
  RUN_TRIGGER,
  SOURCE_STATUS,
} from '../../features/knowledgeAdmin-sources/constants'
import { useCollection } from '../../features/knowledgeAdmin-sources/hooks/useCollection'
import { runResult } from '../../features/knowledgeAdmin-sources/api/mappers'

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap'
const rowCls =
  'border-border-subtle hover:bg-sunken/60 border-t transition-colors [&>td]:px-4 [&>td]:py-4'

const triggerIcon = { MANUAL: Hand, SCHEDULED: CalendarClock } as const

export default function KnowledgeSourcesPage() {
  const { t } = useTranslation('knowledge')
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const collection = useCollection()
  const keywords = useKeywordSet()
  const { data } = collection
  const [query, setQuery] = useState('')
  const [trigger, setTrigger] = useState('')
  const [status, setStatus] = useState('')
  const needle = foldVietnamese(query.trim())
  const runs = (data?.runs ?? []).filter(
    (run) =>
      (!trigger || run.trigger === trigger) &&
      (!status || (run.status ?? 'SUCCEEDED') === status) &&
      (!needle ||
        foldVietnamese(
          [formatDateTime(run.at), run.actor, run.note, runResult(run)]
            .filter(Boolean)
            .join(' ')
        ).includes(needle))
  )
  const sorting = useTableSort(runs, {
    at: (run) => run.at,
    trigger: (run) => run.trigger,
    status: (run) => run.status,
  })
  const paged = usePagination(
    sorting.rows,
    JSON.stringify([query.trim(), trigger, status, sorting.sort])
  )
  const hasFilters = Boolean(query.trim() || trigger || status)
  const clearFilters = () => {
    setQuery('')
    setTrigger('')
    setStatus('')
  }
  const [running, setRunning] = useState(false)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const canRun =
    !!data?.sources.some((source) => source.status === 'ACTIVE') &&
    !collection.error &&
    !collection.isLoading &&
    !running

  const [runOpen, setRunOpen] = useState(false)
  const runNow = () => {
    if (canRun) setRunOpen(true)
  }
  // Errors stay in the dialog; it closes only once the crawl has started
  const startRun = (input: RunInput) => {
    setRunning(true)
    return collection
      .runNow(input)
      .then(() => setToast('Đã bắt đầu thu thập, kết quả hiện ở Lịch sử'))
      .finally(() => setRunning(false))
  }

  return (
    <KnowledgeLayout {...nav} section="sources" breadcrumb="Nguồn thu thập">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-2">
          <h1 className="text-h1">Nguồn thu thập</h1>
          <HelpTip label="Về Nguồn thu thập">
            Văn bản mới hoặc có thay đổi sẽ được bóc tách và đưa vào hàng đợi
            duyệt. Văn bản không đổi được bỏ qua.
          </HelpTip>
        </div>
        <button
          type="button"
          onClick={runNow}
          disabled={!canRun}
          className="btn btn-press btn-primary"
        >
          <Play size={16} aria-hidden="true" />
          {running ? 'Đang chạy…' : 'Chạy thu thập ngay'}
        </button>
      </div>

      {!data ? (
        <p className="text-fg-muted mt-12">
          {collection.isLoading ? 'Đang tải…' : collection.error?.message}
        </p>
      ) : (
        <div className="mt-8 space-y-6">
          {data.schedule && (
            <ScheduleCard
              key={data.schedule.frequency}
              schedule={data.schedule}
              onSave={(f) =>
                collection
                  .saveSchedule(f)
                  .then(() => setToast('Đã lưu lịch thu thập'))
                  .catch((e: Error) => setToast(errorToast(e.message)))
              }
            />
          )}

          <div className="grid items-stretch gap-5 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <section className="paper min-w-0 overflow-hidden shadow-none">
              <div className="flex items-center gap-2 px-5 py-4">
                <h2 className="text-fg-strong text-base font-semibold">
                  Nguồn dữ liệu
                </h2>
                <HelpTip label="Về danh sách nguồn">
                  Danh sách nguồn được cấu hình sẵn. Mỗi trang cần trình thu
                  thập riêng. Văn bản được tìm theo bộ từ khóa đã lưu.
                </HelpTip>
              </div>
              <ul className="divide-border-subtle border-border-subtle divide-y border-t">
                {data.sources.map((source) => (
                  <li
                    key={source.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-fg-strong text-sm font-semibold">
                        {source.name}
                      </p>
                      {source.url ? (
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-accent-text mt-1 inline-flex min-h-9 items-center gap-1.5 text-sm break-all underline underline-offset-4"
                        >
                          {source.url}
                          <ArrowUpRight
                            size={14}
                            aria-hidden="true"
                            className="shrink-0"
                          />
                          <span className="sr-only"> (mở trong thẻ mới)</span>
                        </a>
                      ) : (
                        <p className="text-fg-muted mt-1 text-sm">
                          Chưa có địa chỉ nguồn
                        </p>
                      )}
                    </div>
                    <StatusBadge
                      status={SOURCE_STATUS[source.status]}
                      className="text-xs"
                    />
                  </li>
                ))}
                {data.sources.length === 0 && (
                  <li className="text-fg-muted px-5 py-6 text-sm">
                    Chưa có nguồn thu thập được cấu hình.
                  </li>
                )}
              </ul>
            </section>
            <KeywordSetCard
              info={keywords.data}
              error={keywords.error?.message}
            />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-h2">Lịch sử thu thập</h2>
              <HelpTip label="Về lịch sử thu thập">
                {runs.length} lượt chạy phù hợp. Lọc theo kiểu chạy, kết quả
                hoặc tìm theo thời điểm, người chạy và thông báo. Mở chi tiết để
                xem tiến trình và văn bản đã thu thập.
              </HelpTip>
            </div>
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <label className="relative min-w-60 flex-1">
                <span className="sr-only">Tìm lượt thu thập</span>
                <Search
                  size={18}
                  aria-hidden="true"
                  className="text-fg-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                />
                <input
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Tìm theo thời điểm, người chạy hoặc thông báo"
                  className="ui-search-input ui-list-search border-fg-muted/30 hover:border-fg-muted/60 focus:border-accent rounded-control bg-paper focus-visible:ring-accent/20 h-11 w-full border pr-3 pl-10 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
                />
              </label>
              <CustomSelect
                label="Kiểu chạy"
                value={trigger}
                onChange={setTrigger}
                options={[
                  { value: '', label: 'Tất cả kiểu chạy' },
                  ...Object.entries(RUN_TRIGGER).map(([value, label]) => ({
                    value,
                    label,
                  })),
                ]}
                className="w-full sm:w-48 [&>span:first-child]:sr-only"
                triggerClassName="rounded-control bg-paper border-fg-muted/30 hover:border-fg-muted/60 text-sm font-normal"
              />
              <CustomSelect
                label="Kết quả"
                value={status}
                onChange={setStatus}
                options={[
                  { value: '', label: 'Tất cả kết quả' },
                  { value: 'RUNNING', label: 'Đang chạy' },
                  { value: 'SUCCEEDED', label: 'Thành công' },
                  { value: 'FAILED', label: 'Thất bại' },
                ]}
                className="w-full sm:w-48 [&>span:first-child]:sr-only"
                triggerClassName="rounded-control bg-paper border-fg-muted/30 hover:border-fg-muted/60 text-sm font-normal"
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
            </div>
            <section className="paper mt-4 overflow-x-auto shadow-none">
              {runs.length === 0 ? (
                <div className="p-5">
                  <EmptyState
                    appearance="accent"
                    title={
                      hasFilters
                        ? 'Không có lượt thu thập phù hợp'
                        : t('empty.runs')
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
                        <button
                          type="button"
                          onClick={runNow}
                          disabled={!canRun}
                          className="btn btn-primary"
                        >
                          {t('actions.run')}
                        </button>
                      )
                    }
                  />
                </div>
              ) : (
                <table className="w-full min-w-240 table-fixed text-sm">
                  <colgroup>
                    <col className="w-44" />
                    <col className="w-40" />
                    <col className="w-56" />
                    <col />
                    <col className="w-44" />
                  </colgroup>
                  <thead>
                    <tr className={headCls}>
                      <SortableTh column="at" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Thời điểm</SortableTh>
                      <SortableTh column="trigger" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Kiểu chạy</SortableTh>
                      <SortableTh column="status" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Kết quả</SortableTh>
                      <th className="text-left">Thông báo</th>
                      <th className="bg-sunken sticky right-0 z-10 text-right">
                        Thao tác
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {paged.rows.map((run) => (
                      <tr
                        key={run.id ?? run.at}
                        onClick={(event) => {
                          if (run.id)
                            activateTableRow(event, () =>
                              navigate(`/knowledge/sources/runs/${run.id}`)
                            )
                        }}
                        className={`group ${rowCls} ${run.id ? 'focus-within:bg-sunken/60 cursor-pointer' : ''}`}
                      >
                        <td className="num text-fg-strong font-medium">
                          {formatDateTime(run.at)}
                        </td>
                        <td className="break-words">
                          <RunTrigger trigger={run.trigger} actor={run.actor} />
                        </td>
                        <td>
                          <RunResult run={run} />
                        </td>
                        <td className="break-words">
                          {run.status === 'FAILED' ? (
                            <p className="text-fg-muted line-clamp-2">
                              {run.note || 'Chưa có thông tin lỗi.'}
                            </p>
                          ) : run.errors > 0 ? (
                            <span className="text-warning inline-flex items-center gap-1.5">
                              <TriangleAlert
                                size={14}
                                aria-hidden="true"
                                className="shrink-0"
                              />
                              {run.errors} lỗi trích xuất
                            </span>
                          ) : (
                            <span className="text-fg-muted">
                              {run.status === 'RUNNING'
                                ? 'Đang xử lý…'
                                : 'Không có lỗi'}
                            </span>
                          )}
                        </td>
                        <td className="bg-paper sticky right-0 z-10 text-right whitespace-nowrap transition-colors group-focus-within:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))] group-hover:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))]">
                          {run.id && (
                            <Link
                              to={`/knowledge/sources/runs/${run.id}`}
                              aria-label={`Xem chi tiết lượt thu thập lúc ${formatDateTime(run.at)}`}
                              className="text-accent-text hover:bg-accent/10 focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center gap-2 px-3 font-semibold no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
                            >
                              Xem chi tiết{' '}
                              <ArrowRight size={16} aria-hidden="true" />
                            </Link>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
            {runs.length > 0 && (
              <Pagination
                page={paged.page}
                pageSize={paged.pageSize}
                total={paged.total}
                onPageChange={paged.setPage}
                onPageSizeChange={paged.setPageSize}
                label="Phân trang lịch sử thu thập"
              />
            )}
          </div>
        </div>
      )}

      {runOpen && data && (
        <RunDialog
          sources={data.sources}
          searchCount={keywords.data?.searchCount}
          onRun={startRun}
          onClose={() => setRunOpen(false)}
        />
      )}

      {toast && <Toast message={toast} onDone={clearToast} />}
    </KnowledgeLayout>
  )
}

function RunTrigger({
  trigger,
  actor,
}: {
  trigger: CollectionRun['trigger']
  actor?: string
}) {
  const Icon = triggerIcon[trigger]
  return (
    <span className="text-fg-muted inline-flex items-center gap-1.5">
      <Icon size={14} aria-hidden="true" className="shrink-0" />
      <span className="text-fg">
        {RUN_TRIGGER[trigger]}
        {actor && ` · ${actor}`}
      </span>
    </span>
  )
}

function RunResult({ run }: { run: CollectionRun }) {
  const status = run.status ?? 'SUCCEEDED'
  return (
    <div className="space-y-1.5">
      <StatusBadge
        status={
          status === 'RUNNING'
            ? { label: 'Đang chạy', tone: 'info' }
            : status === 'FAILED'
              ? { label: 'Thất bại', tone: 'danger' }
              : { label: 'Thành công', tone: 'success' }
        }
        className="text-xs"
      />
      {status !== 'FAILED' && (
        <p className="text-fg-muted num text-xs">{runResult(run)}</p>
      )}
    </div>
  )
}
