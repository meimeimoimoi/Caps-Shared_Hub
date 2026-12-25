import { useQuery } from '@tanstack/react-query'
import { isExpertDemo } from '@/lib/expert-data-source'
import { getDocumentTypes } from '@/features/review-checklists/api/reviewChecklistApi'

/** The document type catalog, public like the marketplace; undefined until loaded and in the demo. */
export function useDocumentTypes() {
  return useQuery({
    queryKey: ['public', 'marketplace-document-types'],
    queryFn: ({ signal }) => getDocumentTypes(signal),
    enabled: !isExpertDemo,
  }).data
}
