import { useState, type RefObject } from 'react'
import { useNavigate } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { FileJson, X } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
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
  allowNavigation,
}: {
  /** The page's unsaved-input guard; set once saved so opening the template does not prompt */
  allowNavigation: RefObject<boolean>
}) {
  const { t } = useTranslation('knowledge')
  const navigate = useNavigate()
  const create = useCreateTemplate()
  const { data: templates } = useTemplates()
  const [fileName, setFileName] = useState<string | null>(null)
  const [input, setInput] = useState<NewTemplateInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const describe = (e: TemplateJsonError) =>
    t(`templateImport.errors.${e.key}`, {
      field: 'field' in e ? e.field : undefined,
      id: 'id' in e ? e.id : undefined,
    })

  const pick = async (file?: File) => {
    if (!file) return
    setInput(null)
    setError(null)
    setFileName(file.name)
    if (!/\.json$/i.test(file.name))
      return setError(t('templateImport.errors.notJsonFile'))
    const result = parseTemplateJson(await file.text())
    if (result.ok) setInput(result.input)
    else setError(describe(result.error))
  }
  const clear = () => {
    setFileName(null)
    setInput(null)
    setError(null)
  }

  // The server matches templates by code, so an existing code gets a new draft version
  const existing = input
    ? templates?.find(
        (tpl) => tpl.code?.toLowerCase() === input.code.toLowerCase()
      )
    : undefined
  const latest = existing?.versions[0]
  const nextVersion = latest
    ? latest.version + (latest.status === 'DRAFT' ? 0 : 1)
    : 1
  const computed = input?.fields.filter((f) => f.fillMode === 'computed')
  const triggers = input?.legalMetadata?.expertReviewTriggers?.length ?? 0

  const save = () => {
    if (!input) return
    setBusy(true)
    setError(null)
    create(null, input)
      .then((id) => {
        allowNavigation.current = true
        navigate(`/knowledge/templates/${id}`)
      })
      .catch((err: Error) => setError(err.message))
      .finally(() => setBusy(false))
  }

  return (
    <section className="paper p-5 md:p-6" aria-labelledby="new-json">
      <h2 id="new-json" className="text-h2 flex items-center gap-2">
        {t('templateImport.title')}
        <HelpTip label={t('templateImport.title')}>
          {t('templateImport.help')}
        </HelpTip>
      </h2>
      {fileName ? (
        <div className="border-border rounded-control mt-4 flex items-center gap-3 border p-3 text-sm">
          <FileJson size={18} aria-hidden="true" className="shrink-0" />
          <p className="text-fg-strong min-w-0 flex-1 truncate font-semibold">
            {fileName}
          </p>
          <button
            type="button"
            onClick={clear}
            disabled={busy}
            aria-label={t('templateImport.remove', { name: fileName })}
            className={iconBtn}
          >
            <X size={16} aria-hidden="true" />
          </button>
        </div>
      ) : (
        <label className="btn btn-press btn-secondary mt-4 cursor-pointer focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-(--focus-ring)">
          <FileJson size={16} aria-hidden="true" />
          {t('templateImport.choose')}
          <input
            type="file"
            accept=".json,application/json"
            className="sr-only"
            onChange={(e) => {
              void pick(e.target.files?.[0])
              e.target.value = ''
            }}
          />
        </label>
      )}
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
            disabled={busy}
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
    </section>
  )
}
