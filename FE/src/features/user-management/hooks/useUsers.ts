import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { foldVietnamese, paginate } from '@/lib/utils'
import { useAccount } from '@/features/auth'
import {
  cancelScheduledLock,
  getOpenCases,
  getUsers,
  sendPasswordReset,
  setUserLocked,
} from '../api/usersApi'
import { usersKeys } from '../api/queryKeys'
import { ALL, displayStatus } from '../constants'
import type { ManagedUser, UserRole } from '../types'

/** The account's open review cases, read only while the lock dialog is open. */
export function useOpenCases(id: string, enabled: boolean) {
  return useQuery({
    queryKey: usersKeys.openCases(id),
    queryFn: ({ signal }) => getOpenCases(id, signal),
    enabled,
  })
}

/** Filter users by role, status, name or email before paginating. */
export function useUsers() {
  const qc = useQueryClient()
  const me = useAccount('admin')
  const [role, setRoleState] = useState<UserRole | typeof ALL>(ALL)
  const [status, setStatusState] = useState<ManagedUser['status'] | typeof ALL>(
    ALL
  )
  const [query, setQueryState] = useState('')
  const [page, setPage] = useState(0)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  // Links from other pages open one account directly: ?user=<id>
  const [params] = useSearchParams()
  const [selectedId, setSelectedId] = useState<string | null>(
    params.get('user')
  )
  const {
    data: users = [],
    isLoading,
    isFetching,
    refetch,
    error,
  } = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
  })
  const refresh = () => qc.invalidateQueries({ queryKey: usersKeys.all })

  const q = foldVietnamese(query.trim())
  const rows = users.filter(
    (u) =>
      (role === ALL || (u.roles ?? [u.role]).includes(role)) &&
      (status === ALL || displayStatus(u) === status) &&
      (!q ||
        foldVietnamese(u.name).includes(q) ||
        foldVietnamese(u.email).includes(q))
  )

  // Reset to the first page when filters change.
  const resetting =
    <T>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setPage(0)
    }

  const tableSort = useTableSort(
    rows,
    {
      name: (u) => u.name,
      email: (u) => u.email,
      status: (u) => ['PENDING_VERIFICATION', 'ACTIVE', 'LOCK_SCHEDULED', 'LOCKED'].indexOf(displayStatus(u)),
      phone: (u) => u.phone,
      createdAt: (u) => Date.parse(u.createdAt),
    },
    { key: 'createdAt', direction: 'desc' }
  )

  return {
    sort: tableSort.sort,
    onSort: (key: string) => {
      tableSort.onSort(key)
      setPage(0)
    },
    isLoading,
    isFetching,
    refetch,
    error,
    /** Email tài khoản đang đăng nhập: không cho tự khóa chính mình */
    myEmail: me.email,
    selected: users.find((u) => u.id === selectedId) ?? null,
    select: setSelectedId,
    role,
    setRole: resetting(setRoleState),
    status,
    setStatus: resetting(setStatusState),
    query,
    setQuery: resetting(setQueryState),
    paged: paginate(tableSort.rows, page, pageSize),
    setPage: (value: number) => setPage(value - 1),
    setPageSize: (size: number) => {
      setPageSize(size)
      setPage(0)
    },
    prev: () => setPage((p) => p - 1),
    next: () => setPage((p) => p + 1),
    setLocked: (
      id: string,
      locked: boolean,
      reason: string,
      immediate: boolean
    ) => setUserLocked(id, locked, reason, me.name, immediate).then(refresh),
    cancelLock: (id: string) => cancelScheduledLock(id).then(refresh),
    sendReset: (id: string, reason: string) =>
      sendPasswordReset(id, reason, me.name).then(refresh),
  }
}
