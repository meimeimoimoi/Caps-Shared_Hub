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
  const q = foldVietnamese(query.trim())
  // ponytail: ingestion has no ?q=, so a search reads the newest 100 versions (the API maximum) and
  // filters them here; move to the API once the store outgrows that
  const [from, size] = q ? [1, 100] : [page, pageSize]
  const documents = useQuery({
    queryKey: [...knowledgeKeys.all, 'store', status, from, size],
    queryFn: ({ signal }) => getDocumentPage(status, from, signal, size),
  })
  const refreshAll = () => qc.invalidateQueries({ queryKey: knowledgeKeys.all })

  const items = documents.data?.items ?? []
  const matches = items.filter(
    (d) =>
      foldVietnamese(d.title).includes(q) ||
      foldVietnamese(d.number).includes(q)
  )

  return {
    query,
    setQuery: (next: string) => {
      setQuery(next)
      setPage(1)
    },
    status,
    setStatus: (next: string | null) => {
      setStatusState(next)
      setPage(1)
    },
    page,
    setPage,
    pageSize,
    setPageSize: (size: number) => {setPageSize(size);setPage(1)},
    total: q ? matches.length : (documents.data?.total ?? 0),
    rows: q ? matches.slice((page - 1) * pageSize, page * pageSize) : items,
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
