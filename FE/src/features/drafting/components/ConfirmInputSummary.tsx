import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useDraftPresentation } from '../hooks/useDraftPresentation'
import type { InputValues, SchemaField } from '../types'

// "[03] Bổ sung lần thứ" → "[03]": the code is enough to find a field in the form
const CHIP_LIMIT = 8

const shortName = (field: SchemaField) =>
  /^\[[^\]]+\]/.exec(field.label)?.[0] ?? field.label

/**
 * What the confirm dialog shows before the input is locked: one line with how much is filled, and the
 * values (plus the empty fields) only on request, grouped like the form, so a long form stays a short dialog.
 */
export function ConfirmInputSummary({
  input,
  fields,
}: {
  input: InputValues
  fields: SchemaField[]
}) {
  const { t } = useTranslation('drafting')
  const display = useDraftPresentation()
  const [showAll, setShowAll] = useState(false)
  const filled = fields.filter((field) => (input[field.id] ?? '').trim())
  const empty = fields.filter((field) => !(input[field.id] ?? '').trim())
  const groups = [...new Set(filled.map((field) => field.group))]

  return (
    <div className="mt-1">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <p className="text-fg-strong text-sm">
          {t('confirmFilledCount', {
            filled: display.number(filled.length),
            total: display.number(fields.length),
          })}
          {empty.length > 0 && (
            <span className="text-fg-muted">
              {' · '}
              {t('confirmEmptyCount', { count: empty.length })}
            </span>
          )}
        </p>
        <button
          type="button"
          aria-expanded={showAll}
          onClick={() => setShowAll((open) => !open)}
          className="text-accent-text hover:bg-accent-soft focus-visible:bg-accent-soft -mr-2 inline-flex h-8 items-center gap-1 rounded-lg px-2 text-sm font-semibold !outline-none"
        >
          {showAll ? t('confirmHideValues') : t('confirmShowValues')}
          <ChevronDown
            size={16}
            aria-hidden="true"
            className={cn(
              'transition-transform duration-200',
              showAll && 'rotate-180'
            )}
          />
        </button>
      </div>

      {showAll && (
        <div className="mt-3 flex flex-col gap-4">
          {empty.length > 0 && (
            <EmptyFields
              fields={empty}
              title={t('confirmEmptyTitle')}
              count={display.number(empty.length)}
            />
          )}
          {groups.map((group) => (
            <section key={group}>
              <h3 className="text-fg-muted text-xs font-semibold tracking-[0.06em] uppercase">
                {group}
              </h3>
              {/* Label and value on one line, so each value costs one row */}
              <dl className="divide-border-subtle mt-1 divide-y text-sm">
                {filled
                  .filter((field) => field.group === group)
                  .map((field) => (
                    <div
                      key={field.id}
                      className="flex items-baseline justify-between gap-4 py-1.5"
                    >
                      <dt className="text-fg-muted min-w-0">{field.label}</dt>
                      <dd className="text-fg-strong font-num max-w-[60%] text-right break-words tabular-nums">
                        {display.field(input[field.id], field)}
                      </dd>
                    </div>
                  ))}
              </dl>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}

/** The empty fields as small code chips under their form group; a long group shows its first few and a "+N" */
function EmptyFields({
  fields,
  title,
  count,
}: {
  fields: SchemaField[]
  title: string
  count: string
}) {
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const groups = [...new Set(fields.map((field) => field.group))]
  return (
    <section>
      <h3 className="text-fg-muted text-xs font-semibold tracking-[0.06em] uppercase">
        {title} · <span className="font-num tabular-nums">{count}</span>
      </h3>
      <div className="divide-border-subtle mt-1 divide-y">
        {groups.map((group) => {
          const groupFields = fields.filter((field) => field.group === group)
          const open = expanded.has(group)
          const shown = open ? groupFields : groupFields.slice(0, CHIP_LIMIT)
          const hidden = groupFields.length - shown.length
          return (
            <div key={group} className="flex flex-col gap-1.5 py-2">
              <p className="text-fg-strong text-[13px] leading-snug">{group}</p>
              <ul className="flex flex-wrap gap-1">
                {shown.map((field) => (
                  <li
                    key={field.id}
                    title={field.label}
                    className="bg-sunken text-fg font-num max-w-full truncate rounded-md px-1.5 py-0.5 text-xs tabular-nums"
                  >
                    {shortName(field)}
                  </li>
                ))}
                {hidden > 0 && (
                  <li>
                    <button
                      type="button"
                      onClick={() =>
                        setExpanded((prev) => new Set(prev).add(group))
                      }
                      className="text-accent-text hover:bg-accent-soft focus-visible:bg-accent-soft font-num rounded-md px-1.5 py-0.5 text-xs font-semibold tabular-nums !outline-none"
                    >
                      +{hidden}
                    </button>
                  </li>
                )}
              </ul>
            </div>
          )
        })}
      </div>
    </section>
  )
}
