import { useTranslation } from 'react-i18next'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import type { FieldChange } from '../api/fieldsApi'

/** "Add X" or "Replace Y with X" */
export function RequestTitle({ request }: { request: FieldChange }) {
  const { t } = useTranslation('expertFields')
  const label = useFieldLabel()
  const field = label(request.field)
  return request.replacesField
    ? t('requests.swap', { from: label(request.replacesField), field })
    : t('requests.add', { field })
}

/** The reviewer's latest result and reasons per criterion */
export function RequestResults({ request }: { request: FieldChange }) {
  const { t } = useTranslation('expertFields')
  const label = useFieldLabel()
  if (request.results.length === 0) return null
  return (
    <ul className="mt-2 space-y-1.5 text-sm">
      {request.results.map((r) => (
        <li key={r.code} className="break-words whitespace-pre-wrap">
          <strong className="text-fg-strong font-semibold">
            {t(`criteria.${r.code}`, { field: label(request.field) })}: {t(`results.${r.result}`)}
          </strong>
          <br />
          {r.note}
        </li>
      ))}
    </ul>
  )
}
