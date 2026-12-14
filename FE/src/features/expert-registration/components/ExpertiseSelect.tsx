import { useTranslation } from 'react-i18next'
import { CustomMultiSelect } from '@/components/ui/forms/custom-multi-select'
import { expertiseKey, expertiseOptions, requiredExpertise } from '../constants'

export interface ExpertiseSelectProps {
  id: string
  value: string[]
  onToggle: (field: string) => void
  invalid?: boolean
  describedBy?: string
}

/** Adapt the shared control to the registration's existing field values and toggle handler. */
export function ExpertiseSelect({ id, value, onToggle, invalid = false, describedBy }: ExpertiseSelectProps) {
  const { t } = useTranslation('expertRegistration')
  return <CustomMultiSelect
    id={id}
    value={value}
    onChange={next => {
      for (const field of expertiseOptions) if (next.includes(field) !== value.includes(field)) onToggle(field)
    }}
    options={expertiseOptions.map(field => ({ value: field, label: t(expertiseKey(field)!), required: field === requiredExpertise }))}
    label={t('experience.expertise')}
    placeholder={t('experience.expertisePlaceholder')}
    requiredLabel={t('experience.requiredExpertise')}
    required
    error={invalid ? t('validation.expertise') : undefined}
    describedBy={describedBy}
    triggerClassName="expert-select-trigger"
  />
}

export default ExpertiseSelect
