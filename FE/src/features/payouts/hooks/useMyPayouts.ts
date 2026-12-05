import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getMyPayouts } from '../api/payoutsApi'

export function useMyPayouts() {
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['private', 'expert', 'payouts', page],
    queryFn: ({ signal }) => getMyPayouts(page, signal),
    // Keep the current page on screen while the next one loads
    placeholderData: keepPreviousData,
  })
  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    page,
    setPage,
  }
}
