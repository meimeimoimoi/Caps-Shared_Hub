import { useTranslation } from 'react-i18next'
import { useDraftPresentation } from '../hooks/useDraftPresentation'
import { caretAfterDigits, parseMoneyInput } from '../utils/moneyInput'
import { Input } from '@/components/ui/forms/input'
import type { InputValues, SchemaField } from '../types'

const control =
  'mt-2 min-h-11 h-auto w-full rounded-control border border-border-control bg-paper px-3 py-2.5 text-base text-fg shadow-none placeholder:text-fg-muted focus-visible:ring-ink'
export function SchemaForm({
  fields,
  input,
  errors,
  setValue,
  disabled,
}: {
  fields: SchemaField[]
  input: InputValues
  errors: Record<string, string>
  setValue: (id: string, value: string) => void
  disabled: boolean
}) {
  const display = useDraftPresentation()
  const { t } = useTranslation('drafting')

  return (
    <fieldset
      disabled={disabled}
      className="min-w-0 space-y-8 disabled:opacity-70"
    >
      {[...new Set(fields.map((field) => field.group))].map((group) => (
        <section key={group}>
          <h2 className="border-border text-h2 mb-5 border-b pb-3">{group}</h2>
          <div className="grid gap-x-6 gap-y-5 md:grid-cols-2">
            {fields
              .filter((field) => field.group === group)
              .map((field) => {
                const value = input[field.id] ?? ''
                const helpId = `${field.id}-help`
                const errorId = `${field.id}-error`
                const describedBy =
                  [field.hint && helpId, errors[field.id] && errorId]
                    .filter(Boolean)
                    .join(' ') || undefined
                return (
                  <div
                    key={field.id}
                    className={
                      field.type === 'textarea' || field.id === 'agency'
                        ? 'md:col-span-2'
                        : ''
                    }
                  >
                    <label
                      htmlFor={`draft-field-${field.id}`}
                      className="text-fg-strong text-sm font-medium"
                    >
                      {field.label}
                      {field.required && (
                        <span
                          aria-hidden="true"
                          className="text-accent-text ml-1"
                        >
                          *
                        </span>
                      )}
                    </label>
                    {field.type === 'select' ? (
                      <select
                        id={`draft-field-${field.id}`}
                        className={control}
                        value={value}
                        required={field.required}
                        aria-invalid={Boolean(errors[field.id])}
                        aria-describedby={`${helpId}${errors[field.id] ? ` ${errorId}` : ''}`}
                        onChange={(event) =>
                          setValue(field.id, event.target.value)
                        }
                      >
                        <option value="">{t('chooseOption')}</option>
                        {field.options?.map((option) => (
                          <option key={option} value={option}>
                            {option}
                          </option>
                        ))}
                      </select>
                    ) : field.type === 'textarea' ? (
                      <textarea
                        id={`draft-field-${field.id}`}
                        className={`${control} min-h-32 resize-y`}
                        value={value}
                        required={field.required}
                        maxLength={field.maxLength}
                        aria-invalid={Boolean(errors[field.id])}
                        aria-describedby={describedBy}
                        onChange={(event) =>
                          setValue(field.id, event.target.value)
                        }
                      />
                    ) : (
                      <Input
                        id={`draft-field-${field.id}`}
                        className={`${control} ${field.type === 'money' ? 'font-num tabular-nums' : ''}`}
                        type={field.type === 'date' ? 'date' : 'text'}
                        inputMode={
                          ['money', 'year'].includes(field.type) ||
                          field.id === 'taxCode'
                            ? 'numeric'
                            : undefined
                        }
                        value={
                          field.type === 'money' && /^\d+$/.test(value)
                            ? display.number(BigInt(value))
                            : value
                        }
                        required={field.required}
                        maxLength={field.maxLength}
                        aria-invalid={Boolean(errors[field.id])}
                        aria-describedby={describedBy}
                        onChange={(event) => {
                          const input = event.target
                          if (field.type !== 'money') {
                            setValue(field.id, input.value)
                            return
                          }
                          const digits = input.value
                            .slice(
                              0,
                              input.selectionStart ?? input.value.length
                            )
                            .replace(/\D/g, '').length
                          setValue(
                            field.id,
                            parseMoneyInput(input.value, display.language)
                          )
                          // Runs after React re-renders the regrouped value
                          requestAnimationFrame(() => {
                            const caret = caretAfterDigits(input.value, digits)
                            input.setSelectionRange(caret, caret)
                          })
                        }}
                      />
                    )}
                    {field.hint && (
                      <p id={helpId} className="text-caption text-fg-muted mt-2">
                        {field.hint}
                      </p>
                    )}
                    {errors[field.id] && (
                      <p
                        id={errorId}
                        role="alert"
                        className="text-danger mt-1 text-sm"
                      >
                        {errors[field.id]}
                      </p>
                    )}
                  </div>
                )
              })}
          </div>
        </section>
      ))}
    </fieldset>
  )
}
