import type { USER_ROLES, USER_STATUS } from '../constants'

export type UserRole = (typeof USER_ROLES)[number]

/** Một tài khoản trên nền tảng, nhìn từ phía System Admin */
export interface ManagedUser {
  id: string
  name: string
  email: string
  phone?: string | null
  role: UserRole
  roles?: UserRole[]
  status: keyof typeof USER_STATUS
  createdAt: string
  /** null = chưa đăng nhập lần nào */
  lastLoginAt: string | null
  /** Chỉ có khi đang bị khóa */
  lockReason?: string
  /** The owner's explanation of the current lock, sent from the emailed link */
  appeal?: string
  appealedAt?: string
  /** The admin's answer when they kept the lock, and when */
  appealReply?: string
  appealAnsweredAt?: string
  /** When the current lock started */
  lockedAt?: string
  /** An announced lock: the account still works until this time */
  lockScheduledAt?: string
  history?: { at: string; actor: string; text: string }[]
}
