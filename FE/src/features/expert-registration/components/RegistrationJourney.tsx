import { StatusRail } from '@/components/ui/navigation/status-rail'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { registrationJourneySteps, type RegistrationPhase } from '../constants'

/** One applicant-facing journey; links only use existing applicant routes, never operational routes. */
export function RegistrationJourney({ phase, qualificationId, attention }: {
  phase: RegistrationPhase
  qualificationId?: string | null
  attention?: 'supplement' | 'failed' | 'suspended'
}) {
  const { t } = useTranslation('expertRegistration')
  const current = registrationJourneySteps.indexOf(phase)
  const qualificationHref = qualificationId ? `/expert/qualifications/${encodeURIComponent(qualificationId)}` : '/expert/qualifications'
  return (
    <nav aria-label={t('journey.progress')} className="registration-journey">
      <StatusRail
        steps={registrationJourneySteps.map((step) => t(`journey.steps.${step}`))}
        current={current}
        label={t('journey.progress')}
        pulseCurrent
        renderLabel={(label, index) => {
          const step = registrationJourneySteps[index]
          const href = step === 'application' || step === 'eligibility' || step === 'setup' ? '/expert/application' : qualificationHref
          return <>
            {index <= current ? <Link to={href} className="registration-journey-link">{label}</Link> : label}
            {index === current && attention && <span className="mt-1 block text-xs font-semibold text-warning">{t(`journey.attention.${attention}`)}</span>}
          </>
        }}
      />
    </nav>
  )
}
