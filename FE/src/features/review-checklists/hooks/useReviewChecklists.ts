import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getDocumentTypes,
  getReviewChecklists,
  publishChecklist,
  saveChecklistDraft,
  setExpertFields,
} from '../api/reviewChecklistApi'

const KEY = ['private', 'admin', 'review-checklists'] as const
const TEMPLATES = ['private', 'admin', 'checklist-templates'] as const

export function useReviewChecklists() {
  const qc = useQueryClient()
  // Also after a failure: the usual cause is another admin changing the same checklist.
  // Returning the promise keeps the mutation pending until the new rows are on screen.
  const onSettled = () => qc.invalidateQueries({ queryKey: KEY })
  return {
    query: useQuery({
      queryKey: KEY,
      queryFn: ({ signal }) => getReviewChecklists(signal),
    }),
    templates: useQuery({
      queryKey: TEMPLATES,
      queryFn: ({ signal }) => getDocumentTypes(signal),
    }),
    save: useMutation({ mutationFn: saveChecklistDraft, onSettled }),
    publish: useMutation({ mutationFn: publishChecklist, onSettled }),
    expertFields: useMutation({
      mutationFn: setExpertFields,
      onSettled: () => qc.invalidateQueries({ queryKey: TEMPLATES }),
    }),
  }
}
