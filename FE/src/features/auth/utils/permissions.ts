import { PATHS } from '../../../lib/paths.ts'
import type { User } from '../types'

/** Permission names issued by the auth service (BE PermissionMatrix, put in the token and /users/me).
 * Mirror only names that exist there; the BE stays the source of truth and checks every API call. */
export const Permission = {
  ServiceManage: 'ServiceManage',
  CaseWork: 'CaseWork',
  ExpertReview: 'ExpertReview',
  KnowledgeManage: 'KnowledgeManage',
  UserManage: 'UserManage',
  ExpertApprove: 'ExpertApprove',
  TemplateApprove: 'TemplateApprove',
  PricingManage: 'PricingManage',
  PayoutManage: 'PayoutManage',
  DisputeResolve: 'DisputeResolve',
  SensitiveAuditRead: 'SensitiveAuditRead',
  PrivacyPolicyApprove: 'PrivacyPolicyApprove',
  AccountClosureApprove: 'AccountClosureApprove',
  AuthenticationLogRead: 'AuthenticationLogRead',
  AuthenticationLogInvestigate: 'AuthenticationLogInvestigate',
  AuditLogRead: 'AuditLogRead',
} as const

/** Any one of these opens the System log page; each tab needs its own. */
export const SYSTEM_LOG_READ = [
  Permission.AuthenticationLogRead,
  Permission.AuditLogRead,
  Permission.SensitiveAuditRead,
] as const

export type PermissionName = (typeof Permission)[keyof typeof Permission]

/** Staff landing pages use the same permissions as their route guards. */
export function staffHomePath(user: User): string | undefined {
  if (hasAnyPermission(user, [Permission.UserManage])) return PATHS.admin
  if (hasAnyPermission(user, [Permission.KnowledgeManage]))
    return PATHS.knowledge
  if (hasAnyPermission(user, [Permission.ExpertReview])) return PATHS.reviewer
  return undefined
}

/**
 * Home of a non-customer role: staff workspaces, then the Expert Portal for approved experts.
 * Each role works only in its own area, so these accounts stay out of customer pages.
 * `approvedExpert` comes from the expert service (useApprovedExpert), not from token permissions.
 */
export function roleHomePath(
  user: User,
  approvedExpert: boolean
): string | undefined {
  return staffHomePath(user) ?? (approvedExpert ? PATHS.expert : undefined)
}

/** True when the user holds at least one of the permissions. */
export function hasAnyPermission(
  user: User | null | undefined,
  required: readonly PermissionName[]
) {
  const granted = user?.permissions ?? []
  return required.some((p) => granted.includes(p))
}
