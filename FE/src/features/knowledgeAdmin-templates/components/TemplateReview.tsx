import { useId, useState, type ReactNode } from 'react'
import { ChevronRight, Pencil, Plus, Trash2 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import { ExpertFieldsPanel } from '@/features/review-checklists/components/ExpertFieldsPanel'
import { ChecklistItemDialog } from '@/features/review-checklists/components/ChecklistItemDialog'
import {
  MAX_ITEMS,
  type ChecklistItem,
} from '@/features/review-checklists/api/reviewChecklistApi'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { cn } from '@/lib/utils'
import type { ManagedTemplate, ManagedTemplateVersion } from '../types'
import type { saveConfiguration } from '../api/templatesApi'

const control =
  'border-border-control rounded-control bg-paper block w-full border px-3 py-2 text-sm font-normal mt-1'

export function TemplateReview({
  template,
  version,
  save,
  onError,
  onSaved,
  onEditing,
}: {
  template: ManagedTemplate
  version: ManagedTemplateVersion
  save?: typeof saveConfiguration
  onError?: (message: string) => void
  onSaved?: () => void
  onEditing?: (value: boolean) => void
}) {
  const { t } = useTranslation('admin')
  const p = version.proposal
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const requirements = useReviewRequirements(p)
  const { fields, required, items, asksFiling } = requirements
  const [name, setName] = useState(p?.name ?? template.title)
  const [description, setDescription] = useState(
    p ? (p.description ?? '') : template.description
  )
  const [year, setYear] = useState(String(version.taxYear ?? ''))
  const update = async () => {
    if (!save || !version.revision || !template.code) return
    setBusy(true)
    try {
      await save({
        code: template.code,
        expectedRevision: version.revision,
        name,
        description,
        taxYear: Number(year),
        // Field structure changes go through the template editor's next version, not this form
        fieldSchema: version.fieldSchema,
        legalMetadata: version.legalMetadata ?? {},
        expertFields: fields,
        requiresChecklist: required,
        items: required ? items : null,
        asksFiling,
      })
      onSaved?.()
      onEditing?.(false)
    } catch (e) {
      onError?.((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const editLabel =
    version.status === 'PUBLISHED'
      ? 'next'
      : version.status === 'REJECTED'
        ? 'revise'
        : 'edit'
  return (
    <section className="paper mt-6 space-y-5 p-5 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-h2">
          {template.code} ·{' '}
          {t('reviewChecklists.versionNo', { version: version.version })} ·{' '}
          {version.status && t(`templateApproval.status.${version.status}`)}
        </h2>
        {save && !editing && (
          <button
            className="btn btn-secondary"
            type="button"
            onClick={() => {
              setEditing(true)
              onEditing?.(true)
            }}
          >
            {t(`templateApproval.${editLabel}`)}
          </button>
        )}
      </div>
      {p?.rejectionReason && (
        <p className="text-danger break-words whitespace-pre-wrap" role="alert">
          {t('templateApproval.reason')} · {p.rejectionReason}
        </p>
      )}
      {p?.submittedBy && (
        <p className="text-sm break-all">
          {t('templateApproval.submittedBy')} · {p.submittedBy} ·{' '}
          {p.submittedAt && new Date(p.submittedAt).toLocaleString()}
        </p>
      )}
      {editing ? (
        <div className="grid gap-4 sm:grid-cols-2">
          <label>
            {t('templateApproval.name')}
            <input
              className={control}
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <label>
            {t('reviewChecklists.taxYear')}
            <input
              type="number"
              className={control}
              value={year}
              onChange={(e) => setYear(e.target.value)}
            />
          </label>
          <label className="sm:col-span-2">
            {t('templateApproval.description')}
            <textarea
              className={control}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
        </div>
      ) : (
        <>
          <p className="break-words">
            {name} · {t('reviewChecklists.year', { year })} ·{' '}
            {version.fileName || t('templateApproval.noFile')}
          </p>
          {description && (
            <p className="break-words whitespace-pre-wrap">{description}</p>
          )}
        </>
      )}
      <ReviewRequirements editing={editing} value={requirements} />
      {editing && (
        <div className="flex justify-end gap-2">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={busy}
            onClick={() => onEditing?.(false)}
          >
            {t('templateApproval.cancel')}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={busy || !name.trim() || !year}
            onClick={update}
          >
            {t('templateApproval.save')}
          </button>
        </div>
      )}
    </section>
  )
}

export function useReviewRequirements(p?: ManagedTemplateVersion['proposal']) {
  const [fields, setFields] = useState(p?.expertFields ?? [])
  const [required, setRequired] = useState(p?.requiresChecklist ?? null)
  const [items, setItems] = useState(p?.items ?? [])
  // Versions saved before the choice existed ask, as the backend reads them
  const [asksFiling, setAsksFiling] = useState(p?.asksFiling ?? true)

  return {
    fields,
    setFields,
    required,
    setRequired,
    items,
    setItems,
    asksFiling,
    setAsksFiling,
  }
}

export function ReviewRequirements({
  editing,
  value,
}: {
  editing: boolean
  value: ReturnType<typeof useReviewRequirements>
}) {
  const { t } = useTranslation('admin')
  const fieldLabel = useFieldLabel()
  const [row, setRow] = useState<ChecklistItem | 'new' | null>(null)
  const [removed, setRemoved] = useState<{
    name: string
    before: ChecklistItem[]
  } | null>(null)
  const {
    fields,
    setFields,
    required,
    setRequired,
    items,
    setItems,
    asksFiling,
    setAsksFiling,
  } = value
  const requiredCount = items.filter((i) => i.level === 'REQUIRED').length
  return (
    <div>
      <SettingRow
        title={t('templateApproval.filing')}
        help={t('templateApproval.filingHelp')}
      >
        {editing ? (
          <Choice
            label={t('templateApproval.filing')}
            value={asksFiling}
            onChange={setAsksFiling}
            yes={t('templateApproval.filingYes')}
            no={t('templateApproval.filingNo')}
          />
        ) : (
          <p>
            {t(
              asksFiling
                ? 'templateApproval.filingYes'
                : 'templateApproval.filingNo'
            )}
          </p>
        )}
      </SettingRow>
      <SettingRow
        title={t('reviewChecklists.expertFields.title')}
        help={t('reviewChecklists.expertFields.help')}
      >
        {editing ? (
          <ExpertFieldsPanel fields={fields} setFields={setFields} />
        ) : (
          <p>
            {fields.map((f) => fieldLabel(f)).join(' · ') ||
              t('reviewChecklists.expertFields.any')}
          </p>
        )}
      </SettingRow>
      <SettingRow title={t('templateApproval.choice')}>
        {editing ? (
          <Choice
            label={t('templateApproval.choice')}
            value={required}
            onChange={setRequired}
            yes={t('templateApproval.yes')}
            no={t('templateApproval.no')}
          />
        ) : (
          <p>
            {t(
              required === null
                ? 'templateApproval.unknown'
                : required
                  ? 'templateApproval.yes'
                  : 'templateApproval.no'
            )}
          </p>
        )}
      </SettingRow>
      {required && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3">
            <p className="text-fg-strong font-semibold">
              {t('reviewChecklists.itemCount', {
                total: items.length,
                required: requiredCount,
              })}
            </p>
            {editing && items.length < MAX_ITEMS && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRow('new')}
              >
                <Plus size={18} aria-hidden="true" />
                {t('reviewChecklists.addItem')}
              </button>
            )}
          </div>
          {items.map((item) => (
            <div
              key={item.code}
              className="border-border-subtle flex items-start gap-1 border-t py-1"
            >
              {/* Read-only opens every row so an approver never misses the details */}
              <details
                className="motion-details group min-w-0 flex-1"
                open={!editing}
              >
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 py-2 [&::-webkit-details-marker]:hidden">
                  <ChevronRight
                    size={18}
                    aria-hidden="true"
                    className="shrink-0 transition-transform group-open:rotate-90 motion-reduce:transition-none"
                  />
                  <span className="text-fg-strong min-w-0 flex-1 font-semibold break-words">
                    {item.name}
                  </span>
                  <span className="text-fg-muted hidden min-w-0 flex-1 truncate text-sm group-open:invisible md:block">
                    {item.basis}
                  </span>
                  <span
                    className={cn(
                      'rounded-surface min-w-20 shrink-0 px-2 py-0.5 text-center text-sm font-semibold',
                      item.level === 'REQUIRED'
                        ? 'bg-accent-soft text-accent-text'
                        : 'bg-surface-muted text-fg-muted'
                    )}
                  >
                    {t(`reviewChecklists.level.${item.level}`)}
                  </span>
                </summary>
                <dl className="grid gap-x-6 gap-y-1 pb-4 pl-[30px] break-words sm:grid-cols-[200px_minmax(0,1fr)] sm:gap-y-2">
                  {(['purpose', 'basis', 'source'] as const).map(
                    (key) =>
                      item[key] && (
                        <div key={key} className="contents">
                          <dt className="text-fg-muted text-sm">
                            {t(`reviewChecklists.form.${key}`)}
                          </dt>
                          <dd className="max-w-[68ch] min-w-0 text-sm">
                            {item[key]}
                          </dd>
                        </div>
                      )
                  )}
                </dl>
              </details>
              {editing && (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost w-11 shrink-0 px-0"
                    aria-label={t('reviewChecklists.editNamed', {
                      name: item.name,
                    })}
                    onClick={() => setRow(item)}
                  >
                    <Pencil size={18} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost text-danger w-11 shrink-0 px-0"
                    aria-label={t('reviewChecklists.removeNamed', {
                      name: item.name,
                    })}
                    onClick={() => {
                      setRemoved({ name: item.name, before: items })
                      setItems(items.filter((x) => x !== item))
                    }}
                  >
                    <Trash2 size={18} aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          ))}
          {editing && removed && (
            <p
              role="status"
              className="border-border-subtle flex flex-wrap items-center gap-2 border-t py-1"
            >
              {t('reviewChecklists.removedNamed', { name: removed.name })}
              {/* The pressed button is gone with its row; keep keyboard focus here */}
              <button
                key={removed.name}
                type="button"
                autoFocus
                className="btn btn-ghost text-accent-text"
                onClick={() => {
                  setItems(removed.before)
                  setRemoved(null)
                }}
              >
                {t('reviewChecklists.undo')}
              </button>
            </p>
          )}
          {!requiredCount && (
            <p className="text-warning">{t('reviewChecklists.needRequired')}</p>
          )}
        </div>
      )}

      {row && (
        <ChecklistItemDialog
          item={row === 'new' ? null : row}
          saving={false}
          otherCodes={items.filter((x) => x !== row).map((x) => x.code)}
          onClose={() => setRow(null)}
          onSave={(item) => {
            setItems(
              row === 'new'
                ? [...items, item]
                : items.map((x) => (x === row ? item : x))
            )
            setRemoved(null)
            setRow(null)
          }}
        />
      )}
    </div>
  )
}

function SettingRow({
  title,
  help,
  children,
}: {
  title: string
  help?: string
  children: ReactNode
}) {
  return (
    <div className="border-border grid items-center gap-x-6 gap-y-2 border-t py-4 first:border-t-0 first:pt-0 md:grid-cols-[260px_minmax(0,1fr)]">
      <h3 className="text-fg-strong flex items-center gap-2 font-semibold">
        {title}
        {help && <HelpTip label={title}>{help}</HelpTip>}
      </h3>
      {children}
    </div>
  )
}

function Choice({
  label,
  value,
  onChange,
  yes,
  no,
}: {
  label: string
  value: boolean | null
  onChange: (value: boolean) => void
  yes: string
  no: string
}) {
  const name = useId()
  return (
    <div
      role="radiogroup"
      aria-label={label}
      className="border-border bg-surface-muted rounded-control flex w-fit flex-wrap gap-1 border p-1"
    >
      {[true, false].map((option) => (
        <label
          key={String(option)}
          className="has-checked:bg-selected has-checked:text-on-selected has-focus-visible:outline-accent-text relative flex min-h-9 items-center rounded-md px-4 text-sm font-semibold has-focus-visible:outline-2 has-focus-visible:outline-offset-2"
        >
          <input
            type="radio"
            name={name}
            className="absolute inset-0 cursor-pointer opacity-0"
            checked={value === option}
            onChange={() => onChange(option)}
          />
          {option ? yes : no}
        </label>
      ))}
    </div>
  )
}
