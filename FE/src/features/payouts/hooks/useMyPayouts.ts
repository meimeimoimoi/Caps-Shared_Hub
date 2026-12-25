import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import type { TableSort } from '@/lib/table-sort'
import { useState } from 'react'
import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { getMyPayouts } from '../api/payoutsApi'

export function useMyPayouts(enabled = true) {
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [sort, setSort] = useState<TableSort>({ key: 'createdAt', direction: 'desc' })
  const onSort = (key: string) => {
    setSort((current) => ({ key, direction: current.key === key && current.direction === 'asc' ? 'desc' : 'asc' }))
    setPage(1)
  }
  const query = useQuery({
    enabled,
    queryKey: ['private', 'expert', 'payouts', page, sort, pageSize],
    queryFn: ({ signal }) => getMyPayouts(page, signal, sort, pageSize),
    // Keep the current page on screen while the next one loads
    placeholderData: keepPreviousData,
  })
  return {
    data: query.data,
    isLoading: query.isLoading,
    error: query.error,
    page,
    setPage,
    pageSize,
    setPageSize: (size: number) => {setPageSize(size);setPage(1)},
    sort,
    onSort,
  }
}
