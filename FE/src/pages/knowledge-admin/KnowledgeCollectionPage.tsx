import { KNOWLEDGE_WORKSPACE_CLASS } from '../../features/knowledgeAdmin-review-approval/constants'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Upload } from 'lucide-react'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { Toast } from '@/components/ui/feedback/toast'
import { PageHeader } from '@/components/ui/layout/page-header'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { uploadDocument } from '../../features/knowledgeAdmin-review-approval/api/knowledgeApi'
import { knowledgeKeys } from '../../features/knowledgeAdmin-review-approval/api/queryKeys'
import { CollectionPanel } from '../../features/knowledgeAdmin-review-approval/components/CollectionPanel'
import { UploadDialog } from '../../features/knowledgeAdmin-review-approval/components/UploadDialog'
import type { UploadMeta } from '../../features/knowledgeAdmin-review-approval/types'

interface CollectionNavState {
  toast?: string
  openUpload?: boolean
  uploadMeta?: Partial<UploadMeta>
}

export default function KnowledgeCollectionPage() {
  const nav = useKnowledgeNav()
  const location = useLocation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [searchParams] = useSearchParams()
  const urlQuery = searchParams.get('q') ?? ''
  const [query, setQuery] = useState(urlQuery)
  const [syncedUrlQuery, setSyncedUrlQuery] = useState(urlQuery)
  if (syncedUrlQuery !== urlQuery) {
    setSyncedUrlQuery(urlQuery)
    setQuery(urlQuery)
  }

  const initialState = location.state as CollectionNavState | null
  const [toast, setToast] = useState<string | null>(initialState?.toast ?? null)
  const [uploadOpen, setUploadOpen] = useState(Boolean(initialState?.openUpload))
  const [uploadMeta, setUploadMeta] = useState<Partial<UploadMeta> | undefined>(
    initialState?.openUpload ? initialState.uploadMeta : undefined
  )
  const [consumedState, setConsumedState] = useState<unknown>(initialState)
  if (location.state && location.state !== consumedState) {
    const next = location.state as CollectionNavState
    setConsumedState(location.state)
    if (next.toast) setToast(next.toast)
    if (next.openUpload) {
      setUploadMeta(next.uploadMeta)
      setUploadOpen(true)
    }
  }

  // Clear location.state after reading toast and upload prefill in one place.
  useEffect(() => {
    if (location.state) {
      navigate(
        { pathname: location.pathname, search: location.search },
        { replace: true }
      )
    }
  }, [location.state, location.pathname, location.search, navigate])

  const closeUpload = () => {
    setUploadOpen(false)
    setUploadMeta(undefined)
  }

  return (
    <KnowledgeLayout
      {...nav}
      className={KNOWLEDGE_WORKSPACE_CLASS}
      section="collection"
      breadcrumb="Thu thập bằng AI"
    >
      <PageHeader
        className="border-border-subtle border-b pb-5 [&_h1]:font-sans [&_h1]:text-2xl [&_h1]:leading-tight [&_h1]:font-semibold sm:[&_h1]:text-[28px]"
        title="Thu thập bằng AI"
        help="Danh sách văn bản và các đoạn nội dung đang có trong dữ liệu tra cứu AI. Dữ liệu chưa liên kết là dữ liệu chưa có bản ghi phiên bản tương ứng trong kho văn bản."
        actions={
          <button
            type="button"
            onClick={() => {
              setUploadMeta(undefined)
              setUploadOpen(true)
            }}
            className="btn btn-press btn-primary"
          >
            <Upload size={16} aria-hidden="true" />
            Tải văn bản mới lên
          </button>
        }
      />
      <CollectionPanel query={query} onQueryChange={setQuery} />
      {uploadOpen && (
        <UploadDialog
          initialMeta={uploadMeta}
          onClose={closeUpload}
          onUpload={async (file, meta, onProgress) => {
            await uploadDocument(file, meta, onProgress)
            await qc.invalidateQueries({ queryKey: knowledgeKeys.all })
            setToast(`Đã tải lên ${file.name}`)
          }}
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </KnowledgeLayout>
  )
}
