import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { getCollectionDocuments } from '../api/knowledgeApi'
import { knowledgeKeys } from '../api/queryKeys'
import { STORE_STATUS } from '../constants'

const linkCls = 'text-accent-text underline underline-offset-4'

/** Documents that actually have vectors in Qdrant; fetched only when opened, since ai-service may be offline */
export function CollectionPanel() {
  const [open, setOpen] = useState(false)
  const collection = useQuery({
    queryKey: knowledgeKeys.collection(),
    queryFn: ({ signal }) => getCollectionDocuments(signal),
    enabled: open,
    retry: false,
  })
  const docs = collection.data ?? []
  const orphans = docs.filter((d) => d.status === null).length

  return (
    <details
      className="paper mt-8"
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="cursor-pointer px-4 py-3 text-sm font-semibold">
        Văn bản trong collection AI (Qdrant)
      </summary>
      {collection.isLoading ? (
        <p className="text-fg-muted px-4 pb-4 text-sm">Đang tải…</p>
      ) : collection.error ? (
        <p className="text-danger px-4 pb-4 text-sm" role="alert">
          Không đọc được collection: {collection.error.message}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <div className="text-fg-muted px-4 pb-3 text-sm">
            <span className="num">{docs.length}</span> văn bản,{' '}
            <span className="num">{orphans}</span> không có metadata trong kho
          </div>
          <table className="w-full min-w-160 text-sm">
            <thead className="bg-sunken text-fg-muted">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold">
                <th className="text-left">Số hiệu</th>
                <th className="text-left">Văn bản</th>
                <th className="text-left">Trạng thái trong kho</th>
                <th className="text-right">Số chunk</th>
              </tr>
            </thead>
            <tbody>
              {docs.map((d) => (
                <tr
                  key={d.knowledgeDocumentId}
                  className="border-border-subtle border-t [&>td]:px-4 [&>td]:py-2"
                >
                  <td className="num whitespace-nowrap">
                    {d.status ? (
                      <Link
                        to={`/knowledge/documents/${d.knowledgeDocumentId}`}
                        className={linkCls}
                      >
                        {d.documentNumber ?? d.knowledgeDocumentId}
                      </Link>
                    ) : (
                      (d.documentNumber ?? d.knowledgeDocumentId)
                    )}
                  </td>
                  <td>{d.title}</td>
                  <td className="whitespace-nowrap">
                    {d.status ? (
                      (STORE_STATUS[d.status] ?? d.status)
                    ) : (
                      <span className="text-danger font-semibold">
                        Không có metadata
                      </span>
                    )}
                  </td>
                  <td className="num text-right">{d.chunkCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  )
}
