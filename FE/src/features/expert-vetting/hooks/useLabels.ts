import { useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import { COMPETENCY_CODES, ELIGIBILITY_CODES } from '../constants'

type EligibilityCode = (typeof ELIGIBILITY_CODES)[number]
const isEligibilityCode = (code: string): code is EligibilityCode =>
  (ELIGIBILITY_CODES as readonly string[]).includes(code)

/** Name of a Gate 1 requirement; shares the reviewer wording for EV-01…EV-06 */
export function useEligibilityLabel() {
  const { t } = useTranslation('reviewer')
  return (code: string) =>
    isEligibilityCode(code) ? t(`eligibility.${code}`) : code
}

/** What a file or screening point is about. Internal codes (EV-01, C1…) are never shown: unknown ones give '' */
export function useEvidenceGroupLabel() {
  const { t } = useTranslation('admin')
  const label = useEligibilityLabel()
  return (code: string) =>
    code === 'CV'
      ? t('detail.documents.cv')
      : code === 'SUPPLEMENT'
        ? t('detail.documents.supplement')
        : isEligibilityCode(code)
          ? label(code)
          : ''
}

type CompetencyCode = (typeof COMPETENCY_CODES)[number]
const isCompetencyCode = (code: string): code is CompetencyCode =>
  (COMPETENCY_CODES as readonly string[]).includes(code)

/** Name and task hint of a Gate 2 competency C1…C5 */
export function useCompetencyLabel() {
  const { t } = useTranslation('admin')
  return {
    shortName: (code: string) =>
      isCompetencyCode(code) ? t(`competency.shortNames.${code}`) : code,
    name: (code: string) =>
      isCompetencyCode(code) ? t(`competency.names.${code}`) : code,
    hint: (code: string) =>
      isCompetencyCode(code) ? t(`competency.hints.${code}`) : '',
  }
}

/* Field codes of the expert service → wording of the registration form */
const FIELD_KEYS = {
  CORPORATE_INCOME_TAX: 'expertise.cit',
  TAX_FINALIZATION: 'expertise.finalization',
  CORPORATE_ACCOUNTING: 'expertise.accounting',
  FINANCIAL_REPORTING: 'expertise.reporting',
  AUDIT: 'expertise.audit',
  TAX_ADVISORY: 'expertise.advisory',
} as const

export const FIELD_CODES = Object.keys(FIELD_KEYS) as (keyof typeof FIELD_KEYS)[]

/** Field label; demo fixtures already hold labels, so unknown values pass through. Stable per language
 *  so callers can use it in memo dependencies. */
export function useFieldLabel() {
  const { t } = useTranslation('expertRegistration')
  return useCallback(
    (code: string) =>
      Object.hasOwn(FIELD_KEYS, code)
        ? t(FIELD_KEYS[code as keyof typeof FIELD_KEYS])
        : code,
    [t]
  )
}
