import type { ReactElement } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/features/auth'
import { staffHomePath } from '@/features/auth/utils/permissions'
import { PATHS } from '@/lib/paths'

/**
 * Shared sign-in gate for every signed-in area: signed out goes to /login and an unverified email
 * goes to /verify-email, both keeping the requested page and its state. Returns null when the
 * person may continue. In a customer area, staff accounts go back to their own workspace.
 */
export function useAuthGate({
  customerArea = false,
}: { customerArea?: boolean } = {}): ReactElement | null {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const pending = useAuthStore(
    (s) => s.user?.status === 'PENDING_VERIFICATION'
  )
  const user = useAuthStore((s) => s.user)
  const location = useLocation()
  if (isAuthenticated && !pending) {
    // Each staff role works only in its own area (separation of duties)
    const staffHome = customerArea && user ? staffHomePath(user) : undefined
    return staffHome ? <Navigate to={staffHome} replace /> : null
  }
  return (
    <Navigate
      to={isAuthenticated ? PATHS.verifyEmail : PATHS.login}
      replace
      state={{
        from: location.pathname + location.search + location.hash,
        fromState: location.state,
      }}
    />
  )
}
