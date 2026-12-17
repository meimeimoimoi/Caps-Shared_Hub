import { netOf, type MyService, type PricingLimits } from './model.ts'

// Demo data matches the expert-context fixtures
const DEMO_PLATFORM_FEE = 20
const DEMO_LIMITS: PricingLimits = {
  minFee: 500_000,
  maxFee: 30_000_000,
  feeStep: 10_000,
  minTurnaroundDays: 1,
  maxTurnaroundDays: 7,
  changeWarningPercent: 50,
}
const services = new Map<string, MyService[]>()

const seed = (): MyService[] => [
  {
    serviceCode: 'cit-review',
    fee: 2_000_000,
    turnaroundHours: 48,
    platformFeePercent: DEMO_PLATFORM_FEE,
    netAmount: netOf(2_000_000, DEMO_PLATFORM_FEE),
    pendingPlatformFee: null,
    limits: DEMO_LIMITS,
  },
  {
    serviceCode: 'cit-consultation',
    fee: null,
    turnaroundHours: null,
    platformFeePercent: DEMO_PLATFORM_FEE,
    netAmount: null,
    pendingPlatformFee: null,
    limits: DEMO_LIMITS,
  },
]

export function getDemoServices(scope: string) {
  if (!services.has(scope)) services.set(scope, seed())
  return structuredClone(services.get(scope)!)
}
