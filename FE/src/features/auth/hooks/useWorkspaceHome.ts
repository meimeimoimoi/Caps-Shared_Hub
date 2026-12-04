import { PATHS } from '@/lib/paths'
// Direct file import: the expert-context index re-exports hooks that import this feature
import { useApprovedExpert } from '@/features/expert-context/hooks/useApprovedExpert'
import { roleHomePath, staffHomePath } from '../utils/permissions'
import { useAuthStore } from '../store/authStore'

/**
 * Where "open the app" leads for the signed-in account: staff and experts go to their own
 * workspace, customers to their overview (sign-in itself still lands on DEFAULT_HOME).
 * `customer` is false for accounts that must not see customer-only links.
 */
export function useWorkspaceHome(): { appHref?: string; customer: boolean } {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  const approvedExpert = useApprovedExpert({ enabled: !!token && !!user && !staffHomePath(user) })
  if (!token) return { customer: true }
  const roleHome = user ? roleHomePath(user, approvedExpert) : undefined
  return { appHref: roleHome ?? PATHS.dashboard, customer: !roleHome }
}
