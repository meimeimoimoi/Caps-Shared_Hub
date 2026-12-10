import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { foldVietnamese } from '@/lib/utils'
import {
  deleteDocument,
  getDocumentPage,
  uploadDocument,
} from '../api/knowledgeApi'
import { knowledgeKeys } from '../api/queryKeys'

/** Every document version in the store, one server page and one status at a time */
export function useDocumentStore(initialQuery = '') {
  const qc = useQueryClient()
  const [query, setQuery] = useState(initialQuery)
  const [status, setStatusState] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const documents = useQuery({
    queryKey: [...knowledgeKeys.all, 'store', status, page, pageSize],
    queryFn: ({ signal }) => getDocumentPage(status, page, signal, pageSize),
  })
  const refreshAll = () => qc.invalidateQueries({ queryKey: knowledgeKeys.all })

  // shortcut: search filters the loaded page only; move to an API ?q= once ingestion has one
  const q = foldVietnamese(query.trim())
  const rows = (documents.data?.items ?? []).filter(
    (d) =>
      !q ||
      foldVietnamese(d.title).includes(q) ||
      foldVietnamese(d.number).includes(q)
  )

  return {
    query,
    setQuery,
    status,
    setStatus: (next: string | null) => {
      setStatusState(next)
      setPage(1)
    },
    page,
    setPage,
    pageSize,
    setPageSize: (size: number) => {setPageSize(size);setPage(1)},
    total: documents.data?.total ?? 0,
    rows,
    isLoading: documents.isLoading,
    error: documents.error,
    upload: async (...args: Parameters<typeof uploadDocument>) => {
      await uploadDocument(...args)
      await refreshAll()
    },
    /** Resolves with the number of vectors removed */
    remove: async (documentId: string, reason: string) => {
      const vectors = await deleteDocument(documentId, reason)
      await refreshAll()
      return vectors
    },
  }
}
