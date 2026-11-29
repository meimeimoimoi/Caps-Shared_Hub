import { useQuery, useQueryClient } from '@tanstack/react-query'
import { cancelCrawlJob, getCrawlJob } from '../api/sourcesApi'
import { sourcesKeys } from '../api/queryKeys'

export function useCrawlRun(id: string) {
  const qc = useQueryClient()
  const query = useQuery({
    queryKey: sourcesKeys.run(id),
    queryFn: ({ signal }) => getCrawlJob(id, signal),
    enabled: !!id,
    // Follow the worker's milestones until the run finishes
    refetchInterval: (q) => (q.state.data?.status === 'RUNNING' ? 3000 : false),
  })
  const cancel = () =>
    cancelCrawlJob(id).then((job) => {
      qc.setQueryData(sourcesKeys.run(id), job)
      return qc.invalidateQueries({ queryKey: sourcesKeys.overview })
    })
  return { ...query, cancel }
}
