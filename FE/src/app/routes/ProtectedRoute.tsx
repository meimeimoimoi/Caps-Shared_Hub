import * as React from 'react'
import { Outlet } from 'react-router-dom'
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
  return gate ?? <>{children}</>
}

/** Customer-only areas (AI assistant, drafts, welcome): staff and expert accounts go back to their workspace. */
export function CustomerRoute() {
  const gate = useAuthGate({ customerArea: true })
  return gate ?? <Outlet />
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
  if (gate) return gate
  if (!hasAnyPermission(user, anyOf)) return <ForbiddenPage />
  return <Outlet />
}
