import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Loader2, LockKeyhole } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { LoadError } from '@/components/ui/feedback/load-error'
import { StatusBadge } from '@/components/ui/display/status-badge'
import type { Tone } from '@/lib/constants'
import { bioKey } from '@/features/expert-bio/hooks/useExpertBio'
import { ExcuseFiles } from '@/features/expert-vetting/components/ExcuseFiles'
import { FIELD_CODES, useFieldLabel } from '@/features/expert-vetting/hooks/useLabels'
import { formatDateTime } from '@/features/expert-vetting/utils/applications'
import {
  cancelFieldRequest,
  fieldKeys,
  getFieldFile,
  getMyFields,
  removeField,
  requestField,
  supplementField,
  type FieldChange,
  type FieldChangeStatus,
  type MyFields,
} from '../api/fieldsApi'
import { fieldErrorText } from '../errorText'
import { RequestResults, RequestTitle } from './RequestSummary'

// Same rule as the server (ApplicationRules): PDF, JPEG or PNG, 10 MB each, at most 5 at a time
const MAX_FILES = 5
const MAX_FILE_BYTES = 10 * 1024 * 1024
const CONTROL = 'w-full min-h-11 rounded-lg border border-border-control bg-paper px-3 py-2 text-base'

const TONE: Record<FieldChangeStatus, Tone> = {
  PENDING_REVIEW: 'info',
  NEED_MORE_INFORMATION: 'warning',
  APPROVED: 'success',
  REJECTED: 'danger',
  CANCELLED: 'neutral',
}
const isOpen = (r: FieldChange) =>
  r.status === 'PENDING_REVIEW' || r.status === 'NEED_MORE_INFORMATION'

/** The expert's fields: removed at once, added or replaced after a reviewer approves the evidence. */
export function MyFieldsSection({ expertId }: { expertId: string }) {
  const { t } = useTranslation('expertFields')
  const label = useFieldLabel()
  const query = useQuery({ queryKey: fieldKeys.mine, queryFn: ({ signal }) => getMyFields(signal) })
  const [removing, setRemoving] = useState<string | null>(null)
  const data = query.data

  const lockOf = (field: string, d: MyFields) =>
    d.requiredFields.includes(field)
      ? t('lock.inUse')
      : d.requests.some((r) => isOpen(r) && r.replacesField === field)
        ? t('lock.replacing')
        : d.fields.length === 1
          ? t('lock.last')
          : null

  return (
    <section className="border-border-subtle bg-paper min-w-0 rounded-2xl border p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <h2 className="text-[17px] font-semibold">{t('title')}</h2>
          <HelpTip label={t('title')}>{t('help', { max: data?.maxFields ?? 3 })}</HelpTip>
        </div>
        {data && (
          <span className="num text-sm font-semibold">
            {t('count', { count: data.fields.length, max: data.maxFields })}
          </span>
        )}
      </div>
      {query.isError && <LoadError error={query.error} />}
      {data && (
        <>
          {data.fields.length === 0 ? (
            <p className="mt-3 text-sm">{t('none')}</p>
          ) : (
            <ul className="divide-border-subtle mt-3 divide-y">
              {data.fields.map((field) => {
                const lock = lockOf(field, data)
                return (
                  <li
                    key={field}
                    className="flex min-h-12 flex-wrap items-center justify-between gap-3 py-2 text-sm"
                  >
                    <span className="font-medium">{label(field)}</span>
                    {data.canChange &&
                      (lock ? (
                        <span className="text-fg-muted inline-flex items-center gap-1.5">
                          <LockKeyhole size={14} aria-hidden="true" />
                          {lock}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-press btn-secondary"
                          aria-label={t('remove.label', { field: label(field) })}
                          onClick={() => setRemoving(field)}
                        >
                          {t('remove.action')}
                        </button>
                      ))}
                  </li>
                )
              })}
            </ul>
          )}
          {data.canChange ? (
            <RequestForm data={data} expertId={expertId} />
          ) : (
            <p className="mt-3 text-sm">{t('notYet')}</p>
          )}
          {data.requests.length > 0 && (
            <div className="border-border-subtle mt-5 border-t pt-4">
              <h3 className="text-base font-semibold">{t('requests.title')}</h3>
              <ul className="divide-border-subtle mt-1 divide-y">
                {data.requests.map((r) => (
                  <RequestRow key={r.id} request={r} expertId={expertId} />
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {removing && (
        <ConfirmDialog
          title={t('remove.title', { field: label(removing) })}
          body={t('remove.body')}
          confirm={t('remove.confirm')}
          run={() => removeField(removing)}
          expertId={expertId}
          onClose={() => setRemoving(null)}
        />
      )}
    </section>
  )
}

/** Runs one change; the server answers with the fields after it, and the public preview follows */
function useSaveFields(expertId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (run: () => Promise<MyFields>) => run(),
    onSuccess: (fields) => {
      qc.setQueryData(fieldKeys.mine, fields)
      void qc.invalidateQueries({ queryKey: bioKey(expertId) })
    },
  })
}

function Failure({ error }: { error: unknown }) {
  return error ? (
    <p role="alert" className="text-danger! mt-3 text-sm">
      {fieldErrorText(error)}
    </p>
  ) : null
}

function ConfirmDialog({
  title,
  body,
  confirm,
  run,
  expertId,
  onClose,
}: {
  title: string
  body: string
  confirm: string
  run: () => Promise<MyFields>
  expertId: string
  onClose: () => void
}) {
  const { t } = useTranslation('common')
  const save = useSaveFields(expertId)
  return (
    <Modal
      title={title}
      description={body}
      preventClose={save.isPending}
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            autoFocus
            disabled={save.isPending}
            onClick={onClose}
            className="btn btn-press btn-secondary"
          >
            {t('actions.close')}
          </button>
          <button
            type="button"
            disabled={save.isPending}
            onClick={() => save.mutate(run, { onSuccess: onClose })}
            className="btn btn-press btn-danger disabled:opacity-60"
          >
            {confirm}
          </button>
        </>
      }
    >
      <Failure error={save.error} />
    </Modal>
  )
}

function RequestRow({ request, expertId }: { request: FieldChange; expertId: string }) {
  const { t } = useTranslation('expertFields')
  const save = useSaveFields(expertId)
  const [cancelling, setCancelling] = useState(false)
  return (
    <li className="py-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-medium">
            <RequestTitle request={request} />
          </p>
          <p className="num text-fg-muted mt-0.5 text-xs">
            {t('requests.sentAt', { at: formatDateTime(request.submittedAt) })}
          </p>
        </div>
        <StatusBadge
          status={{ label: t(`status.${request.status}`), tone: TONE[request.status] }}
        />
      </div>
      <RequestResults request={request} />
      {request.status === 'REJECTED' && request.earliestReapplyAt && (
        <p className="mt-2">
          {t('requests.reapply', { at: formatDateTime(request.earliestReapplyAt) })}
        </p>
      )}
      <ExcuseFiles
        files={request.files}
        load={(fileId) => getFieldFile('expert', request.id, fileId)}
      />
      {request.status === 'NEED_MORE_INFORMATION' && (
        <EvidenceForm
          textLabel={t('supplement.note')}
          filesLabel={t('supplement.files')}
          sendLabel={t('supplement.send')}
          save={save}
          ready={(text, files) => Boolean(text) || files.length > 0}
          send={(text, files) => supplementField(request.id, text, files)}
        />
      )}
      {isOpen(request) && (
        <button
          type="button"
          disabled={save.isPending}
          onClick={() => setCancelling(true)}
          className="btn btn-press btn-secondary mt-3 disabled:opacity-60"
        >
          {t('requests.cancel')}
        </button>
      )}
      <Failure error={save.error} />
      {cancelling && (
        <ConfirmDialog
          title={t('cancel.title')}
          body={t('cancel.body')}
          confirm={t('requests.cancel')}
          run={() => cancelFieldRequest(request.id)}
          expertId={expertId}
          onClose={() => setCancelling(false)}
        />
      )}
    </li>
  )
}

function RequestForm({ data, expertId }: { data: MyFields; expertId: string }) {
  const { t } = useTranslation('expertFields')
  const label = useFieldLabel()
  const id = useId()
  const save = useSaveFields(expertId)
  const [open, setOpen] = useState(false)
  const [field, setField] = useState('')
  const [replaces, setReplaces] = useState('')

  const pending = data.requests.filter(isOpen)
  const wanted: string[] = FIELD_CODES.filter(
    (c) => !data.fields.includes(c) && !pending.some((r) => r.field === c)
  )
  const replaceable = data.fields.filter(
    (f) => !data.requiredFields.includes(f) && !pending.some((r) => r.replacesField === f)
  )
  const adding = pending.filter((r) => !r.replacesField).length
  const canAdd = data.fields.length + adding < data.maxFields
  // A choice the latest data no longer offers falls back to the first one it does
  const ways = canAdd ? ['', ...replaceable] : replaceable
  const how = ways.includes(replaces) ? replaces : (ways[0] ?? '')
  const target = wanted.includes(field) ? field : ''
  if (wanted.length === 0) return null
  if (ways.length === 0)
    return <p className="mt-3 text-sm">{t('form.full', { max: data.maxFields })}</p>

  return (
    <details className="mt-4" open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
      <summary className="text-accent-text cursor-pointer font-semibold">{t('form.open')}</summary>
      <div className="mt-3 grid gap-4 text-sm sm:grid-cols-2">
        <div className="grid gap-2">
          <label htmlFor={`${id}-field`} className="font-semibold">
            {t('form.field')}
          </label>
          <select
            id={`${id}-field`}
            value={target}
            onChange={(e) => setField(e.target.value)}
            className={CONTROL}
          >
            <option value="" disabled>
              {t('form.choose')}
            </option>
            {wanted.map((c) => (
              <option key={c} value={c}>
                {label(c)}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-2">
          <label htmlFor={`${id}-how`} className="font-semibold">
            {t('form.replaces')}
          </label>
          <select
            id={`${id}-how`}
            value={how}
            onChange={(e) => setReplaces(e.target.value)}
            className={CONTROL}
          >
            {ways.map((f) => (
              <option key={f} value={f}>
                {f ? t('form.replace', { field: label(f) }) : t('form.add')}
              </option>
            ))}
          </select>
        </div>
      </div>
      <EvidenceForm
        textLabel={t('form.explanation')}
        placeholder={t('form.explanationPlaceholder')}
        filesLabel={t('form.files')}
        sendLabel={t('form.send')}
        save={save}
        ready={(text, files) => Boolean(target && text) && files.length > 0}
        send={(text, files) =>
          requestField({ field: target, replaces: how, explanation: text, files })
        }
        onSent={() => {
          setOpen(false)
          setField('')
          setReplaces('')
        }}
      />
      <Failure error={save.error} />
    </details>
  )
}

/** Text and files sent together: a new request, or what the reviewer asked for */
function EvidenceForm({
  textLabel,
  placeholder,
  filesLabel,
  sendLabel,
  save,
  ready,
  send,
  onSent,
}: {
  textLabel: string
  placeholder?: string
  filesLabel: string
  sendLabel: string
  save: ReturnType<typeof useSaveFields>
  ready: (text: string, files: File[]) => boolean
  send: (text: string, files: File[]) => Promise<MyFields>
  onSent?: () => void
}) {
  const { t } = useTranslation('expertFields')
  const id = useId()
  const [text, setText] = useState('')
  const [files, setFiles] = useState<File[]>([])
  // Catch the obvious mistakes here; the server checks the real file type from its bytes
  const fileError =
    files.length > MAX_FILES
      ? t('errors.FIELD_CHANGE_FILE_LIMIT')
      : files.some((f) => f.size > MAX_FILE_BYTES)
        ? t('errors.EVIDENCE_TOO_LARGE')
        : null
  const ok = ready(text.trim(), files) && !fileError
  return (
    <form
      aria-busy={save.isPending}
      className="mt-4 grid gap-4 text-sm"
      onSubmit={(e) => {
        e.preventDefault()
        const form = e.currentTarget
        if (!ok || save.isPending) return
        save.mutate(() => send(text.trim(), files), {
          onSuccess: () => {
            form.reset()
            setText('')
            setFiles([])
            onSent?.()
          },
        })
      }}
    >
      <div className="grid gap-2">
        <label htmlFor={`${id}-text`} className="font-semibold">
          {textLabel}
        </label>
        <textarea
          id={`${id}-text`}
          rows={4}
          maxLength={2000}
          value={text}
          placeholder={placeholder}
          onChange={(e) => setText(e.target.value)}
          className={`${CONTROL} resize-y`}
        />
      </div>
      <div className="grid gap-2">
        <label htmlFor={`${id}-files`} className="font-semibold">
          {filesLabel}
        </label>
        <input
          id={`${id}-files`}
          type="file"
          multiple
          accept="application/pdf,image/jpeg,image/png"
          aria-describedby={fileError ? `${id}-file-error` : undefined}
          onChange={(e) => setFiles([...(e.target.files ?? [])])}
          className={`${CONTROL} file:border-border file:bg-sunken cursor-pointer text-sm file:mr-3 file:cursor-pointer file:rounded-md file:border file:border-solid file:px-3 file:py-1.5 file:font-semibold`}
        />
        {fileError && (
          <p id={`${id}-file-error`} role="alert" className="text-danger!">
            {fileError}
          </p>
        )}
      </div>
      <button
        type="submit"
        disabled={!ok || save.isPending}
        className="btn btn-press btn-primary justify-self-start disabled:opacity-60"
      >
        {save.isPending && (
          <Loader2
            size={16}
            aria-hidden="true"
            className="animate-spin motion-reduce:animate-none"
          />
        )}
        {sendLabel}
      </button>
    </form>
  )
}
