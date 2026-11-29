import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getKeywordSet,
  resetKeywordSet,
  saveKeywordSet,
} from '../api/sourcesApi'
import { sourcesKeys } from '../api/queryKeys'
import type { KeywordSet } from '../types'

export function useKeywordSet() {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: sourcesKeys.keywords,
    queryFn: ({ signal }) => getKeywordSet(signal),
  })
  const save = (set: KeywordSet) =>
    saveKeywordSet(set).then((saved) => {
      qc.setQueryData(sourcesKeys.keywords, saved)
      return saved
    })
  const reset = () =>
    resetKeywordSet().then((set) => {
      qc.setQueryData(sourcesKeys.keywords, set)
      return set
    })
  return { ...query, save, reset }
}
