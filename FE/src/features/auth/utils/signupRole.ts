import { PATHS } from '../../../lib/paths.ts'
import { safeReturnPath } from './returnPath'

/**
 * What the person said they want when signing up. It only picks the page after verification:
 * it is never stored or sent to the server and grants no role (expert access opens after approval).
 */
export type SignupRole = 'client' | 'expert'

/** Where a new account goes once it may enter the app; customers keep the page they were heading to. */
export function signupDestination(role: SignupRole, from?: unknown): string {
  return role === 'expert' ? PATHS.expertApplication : safeReturnPath(from)
}

export function isSignupRole(value: unknown): value is SignupRole {
  return value === 'client' || value === 'expert'
}
