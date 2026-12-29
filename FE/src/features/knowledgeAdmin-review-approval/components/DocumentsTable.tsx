import { SortableTh } from '@/components/ui/navigation/sortable-th'
import type { TableSort } from '@/lib/table-sort'
import { Link, useNavigate } from 'react-router-dom'
import { useState, type ReactNode } from 'react'
import { ArrowRight, CheckCheck, Trash2, TriangleAlert } from 'lucide-react'
import { formatDate } from '@/lib/utils'
import { DOCUMENT_STATUS } from '@/lib/constants'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { activateTableRow } from '@/components/ui/navigation/row-navigation'
import { SOURCE_LABEL } from '../constants'
import type { KnowledgeDocument } from '../types'
import { isReviewReady } from '../utils/crosscheckDraft'
import { useMotion } from '@/components/ui/motion'

/** Waiting for review → review page (ingestion has no version comparison yet, like the uploads page); otherwise → detail */
const queueLink = (d: KnowledgeDocument) =>
  d.stage === 'review'
    ? `/knowledge/documents/${d.id}/review`
    : `/knowledge/documents/${d.id}`

interface DocumentsTableProps {
  sort?: TableSort
  onSort?: (key: string) => void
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
  /** Given: a version fully reviewed in this tab shows "Duyệt và lập chỉ mục" instead of opening the review */
  onApprove?: (d: KnowledgeDocument) => Promise<unknown>
  /** Given: each row gets a delete button */
  onDelete?: (d: KnowledgeDocument) => void
  /** Apply the review queue spacing and action hierarchy. */
  queueView?: boolean
  /** Overrides the default caption (queue order). */
  caption?: ReactNode
}

// Resolve lifecycle and failure states before falling back to the pipeline stage.
const documentStatus = (document: KnowledgeDocument) => {
  if (document.failure) return DOCUMENT_STATUS[document.failure.kind]
  if (document.status && document.status in DOCUMENT_STATUS)
    return DOCUMENT_STATUS[document.status as keyof typeof DOCUMENT_STATUS]
  if (document.stage === 'parse') return DOCUMENT_STATUS.PARSING
  if (document.stage === 'review') return DOCUMENT_STATUS.PENDING_REVIEW
  if (document.stage === 'index') return DOCUMENT_STATUS.APPROVED
  return DOCUMENT_STATUS.INDEXED
}

const linkCls = 'text-accent-text underline underline-offset-4'

export function DocumentsTable({
  rows,
  sort,
  onSort,
  empty = 'Không có văn bản nào.',
  loading = false,
  linkTo = queueLink,
  onOpen,
  showStage = false,
  onApprove,
  onDelete,
  caption,
  queueView = false,
}: DocumentsTableProps) {
  const navigate = useNavigate()
  const [approving, setApproving] = useState<string | null>(null)
  const motion = useMotion<HTMLTableSectionElement>({
    preset: 'fade',
    replayKey: rows.map((row) => row.id).join(','),
  })
  if (!queueView && !loading && rows.length === 0) {
    return <section className="paper mt-4 p-4 text-center">{empty}</section>
  }
  return (
    <section
      className={
        queueView
          ? 'border-border-subtle bg-paper mt-5 overflow-x-auto rounded-xl border'
          : 'paper mt-4 overflow-x-auto'
      }
    >
      {caption !== false && (
        <div className="text-fg-muted flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
          {caption ?? (
            <>
              <span>Sắp theo thời gian vào hàng đợi, cũ nhất trước</span>
              <span>
                <span className="num">{rows.length}</span> văn bản
              </span>
            </>
          )}
        </div>
      )}
      <table
        className={
          queueView
            ? `w-full ${showStage ? 'min-w-[75rem]' : 'min-w-[66rem]'} table-fixed text-[13px]`
            : 'w-full min-w-200 text-sm'
        }
      >
        {queueView && (
          <colgroup>
            <col />
            {showStage && <col className="w-36" />}
            <col className="w-32" />
            <col className="w-44" />
            <col className="w-36" />
            <col className="w-36" />
            <col className={onApprove ? 'w-64' : onDelete ? 'w-56' : 'w-44'} />
          </colgroup>
        )}
        <thead className="bg-sunken text-fg-muted">
          <tr
            className={`[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold ${queueView ? '[&>th]:whitespace-nowrap' : ''}`}
          >
            {!queueView && (
              <SortableTh
                column="number"
                sort={sort}
                onSort={onSort}
                className="text-left"
              >
                Số hiệu
              </SortableTh>
            )}
            <SortableTh
              column="title"
              sort={sort}
              onSort={onSort}
              className="text-left"
            >
              Văn bản
            </SortableTh>
            {showStage && (
              <SortableTh
                column="status"
                sort={sort}
                onSort={onSort}
                className="text-left"
              >
                Trạng thái
              </SortableTh>
            )}
            <SortableTh
              column="version"
              sort={sort}
              onSort={onSort}
              className="text-left"
            >
              Phiên bản
            </SortableTh>
            <SortableTh
              column="warnings"
              sort={sort}
              onSort={onSort}
              className="text-left"
            >
              Cảnh báo
            </SortableTh>
            <SortableTh
              column="effectiveAt"
              sort={sort}
              onSort={onSort}
              className="text-right"
            >
              Ngày hiệu lực
            </SortableTh>
            <SortableTh
              column="queuedAt"
              sort={sort}
              onSort={onSort}
              className="text-right"
            >
              Vào hàng đợi
            </SortableTh>
            <th className={queueView ? 'bg-sunken text-right' : 'text-right'}>
              Thao tác
            </th>
          </tr>
        </thead>
        <tbody ref={motion}>
          {queueView && !loading && rows.length === 0 && (
            <tr className="border-border-subtle border-t">
              <td colSpan={showStage ? 7 : 6} className="px-4 py-6 text-center">
                {empty}
              </td>
            </tr>
          )}
          {rows.map((d) => (
            <tr
              key={d.id}
              onClick={(event) =>
                activateTableRow(event, () =>
                  onOpen ? onOpen(d) : navigate(linkTo(d))
                )
              }
              className={`group border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t [&>td]:px-4 ${queueView ? 'hover:bg-sunken/60 transition-colors [&>td]:py-4' : '[&>td]:py-2'}`}
            >
              {!queueView && (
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
              )}
              <td className="min-w-0">
                <div title={d.title} className="text-fg-strong truncate leading-relaxed font-semibold">
                  {d.title}
                </div>
                {queueView && (
                  <div className="mt-1 min-w-0">
                    {onOpen ? (
                      <button
                        type="button"
                        onClick={() => onOpen(d)}
                        title={d.number}
                        className={`${linkCls} block w-full truncate text-left`}
                      >
                        {d.number}
                      </button>
                    ) : (
                      <Link to={linkTo(d)} title={d.number} className={`${linkCls} block truncate`}>
                        {d.number}
                      </Link>
                    )}
                  </div>
                )}
                {!queueView && <div className="text-fg-muted mt-1">
                  {d.docType} · {SOURCE_LABEL[d.source]}
                </div>}
              </td>
              {showStage && (
                <td className={queueView ? undefined : 'whitespace-nowrap'}>
                  <StatusBadge
                    showIndicator={false}
                    status={documentStatus(d)}
                    className="text-xs whitespace-nowrap [&>span]:shrink-0"
                  />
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
                {d.isIndirectTndnMatch ? (
                  <span className="text-warning inline-flex items-center gap-1.5">
                    <TriangleAlert
                      size={14}
                      aria-hidden="true"
                      className="shrink-0"
                    />
                    Liên quan gián tiếp
                  </span>
                ) : d.parseWarnings > 0 ? (
                  <span className="text-warning inline-flex items-center gap-1.5">
                    <TriangleAlert size={14} aria-hidden="true" />
                    <span className="num">{d.parseWarnings}</span> mục cần kiểm
                    tra
                  </span>
                ) : (
                  <span className="text-fg-muted">Không có</span>
                )}
              </td>
              <td className="num text-right whitespace-nowrap">
                {d.effectiveAt ? formatDate(d.effectiveAt) : '—'}
              </td>
              <td className="num text-right whitespace-nowrap">
                {formatDate(d.queuedAt)}
              </td>
              <td className="text-right whitespace-nowrap">
                {/* Keep review actions explicit and available from each row. */}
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
                    className="text-accent-text hover:bg-accent-soft focus-visible:outline-accent rounded-lg inline-flex min-h-10 shrink-0 items-center justify-center gap-2 px-3 text-sm font-semibold whitespace-nowrap transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
                  >
                    <CheckCheck size={16} aria-hidden="true" className="shrink-0" />
                    {approving === d.id
                      ? 'Đang duyệt…'
                      : 'Duyệt và lập chỉ mục'}
                  </button>
                ) : onOpen ? (
                  <button
                    type="button"
                    onClick={() => onOpen(d)}
                    aria-label={`Xem chi tiết ${d.number}`}
                    className={
                      queueView
                        ? 'text-accent-text hover:bg-accent/10 focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center justify-center gap-2 px-3 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2'
                        : 'btn btn-press btn-secondary'
                    }
                  >
                    Xem chi tiết
                    {queueView && <ArrowRight size={16} aria-hidden="true" />}
                  </button>
                ) : (
                  <Link
                    to={linkTo(d)}
                    className={
                      queueView
                        ? 'text-accent-text hover:bg-accent/10 focus-visible:outline-accent rounded-control inline-flex min-h-11 items-center justify-center gap-2 px-3 text-sm font-semibold no-underline transition-colors focus-visible:outline-2 focus-visible:outline-offset-2'
                        : `btn btn-press no-underline ${linkTo === queueLink && d.stage === 'review' ? 'btn-primary' : 'btn-secondary'}`
                    }
                    aria-label={
                      queueView
                        ? `${linkTo === queueLink && d.stage === 'review' ? (d.version?.changed ? 'So sánh và duyệt' : 'Rà soát và duyệt') : 'Xem chi tiết'}: ${d.number}`
                        : undefined
                    }
                  >
                    {linkTo === queueLink && d.stage === 'review'
                      ? d.version?.changed
                        ? 'So sánh và duyệt'
                        : 'Rà soát và duyệt'
                      : 'Xem chi tiết'}
                    {queueView && <ArrowRight size={16} aria-hidden="true" />}
                  </Link>
                )}
                {onDelete && (
                  <button
                    type="button"
                    onClick={() => onDelete(d)}
                    aria-label={`Xoá ${d.number}`}
                    className={
                      queueView
                        ? 'text-fg-muted hover:text-danger hover:bg-danger/10 focus-visible:outline-accent rounded-control ml-2 inline-flex size-11 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2'
                        : 'btn btn-press btn-secondary ml-2'
                    }
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                )}
              </td>
            </tr>
          ))}
          {loading && rows.length === 0 && (
            <SkeletonRows cols={(showStage ? 8 : 7) - (queueView ? 1 : 0)} />
          )}
        </tbody>
      </table>
    </section>
  )
}
