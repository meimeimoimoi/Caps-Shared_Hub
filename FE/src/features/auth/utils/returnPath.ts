import { PATHS } from '../../../lib/paths.ts'

/** Customer destination after sign-in or sign-up when there is no page to return to. */
export const DEFAULT_HOME: string = PATHS.aiAssistant

// Only return to known areas; rejects //host URLs, loops back to /login and unknown routes.
const allowedSections: readonly string[] = [
  PATHS.drafts,
  PATHS.dashboard,
  PATHS.expert,
  PATHS.experts,
  PATHS.marketplace,
  PATHS.aiAssistant,
  PATHS.cases,
  PATHS.wallet,
  PATHS.account,
  // Staff areas check permissions themselves (PermissionRoute shows 403)
  PATHS.admin,
  PATHS.knowledge,
  PATHS.reviewer,
]

export function safeReturnPath(value: unknown, fallback = DEFAULT_HOME): string {
  if (
    typeof value !== 'string' ||
    !value.startsWith('/') ||
    value.startsWith('//')
  )
    return fallback
  const path = value.split(/[?#]/)[0]
  // Reject dot segments before router normalization can escape an allowed section.
  if (path.includes('\\') || /(^|\/)\.{1,2}(\/|$)/.test(path))
    return fallback
  if (path === '/terms') return value
  return allowedSections.some(
    (section) => path === section || path.startsWith(`${section}/`)
  )
    ? value
    : fallback
}

/** Expert sign-in only resumes destinations inside the expert workspace. */
export function expertLoginReturnPath(value: unknown): string {
  const destination = safeReturnPath(value, PATHS.expert)
  const path = destination.split(/[?#]/)[0]
  return path === PATHS.expert || path.startsWith(`${PATHS.expert}/`)
    ? destination
    : PATHS.expert
}

/** Customer sign-up must not inherit an expert portal destination from sign-in. */
export function customerRegistrationReturnPath(value: unknown): string {
  const destination = safeReturnPath(value)
  const path = destination.split(/[?#]/)[0]
  return path === PATHS.expert || path.startsWith(`${PATHS.expert}/`)
    ? DEFAULT_HOME
    : destination
}
