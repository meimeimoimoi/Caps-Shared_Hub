import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '@/lib/utils'
import type { DraftField } from '../types'
import { fieldText, wordDiff } from './fieldText'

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
  evidence = false,
  selectedKey,
  onSelectField,
}: {
  source: Record<string, unknown>
  revised: Record<string, unknown>
  schema?: DraftField[] | null
  compact?: boolean
  evidence?: boolean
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

  if (evidence) return (
    <section className="@container mt-3 text-base [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <strong>{t('live.revised.count', { count: total })}</strong>
        {allRows.length > total && (
          <button type="button" className="action-compact text-accent-text text-sm font-semibold"
            onClick={() => setShowAll(!showAll)}>
            {showAll ? t('live.revised.onlyChanged') : t('live.revised.showAll', { count: allRows.length })}
          </button>
        )}
      </div>
      <dl className="divide-border-subtle divide-y">
        {rows.map(({ key, change }) => {
          const tokens = change === 'changed'
            ? wordDiff(fieldText(source[key]) ?? '', fieldText(revised[key]) ?? '')
            : []
          return (
            <div key={key} className="py-4 last:pb-0">
              <dt className="mb-2 flex flex-wrap items-center gap-2 font-semibold">
                {labelOf(key)}
                {change && <span className={cn('rounded-md px-2 py-0.5 text-sm',
                  change === 'removed' ? 'bg-danger-soft text-danger' :
                  change === 'added' ? 'bg-success-soft text-success' : 'bg-accent-soft text-accent-text'
                )}>{t(`live.revised.${change}`)}</span>}
              </dt>
              {!change ? <dd className="whitespace-pre-wrap">{fieldText(revised[key])}</dd> :
                <dd className={cn('grid gap-3', change === 'changed' && '@[38rem]:grid-cols-2')}>
                  {(['before', 'after'] as const).map(side => {
                    const old = side === 'before'
                    if (change === (old ? 'added' : 'removed')) return null
                    return (
                      <div key={side} className={cn('min-w-0 rounded-lg p-3 leading-7', old ? 'bg-danger-soft/40' : 'bg-success-soft/40')}>
                        <div className={cn('mb-1 text-sm font-semibold', old ? 'text-danger' : 'text-success')}>
                          {old ? '− ' : '+ '}{t(`live.revised.${side}`)}
                        </div>
                        <p className="text-fg-strong whitespace-pre-wrap">
                          {change !== 'changed' || !fieldText((old ? source : revised)[key])
                            ? fieldText((old ? source : revised)[key]) || '—'
                            : tokens.map(({ kind, text }, i) => {
                              if (kind === ' ') return text
                              if (old !== (kind === '-')) return null
                              return old
                                ? <del key={i} className="bg-danger/15 font-semibold">{text}</del>
                                : <ins key={i} className="bg-success/20 font-semibold no-underline">{text}</ins>
                            })}
                        </p>
                      </div>
                    )
                  })}
                </dd>}
            </div>
          )
        })}
      </dl>
    </section>
  )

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
                    {change !== 'removed' && <RequiredMark />}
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
