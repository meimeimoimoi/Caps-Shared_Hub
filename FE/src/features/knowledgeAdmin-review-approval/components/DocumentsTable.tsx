import { Link } from 'react-router-dom'
import { useState, type ReactNode } from 'react'
import { CheckCheck, Trash2, TriangleAlert } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { DOCUMENT_STATUS } from '@/lib/constants'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { PIPELINE, SOURCE_LABEL, STORE_STATUS } from '../constants'
import type { KnowledgeDocument } from '../types'
import { isReviewReady } from '../utils/crosscheckDraft'
import { useMotion } from '@/components/ui/motion'

/** Waiting for review → review page (ingestion has no version comparison yet, like the uploads page); otherwise → detail */
const queueLink = (d: KnowledgeDocument) =>
  d.stage === 'review'
    ? `/knowledge/documents/${d.id}/review`
    : `/knowledge/documents/${d.id}`

interface DocumentsTableProps {
  rows: KnowledgeDocument[]
  /** Content shown when there are no rows, including recovery actions. */
  empty?: ReactNode
  /** Đang tải lần đầu: hiện dòng khung xương đúng số cột thay cho chữ */
  loading?: boolean
  /** Link khi bấm số hiệu */
  linkTo?: (d: KnowledgeDocument) => string
  /** Có thì bấm số hiệu gọi hàm này (vd. mở ngăn kéo) thay vì chuyển trang */
  onOpen?: (d: KnowledgeDocument) => void
  /** Thêm cột trạng thái: bước quy trình hoặc badge lỗi */
  showStage?: boolean
  /** Given: a version fully reviewed in this tab shows "Duyệt và index" instead of opening the review */
  onApprove?: (d: KnowledgeDocument) => Promise<unknown>
  /** Given: each row gets a delete button */
  onDelete?: (d: KnowledgeDocument) => void
  /** Overrides the default caption (queue order) */
  caption?: ReactNode
}

// Statuses past the pipeline show their own name instead of a pipeline step
const OFF_PIPELINE = ['REJECTED', 'EXPIRED', 'REVOKED', 'ARCHIVED']

const linkCls = 'text-accent-text underline underline-offset-4'

export function DocumentsTable({
  rows,
  empty = 'Không có văn bản nào.',
  loading = false,
  linkTo = queueLink,
  onOpen,
  showStage = false,
  onApprove,
  onDelete,
  caption,
}: DocumentsTableProps) {
  const [approving, setApproving] = useState<string | null>(null)
  const motion = useMotion<HTMLTableSectionElement>({
    preset: 'fade',
    replayKey: rows.map((row) => row.id).join(','),
  })
  if (!loading && rows.length === 0) {
    return <section className="paper mt-4 p-4 text-center">{empty}</section>
  }
  return (
    <section className="paper mt-4 overflow-x-auto">
      <div className="text-fg-muted flex justify-between px-4 py-3 text-sm">
        {caption ?? (
          <>
            <span>Sắp theo thời gian vào hàng đợi, cũ nhất trước</span>
            <span>
              <span className="num">{rows.length}</span> văn bản
            </span>
          </>
        )}
      </div>
      <table className="w-full min-w-200 text-sm">
        <thead className="bg-sunken text-fg-muted">
          <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
            <th className="text-left">Số hiệu</th>
            <th className="text-left">Văn bản</th>
            {showStage && <th className="text-left">Trạng thái</th>}
            <th className="text-left">Phiên bản</th>
            <th className="text-left">Cảnh báo bóc tách</th>
            <th className="text-right">Ngày hiệu lực</th>
            <th className="text-right">Vào hàng đợi</th>
            <th>
              <span className="sr-only">Thao tác</span>
            </th>
          </tr>
        </thead>
        <tbody ref={motion}>
          {rows.map((d) => (
            <tr
              key={d.id}
              className="border-border-subtle border-t [&>td]:px-4 [&>td]:py-2"
            >
              <td className="num whitespace-nowrap">
                {onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(d)}
                    className={linkCls}
                  >
                    {d.number}
                  </button>
                ) : (
                  <Link to={linkTo(d)} className={linkCls}>
                    {d.number}
                  </Link>
                )}
              </td>
              <td>
                <div className="text-fg-strong font-semibold">{d.title}</div>
                <div className="text-fg-muted">
                  {d.docType} · {SOURCE_LABEL[d.source]}
                </div>
              </td>
              {showStage && (
                <td className="whitespace-nowrap">
                  {d.failure ? (
                    <StatusBadge status={DOCUMENT_STATUS[d.failure.kind]} />
                  ) : d.status && OFF_PIPELINE.includes(d.status) ? (
                    STORE_STATUS[d.status]
                  ) : (
                    PIPELINE.find((p) => p.key === d.stage)?.label
                  )}
                </td>
              )}
              <td>
                {d.version ? (
                  <span className="text-fg-strong font-semibold">
                    <span className="num">{d.version.no}</span>
                    {d.version.changed && ' · có thay đổi'}
                  </span>
                ) : (
                  <span className="text-fg-muted">Mới</span>
                )}
              </td>
              <td>
                {d.parseWarnings > 0 ? (
                  <span className="text-warning inline-flex items-center gap-1.5">
                    <TriangleAlert size={14} aria-hidden="true" />
                    <span className="num">{d.parseWarnings}</span> mục cần kiểm
                    tra
                  </span>
                ) : (
                  <span className="text-fg-muted">Không có</span>
                )}
              </td>
              <td className="num text-right">
                {d.effectiveAt ? formatDate(d.effectiveAt) : '—'}
              </td>
              <td className="num text-right">{formatDate(d.queuedAt)}</td>
              <td className="text-right whitespace-nowrap">
                {/* Nút rõ ràng thay cho việc phải biết bấm vào số hiệu; văn bản chờ duyệt dùng nút chính */}
                {onApprove &&
                linkTo === queueLink &&
                d.stage === 'review' &&
                isReviewReady(d.id) ? (
                  <button
                    type="button"
                    disabled={approving !== null}
                    onClick={() => {
                      setApproving(d.id)
                      onApprove(d).finally(() => setApproving(null))
                    }}
                    className="btn btn-press bg-success text-paper"
                  >
                    <CheckCheck size={16} aria-hidden="true" />
                    {approving === d.id ? 'Đang duyệt…' : 'Duyệt và index'}
                  </button>
                ) : onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(d)}
                    className="btn btn-press btn-secondary"
                  >
                    Xem chi tiết
                  </button>
                ) : (
                  <Link
                    to={linkTo(d)}
                    className={`btn btn-press no-underline ${linkTo === queueLink && d.stage === 'review' ? 'btn-primary' : 'btn-secondary'}`}
                  >
                    {linkTo === queueLink && d.stage === 'review'
                      ? d.version?.changed
                        ? 'So sánh và duyệt'
                        : 'Rà soát và duyệt'
                      : 'Xem chi tiết'}
                  </Link>
                )}
                {onDelete && (
                  <button
                    type="button"
                    onClick={() => onDelete(d)}
                    aria-label={`Xoá ${d.number}`}
                    className="btn btn-press btn-secondary ml-2"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </td>
            </tr>
          ))}
          {loading && rows.length === 0 && (
            <SkeletonRows cols={showStage ? 8 : 7} />
          )}
        </tbody>
      </table>
    </section>
  )
}
