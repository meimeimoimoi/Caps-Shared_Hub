import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { DraftField } from '../types'
import { fieldText } from './fieldText'

// Structural keys of a draft, not fields the expert edits
const HIDDEN = new Set(['title', 'sections'])

type Change = 'changed' | 'added' | 'removed' | null

const changeOf = (
  key: string,
  source: Record<string, unknown>,
  revised: Record<string, unknown>
): Change =>
  !(key in revised)
    ? 'removed'
    : !(key in source)
      ? 'added'
      : fieldText(source[key]) !== fieldText(revised[key])
        ? 'changed'
        : null

/**
 * The expert's copy of an AI draft beside the original: edited fields carry a red * and a label, with the old text
 * struck through above the new one, so the client finds every change at a glance.
 */
export function RevisedContentView({
  source,
  revised,
  schema,
  compact = false,
  selectedKey,
  onSelectField,
}: {
  source: Record<string, unknown>
  revised: Record<string, unknown>
  schema?: DraftField[] | null
  compact?: boolean
  selectedKey?: string
  onSelectField?: (key: string) => void
}) {
  const { t } = useTranslation('reviewCase')
  const [showAll, setShowAll] = useState(false)
  const labelOf = (key: string) =>
    schema?.find((f) => f.id === key)?.label ?? key
  const allRows = [
    ...new Set([...Object.keys(source), ...Object.keys(revised)]),
  ]
    .filter((key) => !HIDDEN.has(key))
    .map((key) => ({ key, change: changeOf(key, source, revised) }))
  const changedRows = allRows.filter((r) => r.change !== null)
  const rows = showAll ? allRows : changedRows
  const count = (c: Change) => allRows.filter((r) => r.change === c).length
  const total = changedRows.length
  const parts = (['changed', 'removed', 'added'] as const)
    .filter((c) => count(c) > 0)
    .map((c) => t(`live.revised.${c}Count`, { count: count(c) }))

  return (
    <section className={cn('paper', compact ? 'p-5' : 'p-6 md:p-8')}>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="eyebrow font-sans">{t('live.revised.title')}</h2>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-fg-muted text-caption">
            {total
              ? [t('live.revised.count', { count: total }), ...parts].join(
                  ' · '
                )
              : t('live.revised.none')}
          </p>
          {allRows.length > changedRows.length && (
            <button
              type="button"
              onClick={() => setShowAll((v) => !v)}
              className="text-accent-text text-caption font-medium underline underline-offset-2"
            >
              {showAll
                ? t('live.revised.onlyChanged')
                : t('live.revised.showAll', { count: allRows.length })}
            </button>
          )}
        </div>
      </div>
      {rows.length > 0 && (
        <dl
          className={cn(
            'mt-4 space-y-4',
            compact && 'max-h-[75vh] overflow-y-auto pr-1'
          )}
        >
          {rows.map(({ key, change }) => (
            <div
              key={key}
              role={onSelectField ? 'button' : undefined}
              tabIndex={onSelectField ? 0 : undefined}
              onClick={onSelectField ? () => onSelectField(key) : undefined}
              onKeyDown={
                onSelectField
                  ? (e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        onSelectField(key)
                      }
                    }
                  : undefined
              }
              className={cn(
                'transition-colors',
                onSelectField &&
                  'hover:bg-accent-soft/40 -mx-2 cursor-pointer rounded-md px-2 py-1',
                selectedKey === key && 'bg-accent-soft/60'
              )}
            >
              <dt className="flex flex-wrap items-center gap-x-2 text-sm font-semibold">
                <span className="text-fg-strong break-words">
                  {labelOf(key)}
                </span>
                {change && (
                  <span
                    className={cn(
                      'text-caption font-semibold',
                      change === 'removed'
                        ? 'text-fg-muted'
                        : 'text-accent-text'
                    )}
                  >
                    {change !== 'removed' && (
                      <span aria-hidden="true" className="text-danger mr-0.5">
                        *
                      </span>
                    )}
                    {t(`live.revised.${change}`)}
                  </span>
                )}
              </dt>
              {change === null ? (
                <dd className="text-fg-strong mt-1 wrap-break-word whitespace-pre-wrap">
                  {fieldText(revised[key])}
                </dd>
              ) : (
                <dd className="mt-1 space-y-1 text-sm">
                  {change !== 'added' && (
                    <p className="text-fg-muted wrap-break-word whitespace-pre-wrap line-through">
                      <span className="sr-only">
                        {t('live.revised.before')}{' '}
                      </span>
                      {fieldText(source[key]) || '—'}
                    </p>
                  )}
                  {change !== 'removed' && (
                    <p className="text-fg-strong font-medium wrap-break-word whitespace-pre-wrap">
                      <span className="sr-only">
                        {t('live.revised.after')}{' '}
                      </span>
                      {change === 'changed' && (
                        <span aria-hidden="true" className="text-fg-muted mr-1">
                          →
                        </span>
                      )}
                      {fieldText(revised[key]) || '—'}
                    </p>
                  )}
                </dd>
              )}
            </div>
          ))}
        </dl>
      )}
    </section>
  )
}
