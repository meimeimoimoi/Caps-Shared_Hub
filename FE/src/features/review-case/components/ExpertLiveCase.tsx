import { CaseDisclosure } from './CaseDisclosure'
import type { DraftField, FixItemDto } from '../types'
import { TemplateLayout } from '@/features/drafting/components/TemplateLayout'
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { useTranslation } from 'react-i18next'
import { ExtensionForm, ExtensionStatus } from './CaseExtension'
import { Link } from 'react-router-dom'
import {
  ArrowLeft,
  CircleX,
  FileCheck2,
  Send,
  ShieldCheck,
  Wallet,
  LoaderCircle,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Toast } from '@/components/ui/feedback/toast'
import { Modal } from '@/components/ui/feedback/modal'
import {
  addDisputeStatement,
  downloadSourceFile,
  reviewCaseActions,
  SERVICE_CONTRACT_VERSION,
} from '../api/reviewCaseApi'
import { useDocumentTypes } from '@/features/marketplace/hooks/useDocumentTypes'
import { useCaseError, useCaseRun, useLiveCase } from '../hooks/useReviewCases'
import {
  caseCode,
  claimable,
  RETURN_REASONS,
  returnOf,
  filingParts,
  taxPeriod,
} from '../mapper'
import { caseText, evidenceOpen, fieldClass, useCaseFormat } from '../ui'
import { CaseAttachments } from './CaseAttachments'
import { CaseEvidence } from './CaseEvidence'
import { CompensationClaim } from './CompensationClaim'
import { FloatingCaseChat } from './CaseChat'
import { Deadline } from './CaseUi'
import {
  CaseStatusCard,
  CaseStatusLayout,
  CaseStatusActions,
  CaseStatusNotice,
  CaseReviewLinks,
} from './CaseStatusCard'
import { FileView, type PreviewFile } from './FilePreview'
import { FixRequestList } from './FixRequestList'
import { RevisedContentView } from './RevisedContentView'
import { SettlementStatement } from './SettlementStatement'
import { useSettlementReason } from '../hooks/useSettlementReason'
import { fieldText } from './fieldText'
import { cn } from '@/lib/utils'

const expertFieldClass = cn(
  fieldClass,
  'outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/20'
)

const MAX_TEXT = 4000
// Structural keys of a draft, not fields an expert reviews
const HIDDEN_FIELDS = new Set(['title', 'sections'])
const AUTOSAVE_MS = 1500
// A failed autosave (network or server down) tries again this often
const RETRY_MS = 30_000
// The result form is also kept in this browser until the case leaves the expert's hands, so a closed tab or a
// dropped connection loses nothing; the server keeps only the template fields (2026-12-23)
type StoredDraft = {
  result?: 'VERIFIED' | 'CANNOT_VERIFY'
  summary?: string
  reason?: string
  citeText?: string
  /** Only while the server has not got them */
  fields?: Record<string, string>
  removed?: string[]
}
const DRAFT_PREFIX = 'review-draft:'
function readDraft(key: string): StoredDraft | null {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null') as StoredDraft | null
  } catch {
    return null
  }
}
function clearDrafts(caseId: string) {
  try {
    for (const round of ['review', 'fix'])
      localStorage.removeItem(`${DRAFT_PREFIX}${caseId}:${round}`)
  } catch {
    // Storage may be unavailable
  }
}
const EDITING_STATUSES = [
  'IN_REVIEW',
  'AWAITING_USER_INFORMATION',
  'AWAITING_FIX',
]
// Mirrors ReviewCase.MaxCitations / MaxCitationLength on the server
const MAX_CITATIONS = 20
const MAX_CITATION_LENGTH = 500
const ATTESTED_TASKS = ['T1', 'T2', 'T3'] as const
const CHAT_STATUSES = [
  'IN_REVIEW',
  'AWAITING_USER_INFORMATION',
  'AWAITING_ACCEPTANCE',
  'AWAITING_FIX',
]

/** A required text and one button; used for every action that needs the expert's words. */
// Expert-side deadlines turn amber within the last 24 hours

function TextAction({
  label,
  submit,
  busy,
  danger,
  primary = false,
  placeholder,
  second,
  onSubmit,
}: {
  label: string
  submit: string
  busy: boolean
  danger?: boolean
  primary?: boolean
  placeholder?: string
  /** A second required field; the server counts both against one limit */
  second?: { label: string; placeholder: string }
  onSubmit: (text: string, second: string) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  const [more, setMore] = useState('')
  const ready = !!text.trim() && (!second || !!more.trim())
  const fields = [
    { id, label, placeholder, value: text, set: setText },
    ...(second
      ? [{ id: `${id}-2`, ...second, value: more, set: setMore }]
      : []),
  ]
  return (
    <form
      className="space-y-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (ready) onSubmit(text.trim(), more.trim())
      }}
    >
      {fields.map((field) => (
        <div key={field.id} className="space-y-3">
          <label
            htmlFor={field.id}
            className="text-fg-strong block text-sm font-semibold"
          >
            {field.label}{' '}
            <span className="text-danger" aria-hidden="true">
              *
            </span>
          </label>
          <textarea
            id={field.id}
            placeholder={field.placeholder}
            required
            rows={3}
            maxLength={second ? MAX_TEXT / 2 - 50 : MAX_TEXT}
            value={field.value}
            onChange={(e) => field.set(e.target.value)}
            className={cn(expertFieldClass, 'resize-y')}
          />
        </div>
      ))}
      <CaseStatusActions>
        <button
          type="submit"
          disabled={busy || !ready}
          className={cn(
            'btn btn-press disabled:opacity-60',
            danger
              ? 'bg-danger text-paper hover:opacity-90'
              : primary
                ? 'btn-primary'
                : 'btn-secondary'
          )}
        >
          {submit}
        </button>
      </CaseStatusActions>
    </form>
  )
}

function DeliverForm({
  caseId,
  busy,
  source,
  draft,
  canDeliver,
  schema,
  templateVersionId,
  sourceFile,
  fixItems = null,
  delivered,
  onSaveDraft,
  onSaveManual,
  onSubmit,
}: {
  caseId: string
  busy: boolean
  /** The template's fields, so each one shows its form label and group instead of its key */
  schema: DraftField[] | null
  /** With the schema, the expert types straight into the template's Word layout */
  templateVersionId: string | null
  /** The document as the client sent it (their upload, or the AI draft in its Word template), view-only */
  sourceFile: PreviewFile | null
  /** False while waiting for the client's information: the draft can be saved but not delivered */
  canDeliver: boolean
  /** The errors the client listed: each one needs an answer before the result goes back */
  fixItems?: FixItemDto[] | null
  /** The first result, to start the fixed one from */
  delivered?: {
    result: 'VERIFIED' | 'CANNOT_VERIFY'
    summary: string
    reason: string
    citations: string[]
  }
  /** The AI draft under review; its fields can be edited or removed. */
  source: Record<string, unknown> | null
  /** The revision the expert saved earlier, so edits survive leaving the page */
  draft: Record<string, unknown> | null
  /** Saves the revision quietly; the form calls it shortly after each edit */
  onSaveDraft: (revised: Record<string, unknown> | null) => Promise<unknown>
  /** "Lưu nháp": saves like the autosave and logs the time in the case log */
  onSaveManual: (revised: Record<string, unknown> | null) => void
  onSubmit: (
    result: 'VERIFIED' | 'CANNOT_VERIFY',
    summary: string,
    reason: string | null,
    citations: string[],
    revised: Record<string, unknown> | null,
    fixReplies: { fixed: boolean; reply: string }[] | null
  ) => void
}) {
  const { t } = useTranslation('reviewCase')
  const id = useId()
  const storeKey = `${DRAFT_PREFIX}${caseId}:${fixItems ? 'fix' : 'review'}`
  const [stored] = useState(() => readDraft(storeKey))
  const [result, setResult] = useState<'VERIFIED' | 'CANNOT_VERIFY'>(
    stored?.result ?? delivered?.result ?? 'VERIFIED'
  )
  const [summary, setSummary] = useState(
    stored?.summary ?? delivered?.summary ?? ''
  )
  const [reason, setReason] = useState(
    stored?.reason ?? delivered?.reason ?? ''
  )
  const [citeText, setCiteText] = useState(
    stored?.citeText ?? delivered?.citations.join('\n') ?? ''
  )
  const [replies, setReplies] = useState<
    { fixed: boolean | null; reply: string }[]
  >(() => (fixItems ?? []).map(() => ({ fixed: null, reply: '' })))
  const setReplyAt = (i: number, change: Partial<(typeof replies)[number]>) =>
    setReplies((all) =>
      all.map((r, at) => (at === i ? { ...r, ...change } : r))
    )
  // T1-T3 must be confirmed before delivery (attestation)
  const [checked, setChecked] = useState<string[]>([])
  const citations = citeText
    .split('\n')
    .map((c) => c.trim())
    .filter(Boolean)
  // A template field the draft lacks (an empty draft has them all) starts blank, for the expert to fill
  const [fields, setFields] = useState<Record<string, string>>(
    () =>
      stored?.fields ??
      Object.fromEntries(
        [
          ...Object.entries(source ?? {}),
          ...(schema ?? [])
            .filter((f) => !(f.id in (source ?? {})))
            .map((f) => [f.id, ''] as const),
        ].map(([k, v]) => [k, fieldText(draft && k in draft ? draft[k] : v)])
      )
  )
  // A field missing from the saved draft was removed by the expert
  const [removed, setRemoved] = useState<string[]>(
    () =>
      stored?.removed ??
      (draft ? Object.keys(source ?? {}).filter((k) => !(k in draft)) : [])
  )
  const cannot = result === 'CANNOT_VERIFY'
  // T2 is reviewing what the client sent, an AI draft or their own file, so every case has it
  const tasks = ATTESTED_TASKS
  // What still blocks delivery, named by the field labels the expert sees
  const missing = [
    replies.some((r) => r.fixed === null || !r.reply.trim()) &&
      t('fix.missingReplies'),
    !summary.trim() && t('live.expert.summary'),
    cannot && !reason.trim() && t('live.expert.cannotVerifyReason'),
    !cannot && citations.length === 0 && t('live.expert.citations'),
    (citations.length > MAX_CITATIONS ||
      citations.some((c) => c.length > MAX_CITATION_LENGTH)) &&
      t('live.expert.citationsLimit', {
        max: MAX_CITATIONS,
        length: MAX_CITATION_LENGTH,
      }),
    tasks.some((k) => !checked.includes(k)) &&
      t('live.expert.missingAttest', { count: tasks.length }),
  ].filter((x): x is string => Boolean(x))
  const ready = missing.length === 0
  const [tried, setTried] = useState(false)
  // Delivery goes through a confirmation step before it is sent
  const [confirming, setConfirming] = useState(false)
  // Fields that were not text go back as JSON when they still parse
  const revised = () =>
    source &&
    Object.fromEntries(
      Object.entries(fields)
        // A template field left blank was never part of the draft, so it is not sent
        .filter(([k, v]) => !removed.includes(k) && (k in source || v !== ''))
        .map(([k, v]) => {
          if (!(k in source) || typeof source[k] === 'string') return [k, v]
          try {
            return [k, JSON.parse(v)]
          } catch {
            return [k, v]
          }
        })
    )
  // Autosave: a pause in editing saves the revision, so nothing is lost on leaving the page
  const payload = source ? JSON.stringify(revised()) : null
  // Fields restored from this browser are not on the server yet
  const savedPayload = useRef(stored?.fields ? null : payload)
  const [saveState, setSaveState] = useState<
    { saving: true } | { savedAt: Date } | { error: string } | null
  >(null)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    if (!(saveState && 'error' in saveState)) return
    const timer = setTimeout(() => setRetry((n) => n + 1), RETRY_MS)
    return () => clearTimeout(timer)
  }, [saveState])
  // saveState changes when the server got the fields, which drops them from the copy
  useEffect(() => {
    const unsynced = payload !== null && payload !== savedPayload.current
    try {
      localStorage.setItem(
        storeKey,
        JSON.stringify({
          result,
          summary,
          reason,
          citeText,
          ...(unsynced && { fields, removed }),
        } satisfies StoredDraft)
      )
    } catch {
      // Storage full or off: the server autosave still runs
    }
  }, [
    storeKey,
    result,
    summary,
    reason,
    citeText,
    fields,
    removed,
    payload,
    saveState,
  ])
  const toMessage = useCaseError()
  // The page re-renders every second (deadline clocks): the latest callbacks live in a ref so they do not restart the timer
  const latest = useRef({ onSaveDraft, toMessage })
  useEffect(() => {
    latest.current = { onSaveDraft, toMessage }
  })
  useEffect(() => {
    if (payload === null || payload === savedPayload.current) return
    const timer = setTimeout(() => {
      setSaveState({ saving: true })
      latest.current.onSaveDraft(JSON.parse(payload)).then(
        () => {
          savedPayload.current = payload
          setSaveState({ savedAt: new Date() })
        },
        (e: unknown) => setSaveState({ error: latest.current.toMessage(e) })
      )
    }, AUTOSAVE_MS)
    return () => clearTimeout(timer)
  }, [payload, retry])
  // The appendix keys every draft carries have no template field, so their labels live in the copy
  const appendixLabels: Record<string, string> = t('live.expert.fieldLabels', {
    returnObjects: true,
  })
  const [copyShown, setCopyShown] = useState<'edited' | 'source'>('edited')
  const setField = (fieldId: string, value: string) =>
    setFields((current) => ({ ...current, [fieldId]: value }))
  const labelOf = (key: string) =>
    schema?.find((f) => f.id === key)?.label ?? appendixLabels[key] ?? key
  // The draft's template as the drafting layout expects it: only its id (for the sample .docx) and fields matter
  const layoutTemplate =
    schema && templateVersionId
      ? {
          id: templateVersionId,
          templateId: '',
          version: 0,
          title: '',
          description: '',
          category: '',
          status: 'ACTIVE' as const,
          updatedAt: '',
          fields: schema,
          hasFile: true,
        }
      : null
  // Grouped as on the template, in its order; keys the template does not list come last
  const groups = Object.keys(fields)
    .filter((key) => !HIDDEN_FIELDS.has(key))
    .map((key) => {
      const at = schema?.findIndex((f) => f.id === key) ?? -1
      return {
        key,
        at: at < 0 ? Infinity : at,
        group: (at >= 0 && schema?.[at].group) || t('live.expert.otherFields'),
      }
    })
    .sort((x, y) => x.at - y.at)
    .reduce<[string, string[]][]>((acc, { key, group }) => {
      const last = acc.find(([g]) => g === group)
      if (last) last[1].push(key)
      else acc.push([group, [key]])
      return acc
    }, [])
  return (
    <form
      className="space-y-4"
      // The missing-fields line below replaces the browser's one-field-at-a-time bubbles
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        setTried(true)
        // Delivery goes through a confirmation step before it is sent
        if (ready && canDeliver) setConfirming(true)
      }}
    >
      {fixItems && (
        <ol className="space-y-4">
          {fixItems.map((item, i) => (
            <li
              key={i}
              className="border-border-subtle space-y-3 rounded-lg border p-4"
            >
              <fieldset className="space-y-3">
                <legend className="text-fg-strong text-sm font-semibold">
                  {t('fix.error', { n: i + 1 })}
                </legend>
                <p className="text-fg-strong break-words whitespace-pre-wrap">
                  {item.error}
                </p>
                <div className="flex flex-wrap gap-4 text-sm">
                  {[true, false].map((fixed) => (
                    <label
                      key={String(fixed)}
                      className="flex items-center gap-2"
                    >
                      <input
                        type="radio"
                        name={`${id}-fix-${i}`}
                        checked={replies[i].fixed === fixed}
                        onChange={() => setReplyAt(i, { fixed })}
                        className="accent-ink size-4"
                      />
                      {t(fixed ? 'fix.fixed' : 'fix.kept')}
                    </label>
                  ))}
                </div>
                <textarea
                  aria-label={t('fix.replyLabel', { n: i + 1 })}
                  rows={2}
                  maxLength={MAX_TEXT}
                  placeholder={t(
                    replies[i].fixed === false
                      ? 'fix.keptPlaceholder'
                      : 'fix.fixedPlaceholder'
                  )}
                  value={replies[i].reply}
                  onChange={(e) => setReplyAt(i, { reply: e.target.value })}
                  className={cn(expertFieldClass, 'resize-y')}
                />
              </fieldset>
            </li>
          ))}
        </ol>
      )}
      <fieldset>
        <legend className="text-fg-strong text-sm font-semibold">
          {t('live.expert.result')}
        </legend>
        <div className="mt-2 flex flex-wrap gap-4 text-sm">
          {(['VERIFIED', 'CANNOT_VERIFY'] as const).map((v) => (
            <label key={v} className="flex items-center gap-2">
              <input
                type="radio"
                name={`${id}-result`}
                checked={result === v}
                onChange={() => setResult(v)}
                className="accent-ink size-4"
              />
              {t(`result.${v}`)}
            </label>
          ))}
        </div>
      </fieldset>
      {/* An empty source ({}) has nothing to edit: no heading without fields */}
      {source && groups.length > 0 && (
        // min-w-0: a fieldset is otherwise as wide as the Word page and pushes past the card
        <fieldset className="min-w-0 space-y-3">
          <legend className="text-fg-strong text-sm font-semibold">
            {t('live.expert.editFields')}
          </legend>
          {/* The expert types straight into the Word layout, the client's copy one click away */}
          {layoutTemplate && (
            <div className="space-y-2">
              {sourceFile && (
                <div className="flex gap-2">
                  {(['edited', 'source'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={copyShown === v}
                      onClick={() => setCopyShown(v)}
                      className={cn(
                        'btn',
                        copyShown === v ? 'btn-primary' : 'btn-secondary'
                      )}
                    >
                      {t(`live.expert.copy.${v}`)}
                    </button>
                  ))}
                </div>
              )}
              {/* Hidden, not unmounted, so the Word layout keeps its zoom and scroll */}
              <div hidden={copyShown === 'source'}>
                <TemplateLayout
                  template={layoutTemplate}
                  input={fields}
                  setValue={setField}
                />
              </div>
              {copyShown === 'source' && sourceFile && (
                <FileView file={sourceFile} downloadable={false} />
              )}
            </div>
          )}
          {/* The field list is only for a draft with no template layout to type into */}
          {!layoutTemplate &&
            groups.map(([group, keys]) => (
              <div key={group} className="space-y-3">
                {groups.length > 1 && (
                  <h4 className="text-fg-muted border-border-subtle border-b pb-1 text-xs font-semibold tracking-wide uppercase">
                    {group}
                  </h4>
                )}
                {keys.map((key, keyIndex) => {
                  const fieldDomId = `${id}-f-${keyIndex}`
                  const original = key in source ? fieldText(source[key]) : ''
                  const edited =
                    !removed.includes(key) && fields[key] !== original
                  return (
                    <div key={key} className="space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2">
                        <label htmlFor={fieldDomId} className="text-fg text-sm">
                          {labelOf(key)}
                        </label>
                        {edited && (
                          <>
                            <span className="text-accent-text text-caption font-semibold">
                              {t('live.expert.fieldChanged')}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                setFields({ ...fields, [key]: original })
                              }
                              className="text-fg-muted hover:text-fg-strong text-caption underline underline-offset-2"
                            >
                              {t('live.expert.undo')}
                            </button>
                          </>
                        )}
                      </div>
                      <textarea
                        id={fieldDomId}
                        rows={1}
                        disabled={removed.includes(key)}
                        value={fields[key]}
                        onChange={(e) =>
                          setFields({ ...fields, [key]: e.target.value })
                        }
                        className={cn(
                          expertFieldClass,
                          'field-sizing-content min-h-11 resize-y disabled:line-through disabled:opacity-60',
                          edited && 'border-accent'
                        )}
                      />
                      {/* Only a field the draft had can be removed; a blank template field is just left empty */}
                      {key in source && (
                        <label className="text-fg-muted flex items-center gap-2 text-sm">
                          <input
                            type="checkbox"
                            checked={removed.includes(key)}
                            onChange={(e) =>
                              setRemoved(
                                e.target.checked
                                  ? [...removed, key]
                                  : removed.filter((r) => r !== key)
                              )
                            }
                            className="accent-ink size-4"
                          />
                          {t('live.expert.removeField')}
                        </label>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          <p
            role="status"
            className={cn(
              'text-sm',
              saveState && 'error' in saveState
                ? 'text-danger'
                : 'text-fg-muted'
            )}
          >
            {saveState && 'saving' in saveState
              ? t('live.expert.saving')
              : saveState && 'savedAt' in saveState
                ? t('live.expert.autoSaved', {
                    time: saveState.savedAt.toLocaleTimeString('vi-VN', {
                      hour: '2-digit',
                      minute: '2-digit',
                    }),
                  })
                : saveState?.error}
          </p>
        </fieldset>
      )}
      {/* An upload the system could not read has no fields: the expert reads the file itself */}
      {!source && sourceFile && (
        <section className="space-y-2">
          <p role="note" className="text-fg text-sm">
            {t('live.expert.unreadable')}
          </p>
          <FileView file={sourceFile} downloadable={false} />
        </section>
      )}
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <label
            htmlFor={`${id}-summary`}
            className="text-fg-strong block text-sm font-semibold"
          >
            {t('live.expert.summary')}{' '}
            <span className="text-danger" aria-hidden="true">
              *
            </span>
          </label>
          <HelpTip label={t('live.expert.summaryHelpLabel')}>
            {t('live.expert.summaryHelp')}
          </HelpTip>
        </div>
        <textarea
          id={`${id}-summary`}
          required
          rows={6}
          maxLength={MAX_TEXT}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          className={cn(expertFieldClass, 'resize-y')}
        />
      </div>
      {cannot && (
        <div className="space-y-2">
          <label
            htmlFor={`${id}-reason`}
            className="text-fg-strong block text-sm font-semibold"
          >
            {t('live.expert.cannotVerifyReason')}{' '}
            <span className="text-danger" aria-hidden="true">
              *
            </span>
          </label>
          <textarea
            id={`${id}-reason`}
            required
            rows={3}
            maxLength={MAX_TEXT}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={cn(expertFieldClass, 'resize-y')}
          />
        </div>
      )}
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <label
            htmlFor={`${id}-citations`}
            className="text-fg-strong block text-sm font-semibold"
          >
            {t('live.expert.citations')}{' '}
            {!cannot && (
              <span className="text-danger" aria-hidden="true">
                *
              </span>
            )}
          </label>
          <HelpTip label={t('live.expert.citationsHelpLabel')}>
            {t('live.expert.citationsHelp')}
          </HelpTip>
        </div>
        <textarea
          id={`${id}-citations`}
          required={!cannot}
          rows={3}
          value={citeText}
          onChange={(e) => setCiteText(e.target.value)}
          className={cn(expertFieldClass, 'resize-y')}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-fg-strong text-sm font-semibold">
          {t('live.expert.attest')}
        </legend>
        {tasks.map((k) => (
          <label key={k} className="text-fg flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={checked.includes(k)}
              onChange={(e) =>
                setChecked(
                  e.target.checked
                    ? [...checked, k]
                    : checked.filter((c) => c !== k)
                )
              }
              className="accent-ink size-4"
            />
            {t(`tasks.${k}`)}
          </label>
        ))}
      </fieldset>
      {tried && missing.length > 0 && (
        <p role="alert" className="text-danger text-sm">
          {t('live.expert.missing', { items: missing.join(', ') })}
        </p>
      )}
      <CaseStatusActions>
        <button
          type="button"
          disabled={busy}
          className="btn btn-press btn-secondary disabled:opacity-60"
          onClick={() => onSaveManual(revised())}
        >
          {t('live.expert.saveDraft')}
        </button>
        {/* Always looks clickable: a greyed-out button read as "no button"; a click says what is missing */}
        {canDeliver && (
          <button
            type="submit"
            disabled={busy}
            className="btn btn-press btn-primary disabled:opacity-60"
          >
            {t(fixItems ? 'fix.deliver' : 'live.expert.deliver')}
          </button>
        )}
      </CaseStatusActions>
      {confirming && (
        <Modal
          title={t('live.expert.confirmDeliver.title')}
          bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
          preventClose={busy}
          closeOnBackdrop
          titleAddon={
            <HelpTip label={t('live.expert.confirmDeliver.title')}>
              {t('live.expert.confirmDeliver.help')}
            </HelpTip>
          }
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-press btn-secondary max-sm:w-full"
                onClick={() => setConfirming(false)}
                disabled={busy}
              >
                {t('live.expert.confirmDeliver.back')}
              </button>
              <button
                type="button"
                disabled={busy}
                className="btn btn-press btn-primary min-w-44 disabled:opacity-60 max-sm:w-full"
                aria-busy={busy}
                onClick={() => {
                  if (busy) return
                  setConfirming(false)
                  onSubmit(
                    result,
                    summary.trim(),
                    cannot ? reason.trim() : null,
                    citations,
                    revised(),
                    fixItems &&
                      replies.map((r) => ({
                        fixed: r.fixed === true,
                        reply: r.reply.trim(),
                      }))
                  )
                }}
              >
                <Send size={17} aria-hidden="true" />
                {t('live.expert.confirmDeliver.confirm')}
              </button>
            </>
          }
        >
          <div className="border-border-subtle divide-border-subtle mt-5 divide-y rounded-lg border">
            <div className="flex items-start gap-3 p-4">
              <span className="bg-accent-soft text-accent-text grid size-9 shrink-0 place-items-center rounded-lg">
                <FileCheck2 size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <h3 className="text-fg-strong text-sm font-semibold">
                  {t('live.expert.confirmDeliver.nextTitle')}
                </h3>
                <p className="text-fg text-sm leading-relaxed">
                  {t('live.expert.confirmDeliver.nextBody')}
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3 p-4">
              <span className="bg-info-soft text-info grid size-9 shrink-0 place-items-center rounded-lg">
                <ShieldCheck size={19} aria-hidden="true" />
              </span>
              <div className="min-w-0 space-y-1">
                <h3 className="text-fg-strong text-sm font-semibold">
                  {t('live.expert.confirmDeliver.feeTitle')}
                </h3>
                <p className="text-fg text-sm leading-relaxed">
                  {t('live.expert.confirmDeliver.feeBody')}
                </p>
              </div>
            </div>
          </div>
          <dl className="bg-sunken/60 mt-4 grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 gap-y-3 rounded-lg p-4 text-sm">
            <dt>{t('live.expert.result')}</dt>
            <dd className="font-semibold">{t(`result.${result}`)}</dd>
            {source && (
              <>
                <dt>{t('live.expert.confirmDeliver.edited')}</dt>
                <dd className="num font-semibold">
                  {
                    Object.keys(fields).filter(
                      (k) =>
                        removed.includes(k) ||
                        fields[k] !== fieldText(source[k])
                    ).length
                  }
                </dd>
              </>
            )}
            <dt>{t('live.expert.citations')}</dt>
            <dd className="num font-semibold">{citations.length}</dd>
          </dl>
          <div className="mt-4">
            <CaseStatusNotice tone="warning">
              {t('live.expert.confirmDeliver.finalWarning')}
            </CaseStatusNotice>
          </div>
        </Modal>
      )}
    </form>
  )
}

// Mirrors ReviewCase.MaxInfoRequests in the workflow service
const MAX_INFO_REQUESTS = 2

function Card({
  title,
  help,
  children,
  anchor,
  collapsed = false,
}: {
  title: string
  help?: string
  children: React.ReactNode
  anchor?: string
  collapsed?: boolean
}) {
  const id = useId()
  if (collapsed)
    return (
      <details
        id={anchor}
        className="paper border-border-subtle scroll-mt-24 rounded-xl border p-5 md:p-6"
      >
        <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer text-base font-semibold">
          {title}
        </summary>
        <div className="mt-5 space-y-4">{children}</div>
      </details>
    )
  return (
    <CaseStatusCard title={title} help={help} headingId={id} anchor={anchor}>
      {children}
    </CaseStatusCard>
  )
}

function ExpertDeadline({
  label,
  dueAt,
  onExpire,
}: {
  label: string
  dueAt: string
  onExpire?: () => void
  soonMs?: number
}) {
  return (
    <Deadline
      label={label}
      dueAt={dueAt}
      onExpire={onExpire}
      presentation="clock"
    />
  )
}

// Same as the server's reminder (ReviewCase.ReminderHours): from here the late rule turns into a warning
const URGENT_MS = 3 * 3_600_000

/** The expert's page of a real case. The client's name and contact details are never shown. */
export function ExpertLiveCase({
  caseId,
  returnTo,
  returnLabel,
}: {
  caseId: string
  returnTo: string
  returnLabel: string
}) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const tr = t as unknown as (key: string, options?: object) => string
  const f = useCaseFormat()
  const settlementReason = useSettlementReason()
  const {
    dto,
    dispute,
    disputePending,
    disputeError,
    refetchDispute,
    view,
    isPending,
    isFetching,
    notFound,
    refetch,
  } = useLiveCase(caseId)
  // A decided dispute: rejected keeps the expert's share (green), upheld refunded the client from it (red)
  const disputeOutcome =
    dispute?.status === 'RESOLVED' && dispute.refundPct != null
      ? (dispute.refundPct ?? 0) > 0
        ? ('upheld' as const)
        : ('rejected' as const)
      : null
  const decisionLabel = disputeOutcome
    ? dispute?.refundPct === 100
      ? t('expertDetail.fullRefund')
      : t(`settlement.dispute.${disputeOutcome}`)
    : null
  const { run, busy } = useCaseRun()
  const toMessage = useCaseError()
  const [toast, setToast] = useState<string | null>(null)
  // The browser copy of the result form goes once the case is out of the expert's hands
  const status = dto?.status
  useEffect(() => {
    if (status && !EDITING_STATUSES.includes(status)) clearDrafts(caseId)
  }, [status, caseId])
  // Current time kept in state and refreshed every minute, never read during render
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(id)
  }, [])
  const [exitMode, setExitMode] = useState<
    'decline' | 'withdraw' | 'return' | null
  >(null)
  const exitCopy =
    exitMode === 'withdraw'
      ? 'expertDetail.withdrawConfirm'
      : exitMode === 'return'
        ? 'expertDetail.returnConfirm'
        : 'expertDetail.declineConfirm'
  const [returnCode, setReturnCode] = useState('')
  // Accepting signs the service contract the client agreed to, so it goes through its own dialog
  const [signing, setSigning] = useState(false)
  const [signed, setSigned] = useState(false)
  const documentTypes = useDocumentTypes()
  const [exitError, setExitError] = useState<string | null>(null)
  const [exitReason, setExitReason] = useState('')
  const exitReasonId = useId()
  // Failed actions stay on screen until dismissed or the next action succeeds
  const [actionError, setActionError] = useState<string | null>(null)
  const expire = useCallback(() => void refetch(), [refetch])

  // First load waits for the dispute too: it adds blocks above the fold. Once shown the page stays,
  // so a case that turns disputed later does not drop what the expert is typing
  const loading =
    isPending ||
    (['DISPUTED', 'RESOLVED'].includes(dto?.status ?? '') &&
      disputePending &&
      !disputeError)
  const [shown, setShown] = useState(false)
  if (!loading && !shown) setShown(true)

  if (isPending || (loading && !shown))
    return (
      <div
        role="status"
        aria-label={t('common:loading')}
        className="bg-sunken h-48 w-full rounded motion-safe:animate-pulse"
      />
    )
  if (!dto || !view)
    return (
      <div className="ep-empty">
        <h1>{t(notFound ? 'notFound.title' : 'errors.failed')}</h1>
        {!notFound && (
          <button
            type="button"
            className="ep-button mb-3"
            onClick={expire}
            disabled={isFetching}
          >
            {t('retry')}
          </button>
        )}
        <Link className="ep-link block" to={returnTo}>
          {returnLabel}
        </Link>
      </div>
    )

  const perform = (
    action: () => Promise<unknown>,
    success = t('live.expert.saved')
  ) =>
    run(action, {
      onSuccess: () => {
        setActionError(null)
        setToast(success)
      },
      onError: (e) => setActionError(toMessage(e)),
    })
  const a = reviewCaseActions
  const open = dto.infoRequests?.find((q) => q.status === 'OPEN')
  const asked = dto.infoRequests?.length ?? 0
  // Whole hours past the delivery deadline, 0 when delivered on time
  const lateHours =
    dto.deliveredAt && dto.deliveryDeadline
      ? Math.max(
          0,
          Math.ceil(
            (new Date(dto.deliveredAt).getTime() -
              new Date(dto.deliveryDeadline).getTime()) /
              3_600_000
          )
        )
      : 0
  const canWithdraw =
    dto.status === 'IN_REVIEW' || dto.status === 'AWAITING_USER_INFORMATION'
  // Handing back without fault closes 2 hours after accepting (ReviewCase.ReturnWindow)
  const returnUntil = dto.acceptedAt
    ? new Date(new Date(dto.acceptedAt).getTime() + 2 * 3_600_000)
    : null
  const canReturn = canWithdraw && !!returnUntil && returnUntil.getTime() > now
  // Reporting after the notice deadline counts as not delivered; an open question has stopped the clock when asked
  const reportedLate =
    !!dto.noticeDeadline &&
    new Date(
      open?.createdAt ??
        (canWithdraw ? now : (dto.settlement?.settledAt ?? dto.updatedAt))
    ).getTime() > new Date(dto.noticeDeadline).getTime()
  const returned = returnOf(dto.declineReason)
  const contractVersion = dto.agreedContractVersion ?? SERVICE_CONTRACT_VERSION
  const bookedType = dto.documentType
    ? (documentTypes?.find((x) => x.code === dto.documentType)?.name ??
      dto.documentType)
    : null
  // Fiscal or special period, first filing or Nth supplement: what the expert compares the file against
  const bookedPeriod =
    dto.periodStart &&
    dto.periodEnd &&
    [
      taxPeriod(dto.periodStart, dto.periodEnd),
      ...filingParts(dto.supplementNo),
    ].join(' · ')
  // What the client booked, kept beside the files so a main document of another type or period stands out
  const bookedLine = [
    bookedType,
    bookedPeriod && t('request.myDocs.period', { period: bookedPeriod }),
  ]
    .filter(Boolean)
    .join(' · ')
  const period = bookedPeriod && (
    <p className="text-fg-strong text-sm">
      {t('live.expert.taxPeriod', { period: bookedPeriod })}
    </p>
  )

  const lateRule =
    dto.expertTerms &&
    t('live.expert.lateRule', {
      hours: dto.expertTerms.latePenaltyHours,
      payout: f.money(dto.expertTerms.latePayout),
      cancel: dto.expertTerms.lateCancelHours,
    })
  const deliveryUrgent =
    !!view.due?.delivery &&
    new Date(view.due.delivery).getTime() - now < URGENT_MS

  const headerDeadline = view.due?.response
    ? { at: view.due.response, label: t('live.expert.responseDue') }
    : view.due?.delivery
      ? { at: view.due.delivery, label: t('panel.IN_REVIEW.due') }
      : view.due?.acceptance
        ? { at: view.due.acceptance, label: t('panel.AWAITING_ACCEPTANCE.due') }
        : view.due?.fix
          ? { at: view.due.fix, label: t('fix.due') }
          : null
  const statementOpen =
    dto.status === 'DISPUTED' &&
    dispute &&
    !dispute.expertStatement &&
    new Date(dispute.statementDueBy).getTime() > now
  const decisionLate = !!dispute && new Date(dispute.decideBy).getTime() < now
  const evidenceDeadline = dispute?.extended
    ? dispute.decideBy
    : dispute?.statementDueBy
  const completed =
    dto.status === 'COMPLETED' || dto.status === 'AUTO_CONFIRMED'
  const closed = [
    'EXPERT_DECLINED',
    'EXPERT_TIMEOUT',
    'WITHDRAWN',
    'CANCELLED_UNPAID',
    'TERMINATED',
    'DELIVERY_OVERDUE',
  ].includes(dto.status)
  const closedReason =
    dto.status === 'EXPERT_DECLINED'
      ? returned
        ? 'returned'
        : dto.declineReason === 'EXPERT_LOCKED'
          ? 'locked'
          : dto.declineReason === 'EXPERT_FIELD_REVOKED'
            ? 'fieldRevoked'
            : dto.acceptedAt
              ? 'withdrawnExpert'
              : dto.declineReason === 'EXPERT_FULL'
                ? 'full'
                : dto.declineReason === 'SERVICE_SUSPENDED'
                  ? 'suspended'
                  : 'declined'
      : dto.status === 'EXPERT_TIMEOUT'
        ? 'timeout'
        : dto.status === 'WITHDRAWN'
          ? 'withdrawnClient'
          : dto.status === 'CANCELLED_UNPAID'
            ? 'unpaid'
            : dto.status === 'DELIVERY_OVERDUE'
              ? 'undelivered'
              : 'noResponse'
  const closedPoints =
    dto.status === 'DELIVERY_OVERDUE'
      ? 3
      : closedReason === 'withdrawnExpert'
        ? reportedLate
          ? 3
          : 2
        : 0
  const archived = completed || closed
  const HistoryContainer = archived ? CaseDisclosure : 'div'
  const hasHistory = Boolean(
    (dto.sourceContent && dto.revisedContent) ||
    dto.extension ||
    dto.infoRequests?.some((q) => q.status === 'ANSWERED')
  )
  const DisputeContainer = dto.status === 'DISPUTED' ? 'div' : 'details'
  const statusDeadline =
    dto.status === 'DISPUTED' && dispute
      ? {
          at: statementOpen ? dispute.statementDueBy : dispute.decideBy,
          label: t(
            statementOpen
              ? 'live.expert.statementDue'
              : 'expertDetail.decisionDue'
          ),
        }
      : dto.status === 'AWAITING_USER_INFORMATION' && open
        ? { at: open.dueAt, label: t('panel.AWAITING_USER_INFORMATION.due') }
        : view.due?.payment && dto.status === 'AWAITING_PAYMENT'
          ? { at: view.due.payment, label: t('panel.AWAITING_PAYMENT.timer') }
          : headerDeadline
  const reviewLinks =
    dto.status === 'DISPUTED' && dispute
      ? [
          {
            target: '#expert-complaint',
            label: t('expertDetail.dispute.complaintTitle'),
          },
          { target: '#expert-statement', label: t('live.expert.statement') },
          {
            target: '#expert-evidence',
            label: t('expertDetail.dispute.evidenceTitle'),
          },
        ]
      : [
          ...(dto.status === 'DISPUTED' && dispute
            ? [
                {
                  target: '#expert-evidence',
                  label: t('expertDetail.dispute.evidenceTitle'),
                },
              ]
            : []),
          ...(dto.status === 'IN_REVIEW' && asked < MAX_INFO_REQUESTS
            ? [
                {
                  target: '#expert-ask-information',
                  label: t('live.expert.askTitle'),
                },
              ]
            : []),
          ...(dto.status === 'IN_REVIEW' || dto.status === 'AWAITING_FIX'
            ? [
                {
                  target: '#expert-delivery',
                  label: t(
                    dto.status === 'AWAITING_FIX'
                      ? 'fix.expertTitle'
                      : 'live.expert.deliverTitle'
                  ),
                },
              ]
            : []),
          ...(open && dto.status === 'AWAITING_USER_INFORMATION'
            ? [
                {
                  target: '#expert-info-request',
                  label: t('live.expert.waitingTitle'),
                },
              ]
            : []),
          ...(dto.status === 'DISPUTED' && dispute
            ? [
                {
                  target: '#expert-statement',
                  label: t(
                    statementOpen
                      ? 'live.expert.statement'
                      : 'expertDetail.complaint'
                  ),
                },
              ]
            : []),
          ...(dto.settlement
            ? [{ target: '#expert-settlement', label: t('settlement.title') }]
            : []),
          ...(dto.reviewSummary && !dto.settlement
            ? [{ target: '#expert-result', label: t('result.title') }]
            : []),
          {
            target: '#expert-original-request',
            label: t('live.expert.request'),
          },
          { target: '#expert-case-files', label: t('expertDetail.files') },
        ]
  const descriptionLines = dto.problemDescription.split('\n')
  const requestBody =
    descriptionLines.length > 1 && descriptionLines[0].trim() === view.title
      ? descriptionLines.slice(1).join('\n').trim() || dto.problemDescription
      : dto.problemDescription

  return (
    <div className="ep-live-case mx-auto max-w-[1360px] text-sm [&_.eyebrow]:text-[13px] [&_.eyebrow]:font-semibold [&_.eyebrow]:tracking-normal [&_.eyebrow]:normal-case [&_.paper]:rounded-xl [&_.paper]:shadow-none [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans">
      <Link
        to={returnTo}
        className="text-fg-muted mb-5 inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {returnLabel}
      </Link>
      <header className="border-border-subtle bg-paper mb-6 grid items-center gap-6 rounded-xl border p-5 md:gap-8 md:p-6">
        <div className="min-w-0">
          <h1 className="font-sans text-[25px] leading-[1.4] font-semibold break-words max-sm:text-[22px]">
            {view.title}
          </h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
            <span className="bg-sunken rounded-md px-2 py-1 font-medium tabular-nums">
              {caseCode(dto.id)}
            </span>
            <span className="text-fg-muted">
              {t('meta.fee')}{' '}
              <strong className="text-fg-strong ml-1.5 font-semibold tabular-nums">
                {f.money(dto.fee)}
              </strong>
            </span>
            <span
              className={cn(
                'ep-status max-w-full shrink-0 tracking-normal! break-words whitespace-normal! normal-case! before:hidden!',
                dto.status === 'PENDING_EXPERT_RESPONSE' ||
                  dto.status === 'AWAITING_FIX'
                  ? 'ep-status-accent'
                  : dto.status === 'IN_REVIEW'
                    ? 'ep-status-info'
                    : dto.status === 'DISPUTED'
                      ? 'ep-status-danger'
                      : dto.status === 'AWAITING_USER_INFORMATION'
                        ? 'ep-status-paused'
                        : 'ep-status-neutral'
              )}
            >
              {tr(`live.expert.status.${dto.status}`)}
            </span>
          </div>
        </div>
      </header>
      {actionError && (
        <div
          role="alert"
          // Sticky: the forms that can fail sit far below the top of the page
          className="border-danger bg-danger-soft text-danger sticky top-20 z-10 mb-6 flex items-start justify-between gap-4 rounded border px-4 py-3 text-sm"
        >
          <p>
            <span className="font-semibold">
              {t('live.expert.actionFailed')}
            </span>{' '}
            {actionError}
          </p>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="shrink-0 font-semibold underline underline-offset-2"
          >
            {t('live.expert.dismissError')}
          </button>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          {claimable(dto) && (
            <CompensationClaim
              caseId={caseId}
              role="expert"
              withEvidence={dto.status !== 'RESOLVED'}
            />
          )}
          {dto.status === 'PENDING_EXPERT_RESPONSE' && (
            <Card title={t('live.expert.decisionTitle')}>
              <CaseStatusLayout
                aside={
                  statusDeadline && (
                    <ExpertDeadline
                      label={statusDeadline.label}
                      dueAt={statusDeadline.at}
                      onExpire={expire}
                    />
                  )
                }
              >
                <CaseReviewLinks links={reviewLinks} />
              </CaseStatusLayout>
              {/* The same summary the client confirmed; the dossier comes without file names before signing */}
              <dl className="divide-border-subtle divide-y text-sm">
                {[
                  [t('request.review.type'), bookedLine],
                  [
                    t('request.review.document'),
                    t('live.expert.mainAfterSigning'),
                  ],
                  ...(dto.dossier?.rows.map((row) => [
                    row.name,
                    row.files.length
                      ? t('request.review.files', { count: row.files.length })
                      : t('request.review.none'),
                  ]) ?? []),
                  [t('request.review.scope'), requestBody],
                ]
                  .filter(([, value]) => value)
                  .map(([label, value]) => (
                    <div
                      key={label}
                      className="grid gap-1 py-3 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-4"
                    >
                      <dt className="text-fg-muted">{label}</dt>
                      <dd className="text-fg-strong wrap-break-word whitespace-pre-wrap">
                        {value}
                      </dd>
                    </div>
                  ))}
              </dl>
              <CaseStatusNotice>
                {t('live.expert.filesAfterSigning')}
              </CaseStatusNotice>
              {dto.expertTerms && (
                <dl>
                  <dt className="text-fg-muted text-xs font-medium">
                    {t('live.expert.payoutLabel')}
                  </dt>
                  <dd className="text-fg-strong mt-2 text-[24px] leading-tight font-semibold tabular-nums">
                    {f.money(dto.expertTerms.payout)}
                  </dd>
                  <dd className="text-fg-strong mt-1 text-sm">
                    {t('live.expert.disputePayout', {
                      payout: f.money(dto.expertTerms.disputePayout),
                    })}
                  </dd>
                </dl>
              )}
              <CaseStatusActions>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setExitError(null)
                    setExitReason('')
                    setExitMode('decline')
                  }}
                  className="btn bg-danger-soft text-danger hover:bg-danger/15 focus-visible:outline-danger inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border-0 px-4 text-sm font-semibold shadow-none transition-colors outline-none focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-60"
                >
                  <CircleX size={16} aria-hidden="true" />
                  {t('live.expert.decline')}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSigned(false)
                    setSigning(true)
                  }}
                  className="btn btn-press btn-primary min-h-11 shadow-none! disabled:opacity-60"
                >
                  {t('live.expert.accept')}
                </button>
              </CaseStatusActions>
            </Card>
          )}
          {dto.status !== 'PENDING_EXPERT_RESPONSE' &&
            dto.status !== 'RESOLVED' &&
            !archived && (
              <Card title={tr(`live.expert.status.${dto.status}`)}>
                <CaseStatusLayout
                  aside={
                    statusDeadline && (
                      <ExpertDeadline
                        label={statusDeadline.label}
                        dueAt={statusDeadline.at}
                        onExpire={expire}
                      />
                    )
                  }
                >
                  <CaseReviewLinks links={reviewLinks} />
                </CaseStatusLayout>
                {dto.status === 'DISPUTED' && dispute && (
                  <CaseStatusNotice tone={statementOpen ? 'warning' : 'info'}>
                    {t(
                      statementOpen
                        ? 'expertDetail.dispute.nextStatement'
                        : evidenceOpen(dispute)
                          ? 'expertDetail.dispute.nextEvidence'
                          : 'expertDetail.dispute.nextWait'
                    )}
                  </CaseStatusNotice>
                )}
                {open && dto.status === 'AWAITING_USER_INFORMATION' && (
                  <CaseStatusNotice>
                    {t('live.expert.deliveryPaused')}
                  </CaseStatusNotice>
                )}
                {dto.status === 'AWAITING_FIX' && (
                  <CaseStatusNotice tone="warning">
                    {t('fix.expertNotice')}
                  </CaseStatusNotice>
                )}
                {lateRule && deliveryUrgent && dto.status === 'IN_REVIEW' && (
                  <CaseStatusNotice tone="warning">{lateRule}</CaseStatusNotice>
                )}
              </Card>
            )}
          {closed && (
            <Card
              anchor="expert-settlement"
              title={t('expertDetail.closed.title')}
              help={t('expertDetail.closed.help')}
            >
              <CaseStatusNotice tone={closedPoints ? 'warning' : 'info'}>
                <strong className="text-base">
                  {tr(`expertDetail.closed.reasons.${closedReason}`)}
                </strong>
              </CaseStatusNotice>
              <dl>
                <div className="bg-accent-soft rounded-lg p-4">
                  <dt className="text-accent-text text-sm font-medium">
                    {t('settlement.expert')}
                  </dt>
                  <dd className="text-fg-strong mt-2 text-xl font-semibold break-words tabular-nums">
                    {dto.settlement?.expertAmount == null
                      ? t(
                          dto.status === 'CANCELLED_UNPAID' && !dto.paidAt
                            ? 'expertDetail.closed.noPayment'
                            : 'expertDetail.amountPending'
                        )
                      : f.money(dto.settlement.expertAmount)}
                  </dd>
                </div>
              </dl>
              <div className="border-border-subtle flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <span className="text-fg-strong flex items-center gap-2 text-sm font-semibold">
                  {t('expertDetail.closed.violationTitle')}
                  <HelpTip label={t('expertDetail.closed.violationTitle')}>
                    {t('expertDetail.closed.violationHelp')}
                  </HelpTip>
                </span>
                <span
                  className={cn(
                    'rounded-md px-3 py-2 text-sm font-semibold',
                    closedPoints
                      ? 'bg-danger-soft text-danger'
                      : 'bg-success-soft text-success'
                  )}
                >
                  {closedPoints
                    ? t('expertDetail.closed.points', { count: closedPoints })
                    : t('expertDetail.closed.noViolation')}
                </span>
              </div>
              {/* Shown open: why it went back is the point of this card, next to what was booked */}
              {returned && (
                <div className="space-y-1 text-sm">
                  <p className="text-fg-strong font-semibold">
                    {t('expertDetail.returnConfirm.reasonCode')}:{' '}
                    {tr(`live.returnReasons.${returned.code}`)}
                  </p>
                  {bookedType && (
                    <p className="text-fg">
                      {t('live.expert.bookedType', { type: bookedType })}
                    </p>
                  )}
                  <p className="text-fg break-words whitespace-pre-wrap">
                    {returned.detail}
                  </p>
                </div>
              )}
              {dto.declineReason &&
                !returned &&
                ![
                  'EXPERT_FULL',
                  'SERVICE_SUSPENDED',
                  'EXPERT_WITHDREW',
                  'EXPERT_LOCKED',
                  'EXPERT_FIELD_REVOKED',
                  'CLIENT_WITHDREW',
                ].includes(dto.declineReason) && (
                  <details>
                    <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer text-sm font-semibold">
                      {t('expertDetail.closed.reasonDetails')}
                    </summary>
                    <p className="text-fg mt-3 break-words whitespace-pre-wrap">
                      {dto.declineReason}
                    </p>
                  </details>
                )}
              {dto.settlement && (
                <details>
                  <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer text-sm font-semibold">
                    {t('expertDetail.statement')}
                  </summary>
                  <div className="mt-3 space-y-3">
                    <p className="text-fg text-sm">
                      {settlementReason(dto.settlement.refundReason)}
                    </p>
                    <SettlementStatement
                      role="EXPERT"
                      code={caseCode(dto.id)}
                      serviceName={view.serviceName}
                      fee={dto.fee}
                      paidAt={dto.paidAt}
                      settlement={dto.settlement}
                    />
                  </div>
                </details>
              )}
            </Card>
          )}
          {completed && (
            <Card
              anchor="expert-settlement"
              title={t('expertDetail.completed.title')}
              help={t('expertDetail.completed.help')}
            >
              <CaseStatusNotice tone="success">
                {t(
                  dto.status === 'AUTO_CONFIRMED'
                    ? 'expertDetail.completed.autoAccepted'
                    : 'expertDetail.completed.clientAccepted'
                )}
              </CaseStatusNotice>
              <CaseStatusLayout
                aside={
                  <dl className="bg-accent-soft flex h-full flex-col justify-center rounded-lg p-4">
                    <dt className="text-accent-text text-sm font-medium">
                      {t('settlement.expert')}
                    </dt>
                    <dd className="text-fg-strong mt-2 text-2xl font-semibold break-words tabular-nums">
                      {dto.settlement?.expertAmount == null
                        ? t('expertDetail.amountPending')
                        : f.money(dto.settlement.expertAmount)}
                    </dd>
                  </dl>
                }
              >
                <div className="space-y-3">
                  <span
                    className={cn(
                      'inline-flex rounded-md px-3 py-1.5 text-sm font-semibold',
                      dto.result === 'VERIFIED'
                        ? 'bg-success-soft text-success'
                        : 'bg-warning-soft text-warning'
                    )}
                  >
                    {dto.result
                      ? t(`result.${dto.result}`)
                      : t('expertDetail.completed.resultUnknown')}
                  </span>
                  {dto.reviewSummary && (
                    <p className="text-fg-strong line-clamp-3 text-base leading-relaxed break-words whitespace-pre-wrap">
                      {dto.reviewSummary}
                    </p>
                  )}
                  {dto.deliveredAt && (
                    <time
                      dateTime={dto.deliveredAt}
                      className="text-fg block text-sm"
                    >
                      {t(
                        lateHours > 0
                          ? 'live.expert.deliveredLate'
                          : 'live.expert.deliveredOnTime',
                        { time: f.at(dto.deliveredAt), hours: lateHours }
                      )}
                    </time>
                  )}
                </div>
              </CaseStatusLayout>
              <CaseReviewLinks
                links={[
                  ...(dto.reviewSummary
                    ? [
                        {
                          target: '#expert-result',
                          label: t('expertDetail.completed.fullResult'),
                        },
                      ]
                    : []),
                  {
                    target: '#expert-case-files',
                    label: t('expertDetail.files'),
                  },
                ]}
              />
              {dto.settlement && (
                <details>
                  <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer text-sm font-semibold">
                    {t('expertDetail.statement')}
                  </summary>
                  <div className="mt-3 space-y-3">
                    <p className="text-fg text-sm">
                      {settlementReason(dto.settlement.refundReason)}
                    </p>
                    <SettlementStatement
                      role="EXPERT"
                      code={caseCode(dto.id)}
                      serviceName={view.serviceName}
                      fee={dto.fee}
                      paidAt={dto.paidAt}
                      settlement={dto.settlement}
                    />
                  </div>
                </details>
              )}
            </Card>
          )}
          {dto.status === 'RESOLVED' && (
            <Card
              anchor="expert-settlement"
              title={t('panel.RESOLVED.title')}
              help={t('expertDetail.resolved.help')}
            >
              <CaseStatusNotice
                tone={
                  disputeOutcome === 'upheld'
                    ? 'warning'
                    : disputeOutcome === 'rejected'
                      ? 'success'
                      : 'info'
                }
              >
                <strong className="text-base">
                  {disputeOutcome
                    ? decisionLabel
                    : t(
                        disputeError
                          ? 'panel.RESOLVED.loadFailed'
                          : 'expertDetail.resolved.pendingDecision'
                      )}
                </strong>
              </CaseStatusNotice>
              {disputeError && (
                <button
                  type="button"
                  onClick={() => void refetchDispute()}
                  className="btn btn-secondary"
                >
                  {t('retry')}
                </button>
              )}
              <dl>
                <div className="bg-accent-soft rounded-lg p-4">
                  <dt className="text-accent-text text-sm font-medium">
                    {t('settlement.expert')}
                  </dt>
                  <dd className="text-fg-strong mt-2 text-2xl font-semibold break-words tabular-nums">
                    {dto.settlement?.expertAmount == null
                      ? t('expertDetail.amountPending')
                      : f.money(dto.settlement.expertAmount)}
                  </dd>
                </div>
              </dl>
              <div className="border-border-subtle flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                <span className="text-fg-strong flex items-center gap-2 text-sm font-semibold">
                  {t('expertDetail.resolved.violationTitle')}
                  <HelpTip label={t('expertDetail.resolved.violationTitle')}>
                    {t('expertDetail.resolved.violationHelp')}
                  </HelpTip>
                </span>
                <span
                  className={cn(
                    'rounded-md px-3 py-2 text-sm font-semibold',
                    disputeOutcome === 'upheld'
                      ? 'bg-danger-soft text-danger'
                      : disputeOutcome === 'rejected'
                        ? 'bg-success-soft text-success'
                        : 'bg-sunken text-fg'
                  )}
                >
                  {t(
                    disputeOutcome === 'upheld'
                      ? 'expertDetail.resolved.violationRecorded'
                      : disputeOutcome === 'rejected'
                        ? 'expertDetail.resolved.noViolation'
                        : 'expertDetail.resolved.violationUnknown'
                  )}
                </span>
              </div>
              {dispute?.closedAt && (
                <time
                  dateTime={dispute.closedAt}
                  className="text-fg block text-sm"
                >
                  {t('expertDetail.resolved.decidedAt', {
                    at: f.at(dispute.closedAt),
                  })}
                </time>
              )}
              {dispute?.resolutionNote && (
                <details>
                  <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer text-sm font-semibold">
                    {t('panel.RESOLVED.reason')}
                  </summary>
                  <p className="text-fg mt-3 break-words whitespace-pre-wrap">
                    {dispute.resolutionNote}
                  </p>
                </details>
              )}
              {dto.settlement && (
                <details>
                  <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer text-sm font-semibold">
                    {t('expertDetail.statement')}
                  </summary>
                  <div className="mt-3">
                    <SettlementStatement
                      role="EXPERT"
                      code={caseCode(dto.id)}
                      serviceName={view.serviceName}
                      fee={dto.fee}
                      paidAt={dto.paidAt}
                      settlement={dto.settlement}
                    />
                  </div>
                </details>
              )}
            </Card>
          )}
          {dispute && (
            <Card
              anchor="expert-dispute"
              title={t(
                dispute?.status === 'RESOLVED'
                  ? 'expertDetail.resolved.archiveTitle'
                  : 'panel.DISPUTED.title'
              )}
            >
              <DisputeContainer className="space-y-5">
                {dto.status !== 'DISPUTED' && (
                  <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer font-semibold">
                    {t('expertDetail.complaint')}
                  </summary>
                )}
                <details
                  id="expert-complaint"
                  className="border-border-subtle scroll-mt-24 border-b pb-4"
                >
                  <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer font-semibold">
                    {t('expertDetail.dispute.complaintTitle')}
                  </summary>
                  <div className="mt-3 space-y-2">
                    <p className="text-fg-strong font-semibold">
                      {caseText(`dialogs.report.issues.${dispute.reason}`) ??
                        dispute.reason}
                    </p>
                    <p className="text-fg break-words whitespace-pre-wrap">
                      {dispute.description}
                    </p>
                  </div>
                </details>
                <div id="expert-statement" className="scroll-mt-24 space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <h3 className="text-fg-strong text-base font-semibold">
                        {t('live.expert.statement')}
                      </h3>
                      <HelpTip label={t('live.expert.statement')}>
                        {t('expertDetail.dispute.statementHelp')}
                      </HelpTip>
                    </div>
                    <span
                      className={cn(
                        'rounded-md px-2.5 py-1.5 text-xs font-semibold',
                        dispute.expertStatement
                          ? 'bg-success-soft text-success'
                          : statementOpen
                            ? 'bg-warning-soft text-warning'
                            : 'bg-sunken text-fg'
                      )}
                    >
                      {t(
                        dispute.expertStatement
                          ? 'expertDetail.dispute.sentBadge'
                          : statementOpen
                            ? 'expertDetail.dispute.requiredBadge'
                            : 'expertDetail.dispute.closedBadge'
                      )}
                    </span>
                  </div>
                  {dispute.expertStatement ? (
                    <div className="bg-sunken/60 space-y-3 rounded-lg p-4">
                      <p className="text-fg-strong break-words whitespace-pre-wrap">
                        {dispute.expertStatement}
                      </p>
                      {dispute.expertStatementAt && (
                        <time
                          dateTime={dispute.expertStatementAt}
                          className="text-fg-muted block text-xs"
                        >
                          {t('expertDetail.dispute.sentAt', {
                            at: f.at(dispute.expertStatementAt),
                          })}
                        </time>
                      )}
                    </div>
                  ) : statementOpen ? (
                    <>
                      <CaseStatusNotice tone="warning">
                        {t('expertDetail.dispute.sendOnce')}
                      </CaseStatusNotice>
                      <TextAction
                        label={t('expertDetail.dispute.statementLabel')}
                        placeholder={t(
                          'expertDetail.dispute.statementPlaceholder'
                        )}
                        submit={t('live.expert.sendStatement')}
                        primary
                        busy={busy}
                        onSubmit={(m) =>
                          perform(
                            () => addDisputeStatement(caseId, m),
                            t('expertDetail.dispute.statementSent')
                          )
                        }
                      />
                    </>
                  ) : (
                    <CaseStatusNotice>
                      {t(
                        dto.status === 'DISPUTED'
                          ? 'live.expert.statementClosed'
                          : 'expertDetail.dispute.noStatement'
                      )}
                    </CaseStatusNotice>
                  )}
                </div>
                <div
                  id="expert-evidence"
                  className="border-border-subtle scroll-mt-24 space-y-4 border-t pt-5"
                >
                  <div className="flex items-center gap-2">
                    <h3 className="text-fg-strong text-base font-semibold">
                      {t('expertDetail.dispute.evidenceTitle')}
                    </h3>
                    <HelpTip label={t('expertDetail.dispute.evidenceTitle')}>
                      {t('expertDetail.dispute.evidenceHelp')}
                    </HelpTip>
                  </div>
                  {dto.status === 'DISPUTED' && evidenceDeadline && (
                    <div className="bg-sunken/60 flex flex-wrap items-center justify-between gap-3 rounded-lg p-3 text-sm">
                      <span>
                        {t(
                          evidenceOpen(dispute)
                            ? 'expertDetail.dispute.evidenceDue'
                            : 'expertDetail.dispute.evidenceEnded'
                        )}
                      </span>
                      <time
                        dateTime={evidenceDeadline}
                        className="text-fg-strong font-semibold tabular-nums"
                      >
                        {f.at(evidenceDeadline)}
                      </time>
                    </div>
                  )}
                  <CaseAttachments
                    bare
                    viewOnly
                    caseId={caseId}
                    since={dispute.openedAt}
                    requesterUserId={dto.requesterUserId}
                    emptyMessage={t('expertDetail.dispute.noEvidence')}
                  />
                  {dto.status === 'DISPUTED' && !evidenceOpen(dispute) && (
                    <CaseStatusNotice>
                      {t('live.files.evidence.closed')}
                    </CaseStatusNotice>
                  )}
                </div>
                {dto.status === 'DISPUTED' && (
                  <CaseStatusNotice>
                    {decisionLate
                      ? t('live.expert.decisionLate')
                      : t('expertDetail.dispute.waitDecision', {
                          at: f.at(dispute.decideBy),
                        })}
                    {dispute.extensionReason &&
                      ` ${t('panel.DISPUTED.extensionReason', { reason: dispute.extensionReason })}`}
                  </CaseStatusNotice>
                )}
              </DisputeContainer>
            </Card>
          )}
          {['DISPUTED', 'RESOLVED'].includes(dto.status) && (
            <CaseEvidence caseId={caseId} />
          )}
          {dto.fixRequest?.answeredAt && !archived && (
            <Card title={t('fix.listTitle')} collapsed>
              <FixRequestList fix={dto.fixRequest} />
            </Card>
          )}
          {dto.settlement && dto.status !== 'RESOLVED' && !archived && (
            <section
              id="expert-settlement"
              className="paper border-border-subtle scroll-mt-24 space-y-4 rounded-xl border p-5 text-sm md:p-6"
            >
              <h2 className="text-fg-strong text-xl font-semibold">
                {t('settlement.title')}
              </h2>
              <dl className="mt-3 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <dt className="text-fg-muted">{t('settlement.expert')}</dt>
                  <dd
                    className={cn(
                      'num text-2xl font-semibold',
                      disputeOutcome === 'rejected'
                        ? 'text-success'
                        : disputeOutcome === 'upheld'
                          ? 'text-danger'
                          : 'text-fg-strong'
                    )}
                  >
                    {dto.settlement.expertAmount == null
                      ? t('expertDetail.amountPending')
                      : f.money(dto.settlement.expertAmount)}
                  </dd>
                </div>
              </dl>
              {!disputeOutcome && (
                <p className="text-fg text-sm">
                  {settlementReason(dto.settlement.refundReason)}
                </p>
              )}
              <details>
                <summary className="text-fg-strong focus-visible:outline-accent cursor-pointer font-semibold">
                  {t('expertDetail.statement')}
                </summary>
                <div className="mt-3">
                  <SettlementStatement
                    role="EXPERT"
                    code={caseCode(dto.id)}
                    serviceName={view.serviceName}
                    fee={dto.fee}
                    paidAt={dto.paidAt}
                    settlement={dto.settlement}
                  />{' '}
                </div>
              </details>
            </section>
          )}{' '}
          {/* While waiting for the client, only the AI draft fields can be edited and saved */}
          {(dto.status === 'IN_REVIEW' ||
            dto.status === 'AWAITING_FIX' ||
            (dto.status === 'AWAITING_USER_INFORMATION' &&
              dto.sourceContent)) && (
            <Card
              anchor="expert-delivery"
              title={t(
                dto.status === 'AWAITING_FIX'
                  ? 'fix.expertTitle'
                  : 'live.expert.deliverTitle'
              )}
              // Far from the deadline the late rule is reference only; close to it, it becomes the warning below
              help={
                dto.status === 'AWAITING_FIX'
                  ? t('fix.expertHelp')
                  : lateRule && !deliveryUrgent
                    ? lateRule
                    : undefined
              }
            >
              <DeliverForm
                // The fix starts from the delivered result, so its form is a new one
                key={dto.status === 'AWAITING_FIX' ? 'fix' : 'review'}
                caseId={caseId}
                busy={busy}
                fixItems={
                  dto.status === 'AWAITING_FIX' ? dto.fixRequest?.items : null
                }
                delivered={
                  dto.status === 'AWAITING_FIX'
                    ? {
                        result: dto.result ?? 'VERIFIED',
                        summary: dto.reviewSummary ?? '',
                        reason: dto.cannotVerifyReason ?? '',
                        citations: dto.citations ?? [],
                      }
                    : undefined
                }
                source={dto.sourceContent}
                draft={dto.revisedContent}
                canDeliver={dto.status !== 'AWAITING_USER_INFORMATION'}
                schema={dto.sourceFields ?? null}
                templateVersionId={dto.sourceTemplateVersionId ?? null}
                sourceFile={
                  dto.canOpenFiles === false
                    ? null
                    : {
                        key: 'source',
                        name:
                          dto.sourceFileName ??
                          `${t('live.files.sourceName')}.docx`,
                        load: () => downloadSourceFile(caseId, 'party'),
                      }
                }
                onSaveDraft={(revisedContent) =>
                  a.saveRevision(caseId, revisedContent)
                }
                onSaveManual={(revisedContent) =>
                  perform(
                    () => a.saveRevision(caseId, revisedContent, true),
                    t('live.expert.draftSaved')
                  )
                }
                onSubmit={(
                  result,
                  summary,
                  cannotVerifyReason,
                  citations,
                  revisedContent,
                  fixReplies
                ) =>
                  perform(
                    () =>
                      a.deliver(caseId, {
                        result,
                        summary,
                        cannotVerifyReason,
                        citations,
                        // The form only submits once T1-T3 are all ticked
                        attested: true,
                        revisedContent,
                        fixReplies,
                      }),
                    t('live.expert.deliveredFeedback')
                  )
                }
              />
            </Card>
          )}
          {(!archived || hasHistory) && (
            <HistoryContainer
              title={archived ? t('expertDetail.completed.history') : undefined}
              className={
                archived
                  ? 'paper border-border-subtle space-y-5 rounded-xl border p-5 md:p-6'
                  : 'space-y-6'
              }
            >
              {/* Right under the delivery form: it is what the client receives with the result */}
              {dto.sourceContent && dto.revisedContent && (
                <RevisedContentView
                  source={dto.sourceContent}
                  revised={dto.revisedContent}
                />
              )}
              {dto.status === 'IN_REVIEW' && !dto.extension && (
                <Card title={t('extension.title')}>
                  <ExtensionForm
                    deliveryDeadline={dto.deliveryDeadline}
                    busy={busy}
                    onSubmit={(days, reason) =>
                      perform(
                        () => a.requestExtension(caseId, days, reason),
                        t('extension.requestedFeedback')
                      )
                    }
                  />
                </Card>
              )}
              {dto.extension && (
                <Card title={t('extension.title')}>
                  <ExtensionStatus
                    bare
                    extension={dto.extension}
                    deliveryDeadline={dto.deliveryDeadline}
                  />
                </Card>
              )}
              {dto.status === 'IN_REVIEW' && asked < MAX_INFO_REQUESTS && (
                <Card
                  anchor="expert-ask-information"
                  title={t('live.expert.askTitle')}
                  help={t('expertDetail.information.help')}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <span className="text-fg-strong text-sm font-medium">
                      {dto.expertTerms?.noResponseDays != null
                        ? t('expertDetail.information.responseWindow', {
                            days: dto.expertTerms.noResponseDays,
                          })
                        : t('expertDetail.information.responseWindowUnknown')}
                    </span>
                    <span className="text-fg-muted num text-sm">
                      {t('live.expert.askLeft', {
                        left: MAX_INFO_REQUESTS - asked,
                        max: MAX_INFO_REQUESTS,
                      })}
                    </span>
                  </div>
                  {/* Plain text, not a tinted box nested in the card */}
                  <p className="text-fg text-sm leading-relaxed">
                    {t('expertDetail.information.paused')}
                  </p>
                  <TextAction
                    label={t('live.expert.askLabel')}
                    primary
                    placeholder={t('expertDetail.information.placeholder')}
                    second={{
                      label: t('live.expert.askWhyLabel'),
                      placeholder: t('expertDetail.information.whyPlaceholder'),
                    }}
                    submit={t('live.expert.ask')}
                    busy={busy}
                    onSubmit={(m, why) =>
                      perform(
                        () => a.requestInformation(caseId, m, why),
                        t('expertDetail.information.sent')
                      )
                    }
                  />
                </Card>
              )}
              {open && (
                <Card
                  anchor="expert-info-request"
                  title={t('live.expert.waitingTitle')}
                >
                  <p className="bg-accent-soft text-fg-strong rounded-lg p-4 text-base leading-relaxed font-semibold break-words whitespace-pre-wrap">
                    {open.message}
                  </p>
                  <div className="text-fg text-sm">
                    <time dateTime={open.createdAt}>
                      {t('expertDetail.information.requestedAt', {
                        at: f.at(open.createdAt),
                      })}
                    </time>
                  </div>
                </Card>
              )}
              {dto.infoRequests?.some((q) => q.status === 'ANSWERED') && (
                <Card title={t('live.expert.answers')}>
                  <ul className="space-y-4">
                    {dto.infoRequests
                      .filter((q) => q.status === 'ANSWERED')
                      .map((q) => (
                        <li key={q.id}>
                          <div className="mnote mnote-edit !text-base">
                            <span className="mnote-label text-accent-text !text-sm">
                              {t('live.expert.asked')}
                            </span>
                            <span className="text-fg-strong font-semibold break-words">
                              {q.message}
                            </span>
                          </div>
                          <p className="text-fg-strong mt-3 break-words whitespace-pre-wrap">
                            {q.response ?? t('live.expert.answeredWithFiles')}
                          </p>
                        </li>
                      ))}
                  </ul>
                </Card>
              )}
            </HistoryContainer>
          )}
          {dto.reviewSummary && (
            <Card
              collapsed={archived}
              anchor="expert-result"
              title={t('result.title')}
            >
              <p className="text-fg-strong font-semibold">
                {t(`result.${dto.result ?? 'VERIFIED'}`)}
              </p>
              {dto.deliveredAt && (
                <p className="text-fg text-sm">
                  {lateHours > 0
                    ? t('live.expert.deliveredLate', {
                        time: f.at(dto.deliveredAt),
                        hours: lateHours,
                      })
                    : t('live.expert.deliveredOnTime', {
                        time: f.at(dto.deliveredAt),
                      })}
                </p>
              )}
              <p className="text-fg-strong break-words whitespace-pre-wrap">
                {dto.reviewSummary}
              </p>
              {dto.cannotVerifyReason && (
                <p className="text-fg break-words whitespace-pre-wrap">
                  {dto.cannotVerifyReason}
                </p>
              )}
              {dto.citations?.length > 0 && (
                <ol className="text-fg list-decimal space-y-1 pl-5 text-sm">
                  {dto.citations.map((c, i) => (
                    <li key={i} className="break-words">
                      {c}
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          )}
          {canWithdraw && (
            <div className="paper border-border-subtle flex flex-wrap items-center justify-end gap-2 rounded-xl border p-5">
              {canReturn && (
                <>
                  <HelpTip label={t('live.expert.return')}>
                    {t('expertDetail.returnConfirm.help', {
                      until: f.at(returnUntil!.toISOString()),
                    })}
                  </HelpTip>
                  <button
                    type="button"
                    disabled={busy}
                    className="btn btn-secondary max-sm:w-full"
                    onClick={() => {
                      setExitError(null)
                      setExitReason('')
                      setReturnCode('')
                      setExitMode('return')
                    }}
                  >
                    {t('live.expert.return')}
                  </button>
                </>
              )}
              <HelpTip label={t('live.expert.withdraw')}>
                {t('expertDetail.withdrawConfirm.help')}
                {dto.noticeDeadline &&
                  ` ${t('expertDetail.withdrawConfirm.notice', { until: f.at(dto.noticeDeadline) })}`}
              </HelpTip>
              <button
                type="button"
                disabled={busy}
                className="btn btn-secondary text-danger hover:enabled:bg-danger-soft max-sm:w-full"
                onClick={() => {
                  setExitError(null)
                  setExitReason('')
                  setExitMode('withdraw')
                }}
              >
                <CircleX size={17} aria-hidden="true" />
                {t('live.expert.withdraw')}
              </button>
            </div>
          )}
        </div>

        {/* A short column: keep it in view beside the long work column instead of leaving empty space */}
        <aside className="min-w-0 space-y-6 lg:sticky lg:top-24">
          <CaseDisclosure
            id="expert-original-request"
            title={t('live.expert.request')}
          >
            <div className="mt-4 space-y-4">
              <p className="text-fg-strong max-w-[65ch] break-words whitespace-pre-wrap">
                {requestBody}
              </p>
              {/* Kept in reach after accepting: the filing deadline follows from it */}
              {dto.status !== 'PENDING_EXPERT_RESPONSE' && period}
              {dto.expectedOutcome && (
                <div>
                  <h3 className="text-fg-strong text-sm font-semibold">
                    {t('live.expected')}
                  </h3>
                  <p className="text-fg-strong mt-1 max-w-[65ch] break-words whitespace-pre-wrap">
                    {dto.expectedOutcome}
                  </p>
                </div>
              )}
            </div>
          </CaseDisclosure>
          <div
            id="expert-case-files"
            className="scroll-mt-24 [&_h2]:text-[17px] [&_h2]:font-semibold"
          >
            {bookedLine && dto.status !== 'PENDING_EXPERT_RESPONSE' && (
              <div className="paper mb-4 space-y-3 p-5 text-sm">
                <p>
                  <span className="text-fg-muted block">
                    {t('live.expert.booked')}
                  </span>
                  <span className="text-fg-strong font-medium">
                    {bookedLine}
                  </span>
                </p>
                {/* Within the no-fault window a wrong main document is handed back with the reason picked */}
                {canReturn && (
                  <>
                    <p className="text-fg">
                      {t('live.expert.wrongType', {
                        until: f.at(returnUntil!.toISOString()),
                      })}
                    </p>
                    <button
                      type="button"
                      disabled={busy}
                      className="btn btn-secondary"
                      onClick={() => {
                        setExitError(null)
                        setExitReason('')
                        setReturnCode('WRONG_DOCUMENT_TYPE')
                        setExitMode('return')
                      }}
                    >
                      {t('live.expert.return')}
                    </button>
                  </>
                )}
              </div>
            )}
            {dto.status === 'PENDING_EXPERT_RESPONSE' ? null : (
              <CaseAttachments
                presentation="review"
                viewOnly
                caseId={caseId}
                until={dispute?.openedAt}
                requesterUserId={dto.requesterUserId}
                // A draft written in the app comes back filled into its Word template; an unnamed upload keeps the generic button
                sourceFileName={
                  dto.canOpenFiles === false
                    ? null
                    : (dto.sourceFileName ??
                      (dto.sourceContent
                        ? `${t('live.files.sourceName')}.docx`
                        : undefined))
                }
              />
            )}
          </div>

          {CHAT_STATUSES.includes(dto.status) && (
            <FloatingCaseChat
              key={caseId}
              caseId={caseId}
              role="EXPERT"
              readOnly={dto.status === 'AWAITING_ACCEPTANCE'}
            />
          )}
        </aside>
      </div>
      {exitMode && (
        <Modal
          title={t(`${exitCopy}.title`)}
          titleAddon={
            <HelpTip label={t(`${exitCopy}.title`)}>
              {t(`${exitCopy}.help`)}
            </HelpTip>
          }
          onClose={() => setExitMode(null)}
          preventClose={busy}
          // A typed reason is not thrown away by a stray click outside
          closeOnBackdrop={!exitReason.trim()}
          bodyClassName="space-y-5 [&_h2]:font-sans [&_h2]:text-xl"
          onSubmit={() => {
            if (!exitReason.trim() || busy) return
            if (exitMode === 'return' && !returnCode) return
            setExitError(null)
            run(
              () =>
                exitMode === 'withdraw'
                  ? a.expertWithdraw(caseId, exitReason.trim())
                  : exitMode === 'return'
                    ? a.returnCase(caseId, returnCode, exitReason.trim())
                    : a.decline(caseId, exitReason.trim()),
              {
                onSuccess: () => {
                  setExitMode(null)
                  setActionError(null)
                  setToast(
                    t(
                      exitMode === 'withdraw'
                        ? 'expertDetail.withdrawConfirm.success'
                        : exitMode === 'return'
                          ? 'expertDetail.returnConfirm.success'
                          : 'live.expert.declinedFeedback'
                    )
                  )
                },
                onError: (error) => setExitError(toMessage(error)),
              }
            )
          }}
          footer={
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setExitMode(null)}
                className="btn btn-secondary max-sm:w-full"
              >
                {t(`${exitCopy}.back`)}
              </button>
              <button
                type="submit"
                disabled={
                  busy ||
                  !exitReason.trim() ||
                  (exitMode === 'return' && !returnCode)
                }
                aria-busy={busy}
                className="btn bg-danger min-w-44 text-white hover:enabled:opacity-90 disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-full"
              >
                {busy ? (
                  <LoaderCircle
                    size={17}
                    aria-hidden="true"
                    className="animate-spin motion-reduce:animate-none"
                  />
                ) : (
                  <CircleX size={17} aria-hidden="true" />
                )}
                {t(`${exitCopy}.confirm`)}
              </button>
            </>
          }
        >
          {exitError && (
            <p
              role="alert"
              className="bg-danger-soft text-danger rounded-lg px-3 py-2 text-sm"
            >
              {exitError}
            </p>
          )}
          <div className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
            <div className="flex items-center gap-3 p-4">
              <span className="bg-danger-soft text-danger grid size-9 shrink-0 place-items-center rounded-lg">
                <CircleX size={19} aria-hidden="true" />
              </span>
              <p className="text-fg-strong text-sm font-semibold">
                {t(`${exitCopy}.closed`)}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4">
              <span className="flex items-center gap-3">
                <span className="bg-accent-soft text-accent-text grid size-9 shrink-0 place-items-center rounded-lg">
                  <Wallet size={19} aria-hidden="true" />
                </span>
                <span className="text-fg-strong text-sm font-semibold">
                  {t(`${exitCopy}.refund`)}
                </span>
              </span>
              <strong className="text-accent-text text-lg tabular-nums">
                {f.money(dto.fee)}
              </strong>
            </div>
          </div>
          <CaseStatusNotice tone={exitMode === 'withdraw' ? 'warning' : 'info'}>
            {exitMode === 'withdraw' && reportedLate
              ? t('expertDetail.withdrawConfirm.expertEffectLate', {
                  until: f.at(dto.noticeDeadline!),
                })
              : t(`${exitCopy}.expertEffect`)}
          </CaseStatusNotice>
          {/* A no-fault reason reported as impossible to complete would cost points: offer the hand-back while it is open */}
          {exitMode === 'withdraw' && canReturn && (
            <CaseStatusNotice tone="info">
              {t('expertDetail.withdrawConfirm.tryReturn')}{' '}
              <button
                type="button"
                disabled={busy}
                className="text-accent-text font-semibold underline underline-offset-4 hover:no-underline"
                onClick={() => {
                  setExitError(null)
                  setReturnCode('')
                  setExitMode('return')
                }}
              >
                {t('live.expert.return')}
              </button>
            </CaseStatusNotice>
          )}
          {exitMode === 'return' && (
            <fieldset className="space-y-2">
              <legend className="text-fg-strong text-sm font-semibold">
                {t('expertDetail.returnConfirm.reasonCode')}{' '}
                <span aria-hidden="true" className="text-danger">
                  *
                </span>
              </legend>
              {RETURN_REASONS.map((code) => (
                <label
                  key={code}
                  className="text-fg-strong flex min-h-11 items-center gap-3 text-sm"
                >
                  <input
                    type="radio"
                    name="return-reason"
                    value={code}
                    required
                    checked={returnCode === code}
                    disabled={busy}
                    onChange={() => setReturnCode(code)}
                  />
                  {tr(`live.returnReasons.${code}`)}
                </label>
              ))}
            </fieldset>
          )}
          <div className="space-y-2">
            <label
              htmlFor={exitReasonId}
              className="text-fg-strong block text-sm font-semibold"
            >
              {t(
                exitMode === 'withdraw'
                  ? 'live.expert.withdrawReason'
                  : exitMode === 'return'
                    ? 'expertDetail.returnConfirm.detail'
                    : 'live.expert.declineReason'
              )}{' '}
              <span aria-hidden="true" className="text-danger">
                *
              </span>
            </label>
            <textarea
              id={exitReasonId}
              placeholder={t(`${exitCopy}.placeholder`)}
              required
              rows={4}
              maxLength={MAX_TEXT}
              value={exitReason}
              disabled={busy}
              onChange={(event) => setExitReason(event.target.value)}
              className="border-border-control bg-paper text-fg-strong focus:border-accent focus-visible:ring-accent/20 w-full resize-y rounded-lg border px-3 py-3 text-sm outline-none focus-visible:ring-2 disabled:opacity-60"
            />
            <div
              aria-hidden="true"
              className="text-fg-muted text-right text-xs tabular-nums"
            >
              {exitReason.length}/{MAX_TEXT}
            </div>
          </div>
        </Modal>
      )}
      {signing && (
        <Modal
          title={t('expertDetail.signContract.title')}
          titleAddon={
            <HelpTip label={t('expertDetail.signContract.title')}>
              {t('expertDetail.signContract.help')}
            </HelpTip>
          }
          onClose={() => setSigning(false)}
          preventClose={busy}
          bodyClassName="space-y-5 [&_h2]:font-sans [&_h2]:text-xl"
          onSubmit={() => {
            if (!signed || busy) return
            run(() => a.accept(caseId, contractVersion), {
              onSuccess: () => {
                setSigning(false)
                setActionError(null)
                setToast(t('live.expert.acceptedFeedback'))
              },
              onError: (error) => {
                setSigning(false)
                setActionError(toMessage(error))
              },
            })
          }}
          footer={
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => setSigning(false)}
                className="btn btn-secondary max-sm:w-full"
              >
                {t('expertDetail.signContract.back')}
              </button>
              <button
                type="submit"
                disabled={busy || !signed}
                aria-busy={busy}
                className="btn btn-press btn-primary min-w-44 disabled:cursor-not-allowed disabled:opacity-50 max-sm:w-full"
              >
                {busy && (
                  <LoaderCircle
                    size={17}
                    aria-hidden="true"
                    className="animate-spin motion-reduce:animate-none"
                  />
                )}
                {t('expertDetail.signContract.confirm')}
              </button>
            </>
          }
        >
          <ul className="text-fg-strong list-disc space-y-2 pl-5 text-sm">
            {(
              t('expertDetail.signContract.points', {
                returnObjects: true,
              }) as string[]
            ).map((point) => (
              <li key={point}>{point}</li>
            ))}
          </ul>
          <label className="text-fg-strong flex items-start gap-3 text-sm">
            <input
              type="checkbox"
              className="mt-1"
              checked={signed}
              disabled={busy}
              onChange={(event) => setSigned(event.target.checked)}
            />
            <span>
              {t('expertDetail.signContract.agree', {
                version: contractVersion,
              })}{' '}
              <Link
                to={
                  import.meta.env.DEV
                    ? '/contract?signed=' + encodeURIComponent(contractVersion)
                    : '/contract'
                }
                target="_blank"
                rel="noreferrer"
                className="text-accent-text underline underline-offset-2"
              >
                {t('expertDetail.signContract.read')}
              </Link>
            </span>
          </label>
        </Modal>
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  )
}
