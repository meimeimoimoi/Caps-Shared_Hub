import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  deleteDocument,
  getDocumentDetail,
  openDocumentFile,
  updateDocumentMetadata,
  retireDocument,
  retryDocument,
} from '../api/knowledgeApi'
import { knowledgeKeys } from '../api/queryKeys'
import type { MetadataInput } from '../types'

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
    openFile: () => openDocumentFile(documentId),
    updateMetadata: (input: MetadataInput) =>
      updateDocumentMetadata(documentId, input).then(refresh),
    // Lists hold the deleted row too, so drop every knowledge query
    remove: (reason: string) =>
      deleteDocument(documentId, reason).then((vectors) => {
        qc.removeQueries({ queryKey: knowledgeKeys.detail(documentId) })
        void qc.invalidateQueries({ queryKey: knowledgeKeys.all })
        return vectors
      }),
  }
}
