import { api } from '@/lib/api-client'
import { isExpertDemo } from '@/lib/expert-data-source'
import type { ManagedUser } from '../types'

// Keep demo mutations isolated from the live account directory.
const fixtures = () => import('./fixtures')
const BASE = '/api/v1/admin/users'
const PAGE_SIZE = 100

interface DirectoryUser {
  id: string
  fullName: string
  email: string
  phone?: string | null
  roles: string[]
  status: 'ACTIVE' | 'PENDING_VERIFICATION' | 'SUSPENDED'
  createdAt: string
  lastSignInAt: string | null
  suspendedReason: string | null
  suspendedAt?: string | null
  suspendScheduledAt?: string | null
  appealText?: string | null
  appealedAt?: string | null
  appealReply?: string | null
  appealAnsweredAt?: string | null
}

interface DirectoryPage {
  data: { items: DirectoryUser[]; total: number }
}

const roleCodes = {
  USER: 'CLIENT',
  EXPERT: 'EXPERT',
  AUTHOR_REVIEWER: 'REVIEWER',
  KNOWLEDGE_ADMIN: 'KNOWLEDGE_ADMIN',
  SYSTEM_ADMIN: 'SYSTEM_ADMIN',
} as const

function toManagedUser(user: DirectoryUser): ManagedUser {
  const roles = Object.entries(roleCodes)
    .filter(([code]) => user.roles.includes(code))
    .map(([, role]) => role)

  return {
    id: user.id,
    name: user.fullName,
    email: user.email,
    phone: user.phone ?? null,
    role: roles.at(-1) ?? 'CLIENT',
    roles,
    status: user.status === 'SUSPENDED' ? 'LOCKED' : user.status,
    createdAt: user.createdAt,
    lastLoginAt: user.lastSignInAt,
    lockReason: user.suspendedReason ?? undefined,
    appeal: user.appealText ?? undefined,
    appealedAt: user.appealedAt ?? undefined,
    lockedAt: user.suspendedAt ?? undefined,
    lockScheduledAt: user.suspendScheduledAt ?? undefined,
    appealReply: user.appealReply ?? undefined,
    appealAnsweredAt: user.appealAnsweredAt ?? undefined,
  }
}

export async function getUsers(signal?: AbortSignal) {
  if (isExpertDemo) return structuredClone((await fixtures()).mockUsers)
  const users = new Map<string, ManagedUser>()
  let total = 0
  let page = 1
  do {
    const { data } = await api.get<DirectoryPage>(BASE, {
      params: { page, pageSize: PAGE_SIZE },
      signal,
    })
    for (const user of data.items) users.set(user.id, toManagedUser(user))
    total = data.total
    if (data.items.length < PAGE_SIZE) break
    page++
  } while ((page - 1) * PAGE_SIZE < total)

  return [...users.values()]
}

/** Workflow's open review cases of the account, as the client and as the expert */
export interface OpenCaseCount {
  asClient: number
  asExpert: number
}

/** How many review cases would be left hanging if the account were locked now. */
export async function getOpenCases(id: string, signal?: AbortSignal) {
  if (isExpertDemo) return { asClient: 0, asExpert: 0 }
  const { data } = await api.get<{ data: OpenCaseCount }>(
    '/api/v1/admin/review-cases/open-count',
    { params: { userId: id }, signal }
  )
  return data
}

/** A locked expert cannot sign in, so support exports their contract data for them (Decree 248 art. 18(2)(đ)). */
export async function downloadExpertContractData(id: string, email: string) {
  const blob = await api.get<Blob>('/api/v1/admin/review-cases/contract-data', {
    params: { userId: id },
    responseType: 'blob',
    timeout: 60_000,
  })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `du-lieu-hop-dong_${email}.csv`
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/**
 * Lock or unlock an account; both need a reason, kept in the audit trail.
 * A lock waits the 5-day notice (TMĐT law art. 17(2)(g)) unless an authority asked for it now.
 */
export async function setUserLocked(
  id: string,
  locked: boolean,
  reason: string,
  actor: string,
  immediate = true
) {
  if (isExpertDemo) {
    const user = (await fixtures()).mockUsers.find((x) => x.id === id)
    if (!user) return
    user.lockReason = locked ? reason : undefined
    if (locked && !immediate) {
      user.lockScheduledAt = new Date(Date.now() + 5 * 86_400_000).toISOString()
      return
    }
    user.status = locked ? 'LOCKED' : 'ACTIVE'
    user.lockScheduledAt = undefined
    user.history?.unshift({
      at: new Date().toISOString(),
      actor,
      text: locked
        ? `Khóa tài khoản: ${reason}`
        : `Mở khóa tài khoản: ${reason}`,
    })
    return
  }
  if (locked) {
    await api.post(`${BASE}/${id}/lock`, { reason, immediate })
  } else {
    await api.post(`${BASE}/${id}/unlock`, { reason })
  }
}

/** Take back an announced lock before it starts. */
export async function cancelScheduledLock(id: string) {
  if (isExpertDemo) {
    const user = (await fixtures()).mockUsers.find((x) => x.id === id)
    if (user) user.lockScheduledAt = user.lockReason = undefined
    return
  }
  await api.post(`${BASE}/${id}/lock/cancel`)
}

/** Keep the lock after reading the owner's explanation; the answer is emailed to them and kept for the audit. */
export async function keepLock(id: string, reply: string) {
  if (isExpertDemo) return
  await api.post(`${BASE}/${id}/keep-lock`, { reply })
}

/** Request a password reset email for the account, with the reason kept in the audit trail. */
export async function sendPasswordReset(
  id: string,
  reason: string,
  actor: string
) {
  if (isExpertDemo) {
    const user = (await fixtures()).mockUsers.find((x) => x.id === id)
    user?.history?.unshift({
      at: new Date().toISOString(),
      actor,
      text: `Gửi email đặt lại mật khẩu: ${reason}`,
    })
    return
  }
  await api.post(`${BASE}/${id}/password-reset`, { reason })
}
