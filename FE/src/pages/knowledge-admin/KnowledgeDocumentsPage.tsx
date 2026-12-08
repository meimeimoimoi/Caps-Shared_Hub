import { FilterX, Search, Upload } from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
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
  DOCUMENT_PAGE_SIZE,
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
      <PageHeader
        title="Phiên bản trong kho"
        help={`${total} phiên bản trong danh sách theo trạng thái đã chọn. Mỗi lần thu thập tự động hoặc tải lên tạo một phiên bản. Theo dõi tiến trình duyệt và lập chỉ mục tại đây. Tìm kiếm áp dụng cho trang hiện tại. Xem hiệu lực và quan hệ sửa đổi tại Văn bản pháp luật.`}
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

      <div className="mt-8 flex flex-wrap items-center gap-3">
        <label className="relative min-w-60 flex-1">
          <span className="sr-only">Tìm phiên bản trong kho</span>
          <Search
            size={18}
            aria-hidden="true"
            className="text-fg-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          <input
            type="search"
            value={docs.query}
            onChange={(event) => docs.setQuery(event.target.value)}
            placeholder="Tìm theo tên hoặc số hiệu văn bản"
            className="ui-search-input ui-list-search border-fg-muted/30 hover:border-fg-muted/60 focus:border-accent rounded-control bg-paper focus-visible:ring-accent/20 h-11 w-full border pr-3 pl-10 text-sm transition-colors focus-visible:ring-2 focus-visible:outline-none"
          />
        </label>
        <CustomSelect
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
          triggerClassName="rounded-control bg-paper border-fg-muted/30 hover:border-fg-muted/60 text-sm font-normal"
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
      </div>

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
      {total > DOCUMENT_PAGE_SIZE && (
        <Pagination
          page={docs.page}
          pageSize={DOCUMENT_PAGE_SIZE}
          total={total}
          onPageChange={docs.setPage}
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
    </KnowledgeLayout>
  )
}
