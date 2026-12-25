import { useState } from 'react'
import {
  CircleAlert,
  CircleCheck,
  File,
  FileText,
  LoaderCircle,
  Upload,
} from 'lucide-react'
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

const LINK =
  'text-fg-strong min-h-11 cursor-pointer inline-flex items-center font-semibold underline underline-offset-4'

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
  return checklist.items.map((item) => (
    <DossierRow
      key={`${checklist.documentType}-${item.code}`}
      id={`${id}-${item.code}`}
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
  item,
  answer,
  onAnswer,
  period,
  room,
  submitted,
}: {
  id: string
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

  const removeButton = (file: DossierFile) => (
    <button
      type="button"
      className={LINK}
      aria-label={t('live.files.remove', { name: file.fileName })}
      disabled={uploading}
      onClick={() => void remove(file)}
    >
      {t('request.dossier.remove')}
    </button>
  )

  return (
    <li
      id={id}
      tabIndex={-1}
      aria-labelledby={`${id}-name`}
      className="flex items-start gap-3.5 py-4 text-sm outline-none"
    >
      {done ? (
        <CircleCheck
          size={22}
          role="img"
          aria-label={t('request.dossier.done')}
          className="text-success mt-0.5 shrink-0"
        />
      ) : (
        <File
          size={22}
          aria-hidden="true"
          className="text-fg-muted mt-0.5 shrink-0"
        />
      )}
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-1">
        <div className="min-w-0 flex-1 basis-60">
          <div className="flex min-h-7 items-center gap-1">
            <span
              id={`${id}-name`}
              className="text-fg-strong min-w-0 text-base font-semibold break-words"
            >
              {item.name}
              {required && (
                <>
                  <span className="text-danger ml-1" aria-hidden="true">
                    *
                  </span>
                  <span className="sr-only">
                    {t('request.dossier.required')}
                  </span>
                </>
              )}
            </span>
            <HelpTip label={item.name}>
              <p>{t('request.dossier.purpose', { text: item.purpose })}</p>
              <p>{t('request.dossier.basis', { text: item.basis })}</p>
            </HelpTip>
          </div>
          {files.length === 0 && item.source && (
            <p className="text-fg-muted max-w-[60ch] break-words">
              {item.source}
            </p>
          )}
          {files.length > 0 && (
            <ul>
              {files.map((file) => (
                <li
                  key={file.versionId}
                  className="text-fg-strong flex items-center gap-2"
                >
                  <FileText
                    size={16}
                    aria-hidden="true"
                    className="text-fg-muted shrink-0"
                  />
                  <span className="min-w-0 break-words">{file.fileName}</span>
                  {files.length > 1 && removeButton(file)}
                </li>
              ))}
            </ul>
          )}
          {(error ?? unanswered) && (
            <p
              role="alert"
              className="text-danger mt-1 flex items-center gap-1.5"
            >
              <CircleAlert size={15} aria-hidden="true" className="shrink-0" />
              {error ?? unanswered}
            </p>
          )}
        </div>
        <div className="flex items-center gap-4">
          <label
            className={`${files.length && !uploading ? LINK : 'btn btn-secondary !text-sm'} has-[:focus-visible]:outline-accent relative cursor-pointer has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2`}
          >
            {uploading ? (
              <LoaderCircle
                size={16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              files.length === 0 && <Upload size={16} aria-hidden="true" />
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
          {files.length === 1 && removeButton(files[0])}
        </div>
      </div>
    </li>
  )
}
