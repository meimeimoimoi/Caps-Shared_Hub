import { useQuery } from '@tanstack/react-query'
import { isExpertDemo } from '@/lib/expert-data-source'
import { useAuthStore } from '@/features/auth/store/authStore'
import { getDocumentTypes } from '@/features/review-checklists/api/reviewChecklistApi'

/** The document type catalog; the template library needs a session, so a guest gets undefined. */
export function useDocumentTypes() {
  const signedIn = useAuthStore((s) => s.isAuthenticated)
  return useQuery({
    queryKey: ['private', 'marketplace-document-types'],
    queryFn: ({ signal }) => getDocumentTypes(signal),
    enabled: signedIn && !isExpertDemo,
  }).data
}
