import { useTranslation } from 'react-i18next'
import { expertiseKey } from '../constants'

export interface ExpertiseSelectProps {
  id: string
  value: string[]
  invalid?: boolean
  describedBy?: string
}

/** The declared field, read-only: other fields are added from the public profile after approval. */
export function ExpertiseSelect({ id, value, invalid = false, describedBy }: ExpertiseSelectProps) {
  const { t } = useTranslation('expertRegistration')
  return (
    <input
      id={id}
      readOnly
      value={value.map((field) => { const key = expertiseKey(field); return key ? t(key) : field }).join(', ')}
      aria-invalid={invalid}
      aria-describedby={describedBy}
    />
  )
}

export default ExpertiseSelect
