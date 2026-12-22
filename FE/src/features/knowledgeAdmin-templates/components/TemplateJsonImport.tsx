import { useEffect, useRef, useState, type RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FileJson, X } from 'lucide-react'
import { useCreateTemplate, useTemplates } from '../hooks/useTemplates'
import {
  parseTemplateJson,
  type TemplateJsonError,
} from '../utils/templateJson'
import type { NewTemplateInput } from '../types'

const iconBtn = 'btn btn-ghost px-2'

/**
 * Saves a template draft from a JSON file shaped like the admin API body, keeping field ids, formulas and
 * min/max exactly as written. The form editor below rebuilds ids from labels, so it cannot do this.
 */
export function TemplateJsonImport({
  file,
  onClear,
  allowNavigation,
}: {
  /** The JSON file the page's upload box received */
  file: File
  onClear: () => void
  /** The page's unsaved-input guard; set once saved so opening the template does not prompt */
  allowNavigation: RefObject<boolean>
}) {
  const { t } = useTranslation('knowledge')
  const navigate = useNavigate()
  const create = useCreateTemplate()
  const { data: templates } = useTemplates()
  const [input, setInput] = useState<NewTemplateInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const selection = useRef(0)

  const describe = (e: TemplateJsonError) =>
    t(`templateImport.errors.${e.key}`, {
      field: 'field' in e ? e.field : undefined,
      id: 'id' in e ? e.id : undefined,
    })

  // Parse again whenever the page hands over another file; a slower earlier read is ignored
  useEffect(() => {
    const revision = ++selection.current
    setInput(null)
    setError(null)
    file
      .text()
      .then((text) => {
        if (revision !== selection.current) return
        const result = parseTemplateJson(text)
        if (result.ok) setInput(result.input)
        else setError(describe(result.error))
      })
      .catch(() => {
        if (revision === selection.current)
          setError(t('templateImport.readError'))
      })
    // describe and t only format messages; the file alone decides when to parse
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  // The server matches templates by code, so an existing code gets a new draft version
  const existing = input
    ? templates?.find(
        (tpl) => tpl.code?.toLowerCase() === input.code.toLowerCase()
      )
    : undefined
  const latest = existing?.versions[0]
  // Revision this edit started from: a refetch (SignalR, focus) must not move it past someone else's save
  const [base, setBase] = useState(() => ({ id: existing?.id, revision: latest?.revision }))
  if (base.id !== existing?.id) setBase({ id: existing?.id, revision: latest?.revision })
  const nextVersion = latest
    ? latest.version + (latest.status === 'DRAFT' || latest.status === 'REJECTED' ? 0 : 1)
    : 1
  const computed = input?.fields.filter((f) => f.fillMode === 'computed')
  const triggers = input?.legalMetadata?.expertReviewTriggers?.length ?? 0

  const save = () => {
    if (!input) return
    setBusy(true)
    setError(null)
    create(null, {...input, expectedRevision: base.revision})
      .then((id) => {
        allowNavigation.current = true
        navigate(`/knowledge/templates/${id}`)
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    // The page's start chooser names this panel, so it carries no heading of its own
    <div>
      <div className="border-border rounded-control flex items-center gap-3 border p-3 text-sm">
        <FileJson size={18} aria-hidden="true" className="shrink-0" />
        <p className="text-fg-strong min-w-0 flex-1 truncate font-semibold">
          {file.name}
        </p>
        <button
          type="button"
          onClick={onClear}
          disabled={busy}
          aria-label={t('templateImport.remove', { name: file.name })}
          className={iconBtn}
        >
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {input && (
        <div className="mt-4 space-y-3 text-sm">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1">
            <dt className="font-semibold">{t('templateImport.code')}</dt>
            <dd className="num">{input.code}</dd>
            <dt className="font-semibold">{t('templateImport.name')}</dt>
            <dd>{input.title}</dd>
            <dt className="font-semibold">{t('templateImport.taxYear')}</dt>
            <dd className="num">{input.taxYear}</dd>
            <dt className="font-semibold">{t('templateImport.fields')}</dt>
            <dd className="num">
              {t('templateImport.fieldCount', {
                count: input.fields.length,
                computed: computed?.length ?? 0,
              })}
            </dd>
            <dt className="font-semibold">{t('templateImport.triggers')}</dt>
            <dd className="num">{triggers}</dd>
          </dl>
          <p className="num break-words">
            {input.fields.map((f) => f.id).join(', ')}
          </p>
          <button
            type="button"
            onClick={save}
            disabled={busy || latest?.status === 'PENDING_APPROVAL'}
            className="btn btn-press btn-primary"
          >
            {busy
              ? t('templateImport.saving')
              : existing
                ? t('templateImport.saveVersion', { version: nextVersion })
                : t('templateImport.save')}
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="text-danger mt-2 text-sm">
          {error}
        </p>
      )}
    </div>
  )
}
