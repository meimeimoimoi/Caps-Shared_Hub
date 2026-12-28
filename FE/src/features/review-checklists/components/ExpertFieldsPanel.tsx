import { X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CustomSelect } from '@/components/ui/forms/custom-select'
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
  const available = FIELD_CODES.filter((code) => !fields.includes(code))
  return (
    <div className="flex flex-wrap items-center gap-2">
      {fields.map((code) => (
        <span
          key={code}
          className="rounded-control bg-surface-muted text-fg-strong inline-flex min-h-11 items-center pl-3 text-sm font-medium"
        >
          {fieldLabel(code)}
          <button
            type="button"
            className="text-fg-muted hover:text-fg-strong inline-flex size-11 cursor-pointer items-center justify-center"
            aria-label={t('reviewChecklists.removeNamed', {
              name: fieldLabel(code),
            })}
            onClick={() => setFields(fields.filter((x) => x !== code))}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </span>
      ))}
      {available.length > 0 && (
        <CustomSelect
          className="w-full sm:w-64 [&>span]:sr-only"
          triggerClassName="border-dashed"
          label={t('reviewChecklists.expertFields.title')}
          placeholder={t('reviewChecklists.expertFields.add')}
          value=""
          onChange={(code) => setFields([...fields, code])}
          options={available.map((code) => ({
            value: code,
            label: fieldLabel(code),
          }))}
        />
      )}
      {!fields.length && (
        <p className="text-warning w-full text-sm">
          {t('reviewChecklists.expertFields.any')}
        </p>
      )}
    </div>
  )
}
