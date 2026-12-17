import { useId, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { FormField } from '@/components/ui/forms/form-field'
import { Modal } from '@/components/ui/feedback/modal'
import { CHECKLIST_LEVELS, type ChecklistItem } from '../api/reviewChecklistApi'
import { foldVietnamese } from '@/lib/utils'

const controlCls =
  'border-border-control focus:border-fg-muted rounded-control bg-paper aria-[invalid=true]:border-danger w-full border px-3 py-2 text-sm font-normal outline-none'

const TEXT_FIELDS = [
  { key: 'name', max: 200 },
  { key: 'purpose', max: 500 },
  { key: 'basis', max: 500 },
  { key: 'source', max: 500 },
] as const
type TextField = (typeof TEXT_FIELDS)[number]['key']

// Admins never see the code: it only ties a booked file to its row, so a new row gets one from its name
const newCode = (name: string, taken: string[]) => {
  let code = `DOC_${foldVietnamese(name)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, '_')}`.slice(0, 50)
  const base = code
  for (let n = 2; taken.includes(code); n++) code = `${base}_${n}`
  return code
}

/** Adds or edits one row. The caller saves the whole draft and closes the dialog. */
export function ChecklistItemDialog({
  item,
  otherCodes,
  saving,
  onSave,
  onClose,
}: {
  item: ChecklistItem | null
  otherCodes: string[]
  saving: boolean
  onSave: (item: ChecklistItem) => void
  onClose: () => void
}) {
  const { t } = useTranslation(['admin', 'common'])
  const id = useId()
  const [form, setForm] = useState({
    name: item?.name ?? '',
    level: item?.level ?? 'REQUIRED',
    purpose: item?.purpose ?? '',
    basis: item?.basis ?? '',
    source: item?.source ?? '',
  })
  const [submitted, setSubmitted] = useState(false)

  const errorOf = (key: TextField) =>
    form[key].trim() ? undefined : t('reviewChecklists.form.required')

  const submit = () => {
    setSubmitted(true)
    const invalid = TEXT_FIELDS.find(({ key }) => errorOf(key))
    if (invalid) {
      document.getElementById(`${id}-${invalid.key}`)?.focus()
      return
    }
    onSave({
      code: item?.code ?? newCode(form.name, otherCodes),
      name: form.name.trim(),
      level: form.level,
      purpose: form.purpose.trim(),
      basis: form.basis.trim(),
      source: form.source.trim(),
    })
  }

  const field = ({ key, max }: (typeof TEXT_FIELDS)[number]) => {
    const error = submitted ? errorOf(key) : undefined
    const props = {
      id: `${id}-${key}`,
      value: form[key],
      maxLength: max,
      disabled: saving,
      'aria-required': true,
      'aria-invalid': !!error,
      'aria-describedby': error ? `${id}-${key}-error` : undefined,
    }
    const set = (value: string) => setForm({ ...form, [key]: value })
    return (
      <FormField
        key={key}
        label={t(`reviewChecklists.form.${key}`)}
        htmlFor={props.id}
        required
        error={error}
        errorId={`${id}-${key}-error`}
        className="!mb-0"
      >
        {max === 500 ? (
          <textarea
            {...props}
            rows={2}
            onChange={(event) => set(event.target.value)}
            className={`${controlCls} resize-y`}
          />
        ) : (
          <input
            {...props}
            autoFocus={key === 'name'}
            autoComplete="off"
            onChange={(event) => set(event.target.value)}
            className={`${controlCls} h-11`}
          />
        )}
      </FormField>
    )
  }

  const [name, ...rest] = TEXT_FIELDS

  return (
    <Modal
      size="lg"
      title={t(item ? 'reviewChecklists.editItem' : 'reviewChecklists.addItem')}
      onClose={onClose}
      onSubmit={submit}
      noValidate
      preventClose={saving}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="btn btn-press btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="submit"
            disabled={saving}
            aria-busy={saving}
            className="btn btn-press btn-primary"
          >
            {saving && (
              <LoaderCircle
                size={16}
                className="animate-spin"
                aria-hidden="true"
              />
            )}
            {t(item ? 'reviewChecklists.saveItem' : 'reviewChecklists.addItem')}
          </button>
        </>
      }
    >
      <div className="mt-5 grid gap-5">
        {field(name)}
        <CustomSelect
          floating
          className="flex flex-col gap-[7px] text-sm [&>span]:font-semibold"
          label={t('reviewChecklists.form.level')}
          value={form.level}
          disabled={saving}
          onChange={(level) => setForm({ ...form, level })}
          options={CHECKLIST_LEVELS.map((value) => ({
            value,
            label: t(`reviewChecklists.level.${value}`),
          }))}
        />
        {rest.map(field)}
      </div>
    </Modal>
  )
}
