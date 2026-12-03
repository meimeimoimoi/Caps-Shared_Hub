import { DEFAULT_HOME } from '../utils/returnPath'
import { staffHomePath } from '../utils/permissions'
import { useAuthStore } from '../store/authStore'

/**
 * Where "open the app" leads for the signed-in account: staff go to their own workspace,
 * everyone else to the customer home. `staff` hides customer-only links.
 */
export function useWorkspaceHome(): { appHref?: string; staff: boolean } {
  const token = useAuthStore((s) => s.token)
  const user = useAuthStore((s) => s.user)
  if (!token) return { staff: false }
  const staffHome = user ? staffHomePath(user) : undefined
  return { appHref: staffHome ?? DEFAULT_HOME, staff: Boolean(staffHome) }
}
