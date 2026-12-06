import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { Toast } from '@/components/ui/feedback/toast'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { KpiCard } from '@/features/admin-analytics/components/KpiCard'
import { foldVietnamese } from '@/lib/utils'
import {
  deleteCollectionDocument,
  getCollectionDocuments,
  type CollectionDocument,
} from '../api/knowledgeApi'
import { knowledgeKeys } from '../api/queryKeys'
import {
  collectionLabel,
  ORPHAN_DELETE_DESCRIPTION,
  yearOf,
  docTypeOf,
  DOC_TYPE_ORDER,
} from '../constants'
import { DeleteDocumentDialog } from './DeleteDocumentDialog'

const linkCls = 'text-accent-text underline underline-offset-4'
const selectCls =
  'border-border-control rounded-control shadow-control bg-paper h-control border px-3 text-sm font-normal'

type MetaFilter = 'all' | 'linked' | 'orphan'

/** Documents that actually have vectors in Qdrant; ai-service may be offline, so the error stays inside this panel */
export function CollectionPanel({ query }: { query: string }) {
  const qc = useQueryClient()
  const [filter, setFilter] = useState<MetaFilter>('all')
  // 'all', 'none' (number without a year) or a year
  const [year, setYear] = useState('all')
  const [kind, setKind] = useState('all')
  const [deleting, setDeleting] = useState<CollectionDocument | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const collection = useQuery({
    queryKey: knowledgeKeys.collection(),
    queryFn: ({ signal }) => getCollectionDocuments(signal),
    retry: false,
  })
  const docs = collection.data
  const orphans = docs?.filter((d) => d.status === null).length
  const chunks = docs?.reduce((sum, d) => sum + d.chunkCount, 0)

  const years = [...new Set((docs ?? []).map(yearOf).filter(Boolean))]
    .sort()
    .reverse()
  const kinds = DOC_TYPE_ORDER.filter((k) =>
    (docs ?? []).some((d) => docTypeOf(d) === k)
  )
  const q = foldVietnamese(query.trim())
  const rows = (docs ?? []).filter(
    (d) =>
      (filter === 'all' || (filter === 'orphan') === (d.status === null)) &&
      (year === 'all' || yearOf(d) === (year === 'none' ? '' : year)) &&
      (kind === 'all' || docTypeOf(d) === kind) &&
      (!q ||
        foldVietnamese(d.title ?? '').includes(q) ||
        foldVietnamese(collectionLabel(d)).includes(q))
  )

  return (
    <>
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <KpiCard
          label="Văn bản trong collection"
          value={docs?.length}
          note="Có vector trong Qdrant"
          failed={!!collection.error}
        />
        <KpiCard
          label="Tổng số chunk"
          value={chunks}
          note="AI truy xuất theo từng chunk"
          failed={!!collection.error}
        />
        <KpiCard
          label="Không có metadata"
          value={orphans}
          note={orphans ? 'Không quản lý được ở kho' : 'Khớp với kho'}
          warn={!!orphans}
          failed={!!collection.error}
        />
      </div>

      <div className="mt-8 flex flex-wrap gap-4">
        <label className="flex w-fit flex-col gap-1.5 text-sm font-semibold">
          Metadata
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as MetaFilter)}
            className={selectCls}
          >
            <option value="all">Tất cả</option>
            <option value="linked">Có metadata trong kho</option>
            <option value="orphan">Không có metadata</option>
          </select>
        </label>
        <label className="flex w-fit flex-col gap-1.5 text-sm font-semibold">
          Năm
          <select
            value={year}
            onChange={(e) => setYear(e.target.value)}
            className={selectCls}
          >
            <option value="all">Tất cả</option>
            {years.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
            <option value="none">Không rõ năm</option>
          </select>
        </label>
        <label className="flex w-fit flex-col gap-1.5 text-sm font-semibold">
          Loại văn bản
          <select
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className={selectCls}
          >
            <option value="all">Tất cả</option>
            {kinds.map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </label>
      </div>

      <section className="paper mt-4 overflow-x-auto">
        {collection.isLoading ? (
          <p className="text-fg-muted p-4 text-sm">Đang tải…</p>
        ) : collection.error ? (
          <p className="text-danger p-4 text-sm" role="alert">
            Không đọc được collection: {collection.error.message}
          </p>
        ) : rows.length === 0 ? (
          <div className="p-4">
            <EmptyState title="Không có văn bản phù hợp" />
          </div>
        ) : (
          <>
            <div className="text-fg-muted px-4 py-3 text-sm">
              <span className="num">{rows.length}</span> văn bản
            </div>
            <table className="w-full min-w-200 table-fixed text-sm">
              <colgroup>
                <col className="w-52" />
                <col />
                <col className="w-20" />
              </colgroup>
              <thead className="bg-sunken text-fg-muted">
                <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
                  <th className="text-left">Số hiệu</th>
                  <th className="text-left">Văn bản</th>
                  <th>
                    <span className="sr-only">Thao tác</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr
                    key={d.knowledgeDocumentId}
                    className="border-border-subtle border-t align-top [&>td]:px-4 [&>td]:py-3"
                  >
                    <td className="num break-words">
                      <Link
                        to={`/knowledge/collection/${d.knowledgeDocumentId}`}
                        className={linkCls}
                      >
                        {collectionLabel(d)}
                      </Link>
                    </td>
                    <td>
                      <span className="line-clamp-2" title={d.title ?? ''}>
                        {d.title}
                      </span>
                    </td>
                    <td className="text-right">
                      {/* Vectors of a stored version are deleted with that version */}
                      {!d.status && (
                        <button
                          type="button"
                          onClick={() => setDeleting(d)}
                          aria-label={`Xoá ${collectionLabel(d)}`}
                          className="btn btn-press btn-secondary"
                        >
                          <Trash2 size={16} aria-hidden="true" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}
      </section>

      {deleting && (
        <DeleteDocumentDialog
          number={collectionLabel(deleting)}
          description={ORPHAN_DELETE_DESCRIPTION}
          onClose={() => setDeleting(null)}
          onConfirm={(reason) =>
            deleteCollectionDocument(deleting.knowledgeDocumentId, reason).then(
              async (vectors) => {
                setDeleting(null)
                setToast(
                  `Đã xoá ${collectionLabel(deleting)} (${vectors} vector)`
                )
                await qc.invalidateQueries({
                  queryKey: knowledgeKeys.collection(),
                })
              }
            )
          }
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </>
  )
}
