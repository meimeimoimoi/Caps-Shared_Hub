import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Ban, Check, CircleX, LoaderCircle, TriangleAlert } from 'lucide-react'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { formatDateTime } from '@/lib/utils'
import { crawlErrorText, STAGE } from '../../features/knowledgeAdmin-sources/api/mappers'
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
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'
const rowCls = 'border-border-subtle border-t [&>td]:px-4 [&>td]:py-3'

/* One crawl run: worker milestones while it runs, then the documents it sent to ingestion */
export default function KnowledgeCrawlRunPage() {
  const { id = '' } = useParams()
  const nav = useKnowledgeNav()
  const { data: job, isLoading, error, cancel } = useCrawlRun(id)
  const [confirmCancel, setConfirmCancel] = useState(false)

  const progress = job?.detail?.progress
  const result = job?.detail?.result
  const docs = result?.documents ?? []
  const request = job?.detail?.request
  // A cancelled run is stored as FAILED with cancelledBy (CancelCrawlJobHandler)
  const cancelled = job?.status === 'FAILED' && !!result?.cancelledBy
  const summary = [
    {
      label: 'Mới',
      count: docs.filter((d) => !d.skipped && d.imported).length,
      cls: 'text-success',
    },
    {
      label: 'Không đổi',
      count: docs.filter((d) => !d.skipped && !d.imported).length,
      cls: 'text-fg',
    },
    {
      label: 'Bỏ qua',
      count: docs.filter((d) => d.skipped).length,
      cls: 'text-fg-muted',
    },
    {
      label: 'Lỗi bóc tách',
      count: docs.filter((d) => d.parseStatus !== 'PARSED').length,
      cls: 'text-warning',
    },
  ]
  const log = job?.detail?.progressLog ?? []
  // The worker may skip RELATIONS; an unknown stage counts as the first one
  const current =
    job?.status === 'SUCCEEDED'
      ? STAGES.length
      : Math.max(0, STAGES.indexOf(progress?.stage ?? ''))
  const percent =
    progress?.total && job?.status === 'RUNNING'
      ? Math.min(100, Math.round(((progress.done ?? 0) / progress.total) * 100))
      : null

  return (
    <KnowledgeLayout
      {...nav}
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
      {!job ? (
        <h1 className="text-h1-tool">
          {isLoading
            ? 'Đang tải…'
            : (error?.message ?? 'Không tìm thấy lượt thu thập')}
        </h1>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-h1">Lượt thu thập</h1>
            <StatusBadge
              status={RUN_STATUS[cancelled ? 'CANCELLED' : job.status]}
            />
            {job.status === 'RUNNING' && (
              <button
                type="button"
                onClick={() => setConfirmCancel(true)}
                className="btn btn-press btn-secondary ml-auto"
              >
                <Ban size={16} aria-hidden="true" />
                Hủy lượt thu thập
              </button>
            )}
          </div>
          <dl className="text-fg-muted mt-3 flex flex-wrap gap-x-8 gap-y-1 text-sm">
            <div>
              <dt className="inline">Bắt đầu: </dt>
              <dd className="text-fg num inline">
                {formatDateTime(job.startedAt)}
              </dd>
            </div>
            <div>
              <dt className="inline">Kết thúc: </dt>
              <dd className="text-fg num inline">
                {job.finishedAt ? formatDateTime(job.finishedAt) : '—'}
              </dd>
            </div>
            <div>
              <dt className="inline">Kiểu chạy: </dt>
              <dd className="text-fg inline">
                {job.triggerType === 'MANUAL' ? 'Thủ công' : 'Định kỳ'}
              </dd>
            </div>
            {request && (
              <>
                <div>
                  <dt className="inline">Nguồn: </dt>
                  <dd className="text-fg inline">
                    {(request.sources ?? [])
                      .map((s) => SOURCE_NAME[s] ?? s)
                      .join(', ') || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="inline">Số văn bản: </dt>
                  <dd className="text-fg num inline">
                    {request.keywordSet
                      ? `Bộ từ khoá đầy đủ (${request.searchCount ?? '?'} lượt tìm, toàn bộ kết quả)`
                      : request.all
                        ? 'Toàn bộ kết quả'
                        : `${request.topN ?? 3} mới nhất mỗi loại`}
                  </dd>
                </div>
              </>
            )}
            <div>
              <dt className="inline">Thời gian chạy: </dt>
              <dd className="text-fg num inline">
                {duration(
                  job.startedAt,
                  // Re-rendered by the 3 s poll, so a running job keeps counting
                  job.finishedAt ?? new Date().toISOString()
                )}
              </dd>
            </div>
            {job.status === 'RUNNING' && progress?.updatedAt && (
              <div>
                <dt className="inline">Cập nhật lúc: </dt>
                <dd className="text-fg num inline">
                  {formatDateTime(progress.updatedAt)}
                </dd>
              </div>
            )}
          </dl>

          <section className="paper mt-8 p-5" aria-labelledby="run-progress">
            <h2 id="run-progress" className="text-h2">
              Tiến trình
            </h2>
            {job.status === 'RUNNING' && !progress && (
              <p
                role="status"
                className="text-warning mt-3 inline-flex items-start gap-1.5"
              >
                <TriangleAlert
                  size={16}
                  aria-hidden="true"
                  className="mt-0.5 shrink-0"
                />
                Chưa nhận được tiến trình nào từ worker. Kiểm tra worker đang
                chạy và INTERNAL_API_KEY của worker khớp với InternalApi:Key của
                ingestion.
              </p>
            )}
            <ol className="mt-4 space-y-3" aria-live="polite">
              {STAGES.map((stage, i) => {
                const done = i < current
                const active = i === current && job.status === 'RUNNING'
                const failed = i === current && job.status === 'FAILED'
                return (
                  <li key={stage} className="flex items-start gap-3">
                    <span
                      className={
                        done
                          ? 'text-success'
                          : active
                            ? 'text-accent-text'
                            : failed
                              ? 'text-danger'
                              : 'text-fg-muted'
                      }
                    >
                      {done ? (
                        <Check size={18} aria-hidden="true" />
                      ) : active ? (
                        <LoaderCircle
                          size={18}
                          aria-hidden="true"
                          className="animate-spin motion-reduce:animate-none"
                        />
                      ) : failed ? (
                        <CircleX size={18} aria-hidden="true" />
                      ) : (
                        <span
                          aria-hidden="true"
                          className="m-[5px] block size-2 rounded-full bg-current"
                        />
                      )}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p
                        className={
                          done || active || failed
                            ? 'text-fg-strong'
                            : 'text-fg-muted'
                        }
                      >
                        {stageLabel(stage)}
                        <span className="sr-only">
                          {done
                            ? ' (xong)'
                            : active
                              ? ' (đang chạy)'
                              : failed
                                ? ' (lỗi)'
                                : ' (chưa tới)'}
                        </span>
                      </p>
                      {active && (
                        <div className="mt-2">
                          {percent !== null && (
                            <div
                              role="progressbar"
                              aria-valuemin={0}
                              aria-valuemax={100}
                              aria-valuenow={percent}
                              aria-label={STAGE[stage]}
                              className="bg-sunken h-1.5 max-w-md overflow-hidden rounded-full"
                            >
                              <div
                                className="bg-accent h-full transition-[width] motion-reduce:transition-none"
                                style={{ width: `${percent}%` }}
                              />
                            </div>
                          )}
                          <p className="text-fg-muted num mt-1 text-sm">
                            {progress?.total != null &&
                              `${progress.done ?? 0}/${progress.total}`}
                            {progress?.message && ` · ${progress.message}`}
                          </p>
                        </div>
                      )}
                    </div>
                  </li>
                )
              })}
            </ol>
            {cancelled ? (
              <p className="text-fg-muted mt-4">
                Lượt này đã bị hủy bởi quản trị viên. Văn bản gửi trước khi hủy
                vẫn nằm trong hàng đợi duyệt.
              </p>
            ) : (
              job.status === 'FAILED' && (
                <p role="alert" className="text-danger mt-4 break-words">
                  {crawlErrorText(result?.error)}
                </p>
              )
            )}
          </section>

          {log.length > 0 && (
            <section
              className="paper mt-6 overflow-x-auto"
              aria-labelledby="run-log"
            >
              <h2 id="run-log" className="text-h2 p-5 pb-3">
                Nhật ký xử lý
              </h2>
              <table className="w-full text-left">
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
                      (last && job.finishedAt ? job.finishedAt : e.updatedAt)
                    return (
                      <tr key={`${e.stage}-${e.startedAt}`} className={rowCls}>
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
                        <td className="text-fg-muted break-words">
                          {e.message ?? '—'}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </section>
          )}

          <section
            className="paper mt-6 overflow-x-auto"
            aria-labelledby="run-docs"
          >
            <h2 id="run-docs" className="text-h2 p-5 pb-3">
              Văn bản <span className="text-fg-muted num">({docs.length})</span>
            </h2>
            {docs.length > 0 && (
              <dl className="flex flex-wrap gap-x-8 gap-y-2 px-5 pb-4">
                {summary.map((s) => (
                  <div key={s.label}>
                    <dt className="text-fg-muted text-sm">{s.label}</dt>
                    <dd className={`num text-h2 ${s.cls}`}>{s.count}</dd>
                  </div>
                ))}
              </dl>
            )}
            {docs.length === 0 ? (
              <p className="text-fg-muted px-5 pb-5">
                {job.status === 'RUNNING'
                  ? 'Danh sách văn bản có khi lượt thu thập xong.'
                  : 'Không có văn bản nào.'}
              </p>
            ) : (
              <table className="w-full text-left">
                <thead>
                  <tr className={headCls}>
                    <th>Số hiệu</th>
                    <th>Bóc tách</th>
                    <th>Kết quả</th>
                  </tr>
                </thead>
                <tbody>
                  {docs.map((d, i) => (
                    <tr key={`${d.documentNumber}-${i}`} className={rowCls}>
                      <td className="num">
                        {d.documentId ? (
                          <Link to={`/knowledge/documents/${d.documentId}`}>
                            {d.documentNumber}
                          </Link>
                        ) : (
                          d.documentNumber
                        )}
                      </td>
                      <td
                        className={
                          d.parseStatus === 'PARSED'
                            ? 'text-fg'
                            : 'text-warning'
                        }
                      >
                        {d.parseStatus === 'PARSED' ? 'Đã tách' : d.parseStatus}
                      </td>
                      <td>
                        {d.skipped ? (
                          <span className="text-fg-muted">
                            Bỏ qua · {d.skipped.join(', ')}
                          </span>
                        ) : d.imported ? (
                          <span className="text-success">Mới</span>
                        ) : (
                          <span className="text-fg-muted">Không đổi</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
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
