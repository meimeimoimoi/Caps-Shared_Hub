import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useSortState } from '@/hooks/useTableSort'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { getUsers } from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import { useState } from 'react'
import {
  keepPreviousData,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import {
  type BankAccountOwner,
  getBankAccountsForReview,
  getExpertNames,
  rejectBankAccount,
  type ReviewBankAccount,
  type ReviewBankAccountPage,
  reviewedPage,
  verifyBankAccount,
} from '../api/bankReviewApi'

const all = ['private', 'admin', 'disputes-escrow', 'bank-review'] as const

/** One owner's bank accounts, waiting for staff review first, one page at a time; experts come with their registered names */
export function useBankReview(owner: BankAccountOwner) {
  const qc = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const users = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
    enabled: hasAnyPermission(user, [Permission.UserManage]),
  })
  const [status, setStatusState] = useState<string | null>('UNVERIFIED')
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const ordering = useSortState({ key: 'createdAt', direction: 'desc' })
  const query = useQuery({
    queryKey: [...all, owner, status, page, pageSize, ordering.sort],
    queryFn: ({ signal }) =>
      getBankAccountsForReview(
        status,
        owner,
        page,
        signal,
        pageSize,
        ordering.sort
      ),
    // Keep the current page on screen while the next one loads
    placeholderData: keepPreviousData,
  })
  const names = useQuery({
    // Outside the list key, so a review does not reload every expert
    queryKey: ['private', 'admin', 'disputes-escrow', 'expert-names'],
    queryFn: ({ signal }) => getExpertNames(signal),
    enabled: owner === 'EXPERT',
  })
  // Each read of the list needs a fresh passkey, so a review updates the cached pages instead of reading them
  // again; a cancelled second prompt used to leave the reviewed row on screen, open to a second review
  const reload = async (call: Promise<ReviewBankAccount>) => {
    const account = await call
    for (const [key, data] of qc.getQueriesData<ReviewBankAccountPage>({
      queryKey: [...all, owner],
    })) {
      if (data)
        qc.setQueryData(
          key,
          reviewedPage(
            data,
            (key[all.length + 1] as string | null) ?? null,
            account
          )
        )
    }
    return account
  }
  return {
    ...query,
    sort: ordering.sort,
    onSort: (key: string) => {
      ordering.onSort(key)
      setPage(1)
    },
    names: names.data,
    users: users.data,
    status,
    setStatus: (s: string | null) => {
      setStatusState(s)
      setPage(1)
    },
    page,
    setPage,
    pageSize,
    setPageSize: (size: number) => {
      setPageSize(size)
      setPage(1)
    },
    verify: (id: string) => reload(verifyBankAccount(id)),
    reject: (id: string, reason: string) =>
      reload(rejectBankAccount(id, reason)),
  }
}
