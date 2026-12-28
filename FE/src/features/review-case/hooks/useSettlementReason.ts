import { useTranslation } from 'react-i18next'

/** Codes the backend sends for the rule behind a settled case (ReviewCase.RefundReason); null = normal completion */
const REASONS = [
  'CLIENT_WITHDREW',
  'EXPERT_DECLINED',
  'EXPERT_TIMEOUT',
  'EXPERT_FULL',
  'SERVICE_SUSPENDED',
  'EXPERT_WITHDREW',
  'EXPERT_RETURNED',
  'LATE_DELIVERY',
  'LATE_FULL_REFUND',
  'NO_DELIVERY',
  'DISPUTE_UPHELD',
  'CLIENT_NO_RESPONSE',
  'EXPERT_LOCKED',
  'EXPERT_FIELD_REVOKED',
] as const

/** The settlement's rule in words; a normal completion when the backend names none */
export function useSettlementReason() {
  const { t } = useTranslation('reviewCase')
  return (code: string | null | undefined): string =>
    t(
      `statement.reasons.${REASONS.includes(code as (typeof REASONS)[number]) ? code : 'NONE'}` as 'statement.reasons.NONE'
    )
}
