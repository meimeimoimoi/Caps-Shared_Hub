import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import { ExpertFieldsPanel } from '@/features/review-checklists/components/ExpertFieldsPanel'
import { ChecklistItemDialog } from '@/features/review-checklists/components/ChecklistItemDialog'
import {
  MAX_ITEMS,
  type ChecklistItem,
} from '@/features/review-checklists/api/reviewChecklistApi'
import type { ManagedTemplate, ManagedTemplateVersion } from '../types'
import type { saveConfiguration } from '../api/templatesApi'

const control =
  'border-border-control rounded-control bg-paper block w-full border px-3 py-2 text-sm font-normal mt-1'
const json = (value: unknown) => JSON.stringify(value, null, 2)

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
  const { fields, required, items } = requirements
  const [name, setName] = useState(p?.name ?? template.title)
  const [description, setDescription] = useState(
    p ? (p.description ?? '') : template.description
  )
  const [year, setYear] = useState(String(version.taxYear ?? ''))
  const [schema, setSchema] = useState(json(version.fieldSchema))
  const [legal, setLegal] = useState(json(version.legalMetadata ?? {}))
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
        fieldSchema: JSON.parse(schema),
        legalMetadata: JSON.parse(legal),
        expertFields: fields,
        requiresChecklist: required,
        items: required ? items : null,
      })
      onSaved?.()
      onEditing?.(false)
    } catch (e) {
      onError?.(
        e instanceof SyntaxError
          ? t('templateApproval.invalid')
          : (e as Error).message
      )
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
          <label>
            {t('templateApproval.schema')}
            <textarea
              className={control + ' font-mono'}
              rows={9}
              value={schema}
              onChange={(e) => setSchema(e.target.value)}
            />
          </label>
          <label>
            {t('templateApproval.legal')}
            <textarea
              className={control + ' font-mono'}
              rows={9}
              value={legal}
              onChange={(e) => setLegal(e.target.value)}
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
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            {(['schema', 'legal'] as const).map((key) => (
              <details key={key} className="bg-sunken min-w-0 rounded-lg p-3">
                <summary className="cursor-pointer text-sm font-semibold">
                  {t(`templateApproval.${key}`)}
                </summary>
                <pre className="mt-2 max-h-80 overflow-auto text-sm">
                  {key === 'schema' ? schema : legal}
                </pre>
              </details>
            ))}
          </div>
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

  return { fields, setFields, required, setRequired, items, setItems }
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
  const { fields, setFields, required, setRequired, items, setItems } = value
  return (
    <>
      {editing ? (
        <ExpertFieldsPanel fields={fields} setFields={setFields} />
      ) : (
        <div>
          <h3 className="text-h3">
            {t('reviewChecklists.expertFields.title')}
          </h3>
          <p className="mt-2">
            {fields.map((f) => fieldLabel(f)).join(' · ') ||
              t('reviewChecklists.expertFields.any')}
          </p>
        </div>
      )}
      <fieldset className="space-y-3">
        <legend className="text-h3">{t('templateApproval.choice')}</legend>
        {editing ? (
          <div className="flex flex-wrap gap-4">
            {[true, false].map((value) => (
              <label key={String(value)} className="flex items-center gap-2">
                <input
                  type="radio"
                  name="checklist"
                  checked={required === value}
                  onChange={() => setRequired(value)}
                />
                {t(value ? 'templateApproval.yes' : 'templateApproval.no')}
              </label>
            ))}
          </div>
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
        {required && (
          <>
            {items.map((item) => (
              <article
                key={item.code}
                className="border-border-subtle space-y-1 border-t pt-3 text-sm break-words"
              >
                <strong>
                  {item.name} · {t(`reviewChecklists.level.${item.level}`)}
                </strong>
                {(['purpose', 'basis', 'source'] as const).map(
                  (key) =>
                    item[key] && (
                      <p key={key}>
                        {t(`reviewChecklists.form.${key}`)} · {item[key]}
                      </p>
                    )
                )}
                {editing && (
                  <div className="flex gap-2">
                    <button
                      type="button"
                      className="btn btn-ghost"
                      onClick={() => setRow(item)}
                    >
                      {t('reviewChecklists.editNamed', { name: item.name })}
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost text-danger"
                      onClick={() => setItems(items.filter((x) => x !== item))}
                    >
                      {t('reviewChecklists.removeNamed', { name: item.name })}
                    </button>
                  </div>
                )}
              </article>
            ))}
            {!items.some((i) => i.level === 'REQUIRED') && (
              <p className="text-warning">
                {t('reviewChecklists.needRequired')}
              </p>
            )}
            {editing && items.length < MAX_ITEMS && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setRow('new')}
              >
                {t('reviewChecklists.addItem')}
              </button>
            )}
          </>
        )}
      </fieldset>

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
            setRow(null)
          }}
        />
      )}
    </>
  )
}
