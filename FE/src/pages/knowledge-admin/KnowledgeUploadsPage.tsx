import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Info, Upload } from 'lucide-react'
import { useNavToast } from '@/hooks/useNavToast'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Toast } from '@/components/ui/feedback/toast'
import { PageHeader } from '@/components/ui/layout/page-header'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { UploadDialog } from '../../features/knowledgeAdmin-review-approval/components/UploadDialog'
import { UPLOAD_RESULT } from '../../features/knowledgeAdmin-review-approval/constants'
import { useUploads } from '../../features/knowledgeAdmin-review-approval/hooks/useUploads'
import type { UploadResult } from '../../features/knowledgeAdmin-review-approval/types'

const actionCls = 'btn btn-press btn-secondary h-9 px-3 text-sm no-underline'

export default function KnowledgeUploadsPage() {
  const nav = useKnowledgeNav()
  const { uploads, isLoading, error, upload } = useUploads()
  const sorting = useTableSort(uploads, {
    fileName: (upload) => upload.fileName,
    result: (upload) => UPLOAD_RESULT[upload.result].label,
  })
  const [uploadOpen, setUploadOpen] = useState(false)
  // Hàng đợi chuyển sang đây sau khi tải lên, kèm { toast }
  const { toast, setToast, clearToast } = useNavToast()

  /* Việc tiếp theo cho từng kết quả; trùng hoàn toàn thì không cần làm gì */
  const action = (u: UploadResult) => {
    // Ingestion has no version comparison yet, so a new version is reviewed like any queued upload
    if ((u.result === 'QUEUED' || u.result === 'NEW_VERSION') && u.documentId)
      return (
        <Link
          to={`/knowledge/documents/${u.documentId}/review`}
          className={actionCls}
        >
          Rà soát
        </Link>
      )
    if (u.result === 'PARSE_FAILED' || u.result === 'FILE_INVALID')
      return (
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          aria-label={`Tải lại ${u.fileName}`}
          className={actionCls}
        >
          Tải lại
        </button>
      )
    return null
  }

  const uploadButton = (
    <button
      type="button"
      onClick={() => setUploadOpen(true)}
      className="btn btn-press btn-primary"
    >
      <Upload size={16} aria-hidden="true" />
      Tải văn bản lên
    </button>
  )

  return (
    <KnowledgeLayout
      {...nav}
      section="queue"
      title="Kết quả tải lên"
      breadcrumb={
        <>
          <Link
            to="/knowledge/queue"
            className="text-fg-muted hover:text-fg-strong"
          >
            Hàng đợi duyệt
          </Link>{' '}
          <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong" aria-current="page">
            Kết quả tải lên
          </span>
        </>
      }
    >
      <PageHeader
        title="Kết quả tải lên"
        help="Hệ thống tự kiểm tra định dạng, trùng phiên bản và bóc tách. Bạn chỉ cần đọc kết quả và xử lý dòng có lỗi."
        actions={uploadButton}
      />

      <section className="paper mt-8 overflow-x-auto">
        <table className="w-full min-w-200 text-sm">
          <thead className="bg-sunken text-fg-muted">
            <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
              <SortableTh column="fileName" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Tệp</SortableTh>
              <SortableTh column="result" sort={sorting.sort} onSort={sorting.onSort} className="text-left">Kết quả</SortableTh>
              <th className="text-left">Việc cần làm</th>
              <th>
                <span className="sr-only">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sorting.rows.map((u) => (
              <tr
                key={u.id}
                className="border-border-subtle border-t align-top [&>td]:px-4 [&>td]:py-3"
              >
                <td>
                  <div className="text-fg-strong font-semibold break-all">
                    {u.fileName}
                  </div>
                  <div className="text-fg-muted num">{u.number ?? '—'}</div>
                </td>
                <td className="whitespace-nowrap">
                  <StatusBadge status={UPLOAD_RESULT[u.result]} />
                </td>
                <td className="text-fg max-w-[48ch]">
                  {UPLOAD_RESULT[u.result].todo}
                </td>
                <td className="text-right whitespace-nowrap">{action(u)}</td>
              </tr>
            ))}
            {uploads.length === 0 && (
              <tr className="border-border-subtle border-t">
                <td colSpan={4} className={isLoading ? 'px-4 py-10' : ''}>
                  {isLoading ? (
                    <p className="text-fg-muted text-center">Đang tải…</p>
                  ) : error ? (
                    <EmptyState
                      tone="error"
                      title="Không tải được kết quả tải lên"
                    >
                      {error.message}
                    </EmptyState>
                  ) : (
                    <EmptyState
                      title="Chưa có lần tải lên nào"
                      actions={uploadButton}
                    >
                      Tải văn bản Word hoặc PDF lên; hệ thống kiểm tra rồi đưa
                      vào hàng đợi duyệt.
                    </EmptyState>
                  )}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </section>

      <div className="bg-sunken rounded-surface mt-6 flex gap-2 p-3 text-sm">
        <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
        <div>
          <p className="text-fg-strong font-semibold">
            Mỗi văn bản chỉ cần tải lên một lần
          </p>
          <p className="text-fg-muted">
            Khi tải văn bản sửa đổi, nên tải thêm văn bản gốc nếu kho chưa có,
            để trích dẫn được đầy đủ.
          </p>
        </div>
      </div>

      {uploadOpen && (
        <UploadDialog
          onClose={() => setUploadOpen(false)}
          onUpload={(file, meta, onProgress) =>
            upload(file, meta, onProgress).then(() =>
              setToast(`Đã tải lên ${file.name}`)
            )
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </KnowledgeLayout>
  )
}
