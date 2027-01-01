import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { getExpertNames } from '../api/bankReviewApi'
import { getDisputes } from '../api/disputesApi'
import { disputesKeys } from '../api/queryKeys'
import {
  confirmManualPayout,
  failManualPayout,
  getPayoutRecipients,
  getPayouts,
  getPayoutSummary,
  holdPayout,
  refreshPayout,
  releasePayout,
  transferPayout,
  type PayoutFilters,
} from '../api/payoutsApi'

const all = ['private', 'admin', 'disputes-escrow', 'payouts'] as const

/** Payout list filtered on the server, one page at a time, with the deadline banner */
export function usePayouts() {
  const qc = useQueryClient()
  // Links from other pages (an expert report) open the table on one expert: ?recipient=<user id>
  const [params] = useSearchParams()
  const [filters, setFiltersState] = useState<PayoutFilters>({
    status: null,
    recipientUserId: params.get('recipient') || undefined,
  })
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const query = useQuery({
    queryKey: [...all, filters, page, pageSize],
    queryFn: ({ signal }) => getPayouts(filters, page, signal, pageSize),
    // Keep the current page on screen while the next one loads
    placeholderData: keepPreviousData,
  })
  // Only people with payouts, for the recipient filter; refreshed with the list
  const recipients = useQuery({
    queryKey: [...all, 'recipients'],
    queryFn: ({ signal }) => getPayoutRecipients(signal),
  })
  const summary = useQuery({
    queryKey: [...all, 'summary'],
    queryFn: ({ signal }) => getPayoutSummary(signal),
  })
  const names = useQuery({
    // Shared with the bank account review, outside the payout key
    queryKey: ['private', 'admin', 'disputes-escrow', 'expert-names'],
    queryFn: ({ signal }) => getExpertNames(signal),
  })
  // Open and closed disputes (the id is the review case): flags payouts of a disputed case
  const disputes = useQuery({
    queryKey: disputesKeys.disputes(),
    queryFn: ({ signal }) => getDisputes(signal),
  })
  // A failed call may still have moved the payout (e.g. to PROCESSING), so reload either way
  const reload = <T>(call: Promise<T>) =>
    call.finally(() => qc.invalidateQueries({ queryKey: all }))
  return {
    ...query,
    refreshList: () => qc.invalidateQueries({ queryKey: all }),
    filters,
    setFilters: (next: Partial<PayoutFilters>) => {
      setFiltersState((f) => ({ ...f, ...next }))
      setPage(1)
    },
    summary: summary.data,
    summaryError: summary.error,
    summaryFetching: summary.isFetching,
    summaryLoading: summary.isLoading,
    names: names.data,
    recipients: recipients.data,
    disputedCases: new Set((disputes.data ?? []).map((d) => d.id)),
    page,
    setPage,
    pageSize,
    setPageSize: (size: number) => {
      setPageSize(size)
      setPage(1)
    },
    transfer: (id: string) => reload(transferPayout(id)),
    refresh: (id: string) => reload(refreshPayout(id)),
    hold: (id: string, reason: string, days: number, ground?: string) =>
      reload(holdPayout(id, reason, days, ground)),
    release: (id: string, note: string) => reload(releasePayout(id, note)),
    confirmManual: (
      id: string,
      bankRef: string,
      amount: number,
      at: string,
      bankAccountId?: string
    ) => reload(confirmManualPayout(id, bankRef, amount, at, bankAccountId)),
    failManual: (id: string, reason: string) =>
      reload(failManualPayout(id, reason)),
  }
}
