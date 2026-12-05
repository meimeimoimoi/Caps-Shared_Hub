import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { foldVietnamese, paginate } from '@/lib/utils'
import { useAccount } from '@/features/auth'
import {
  getEscrows,
  markRefunded,
  refundEscrow,
  releaseEscrow,
  retryPayout,
} from '../api/disputesApi'
import { disputesKeys } from '../api/queryKeys'
import { caseCode } from '@/features/review-case/mapper'
import type { Escrow } from '../types'

export const ALL = 'ALL'

/** Filter escrows by status and search before paginating. */
export function useEscrows(enabled = true) {
  const qc = useQueryClient()
  const { name } = useAccount('admin')
  const [status, setStatusState] = useState<Escrow['status'] | typeof ALL>(ALL)
  const [query, setQueryState] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(10)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const query$ = useQuery({
    queryKey: disputesKeys.escrows(),
    queryFn: ({ signal }) => getEscrows(signal),
    enabled,
  })
  const all = query$.data ?? []

  const q = foldVietnamese(query.trim())
  const matching = all
    .filter(
      (e) =>
        !q ||
        [e.caseId, caseCode(e.caseId), e.client, e.expert, e.payosRef].some((v) =>
          foldVietnamese(v).includes(q)
        )
    )
    .sort((a, b) => b.paidAt.localeCompare(a.paidAt)) // Most recent payments first.
  const rows = matching.filter((e) => status === ALL || e.status === status)

  const tableSort = useTableSort(
    rows,
    {
      caseId: (e) => e.caseId,
      client: (e) => e.client,
      expert: (e) => e.expert,
      amount: (e) => e.amount,
      nextAt: (e) => Date.parse(e.nextAt),
      paidAt: (e) => Date.parse(e.paidAt),
    },
    { key: 'paidAt', direction: 'desc' }
  )

  return {
    sort: tableSort.sort,
    onSort: (key: string) => {
      tableSort.onSort(key)
      setPage(0)
    },
    isLoading: query$.isLoading,
    error: query$.error,
    /** Đã áp dụng tìm kiếm nhưng chưa lọc trạng thái: dùng cho ô tổng theo trạng thái */
    matching,
    /** Đã áp dụng cả tìm kiếm và lọc: dùng cho bảng và file đối soát */
    rows: tableSort.rows,
    status,
    setStatus: (s: Escrow['status'] | typeof ALL) => {
      setStatusState(s)
      setPage(0)
    },
    query,
    setQuery: (v: string) => {
      setQueryState(v)
      setPage(0)
    },
    paged: paginate(tableSort.rows, page, pageSize),
    setPage: (value: number) => setPage(value - 1),
    setPageSize: (size: number) => {
      setPageSize(size)
      setPage(0)
    },
    prev: () => setPage((p) => p - 1),
    next: () => setPage((p) => p + 1),
    selected: all.find((e) => e.caseId === selectedId) ?? null,
    select: setSelectedId,
    // Bảng, dashboard và chuông cùng đổi khi khoản lỗi được chi trả lại
    retryPayout: (caseId: string) =>
      retryPayout(caseId, name).then(() =>
        qc.invalidateQueries({ queryKey: disputesKeys.all })
      ),
    markRefunded: (caseId: string, ref: string) =>
      markRefunded(caseId, ref, name).then(() =>
        qc.invalidateQueries({ queryKey: disputesKeys.all })
      ),
    /** Billing release: the expert gets the escrow minus the platform fee */
    release: (caseId: string, expertUserId: string, platformFeePct: number) =>
      releaseEscrow(caseId, expertUserId, platformFeePct).then(() =>
        qc.invalidateQueries({ queryKey: disputesKeys.all })
      ),
    /** Billing refund: the held credits go back to the payer */
    refund: (caseId: string) =>
      refundEscrow(caseId).then(() =>
        qc.invalidateQueries({ queryKey: disputesKeys.all })
      ),
  }
}
