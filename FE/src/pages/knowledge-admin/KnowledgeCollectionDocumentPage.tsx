import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { collectionErrorMessage } from '@/features/knowledgeAdmin-review-approval/utils/collectionError'
import { PageHeader } from '@/components/ui/layout/page-header'
import {
  deleteCollectionDocument,
  getCollectionChunks,
  getCollectionDocuments,
  type CollectionChunk,
} from '../../features/knowledgeAdmin-review-approval/api/knowledgeApi'
import { knowledgeKeys } from '../../features/knowledgeAdmin-review-approval/api/queryKeys'
import { DeleteDocumentDialog } from '../../features/knowledgeAdmin-review-approval/components/DeleteDocumentDialog'
import {
  collectionLabel,
  ORPHAN_DELETE_DESCRIPTION,
  STORE_STATUS,
} from '../../features/knowledgeAdmin-review-approval/constants'

// Payload labels already carry their prefix ("Điều 5", "Khoản 1", "Điểm a")
const chunkLabel = (c: CollectionChunk) =>
  [c.article, c.clause, c.point].filter(Boolean).join(', ') ||
  'Không gắn điều khoản'

export default function KnowledgeCollectionDocumentPage() {
  const { id = '' } = useParams()
  const nav = useKnowledgeNav()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [deleting, setDeleting] = useState(false)
  // Same cached list as the collection page, so the header needs no extra call
  const collection = useQuery({
    queryKey: knowledgeKeys.collection(),
    queryFn: ({ signal }) => getCollectionDocuments(signal),
    retry: false,
  })
  const chunks = useQuery({
    queryKey: knowledgeKeys.collectionChunks(id),
    queryFn: ({ signal }) => getCollectionChunks(id, signal),
    retry: false,
  })
  const doc = collection.data?.find((d) => d.knowledgeDocumentId === id)
  const label = doc ? collectionLabel(doc) : id

  return (
    <KnowledgeLayout
      {...nav}
      section="collection"
      breadcrumb={
        <>
          <Link to="/knowledge/collection">Thu thập bằng AI</Link>{' '}
          <span aria-hidden="true">/</span>{' '}
          <span className="text-fg-strong num" aria-current="page">
            {label}
          </span>
        </>
      }
    >
      <PageHeader
        title={label}
        actions={
          doc && !doc.status ? (
            <button
              type="button"
              onClick={() => setDeleting(true)}
              className="btn btn-press bg-danger text-paper"
            >
              Xóa khỏi dữ liệu AI
            </button>
          ) : undefined
        }
      />
      {doc && (
        <p className="mt-2 text-sm">
          {doc.title}
          {' · '}
          {doc.status ? (
            <Link
              to={`/knowledge/documents/${id}`}
              className="text-accent-text underline underline-offset-4"
            >
              {STORE_STATUS[doc.status] ?? doc.status}
            </Link>
          ) : (
            <span className="text-danger font-semibold">
              Chưa liên kết với kho
            </span>
          )}
        </p>
      )}

      <section className="paper mt-8">
        {chunks.isLoading ? (
          <p className="text-fg-muted p-4 text-sm">Đang tải…</p>
        ) : chunks.error ? (
          <p className="text-danger p-4 text-sm" role="alert">
            Không tải được đoạn nội dung. {collectionErrorMessage(chunks.error)}
          </p>
        ) : (
          <>
            <div className="text-fg-muted px-4 py-3 text-sm">
              <span className="num">{chunks.data?.length ?? 0}</span> đoạn nội
              dung
            </div>
            <ol>
              {chunks.data?.map((c, i) => (
                <li
                  key={c.chunkIndex ?? i}
                  className="border-border-subtle border-t px-4 py-3"
                >
                  <div className="text-fg-muted text-xs font-semibold">
                    #<span className="num">{c.chunkIndex ?? i}</span> ·{' '}
                    {chunkLabel(c)}
                  </div>
                  <p className="mt-1 text-sm whitespace-pre-wrap">
                    {c.textContent}
                  </p>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>

      {deleting && (
        <DeleteDocumentDialog
          number={label}
          description={ORPHAN_DELETE_DESCRIPTION}
          onClose={() => setDeleting(false)}
          onConfirm={(reason) =>
            deleteCollectionDocument(id, reason).then(async (vectors) => {
              await qc.invalidateQueries({
                queryKey: knowledgeKeys.collection(),
              })
              navigate('/knowledge/collection', {
                state: { toast: `Đã xoá ${label} (${vectors} mục dữ liệu)` },
              })
            })
          }
        />
      )}
    </KnowledgeLayout>
  )
}
