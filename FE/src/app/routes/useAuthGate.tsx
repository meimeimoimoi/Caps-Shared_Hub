import type { ReactElement } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuthStore } from '@/features/auth'
import { PATHS } from '@/lib/paths'

/**
 * Shared sign-in gate for every signed-in area: signed out goes to /login and an unverified email
 * goes to /verify-email, both keeping the requested page and its state. Returns null when the
 * person may continue.
 */
export function useAuthGate(): ReactElement | null {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated)
  const pending = useAuthStore(
    (s) => s.user?.status === 'PENDING_VERIFICATION'
  )
  const location = useLocation()
  if (isAuthenticated && !pending) return null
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
