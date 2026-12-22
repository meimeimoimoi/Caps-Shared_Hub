import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { CustomMultiSelect } from '@/components/ui/forms/custom-multi-select'
import {
  FIELD_CODES,
  useFieldLabel,
} from '@/features/expert-vetting/hooks/useLabels'

export function ExpertFieldsPanel({
  fields,
  setFields,
}: {
  fields: string[]
  setFields: (fields: string[]) => void
}) {
  const { t } = useTranslation('admin')
  const fieldLabel = useFieldLabel()
  const id = useId()
  return (
    <section className="paper mt-6 p-5" aria-labelledby={id}>
      <div className="flex items-center gap-2">
        <h2 id={id} className="text-h3">
          {t('reviewChecklists.expertFields.title')}
        </h2>
        <HelpTip label={t('reviewChecklists.expertFields.title')}>
          {t('reviewChecklists.expertFields.help')}
        </HelpTip>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-3">
        <CustomMultiSelect
          className="min-w-0 flex-1 sm:max-w-xl"
          label={t('reviewChecklists.expertFields.title')}
          placeholder={t('reviewChecklists.expertFields.any')}
          value={fields}
          onChange={setFields}
          options={FIELD_CODES.map((code) => ({
            value: code,
            label: fieldLabel(code),
          }))}
        />
      </div>
    </section>
  )
}
