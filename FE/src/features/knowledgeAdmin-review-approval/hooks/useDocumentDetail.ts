import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getDocumentDetail,
  retireDocument,
  retryDocument,
} from '../api/knowledgeApi'
import { knowledgeKeys } from '../api/queryKeys'

export function useDocumentDetail(documentId: string) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: knowledgeKeys.detail(documentId),
    queryFn: ({ signal }) => getDocumentDetail(documentId, signal),
  })
  const refresh = () =>
    qc.invalidateQueries({ queryKey: knowledgeKeys.detail(documentId) })
  return {
    ...query,
    retire: (reason: string) =>
      retireDocument(documentId, reason).then(refresh),
    // A failed retry still changes the retry count and last error, so refresh either way
    retry: (effectiveFrom?: string) =>
      retryDocument(documentId, effectiveFrom).finally(refresh),
  }
}
