import { DEFAULT_HOME } from '../utils/returnPath'
import { roleHomePath } from '../utils/permissions'
import { useAuthStore } from '../store/authStore'

/**
 * Where "open the app" leads for the signed-in account: staff and experts go to their own
 * workspace, customers to the customer home. `customer` is false for accounts that must not see
 * customer-only links.
 */
export function useWorkspaceHome(): { appHref?: string; customer: boolean } {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  if (!token) return { customer: true }
  const roleHome = user ? roleHomePath(user) : undefined
  return { appHref: roleHome ?? DEFAULT_HOME, customer: !roleHome }
}
