import { useState, type ReactNode } from 'react'
import { CircleAlert, CircleCheck, FileText, LoaderCircle, Upload, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import {
  deleteDocument,
  uploadDocument,
} from '@/features/review-case/api/reviewCaseApi'
import {
  ACCEPT,
  MAX_BYTES,
} from '@/features/review-case/components/CaseAttachments'
import { useCaseError } from '@/features/review-case/hooks/useReviewCases'
import { ApiError } from '@/lib/api-client'
import type { ChecklistItem, ReviewChecklist } from '../api/reviewChecklistApi'
import {
  MAX_DOSSIER_FILES,
  type DossierAnswers,
  type DossierFile,
  type RowAnswer,
} from '../dossier'

const NO_ANSWER: RowAnswer = { files: [] }

/** One paper: what it is and where to get it on the left, what to do about it on the right; files go below. */
export function PaperRow({
  id,
  no,
  name,
  help,
  source,
  required,
  done,
  action,
  children,
}: {
  id: string
  no: number
  name: string
  help: ReactNode
  /** Where the client gets this paper */
  source: string | null
  required: boolean
  /** The row has all it needs, so its number turns into a tick */
  done: boolean
  action?: ReactNode
  children?: ReactNode
}) {
  const { t } = useTranslation('reviewCase')
  return (
    <li
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-name`}
      className="grid grid-cols-[1.25rem_minmax(0,1fr)] items-start gap-3 py-5 outline-none @xl:grid-cols-[1.25rem_minmax(0,1fr)_auto]"
    >
      {/* As tall as the help button, so the number, the name and the button share one line */}
      <span className="num text-fg-muted flex min-h-7 items-center text-sm">
        {done ? (
          <CircleCheck
            size={18}
            role="img"
            aria-label={t('request.dossier.done')}
            className="text-success"
          />
        ) : (
          no
        )}
      </span>
      <div className="min-w-0">
        <div className="flex min-h-7 items-center gap-1">
          <span
            id={`${id}-name`}
            className="text-fg-strong min-w-0 text-sm font-semibold break-words"
          >
            {name}
            {required && (
              <>
                <span className="text-danger ml-1" aria-hidden="true">
                  *
                </span>
                <span className="sr-only">{t('request.dossier.required')}</span>
              </>
            )}
          </span>
          <HelpTip label={name}>{help}</HelpTip>
        </div>
        {source && (
          <p className="text-fg max-w-[60ch] text-sm leading-relaxed break-words">
            {source}
          </p>
        )}
      </div>
      {action && (
        <div className="col-start-2 flex items-center justify-between gap-4 text-sm @xl:col-start-auto @xl:-my-2">
          {action}
        </div>
      )}
      <div className="col-start-2 min-w-0 space-y-3 empty:hidden @xl:col-end-4">
        {children}
      </div>
    </li>
  )
}

/** One row per supporting document the chosen checklist asks for. */
export function DossierFields({
  id,
  checklist,
  answers,
  onAnswer,
  period,
  submitted,
}: {
  /** Each row is `${id}-${code}`, so the form can move focus to it */
  id: string
  checklist: ReviewChecklist
  answers: DossierAnswers
  onAnswer: (code: string, change: (answer: RowAnswer) => RowAnswer) => void
  /** Tax period of the document under review; its supporting files get the same one */
  period: { start: string; end: string }
  submitted: boolean
}) {
  const fileCount = checklist.items.reduce(
    (sum, item) => sum + (answers[item.code]?.files.length ?? 0),
    0
  )
  return checklist.items.map((item, i) => (
    <DossierRow
      key={`${checklist.documentType}-${item.code}`}
      id={`${id}-${item.code}`}
      // Row 1 is the document under review
      no={i + 2}
      item={item}
      answer={answers[item.code] ?? NO_ANSWER}
      onAnswer={(change) => onAnswer(item.code, change)}
      period={period}
      room={MAX_DOSSIER_FILES - fileCount}
      submitted={submitted}
    />
  ))
}

function DossierRow({
  id,
  no,
  item,
  answer,
  onAnswer,
  period,
  room,
  submitted,
}: {
  id: string
  no: number
  item: ChecklistItem
  answer: RowAnswer
  onAnswer: (change: (answer: RowAnswer) => RowAnswer) => void
  period: { start: string; end: string }
  /** How many more files the whole dossier takes */
  room: number
  submitted: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const toMessage = useCaseError()
  const [error, setError] = useState<string | null>(null)
  const required = item.level === 'REQUIRED'
  const { files, uploading } = answer
  const done = files.length > 0 && !uploading
  const unanswered =
    submitted && required && !uploading && !done
      ? t('request.dossier.rowRequired')
      : null

  const upload = async (picked: File[]) => {
    setError(null)
    if (picked.length > room)
      return setError(t('request.dossier.limit', { count: MAX_DOSSIER_FILES }))
    if (picked.some((f) => f.size > MAX_BYTES))
      return setError(t('errors.ATTACHMENT_TOO_LARGE'))
    onAnswer((a) => ({ ...a, uploading: true }))
    try {
      for (const file of picked) {
        const version = await uploadDocument(
          file,
          file.name.slice(0, 200),
          period.start,
          period.end,
          true
        )
        onAnswer((a) => ({
          ...a,
          files: [
            ...a.files,
            {
              documentId: version.documentId,
              versionId: version.id,
              fileName: file.name,
            },
          ],
        }))
      }
    } catch (e) {
      // Supporting files also take Excel, which the shared message does not say
      setError(
        e instanceof ApiError && e.code === 'ATTACHMENT_TYPE_INVALID'
          ? t('request.dossier.typeInvalid')
          : toMessage(e)
      )
    } finally {
      onAnswer((a) => ({ ...a, uploading: false }))
    }
  }

  const remove = async (file: DossierFile) => {
    setError(null)
    try {
      // The client took it back before sending, so it must not stay on the server
      if (!file.sent) await deleteDocument(file.documentId)
      onAnswer((a) => ({
        ...a,
        files: a.files.filter((f) => f.versionId !== file.versionId),
      }))
    } catch (e) {
      setError(toMessage(e))
    }
  }

  return (
    <PaperRow
      id={id}
      no={no}
      name={item.name}
      source={item.source}
      required={required}
      done={done}
      help={
        <>
          <p>{t('request.dossier.purpose', { text: item.purpose })}</p>
          <p>{t('request.dossier.basis', { text: item.basis })}</p>
        </>
      }
      action={
        <>
          <label className="btn btn-secondary has-[:focus-visible]:outline-ink relative ml-auto cursor-pointer !text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2">
            {uploading ? (
              <LoaderCircle
                size={16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Upload size={16} aria-hidden="true" />
            )}
            <span aria-hidden="true">
              {t(
                uploading
                  ? 'live.files.uploading'
                  : files.length
                    ? 'request.dossier.addMore'
                    : 'request.dossier.add'
              )}
            </span>
            <input
              type="file"
              multiple
              accept={`${ACCEPT},.xlsx`}
              aria-label={t('request.dossier.addNamed', { name: item.name })}
              disabled={uploading}
              onChange={(e) => {
                const picked = Array.from(e.target.files ?? [])
                e.target.value = ''
                if (picked.length) void upload(picked)
              }}
              className="sr-only"
            />
          </label>
        </>
      }
    >
      {files.length > 0 && (
        <ul className="space-y-1">
          {files.map((file) => (
            <li
              key={file.versionId}
              className="bg-sunken flex items-center gap-2 rounded-lg pl-3 text-sm"
            >
              <FileText size={16} aria-hidden="true" className="shrink-0" />
              <span className="min-w-0 flex-1 break-words">{file.fileName}</span>
              <button
                type="button"
                className="btn btn-ghost !size-11 shrink-0 !p-0"
                aria-label={t('live.files.remove', { name: file.fileName })}
                disabled={uploading}
                onClick={() => void remove(file)}
              >
                <X size={16} aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}

      {(error ?? unanswered) && (
        <p
          role="alert"
          className="text-danger flex items-center gap-1.5 text-sm"
        >
          <CircleAlert size={15} aria-hidden="true" className="shrink-0" />
          {error ?? unanswered}
        </p>
      )}
    </PaperRow>
  )
}
