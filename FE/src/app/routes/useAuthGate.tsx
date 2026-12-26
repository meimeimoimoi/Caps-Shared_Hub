import type { ReactElement } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/features/auth'
import { roleHomePath, staffHomePath } from '@/features/auth/utils/permissions'
import { useApprovedExpert } from '@/features/expert-context'
import { PATHS } from '@/lib/paths'

// Pages an approved expert keeps from their client days: booked cases and refunds, never a new booking
const OWN_BOOKINGS = /^\/(?:cases(?:\/(?!new\/?$)[^/]+)?|wallet)\/?$/

/**
 * Shared sign-in gate for every signed-in area: signed out goes to /login and an unverified email
 * goes to /verify-email, both keeping the requested page and its state. Returns null when the
 * person may continue. In a customer area, staff and expert accounts go back to their own workspace.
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
  // Only a signed-in, verified non-staff account in a customer area needs the expert check
  const approvedExpert = useApprovedExpert({
    enabled: customerArea && isAuthenticated && !pending && !!user && !staffHomePath(user),
  })
  if (isAuthenticated && !pending) {
    // Each role works only in its own area (separation of duties)
    const roleHome = customerArea && user ? roleHomePath(user, approvedExpert) : undefined
    const ownBookings = roleHome === PATHS.expert && OWN_BOOKINGS.test(location.pathname)
    return roleHome && !ownBookings ? <Navigate to={roleHome} replace /> : null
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
