import { ListSearchInput, ListFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { FilterX, Upload } from 'lucide-react'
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
import { UploadDialog } from '../../features/knowledgeAdmin-review-approval/components/UploadDialog'
import { useDocumentStore } from '../../features/knowledgeAdmin-review-approval/hooks/useDocumentStore'
import {
  STORE_STATUS,
} from '../../features/knowledgeAdmin-review-approval/constants'
import type { KnowledgeDocument } from '../../features/knowledgeAdmin-review-approval/types'
import { PageHeader } from '@/components/ui/layout/page-header'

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
    >
      <div className="tabular-nums [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]! [&_h2]:font-sans">
        <PageHeader
          title="Phiên bản trong kho"
          badge={
            !docs.isLoading && !docs.error ? (
              <span className="bg-accent-soft text-accent-text rounded-lg px-3 py-1.5 text-sm font-semibold">
                {total} phiên bản
              </span>
            ) : undefined
          }
          help={`${total} phiên bản trong danh sách theo trạng thái đã chọn. Mỗi lần thu thập tự động hoặc tải lên tạo một phiên bản. Theo dõi tiến trình duyệt và lập chỉ mục tại đây. Tìm kiếm áp dụng cho 100 phiên bản mới nhất. Xem hiệu lực và quan hệ sửa đổi tại Văn bản pháp luật.`}
          actions={
            <button
              type="button"
              onClick={() => setUploadOpen(true)}
              className="btn btn-press btn-primary"
            >
              <Upload size={16} aria-hidden="true" />
              {t('actions.upload')}
            </button>
          }
        />

        <ListToolbar className="mt-6 mb-5">
          <ListSearchInput label="Tìm phiên bản trong kho" className="min-w-60 flex-1"
              value={docs.query}
              onChange={(event) => docs.setQuery(event.target.value)}
              placeholder="Tìm theo tên hoặc số hiệu văn bản"
             />
          <ListFilter
            label="Trạng thái"
            value={docs.status ?? ''}
            onChange={(value) => docs.setStatus(value || null)}
            options={[
              { value: '', label: 'Tất cả trạng thái' },
              ...Object.entries(STORE_STATUS).map(([value, label]) => ({
                value,
                label,
              })),
            ]}
            className="w-full sm:w-56 [&>span:first-child]:sr-only"
          />
          {(q || docs.status) && (
            <button
              type="button"
              onClick={() => {
                docs.setQuery('')
                docs.setStatus(null)
              }}
              aria-label="Xóa bộ lọc"
              title="Xóa bộ lọc"
              className="text-fg-muted hover:text-accent-text hover:bg-accent-soft focus-visible:outline-accent rounded-control inline-flex size-11 shrink-0 items-center justify-center transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              <FilterX size={19} aria-hidden="true" />
            </button>
          )}
        </ListToolbar>

        <DocumentsTable
          rows={rows}
          showStage
          queueView
          linkTo={(d) => `/knowledge/documents/${d.id}`}
          loading={docs.isLoading}
          onDelete={setDeleting}
          caption={false}
          empty={
            docs.error?.message ?? (
              <EmptyState
                appearance="accent"
                title={
                  q || docs.status
                    ? 'Không có văn bản phù hợp với bộ lọc'
                    : t('empty.documents')
                }
                actions={
                  q || docs.status ? (
                    <button
                      type="button"
                      onClick={() => {
                        docs.setQuery('')
                        docs.setStatus(null)
                      }}
                      className="btn btn-secondary"
                    >
                      Xóa bộ lọc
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
        {total > 0 && (
          <Pagination
            page={docs.page}
            pageSize={docs.pageSize}
            total={total}
            onPageChange={docs.setPage}
            onPageSizeChange={docs.setPageSize}
            label="Phiên bản trong kho"
          />
        )}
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
                setToast(`Đã xoá ${deleting.number} (${vectors} mục chỉ mục)`)
              })
            }
          />
        )}
        {toast && <Toast message={toast} onDone={() => setToast(null)} />}
        {navToast.toast && (
          <Toast message={navToast.toast} onDone={navToast.clearToast} />
        )}
      </div>
    </KnowledgeLayout>
  )
}
