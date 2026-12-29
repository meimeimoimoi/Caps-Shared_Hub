import * as React from 'react'
import { useStaffState } from '@/features/auth/hooks/useStaffState'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import {
  hasAnyPermission,
  useAuthStore,
  type PermissionName,
} from '@/features/auth'
import ForbiddenPage from '@/pages/ForbiddenPage'
import { useAuthGate } from './useAuthGate'

export function ProtectedRoute({
  children,
}: {
  children: React.ReactNode
}) {
  const gate = useAuthGate()
  const scope = useAuthStore(s => s.sessionScope)
  return gate ?? <React.Fragment key={scope}>{children}</React.Fragment>
}

/** Customer-only areas (AI assistant, drafts, welcome): staff and expert accounts go back to their workspace. */
export function CustomerRoute() {
  const gate = useAuthGate({ customerArea: true })
  const scope = useAuthStore(s => s.sessionScope)
  return gate ?? <Outlet key={scope} />
}

/** Staff areas (Admin, Knowledge, Reviewer), in every environment: signed out goes to /login,
 * signed in without any of the permissions sees 403. The APIs behind these pages check again. */
export function PermissionRoute({
  anyOf,
}: {
  anyOf: readonly PermissionName[]
}) {
  const gate = useAuthGate()
  const user = useAuthStore((s) => s.user)
  const scope = useAuthStore(s => s.sessionScope)
  if (gate) return gate
  if (!hasAnyPermission(user, anyOf)) return <ForbiddenPage />
  return import.meta.env.VITE_STAFF_VERIFICATION === 'true'
    ? <StaffGate key={scope} />
    : <Outlet key={scope} />
}

function StaffGate() {
  const state = useStaffState()
  const location = useLocation()
  if (state.isPending) return null
  if (state.data === 'VERIFIED') return <Outlet />
  return (
    <Navigate
      replace
      to="/login/verify"
      state={{
        from: location.pathname + location.search + location.hash,
        fromState: location.state,
      }}
    />
  )
}
