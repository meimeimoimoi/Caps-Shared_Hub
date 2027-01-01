import { RowAction } from '@/components/ui/actions/row-action'
import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import {
  ListSearchInput,
  ListFilter,
  ListToolbar,
} from '@/components/ui/forms/list-toolbar'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import {
  FilterX,
  CalendarClock,
  Hand,
  ArrowUpRight,
  Play,
  Search,
  TriangleAlert,
} from 'lucide-react'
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
import { VbplSearchDialog } from '../../features/knowledgeAdmin-sources/components/VbplSearchDialog'
import { RunDialog } from '../../features/knowledgeAdmin-sources/components/RunDialog'
import { KeywordSetCard } from '../../features/knowledgeAdmin-sources/components/KeywordSetCard'
import { useKeywordSet } from '../../features/knowledgeAdmin-sources/hooks/useKeywordSet'
import type {
  CollectionRun,
  RunInput,
  VbplTitle,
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
  'border-border-subtle bg-paper data-row border-t [&>td]:px-4 [&>td]:py-4'

const triggerIcon = { MANUAL: Hand, SCHEDULED: CalendarClock } as const

const resultColumns = [
  { key: 'newDocs', label: 'Văn bản mới' },
  { key: 'newVersions', label: 'Phiên bản mới' },
  { key: 'unchanged', label: 'Không đổi' },
] as const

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
  const hasVersionCounts = data?.runs.some((run) => run.newVersions !== undefined)
  const countColumns = resultColumns.filter(({ key }) => key !== 'newVersions' || hasVersionCounts)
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

  const [searchOpen, setSearchOpen] = useState(false)
  const [selected, setSelected] = useState<VbplTitle[]>([])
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
    <KnowledgeLayout
      {...nav}
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="sources"
      breadcrumb="Nguồn thu thập"
    >
      <div className="border-border-subtle flex flex-wrap items-start justify-between gap-4 border-b pb-5">
        <div className="flex items-center gap-2">
          <h1 className="text-fg-strong font-sans text-2xl leading-tight font-semibold sm:text-[28px]">
            Nguồn thu thập
          </h1>
          <HelpTip label="Về Nguồn thu thập">
            Văn bản mới hoặc có thay đổi sẽ được bóc tách và đưa vào hàng đợi
            duyệt. Văn bản không đổi được bỏ qua.
          </HelpTip>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="btn btn-press btn-secondary rounded-lg text-sm shadow-none"
          >
            <Search size={16} aria-hidden="true" />
            Tìm kiếm và nạp{selected.length > 0 && ' (' + selected.length + ')'}
          </button>
          <button
            type="button"
            onClick={runNow}
            disabled={!canRun}
            className="btn btn-press btn-primary rounded-lg text-sm shadow-none"
          >
            <Play size={16} aria-hidden="true" />
            {running ? 'Đang chạy…' : 'Chạy thu thập ngay'}
          </button>
        </div>
      </div>

      {!data ? (
        <div className="paper mt-5 p-6">
          {collection.isLoading ? (
            <p role="status" className="text-fg-muted text-sm">
              Đang tải nguồn thu thập…
            </p>
          ) : (
            <EmptyState
              title="Không tải được nguồn thu thập"
              actions={
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="btn btn-secondary"
                >
                  Thử lại
                </button>
              }
            >
              <p role="alert">
                {collection.error?.message ??
                  'Dữ liệu nguồn thu thập hiện chưa khả dụng.'}
              </p>
            </EmptyState>
          )}
        </div>
      ) : (
        <div className="mt-5 space-y-5">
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
                <span className="bg-sunken text-fg-muted num rounded px-2 py-1 text-xs font-medium">
                  {data.sources.length} nguồn
                </span>
                <HelpTip label="Về danh sách nguồn">
                  Danh sách nguồn được cấu hình sẵn. Mỗi trang cần trình thu
                  thập riêng. Văn bản được tìm theo bộ từ khóa đã lưu.
                </HelpTip>
              </div>
              <ul className="divide-border-subtle border-border-subtle divide-y border-t">
                {data.sources.map((source) => (
                  <li
                    key={source.id}
                    className="data-row flex flex-wrap items-center justify-between gap-3 px-5 py-4"
                  >
                    <div className="min-w-0 flex-1">
                      <p
                        title={source.name}
                        className="text-fg-strong truncate text-sm font-semibold"
                      >
                        {source.name}
                      </p>
                      {source.url ? (
                        <a
                          href={source.url}
                          target="_blank"
                          rel="noreferrer"
                          title={source.url}
                          className="text-accent-text mt-1 inline-flex min-h-9 max-w-full items-center gap-1.5 text-sm underline underline-offset-4"
                        >
                          <span className="truncate">{source.url}</span>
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
                      showIndicator={false}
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
              <h2 className="text-fg-strong font-sans text-lg font-semibold">
                Lịch sử thu thập
              </h2>
              <span
                aria-live="polite"
                className="bg-sunken text-fg-muted num rounded px-2 py-1 text-xs font-medium"
              >
                {runs.length} lượt chạy
              </span>
              <HelpTip label="Về lịch sử thu thập">
                {runs.length} lượt chạy phù hợp. Lọc theo kiểu chạy, kết quả
                hoặc tìm theo thời điểm, người chạy và thông báo. Mở chi tiết để
                xem tiến trình và văn bản đã thu thập.
              </HelpTip>
            </div>
            <ListToolbar className="mt-4">
              <ListSearchInput
                label="Tìm lượt thu thập"
                className="min-w-0 basis-full sm:flex-1 sm:basis-64"

                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Tìm theo thời điểm, người chạy hoặc thông báo"
              />
              <ListFilter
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
              />
              <ListFilter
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
              />
              {hasFilters && (
                <button
                  type="button"
                  onClick={clearFilters}
                  aria-label="Xóa bộ lọc"
                  title="Xóa bộ lọc"
                  className="text-fg-muted action-hover focus-visible:outline-accent inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  <FilterX size={16} aria-hidden="true" /> Xóa bộ lọc
                </button>
              )}
            </ListToolbar>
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
                <table className={`w-full table-fixed text-sm ${hasVersionCounts ? 'min-w-[84rem]' : 'min-w-[76rem]'}`}>
                  <caption className="sr-only">
                    Lịch sử thu thập và kết quả từng lượt chạy
                  </caption>
                  <colgroup>
                    <col className="w-44" />
                    <col className="w-28" />
                    <col className="w-36" />
                    <col className="w-32" />
                    {countColumns.map(({ key }) => <col key={key} className={key === 'newVersions' ? 'w-32' : 'w-28'} />)}
                    <col />
                    <col className="w-28" />
                  </colgroup>
                  <thead>
                    <tr className={headCls}>
                      <SortableTh
                        column="at"
                        sort={sorting.sort}
                        onSort={sorting.onSort}
                        className="text-left"
                      >
                        Thời điểm
                      </SortableTh>
                      <SortableTh
                        column="trigger"
                        sort={sorting.sort}
                        onSort={sorting.onSort}
                        className="text-left"
                      >
                        Kiểu chạy
                      </SortableTh>
                      <th className="text-left">Người chạy</th>
                      <SortableTh
                        column="status"
                        sort={sorting.sort}
                        onSort={sorting.onSort}
                        className="text-left"
                      >
                        Trạng thái
                      </SortableTh>
                      {countColumns.map(({ key, label }) => (
                        <th key={key} scope="col" className="text-right">{label}</th>
                      ))}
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
                        className={`group ${rowCls} ${run.id ? 'focus-within:bg-row-hover cursor-pointer' : ''}`}
                      >
                        <td className="num text-fg-strong font-medium">
                          {formatDateTime(run.at)}
                        </td>
                        <td>
                          <RunTrigger trigger={run.trigger} />
                        </td>
                        <td className="truncate" title={run.actor}>
                          {run.actor || '—'}
                        </td>
                        <td>
                          <RunStatus run={run} />
                        </td>
                        {countColumns.map(({ key }) => (
                          <td key={key} className="num text-right">
                            {run.status === 'FAILED' || run.status === 'RUNNING' ? '—' : run[key] ?? '—'}
                          </td>
                        ))}
                        <td>
                          <RunMessage run={run} />
                        </td>
                        <td className="bg-inherit sticky right-0 z-10 text-right whitespace-nowrap">
                          {run.id && (
                            <RowAction
                              label="Xem chi tiết"
                              to={`/knowledge/sources/runs/${run.id}`}
                              aria-label={`Xem chi tiết lượt thu thập lúc ${formatDateTime(run.at)}`}
                            />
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

      {searchOpen && (
        <VbplSearchDialog
          selected={selected}
          onSelect={setSelected}
          onStarted={(id) => {
            setSelected([])
            setSearchOpen(false)
            navigate('/knowledge/sources/runs/' + id)
          }}
          onClose={() => setSearchOpen(false)}
        />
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

function RunTrigger({ trigger }: Pick<CollectionRun, 'trigger'>) {
  const Icon = triggerIcon[trigger]
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <Icon size={14} aria-hidden="true" className="text-fg-muted shrink-0" />
      {RUN_TRIGGER[trigger]}
    </span>
  )
}

function RunMessage({ run }: { run: CollectionRun }) {
  const hasErrors = run.errors > 0 && run.status !== 'FAILED' && run.status !== 'RUNNING'
  const message =
    run.status === 'FAILED' ? run.note || 'Chưa có thông tin lỗi.'
    : run.status === 'RUNNING' ? run.note || 'Đang xử lý…'
    : hasErrors ? `${run.errors} lỗi trích xuất`
    : 'Không có lỗi'
  return (
    <div className={hasErrors ? 'text-warning flex items-center gap-1.5' : 'text-fg-muted'}>
      {hasErrors && <TriangleAlert size={14} aria-hidden="true" className="shrink-0" />}
      <span title={message} className="block truncate">{message}</span>
    </div>
  )
}

function RunStatus({ run }: { run: CollectionRun }) {
  return (
    <StatusBadge
      status={
        run.status === 'RUNNING'
          ? { label: 'Đang chạy', tone: 'info' }
          : run.status === 'FAILED'
            ? { label: 'Thất bại', tone: 'danger' }
            : { label: 'Thành công', tone: 'success' }
      }
      showIndicator={false}
      className="text-xs"
    />
  )
}
