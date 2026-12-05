import { useQuery } from '@tanstack/react-query'
import { isExpertDemo } from '@/lib/expert-data-source'
import { getExperts } from '@/features/expert-vetting/api/adminApi'
import { getExpertPolicy } from '@/features/expert-vetting/api/policyApi'
import { getPlatformFees } from '@/features/expert-vetting/api/platformFeeApi'
import { mockPricing } from '../api/fixtures'
import type { PricingOverviewData, PricingServiceRow } from '../types'

const KEY = ['private', 'admin', 'pricing-overview'] as const

/** Builds the overview from the fixtures, so the demo keeps a populated preview. */
const fromDemo = (): PricingOverviewData => {
  const tiers = mockPricing.tiers
  const min = tiers.length ? Math.min(...tiers.map((t) => t.min)) : 0
  const max = tiers.length ? Math.max(...tiers.map((t) => t.max)) : 0
  return {
    min,
    max,
    updatedAt: null,
    services: tiers.map((tier) => ({
      serviceCode: tier.id,
      serviceName: tier.group,
      platformPercent: mockPricing.platformShare,
      min: tier.min,
      max: tier.max,
      expertsAccepting: tier.expertsAccepting,
      outsideRange: tier.outsideRange,
      experts: tier.experts.filter((e) => e.fee < tier.min || e.fee > tier.max),
    })),
  }
}

/**
 * The shared review-fee range (expert policy) plus one row per catalog service, joined with the experts'
 * current prices. Read-only: ranges are changed on the expert policy page and fees on the platform fees page.
 */
export function usePricingOverview(enabled = true) {
  return useQuery({
    queryKey: KEY,
    queryFn: async (): Promise<PricingOverviewData> => {
      if (isExpertDemo) return fromDemo()
      const [settings, fees, experts] = await Promise.all([
        getExpertPolicy(),
        getPlatformFees(),
        getExperts(),
      ])
      const minSetting = settings.find((s) => s.key === 'PricingMinFee')
      const maxSetting = settings.find((s) => s.key === 'PricingMaxFee')
      const min = minSetting?.value ?? 0
      const max = maxSetting?.value ?? 0
      const updatedAt =
        [minSetting?.updatedAt, maxSetting?.updatedAt]
          .filter((x): x is string => !!x)
          .sort()
          .pop() ?? null
      const services: PricingServiceRow[] = fees.map((fee) => {
        const priced = experts.filter(
          (e) => e.serviceName === fee.serviceName && e.fee != null
        )
        const outside = priced.filter((e) => e.fee! < min || e.fee! > max)
        return {
          serviceCode: fee.serviceCode,
          serviceName: fee.serviceName,
          platformPercent: fee.percent,
          min,
          max,
          expertsAccepting: priced.filter((e) => e.serviceStatus === 'ACTIVE')
            .length,
          outsideRange: outside.length,
          experts: outside.map((e) => ({
            id: e.id,
            name: e.name,
            fee: e.fee!,
          })),
        }
      })
      return { min, max, updatedAt, services }
    },
    enabled,
  })
}
