import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import {
  CalendarClock,
  CircleCheck,
  CircleX,
  Hand,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react'
import { formatDateTime } from '@/lib/utils'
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
import { RUN_TRIGGER } from '../../features/knowledgeAdmin-sources/constants'
import { useCollection } from '../../features/knowledgeAdmin-sources/hooks/useCollection'
import { runResult } from '../../features/knowledgeAdmin-sources/api/mappers'

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'
const rowCls = 'border-border-subtle border-t [&>td]:px-4 [&>td]:py-3'

const triggerIcon = { MANUAL: Hand, SCHEDULED: CalendarClock } as const

// Runs from the mock have no status: they are finished runs
const resultStyle = {
  RUNNING: {
    icon: LoaderCircle,
    cls: 'text-accent-text',
    iconCls: 'animate-spin motion-reduce:animate-none',
  },
  SUCCEEDED: { icon: CircleCheck, cls: 'text-success', iconCls: '' },
  FAILED: { icon: CircleX, cls: 'text-danger', iconCls: '' },
} as const

export default function KnowledgeSourcesPage() {
  const { t } = useTranslation('knowledge')
  const nav = useKnowledgeNav()
  const collection = useCollection()
  const keywords = useKeywordSet()
  const { data } = collection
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

          <section className="paper overflow-x-auto">
            <div className="flex items-center gap-2 px-4 py-3">
              <h2 className="text-h2">Nguồn</h2>
              <HelpTip label="Về danh sách nguồn">
                Mỗi trang có cách tìm kiếm và trình bày văn bản riêng nên cần bộ
                thu thập riêng. Danh sách nguồn cố định; muốn thêm trang mới cần
                bổ sung crawler. Văn bản lấy về theo bộ từ khoá bên dưới.
              </HelpTip>
            </div>
            <table className="w-full min-w-200 text-sm">
              <thead>
                <tr className={headCls}>
                  <th className="text-left">Nguồn</th>
                  <th className="text-left">Địa chỉ</th>
                </tr>
              </thead>
              <tbody>
                {data.sources.map((s) => (
                  <tr key={s.id} className={rowCls}>
                    <td className="text-fg-strong">{s.name}</td>
                    <td>
                      {s.url && (
                        <a
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-fg-strong break-all underline underline-offset-4"
                        >
                          {s.url}
                        </a>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <KeywordSetCard
            info={keywords.data}
            error={keywords.error?.message}
          />

          <section className="paper overflow-x-auto">
            <h2 className="text-h2 px-4 py-3">Lịch sử thu thập</h2>
            <table
              className={`w-full text-sm ${data.runs.length ? 'min-w-200' : ''}`}
            >
              <thead className={data.runs.length ? undefined : 'hidden'}>
                <tr className={headCls}>
                  <th className="text-left">Thời điểm</th>
                  <th className="text-left">Kiểu chạy</th>
                  <th className="text-left">Kết quả</th>
                  <th className="text-left">Lỗi</th>
                  <th>
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.runs.length === 0 && (
                  <tr className={rowCls}>
                    <td colSpan={5}>
                      <EmptyState
                        title={t('empty.runs')}
                        actions={
                          <button
                            type="button"
                            onClick={runNow}
                            disabled={!canRun}
                            className="btn btn-primary"
                          >
                            {t('actions.run')}
                          </button>
                        }
                      />
                    </td>
                  </tr>
                )}
                {data.runs.map((r) => (
                  <tr key={r.id ?? r.at} className={rowCls}>
                    <td className="num">{formatDateTime(r.at)}</td>
                    <td>
                      <RunTrigger trigger={r.trigger} actor={r.actor} />
                    </td>
                    <td className="num">
                      <RunResult run={r} />
                    </td>
                    <td>
                      {r.status === 'FAILED' ? (
                        <span className="text-danger">{r.note}</span>
                      ) : r.errors > 0 ? (
                        <span className="text-warning inline-flex items-center gap-1.5">
                          <TriangleAlert size={14} aria-hidden="true" />
                          <span className="num">{r.errors}</span> lỗi trích xuất
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="text-right">
                      {r.id && (
                        <Link
                          to={`/knowledge/sources/runs/${r.id}`}
                          aria-label={`Xem chi tiết lượt thu thập lúc ${formatDateTime(r.at)}`}
                          className="text-fg-strong whitespace-nowrap underline underline-offset-4"
                        >
                          Xem chi tiết
                        </Link>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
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
  const style = resultStyle[run.status ?? 'SUCCEEDED']
  const Icon = style.icon
  return (
    <span className={`inline-flex items-start gap-1.5 ${style.cls}`}>
      <Icon
        size={14}
        aria-hidden="true"
        className={`mt-0.5 shrink-0 ${style.iconCls}`}
      />
      <span>{runResult(run)}</span>
    </span>
  )
}
