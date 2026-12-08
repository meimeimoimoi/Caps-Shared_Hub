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
  const query = useQuery({
    queryKey: [...all, owner, status, page],
    queryFn: ({ signal }) =>
      getBankAccountsForReview(status, owner, page, signal),
    // Keep the current page on screen while the next one loads
    placeholderData: keepPreviousData,
  })
  const names = useQuery({
    // Outside the list key, so a review does not reload every expert
    queryKey: ['private', 'admin', 'disputes-escrow', 'expert-names'],
    queryFn: ({ signal }) => getExpertNames(signal),
    enabled: owner === 'EXPERT',
  })
  const reload = <T>(call: Promise<T>) =>
    call.finally(() => qc.invalidateQueries({ queryKey: all }))
  return {
    ...query,
    names: names.data,
    users: users.data,
    status,
    setStatus: (s: string | null) => {
      setStatusState(s)
      setPage(1)
    },
    page,
    setPage,
    verify: (id: string) => reload(verifyBankAccount(id)),
    reject: (id: string, reason: string) =>
      reload(rejectBankAccount(id, reason)),
  }
}
