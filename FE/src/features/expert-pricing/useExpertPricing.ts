import { useQuery } from '@tanstack/react-query'
import { useAuthStore } from '@/features/auth'
import { isExpertDemo } from '@/lib/expert-data-source'
import { getDemoServices } from './demoRepository'
import { getMyServices } from './pricingApi'

/** The expert's service setup (platform fee, limits, per-type prices); data is null when not open for pricing */
export function useExpertPricing(
  expertId: string,
  serviceId: string,
  qualified: boolean
) {
  const sessionScope = useAuthStore((s) => s.sessionScope)
  const scope = expertId + ':' + sessionScope
  const source = isExpertDemo ? 'demo' : 'api'
  const query = useQuery({
    queryKey: ['private', scope, 'expert-services', source],
    queryFn: ({ signal }) =>
      isExpertDemo ? getDemoServices(scope) : getMyServices(signal),
    enabled: qualified,
    staleTime: isExpertDemo ? Infinity : 0,
    select: (list) => list.find((s) => s.serviceCode === serviceId) ?? null,
  })
  return { query }
}
