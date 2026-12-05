import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useNavToast } from '@/hooks/useNavToast'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Toast } from '@/components/ui/feedback/toast'
import { Pagination } from '@/components/ui/navigation/pagination'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { DocumentsTable } from '../../features/knowledgeAdmin-review-approval/components/DocumentsTable'
import { DeleteDocumentDialog } from '../../features/knowledgeAdmin-review-approval/components/DeleteDocumentDialog'
import { CollectionPanel } from '../../features/knowledgeAdmin-review-approval/components/CollectionPanel'
import { UploadDialog } from '../../features/knowledgeAdmin-review-approval/components/UploadDialog'
import { useDocumentStore } from '../../features/knowledgeAdmin-review-approval/hooks/useDocumentStore'
import {
  DOCUMENT_PAGE_SIZE,
  STORE_STATUS,
} from '../../features/knowledgeAdmin-review-approval/constants'
import type { KnowledgeDocument } from '../../features/knowledgeAdmin-review-approval/types'
import { PageHeader } from '@/components/ui/layout/page-header'

const selectCls =
  'border-border-control rounded-control shadow-control bg-paper h-control border px-3 text-sm font-normal'

export default function KnowledgeDocumentsPage() {
  const { t } = useTranslation('knowledge')
  const [uploadOpen, setUploadOpen] = useState(false)
  const [deleting, setDeleting] = useState<KnowledgeDocument | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const nav = useKnowledgeNav()
  // The detail page comes back here with a toast after deleting
  const navToast = useNavToast()
  const docs = useDocumentStore(searchParams.get('q') ?? '')
  const { rows, total } = docs
  const q = docs.query.trim()

  return (
    <KnowledgeLayout
      {...nav}
      section="documents"
      breadcrumb="Phiên bản trong kho"
      search={docs.query}
      onSearchChange={docs.setQuery}
    >
      <PageHeader
        title="Phiên bản trong kho"
        help="Mỗi lần cào hoặc upload tạo một phiên bản. Theo dõi phiên bản đang ở bước nào (chờ duyệt, đã index, lỗi index). Hiệu lực và quan hệ sửa đổi xem ở Văn bản pháp luật."
      />

      <div className="mt-8 flex flex-wrap items-end justify-between gap-4">
        <label className="flex flex-col gap-1.5 text-sm font-semibold">
          Trạng thái
          <select
            value={docs.status ?? ''}
            onChange={(e) => {
              docs.setStatus(e.target.value || null)
            }}
            className={selectCls}
          >
            <option value="">Tất cả</option>
            {Object.entries(STORE_STATUS).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          onClick={() => setUploadOpen(true)}
          className="btn btn-primary"
        >
          {t('actions.upload')}
        </button>
      </div>

      <DocumentsTable
        rows={rows}
        showStage
        linkTo={(d) => `/knowledge/documents/${d.id}`}
        loading={docs.isLoading}
        onDelete={setDeleting}
        caption={
          <span>
            <span className="num">{total}</span> văn bản
          </span>
        }
        empty={
          docs.error?.message ?? (
            <EmptyState
              title={t(q && total > 0 ? 'empty.search' : 'empty.documents')}
              actions={
                q && total > 0 ? (
                  <button
                    type="button"
                    onClick={() => docs.setQuery('')}
                    className="btn btn-secondary"
                  >
                    {t('actions.clearSearch')}
                  </button>
                ) : (
                  <Link
                    to="/knowledge/sources"
                    className="btn btn-secondary no-underline"
                  >
                    {t('actions.sources')}
                  </Link>
                )
              }
            />
          )
        }
      />
      {total > DOCUMENT_PAGE_SIZE && (
        <Pagination
          page={docs.page}
          pageSize={DOCUMENT_PAGE_SIZE}
          total={total}
          onPageChange={docs.setPage}
          label="Phiên bản trong kho"
        />
      )}
      <CollectionPanel />

      {uploadOpen && (
        <UploadDialog
          onClose={() => setUploadOpen(false)}
          onUpload={(file, meta, onProgress) =>
            docs.upload(file, meta, onProgress).then(() =>
              navigate('/knowledge/uploads', {
                state: { toast: `Đã tải lên ${file.name}` },
              })
            )
          }
        />
      )}
      {deleting && (
        <DeleteDocumentDialog
          number={deleting.number}
          onClose={() => setDeleting(null)}
          onConfirm={(reason) =>
            docs.remove(deleting.id, reason).then((vectors) => {
              setDeleting(null)
              setToast(`Đã xoá ${deleting.number} (${vectors} vector)`)
            })
          }
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
      {navToast.toast && (
        <Toast message={navToast.toast} onDone={navToast.clearToast} />
      )}
    </KnowledgeLayout>
  )
}
