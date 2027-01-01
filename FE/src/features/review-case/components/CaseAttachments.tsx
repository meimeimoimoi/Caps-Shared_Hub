import { Toast } from '@/components/ui/feedback/toast'
import { useId, useState } from 'react'
import { cn } from '@/lib/utils'
import { useFileDrop } from '../hooks/useFileDrop'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { Download, Eye, FileText, FileUp, Trash2, Upload } from 'lucide-react'
import { ApiError } from '@/lib/api-client'
import { useAuthStore } from '@/features/auth'
import {
  addCaseAttachment,
  downloadCaseAttachment,
  downloadSourceFile,
  listCaseAttachments,
  removeCaseAttachment,
  type AttachmentScope,
} from '../api/reviewCaseApi'
import {
  reviewCaseKeys,
  useCaseError,
  useCaseRun,
} from '../hooks/useReviewCases'
import type { AttachmentDto } from '../types'
import { useCaseFormat } from '../ui'
import { FilePreview, type PreviewFile } from './FilePreview'

export const MAX_BYTES = 50 * 1024 * 1024
export const ACCEPT = '.pdf,.jpg,.jpeg,.png,.webp,.docx'

const sizeLabel = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`

// Files can be saved or viewed in the page: the server keeps only PDF, JPEG, PNG, WebP, .docx and .xlsx, checked by their bytes
// Same window as the server (ReviewCase.AttachmentRemoveMinutes)
// Files shown in a review list before the rest fold behind a toggle
const FOLDED_COUNT = 4

/** Lets long file names wrap after _ - . instead of mid-word */
const breakable = (name: string) =>
  name
    .split(/(?<=[_.-])/)
    .flatMap((part, i) => (i ? [<wbr key={i} />, part] : [part]))

export async function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  URL.revokeObjectURL(url)
}

export function CaseAttachments({
  caseId,
  scope = 'party',
  canUpload = false,
  canRemove = false,
  requesterUserId,
  dispute,
  viewOnly = false,
  sourceFileName,
  since,
  until,
  bare = false,
  presentation = 'default',
  uploadLabel,
  party,
  title,
  uploadPresentation,
  emptyMessage,
}: {
  presentation?: 'default' | 'review'
  caseId: string
  party?: 'client' | 'expert'
  title?: string
  uploadPresentation?: 'default' | 'panel'
  emptyMessage?: string
  /** Only files added at or after this time (a dispute's evidence) */
  since?: string
  /** Only files added before this time (the review's files, apart from a dispute's evidence) */
  until?: string
  /** Inside another card: no frame, title or source document, groups labelled as evidence */
  bare?: boolean
  uploadLabel?: string
  /** The uploaded document's name; null hides the download (a draft written in the app); undefined when unknown */
  sourceFileName?: string | null
  scope?: AttachmentScope
  canUpload?: boolean
  /** The caller may take back their own file uploaded in the last 15 minutes (not during a dispute) */
  canRemove?: boolean
  /** A case has two parties, so a file the client did not add is the expert's. */
  requesterUserId?: string
  /** For the arbiter: files split by party, and those added once the dispute opened are marked */
  dispute?: { clientUserId: string; openedAt: string }
  /** The expert: files they did not add (the client's) open only in the viewer, never as a download */
  viewOnly?: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const id = useId()
  const toMessage = useCaseError()
  const [error, setError] = useState<string | null>(null)
  // Who the client is decides the two groups; unknown (no requester given) keeps one flat list
  const clientId = dispute?.clientUserId ?? requesterUserId
  const me = useAuthStore((s) => s.user?.id)
  const { run, busy } = useCaseRun()
  const downloadable = (a: AttachmentDto) => !viewOnly || a.uploadedBy === me
  const removable = (a: AttachmentDto) =>
    canRemove &&
    // A paper sent with the booking stays with the case
    !a.paperName &&
    a.uploadedBy === me &&
    // Only until the answer is sent; after that the expert has it and it stays
    a.draft === true
  const remove = (a: AttachmentDto) => {
    setError(null)
    run(() =>
      removeCaseAttachment(caseId, a.id).catch((e: unknown) =>
        setError(toMessage(e))
      )
    )
  }
  const files = useQuery({
    queryKey: [...reviewCaseKeys.attachments(caseId), scope],
    queryFn: ({ signal }) => listCaseAttachments(caseId, scope, signal),
  })
  const shown = files.data?.filter(
    (a) =>
      (!since || a.uploadedAt >= since) &&
      (!until || a.uploadedAt < until) &&
      (!party ||
        (Boolean(clientId) &&
          (a.uploadedBy === clientId) === (party === 'client')))
  )

  // The source document (when there is one) then the listed files, for previous and next in the viewer
  const previewable: PreviewFile[] = [
    ...(!bare && sourceFileName !== null
      ? [
          {
            key: 'source',
            name: sourceFileName ?? t('live.files.sourceName'),
            load: () => downloadSourceFile(caseId, scope),
          },
        ]
      : []),
    ...(shown ?? []).map((a) => ({
      key: a.id,
      name: a.fileName,
      contentType: a.contentType,
      load: () => downloadCaseAttachment(caseId, a.id, scope),
    })),
  ]
  const [viewing, setViewing] = useState<string | null>(null)
  // Groups the user opened past the first few files
  const [expanded, setExpanded] = useState<string[]>([])
  const viewAt = previewable.findIndex((x) => x.key === viewing)
  const viewButton = (key: string, name: string) => (
    <button
      type="button"
      onClick={() => setViewing(key)}
      aria-label={t('live.files.preview', { name })}
      title={t('live.files.preview', { name })}
      className="btn btn-ghost !min-h-0 shrink-0 !p-1.5"
    >
      <Eye size={15} aria-hidden="true" />
    </button>
  )

  const download = (a: AttachmentDto) => {
    setError(null)
    downloadCaseAttachment(caseId, a.id, scope)
      .then((blob) => save(blob, a.fileName))
      .catch((e: unknown) => setError(toMessage(e)))
  }
  const downloadSource = () => {
    setError(null)
    downloadSourceFile(caseId, scope)
      // The uploaded name keeps the extension, so the file opens in the right app
      .then((blob) => save(blob, sourceFileName ?? t('live.files.sourceName')))
      .catch((e: unknown) =>
        setError(
          e instanceof ApiError && e.status === 404
            ? t('live.files.noSource')
            : toMessage(e)
        )
      )
  }

  const body = (
    <>
      {files.isPending ? (
        <p role="status" className="text-fg mt-3 text-sm">
          {t('live.files.loading')}
        </p>
      ) : files.isError ? (
        <div role="alert" className="mt-3 space-y-2">
          <p className="text-danger text-sm">{toMessage(files.error)}</p>
          <button
            type="button"
            onClick={() => void files.refetch()}
            className="btn btn-secondary"
          >
            {t('retry')}
          </button>
        </div>
      ) : party && shown?.length ? (
        list(shown)
      ) : clientId && shown?.length ? (
        // One group per party, so the expert's returned files never mix with the client's documents
        (['client', 'expert'] as const).map((party, i) => {
          const mine = shown.filter(
            (a) => (a.uploadedBy === clientId) === (party === 'client')
          )
          if (presentation === 'review' && mine.length === 0) return null
          return (
            <div
              key={party}
              className={cn('mt-4', i > 0 && 'border-border border-t pt-4')}
            >
              <h3 className="text-fg-strong text-sm font-semibold">
                {t(
                  dispute || bare
                    ? `live.files.evidence.${party}`
                    : `live.files.party.${party}`
                )}
                <span className="text-fg-muted num ml-1.5 font-normal">
                  ({mine.length})
                </span>
              </h3>
              {mine.length ? (
                list(mine, party)
              ) : (
                <p className="text-fg-muted mt-1 text-sm">
                  {t('live.files.evidence.none')}
                </p>
              )}
            </div>
          )
        })
      ) : shown?.length ? (
        list(shown)
      ) : presentation === 'review' && sourceFileName !== null ? null : (
        <p className="text-fg mt-3 text-sm leading-relaxed">
          {emptyMessage ?? t('live.files.empty')}
        </p>
      )}
      {canUpload && (
        <EvidenceUpload
          caseId={caseId}
          label={uploadLabel}
          presentation={uploadPresentation}
        />
      )}
      {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
      {viewAt >= 0 && (
        <FilePreview
          files={previewable}
          index={viewAt}
          onIndex={(i) => setViewing(previewable[i].key)}
          onDownload={(x) => {
            const a = shown?.find((s) => s.id === x.key)
            if (a) download(a)
            else downloadSource()
          }}
          canDownload={(x) => {
            const a = shown?.find((s) => s.id === x.key)
            return a ? downloadable(a) : !viewOnly
          }}
          onClose={() => setViewing(null)}
        />
      )}
    </>
  )
  if (bare) return <div>{body}</div>
  // Experts no longer send files (23/12); a case without any gets no empty card, older cases still list theirs
  if (party === 'expert' && files.isSuccess && !shown?.length && !canUpload)
    return null

  return (
    <section
      className={presentation === 'review' ? 'paper p-5 md:p-6' : 'paper p-5'}
      aria-labelledby={`${id}-title`}
    >
      <h2
        id={`${id}-title`}
        className={
          presentation === 'review'
            ? 'font-serif text-xl font-semibold'
            : 'eyebrow font-sans'
        }
      >
        {title ?? t('live.files.title')}
      </h2>
      {/* null: a draft written in the app, so there is no file to offer */}
      {sourceFileName !== null && (
        <div
          className={
            presentation === 'review'
              ? 'mt-4 flex min-w-0 items-center gap-2'
              : 'mt-3 flex items-center gap-1'
          }
        >
          {presentation === 'review' && (
            <>
              <FileText
                size={16}
                aria-hidden="true"
                className="text-fg-muted shrink-0"
              />
              <span
                className="text-fg-strong min-w-0 flex-1 truncate text-sm font-medium"
                title={sourceFileName ?? undefined}
              >
                {sourceFileName ?? t('live.files.source')}
              </span>
            </>
          )}
          {/* Same order and size as the list rows below: view, then download */}
          {/* View-only (the expert): the main button below already opens the viewer */}
          {presentation === 'review' &&
            !viewOnly &&
            viewButton('source', sourceFileName ?? t('live.files.source'))}
          <button
            type="button"
            onClick={viewOnly ? () => setViewing('source') : downloadSource}
            title={sourceFileName}
            aria-label={
              viewOnly
                ? t('live.files.preview', {
                    name: sourceFileName ?? t('live.files.sourceName'),
                  })
                : sourceFileName
                  ? `${t('live.files.source')}: ${sourceFileName}`
                  : undefined
            }
            className={
              presentation === 'review'
                ? 'btn btn-ghost !min-h-0 shrink-0 !p-1.5'
                : 'btn btn-secondary w-full min-w-0'
            }
          >
            {viewOnly ? (
              <Eye size={15} aria-hidden="true" className="shrink-0" />
            ) : (
              <Download size={15} aria-hidden="true" className="shrink-0" />
            )}
            <span
              className={presentation === 'review' ? 'sr-only' : 'truncate'}
            >
              {sourceFileName ??
                (viewOnly
                  ? t('live.files.preview', {
                      name: t('live.files.sourceName'),
                    })
                  : t('live.files.source'))}
            </span>
          </button>
          {!viewOnly &&
            presentation !== 'review' &&
            viewButton('source', sourceFileName ?? t('live.files.source'))}
        </div>
      )}
      {body}
    </section>
  )

  function list(items: AttachmentDto[], group = 'all') {
    // A long list would stretch the side column far below the main one
    const open = presentation !== 'review' || expanded.includes(group)
    const hidden = open ? 0 : Math.max(0, items.length - FOLDED_COUNT)
    return (
      <>
        <ul className="mt-3 space-y-2 text-sm">
          {items.slice(0, items.length - hidden).map((a) => (
            <li key={a.id} className="flex items-start gap-2">
              <FileText
                size={16}
                aria-hidden="true"
                className="text-fg-muted mt-0.5 shrink-0"
              />
              <span className="min-w-0 flex-1">
                {a.paperName && (
                  <span className="text-fg-strong block font-medium break-words">
                    {a.paperName}
                  </span>
                )}
                <span
                  className={cn(
                    'block break-words',
                    a.paperName ? 'text-fg' : 'text-fg-strong'
                  )}
                >
                  {breakable(a.fileName)}
                </span>
                {a.draft && (
                  <span className="text-caption text-warning block font-semibold">
                    {t('live.files.draft')}
                  </span>
                )}
                {dispute && a.uploadedAt >= dispute.openedAt && (
                  <span className="text-caption text-warning block font-semibold">
                    {t('live.files.evidence.duringDispute')}
                  </span>
                )}
                <span className="text-fg-muted text-caption num">
                  {sizeLabel(a.sizeBytes)} · {f.at(a.uploadedAt)}
                </span>
              </span>
              {viewButton(a.id, a.fileName)}
              {downloadable(a) && (
                <button
                  type="button"
                  onClick={() => download(a)}
                  aria-label={t('live.files.download', { name: a.fileName })}
                  className="btn btn-ghost !min-h-0 shrink-0 !p-1.5"
                >
                  <Download size={15} aria-hidden="true" />
                </button>
              )}
              {removable(a) && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => remove(a)}
                  aria-label={t('live.files.remove', { name: a.fileName })}
                  title={t('live.files.removeHint')}
                  className="btn btn-ghost hover:text-danger !min-h-0 shrink-0 !p-1.5"
                >
                  <Trash2 size={15} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
        {presentation === 'review' && items.length > FOLDED_COUNT && (
          <button
            type="button"
            aria-expanded={open}
            onClick={() =>
              setExpanded((g) =>
                open ? g.filter((x) => x !== group) : [...g, group]
              )
            }
            className="text-accent-text mt-2 min-h-8 text-sm font-medium action-compact"
          >
            {open
              ? t('live.files.showLess')
              : t('live.files.showMore', { count: hidden })}
          </button>
        )}
      </>
    )
  }
}

/** Adds files to the case, picked or dropped; any open list of the case's files refreshes. Also used inside the dispute cards. */
export function EvidenceUpload({
  caseId,
  label,
  presentation = 'default',
  onUploaded,
}: {
  caseId: string
  label?: string
  presentation?: 'default' | 'panel'
  onUploaded?: () => void
}) {
  const { t } = useTranslation('reviewCase')
  const id = useId()
  const toMessage = useCaseError()
  const { run, busy } = useCaseRun()
  const [error, setError] = useState<string | null>(null)

  const upload = (files: File[]) => {
    if (files.length === 0) return
    setError(null)
    const tooBig = files.find((f) => f.size > MAX_BYTES)
    if (tooBig)
      return setError(`${tooBig.name}: ${t('errors.ATTACHMENT_TOO_LARGE')}`)
    // One file after another; a refused one (duplicate, wrong type) is reported and the rest still go up
    run(async () => {
      const failed: string[] = []
      for (const file of files) {
        try {
          await addCaseAttachment(caseId, file)
        } catch (e) {
          // These files also take Excel, which the shared message does not say
          const reason =
            e instanceof ApiError && e.code === 'ATTACHMENT_TYPE_INVALID'
              ? t('request.dossier.typeInvalid')
              : toMessage(e)
          failed.push(`${file.name}: ${reason}`)
        }
      }
      if (failed.length) setError(failed.join(' '))
      if (failed.length < files.length) onUploaded?.()
    })
  }
  const drop = useFileDrop(upload, busy)

  return (
    <div>
      {/* Same drop zone as the expert registration evidence (global expert-file-dropzone styles) */}
      <label
        {...drop.props}
        data-dragging={drop.over}
        className={cn(
          presentation === 'panel'
            ? 'group border-accent/25 bg-accent-soft hover:border-accent/50 focus-within:outline-accent flex w-full cursor-pointer flex-col items-center justify-center gap-3 rounded-xl border px-5 py-6 text-center transition-colors focus-within:outline-2 focus-within:outline-offset-2'
            : 'expert-file-dropzone mt-4',
          busy && 'cursor-wait opacity-70'
        )}
      >
        {presentation === 'panel' ? (
          <>
            <span className="border-border bg-paper text-accent-text grid size-14 place-items-center rounded-xl border">
              <FileUp size={28} aria-hidden="true" />
            </span>
            <span className="text-fg-strong text-base font-semibold">
              {drop.over
                ? t('live.files.dropHere')
                : t('live.files.evidence.dropTitle')}
            </span>
            <span className="btn btn-primary min-w-32" aria-live="polite">
              <Upload size={16} aria-hidden="true" />
              {busy ? t('live.files.uploading') : t('request.upload.pickShort')}
            </span>
            <span
              id={`${id}-hint`}
              className="text-fg rounded-md px-3 py-1 text-sm leading-relaxed font-medium"
            >
              {t('live.files.hint')}
            </span>
          </>
        ) : (
          <>
            <span className="expert-file-dropzone-icon" aria-hidden="true">
              <Upload size={22} strokeWidth={2} />
            </span>
            <span className="expert-file-dropzone-text">
              <strong>
                {busy
                  ? t('live.files.uploading')
                  : drop.over
                    ? t('live.files.dropHere')
                    : (label ?? t('live.files.add'))}
              </strong>
              <span>{t('live.files.orDrop')}</span>
            </span>
            <span id={`${id}-hint`} className="expert-file-dropzone-formats">
              {t('live.files.hint')}
            </span>
          </>
        )}
        <input
          type="file"
          multiple
          accept={`${ACCEPT},.xlsx`}
          disabled={busy}
          aria-describedby={`${id}-hint`}
          onChange={(e) => {
            upload(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
          className="sr-only"
        />
      </label>
      {error && (
        <p role="alert" className="text-danger mt-2 text-sm">
          {error}
        </p>
      )}
    </div>
  )
}
