import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  getCollectionOverview,
  runCollectionNow,
  saveSchedule,
  saveSource,
} from '../api/sourcesApi'
import { sourcesKeys } from '../api/queryKeys'
import type { Frequency } from '../constants'
import type { RunInput, SourceInput } from '../types'

export function useCollection() {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: sourcesKeys.overview,
    queryFn: ({ signal }) => getCollectionOverview(signal),
    // Follow a running crawl until the worker reports its result
    refetchInterval: (q) =>
      q.state.data?.runs.some((r) => r.status === 'RUNNING') ? 5000 : false,
  })
  const refresh = () => qc.invalidateQueries({ queryKey: sourcesKeys.overview })

  return {
    data: query.data,
    refetch: query.refetch,
    isLoading: query.isLoading,
    error: query.error,
    saveSchedule: (f: Frequency) => saveSchedule(f).then(refresh),
    runNow: (input: RunInput) => runCollectionNow(input).then(refresh),
    saveSource: (input: SourceInput, id?: string) =>
      saveSource(input, id).then(refresh),
  }
}
