import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronsUpDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useDraftPresentation } from '../hooks/useDraftPresentation'
import { caretAfterDigits, parseMoneyInput } from '../utils/moneyInput'
import { Input } from '@/components/ui/forms/input'
import { DatePicker } from '@/components/ui/forms/date-picker'
import type { InputValues, SchemaField } from '../types'

const control =
  'min-h-9 h-9 w-full rounded-control border border-border-control bg-paper px-2.5 py-1.5 text-sm text-fg shadow-none placeholder:text-fg-muted focus-visible:border-accent focus-visible:ring-0 focus-visible:!outline-none'
export function SchemaForm({
  fields,
  input,
  errors,
  setValue,
  disabled,
  focusField,
}: {
  fields: SchemaField[]
  input: InputValues
  errors: Record<string, string>
  setValue: (id: string, value: string) => void
  disabled: boolean
  /** Field opened from a link (?field=); its group starts open so it can take focus */
  focusField?: string | null
}) {
  const display = useDraftPresentation()
  const { t } = useTranslation('drafting')
  const groups = [...new Set(fields.map((field) => field.group))]
  const groupOf = (id: string) => fields.find((field) => field.id === id)?.group
  // Groups fold so a long form reads as an outline; the first one starts open
  const [openGroups, setOpenGroups] = useState<Set<string>>(
    () =>
      new Set(
        [groups[0], focusField && groupOf(focusField)].filter(
          (group): group is string => Boolean(group)
        )
      )
  )
  // A group holding an error is always shown, so the error links can focus its field
  const isOpen = (group: string) =>
    openGroups.has(group) ||
    Boolean(focusField && groupOf(focusField) === group) ||
    Object.keys(errors).some((id) => groupOf(id) === group)
  const allOpen = groups.every(isOpen)
  const toggle = (group: string) => {
    const next = new Set(groups.filter(isOpen))
    if (next.has(group)) next.delete(group)
    else next.add(group)
    setOpenGroups(next)
  }

  return (
    <fieldset disabled={disabled} className="min-w-0 disabled:opacity-70">
      {groups.length > 1 && (
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-fg-muted text-xs font-semibold tracking-[0.06em] uppercase">
            {t('fieldGroupsTitle', { count: groups.length })}
          </p>
          <button
            type="button"
            onClick={() => setOpenGroups(allOpen ? new Set() : new Set(groups))}
            className="text-accent-text hover:bg-accent-soft focus-visible:ring-accent inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none"
          >
            <ChevronsUpDown size={14} aria-hidden="true" />
            {allOpen ? t('collapseAllGroups') : t('expandAllGroups')}
          </button>
        </div>
      )}
      <div className="border-border divide-border-subtle divide-y border-y">
        {groups.map((group, index) => {
          const groupFields = fields.filter((field) => field.group === group)
          const filled = groupFields.filter((field) =>
            (input[field.id] ?? '').trim()
          ).length
          const errorCount = groupFields.filter(
            (field) => errors[field.id]
          ).length
          const open = isOpen(group)
          const panelId = `draft-group-${index}`
          return (
            <section key={group}>
              <h2>
                <button
                  type="button"
                  aria-expanded={open}
                  aria-controls={panelId}
                  onClick={() => toggle(group)}
                  className="hover:bg-sunken/60 focus-visible:bg-sunken flex w-full items-center gap-3 py-3 text-left transition-colors !outline-none"
                >
                  <span className="text-fg-strong min-w-0 flex-1 font-serif text-base leading-snug">
                    {group}
                  </span>
                  {errorCount > 0 && (
                    <span className="bg-danger-soft text-danger shrink-0 rounded-full px-2 py-0.5 text-xs font-medium">
                      {t('groupErrors', { count: errorCount })}
                    </span>
                  )}
                  <span
                    className={cn(
                      'font-num shrink-0 text-xs tabular-nums',
                      filled === groupFields.length
                        ? 'text-success'
                        : 'text-fg-muted'
                    )}
                  >
                    {t('groupFilled', {
                      filled: display.number(filled),
                      total: display.number(groupFields.length),
                    })}
                  </span>
                  <ChevronDown
                    size={16}
                    aria-hidden="true"
                    className={cn(
                      'text-fg-muted shrink-0 transition-transform duration-200',
                      open && 'rotate-180'
                    )}
                  />
                </button>
              </h2>
              <div
                id={panelId}
                hidden={!open}
                className="grid gap-x-5 gap-y-4 pt-1 pb-5 md:grid-cols-2"
              >
                {groupFields.map((field) => {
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
                      // Subgrid rows (label, then control + hint): inputs in a row line up even when only one
                      // field has a two-line label or a hint below it
                      className={cn(
                        'row-span-2 grid grid-rows-subgrid gap-y-1.5',
                        (field.type === 'textarea' || field.id === 'agency') &&
                          'md:col-span-2'
                      )}
                    >
                      <label
                        htmlFor={`draft-field-${field.id}`}
                        className="text-fg-strong self-end text-[13px] leading-snug font-medium"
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
                      <div className="flex flex-col gap-1.5">
                        {field.type === 'checkbox' ? (
                          // A tick box in the file: a framed row like an input, its state then the box at the
                          // right edge; keyboard focus shows on the row's border instead of a ring round the box.
                          // Ticked stores "true", unticked stores nothing
                          <label
                            htmlFor={`draft-field-${field.id}`}
                            className="rounded-control border-border-control bg-paper hover:bg-sunken/60 has-[:focus-visible]:border-accent flex h-9 cursor-pointer items-center justify-between gap-3 border px-2.5 transition-colors"
                          >
                            <span className="text-fg-muted text-sm">
                              {value === 'true'
                                ? t('checkboxChecked')
                                : t('checkboxUnchecked')}
                            </span>
                            <input
                              id={`draft-field-${field.id}`}
                              type="checkbox"
                              className="app-custom-checkbox shrink-0 focus-visible:!outline-none"
                              checked={value === 'true'}
                              required={field.required}
                              aria-invalid={Boolean(errors[field.id])}
                              aria-describedby={describedBy}
                              onChange={(event) =>
                                setValue(
                                  field.id,
                                  event.target.checked ? 'true' : ''
                                )
                              }
                            />
                          </label>
                        ) : field.type === 'select' ? (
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
                            className={`${control} h-auto min-h-24 resize-y`}
                            value={value}
                            required={field.required}
                            maxLength={field.maxLength}
                            aria-invalid={Boolean(errors[field.id])}
                            aria-describedby={describedBy}
                            onChange={(event) =>
                              setValue(field.id, event.target.value)
                            }
                          />
                        ) : field.type === 'date' ? (
                          // The app's own calendar instead of the browser's mm/dd/yyyy box; any date is allowed
                          // (a signing date may be ahead), and its trigger is sized like the other inputs
                          <div className="[&_[aria-haspopup=dialog]]:rounded-control [&_[aria-haspopup=dialog]]:border-border-control [&_[aria-haspopup=dialog]]:bg-paper [&_[aria-haspopup=dialog]]:focus:border-accent [&_[aria-haspopup=dialog]]:!min-h-9 [&_[aria-haspopup=dialog]]:!px-2.5 [&_[aria-haspopup=dialog]]:!py-1.5 [&_[aria-haspopup=dialog]]:text-sm [&_[aria-haspopup=dialog]]:focus:!shadow-none">
                            <DatePicker
                              id={`draft-field-${field.id}`}
                              name={field.id}
                              errorId={errorId}
                              error={errors[field.id]}
                              min="1990-01-01"
                              max={null}
                              value={value}
                              onChange={(next) => setValue(field.id, next)}
                            />
                          </div>
                        ) : (
                          <Input
                            id={`draft-field-${field.id}`}
                            className={`${control} ${field.type === 'money' ? 'font-num tabular-nums' : ''}`}
                            type="text"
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
                                const caret = caretAfterDigits(
                                  input.value,
                                  digits
                                )
                                input.setSelectionRange(caret, caret)
                              })
                            }}
                          />
                        )}
                        {field.hint && (
                          <p id={helpId} className="text-caption text-fg-muted">
                            {field.hint}
                          </p>
                        )}
                        {errors[field.id] && (
                          <p
                            id={errorId}
                            role="alert"
                            className="text-danger text-sm"
                          >
                            {errors[field.id]}
                          </p>
                        )}
                      </div>
                    </div>
                  )
                })}
              </div>
            </section>
          )
        })}
      </div>
    </fieldset>
  )
}
