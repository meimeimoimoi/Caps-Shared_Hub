import { CAPABILITY } from '../capabilities'
import { useExpertContext } from './useExpertContext'

/**
 * True when the expert service has approved the account for at least one service.
 * Approval does not grant the EXPERT role, so the token permissions (ServiceManage, CaseWork)
 * cannot tell an approved expert apart; the portal context is the source of truth.
 * False while the context loads, when it fails, or when `enabled` is false.
 */
export function useApprovedExpert({ enabled = true }: { enabled?: boolean } = {}): boolean {
  const { data } = useExpertContext({ enabled })
  return enabled && (data?.portalAccess.capabilities.includes(CAPABILITY.servicesManage) ?? false)
}
