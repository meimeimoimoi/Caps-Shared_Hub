import { Trans, useTranslation } from 'react-i18next'
import { CheckCircle2, ChevronRight } from 'lucide-react'
import { StatusRail } from '@/components/ui/navigation/status-rail'
import { useFormatters } from '@/hooks/useFormatters'
import { EligibilityCriterion, PROFILE_STEP, DOCUMENTS_STEP } from '../constants'
import type { steps as wizardSteps } from '../constants'

/** Server codes of what is still missing before submitting (ExpertProfile.MissingRequirements). */
const MISSING_LABEL = {
  name: 'rail.missingEmphasis.name',
  phone: 'rail.missingEmphasis.phone',
  yearsExperience: 'rail.missingEmphasis.yearsExperience',
  fields: 'rail.missingEmphasis.fields',
  CV: 'rail.missingEmphasis.cv',
  [EligibilityCriterion.legalEligibility]:
    'rail.missingEmphasis.legalEligibility',
  [EligibilityCriterion.professionalQualification]:
    'rail.missingEmphasis.professionalQualification',
  commitments: 'rail.missingEmphasis.commitments',
} as const

const missingLabel = (code: string) =>
  code in MISSING_LABEL
    ? MISSING_LABEL[code as keyof typeof MISSING_LABEL]
    : null

export interface ApplicationProgressRailProps {
  /** The wizard steps, in order */
  steps: typeof wizardSteps
  step: number
  /** Furthest step reached; steps up to it stay open */
  furthest: number
  onMove: (step: number) => void
  /** Codes from the server plus unticked commitments; empty when everything required is there, null before a draft exists */
  missing: string[] | null
}

/**
 * Side rail of the application wizard: where the applicant is and what still blocks submitting. Sticks beside the form on wide screens and sits above it on narrow ones.
 */
export function ApplicationProgressRail({
  steps,
  step,
  furthest,
  onMove,
  missing,
}: ApplicationProgressRailProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()

  return (
    <aside className="expert-progress-rail" aria-label={t('rail.title')}>
      <section>
        <div className="expert-rail-head">
          <h2 className="expert-rail-title">{t('rail.title')}</h2>
          <span className="expert-rail-count">
            {t('rail.stepCount', {
              current: format.number(step + 1),
              total: format.number(steps.length),
            })}
          </span>
        </div>
        <div className="expert-registration-steps">
          <StatusRail
            steps={steps.map((key) => t(key))}
            current={step}
            label={t('rail.title')}
            numbered
            renderLabel={(label, index) => <button
              type="button"
              disabled={index > Math.max(furthest, step)}
              onClick={() => onMove(index)}
              aria-label={t(index < step ? 'counts.completedStep' : 'counts.stepLabel', { step: format.number(index + 1), label })}
            >{label}</button>}
          />
        </div>
      </section>

      {missing && (
        <section className="expert-rail-block">
          <div className="expert-rail-requirements-heading">
            <h3 className="expert-rail-subtitle">
              {t('rail.requirementsTitle')}
            </h3>
            {missing.length > 0 && (
              <span className="expert-rail-missing-count">
                {format.number(missing.length)}
              </span>
            )}
          </div>
          {missing.length === 0 ? (
            <p className="expert-rail-status" data-tone="ok">
              <CheckCircle2 size={18} aria-hidden="true" />
              <span>{t('rail.requirementsDone')}</span>
            </p>
          ) : (
            <ul className="expert-rail-missing">
              {missing.map((code) => {
                const label = missingLabel(code)
                return (
                  <li key={code}>
                    <button type="button" className="expert-rail-requirement-action" onClick={() => onMove(['phone', 'yearsExperience', 'fields', 'CV', 'name'].includes(code) ? PROFILE_STEP : DOCUMENTS_STEP)}>
                    <span className="expert-rail-requirement-text">
                      {label ? (
                        <Trans
                          ns="expertRegistration"
                          i18nKey={label}
                          components={{
                            strong: (
                              <strong className="text-accent-text font-semibold" />
                            ),
                          }}
                        />
                      ) : (
                        code
                      )}
                    </span>
                    <ChevronRight size={16} aria-hidden="true" className="shrink-0 text-fg-muted" />
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
    </aside>
  )
}
