import type { TypeOffer } from '@/features/marketplace/types'
/** Price and delivery limits set by the System Admin (expert policy); the server checks the same rules */
export interface PricingLimits {
  minFee: number
  maxFee: number
  feeStep: number
  minTurnaroundDays: number
  maxTurnaroundDays: number
  /** A price change above this percent of the old price shows a red warning before saving */
  changeWarningPercent: number
}

/** A platform fee change announced ahead that has not taken effect yet */
export interface PendingPlatformFee {
  percent: number
  effectiveFrom: string
}

/** One service open for pricing; fee (the lowest type price), turnaroundHours and netAmount are null until a type is priced */
export interface MyService {
  serviceCode: string
  fee: number | null
  turnaroundHours: number | null
  platformFeePercent: number
  netAmount: number | null
  pendingPlatformFee: PendingPlatformFee | null
  limits: PricingLimits
  /** Document types the expert priced or turned off; only a type taken with a fee is bookable */
  types?: TypeOffer[] | null
}

export interface PricingInput {
  fee: string
}

export type PricingErrors = Partial<
  Record<keyof PricingInput, 'feeInvalid'>
>

const whole = (value: string) =>
  /^\d+$/.test(value.trim()) ? Number(value.trim()) : NaN

/** Same rules as the server, so most mistakes are caught before saving */
export function validatePricing(
  input: PricingInput,
  limits: PricingLimits
): PricingErrors {
  const errors: PricingErrors = {}
  const fee = whole(input.fee)
  if (
    !(
      fee >= limits.minFee &&
      fee <= limits.maxFee &&
      fee % limits.feeStep === 0
    )
  )
    errors.fee = 'feeInvalid'
  return errors
}

/** What the expert receives after the platform fee, rounded down like the server */
export const netOf = (fee: number, percent: number) =>
  Math.floor((fee * (100 - percent)) / 100)
