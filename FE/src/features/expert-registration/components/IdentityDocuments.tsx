import { UploadProgress } from './UploadProgress'
import { useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import {
  CheckCircle2,
  Check,
  Clock,
  Eye,
  IdCard,
  CreditCard,
  BookOpen,
  House,
  Loader2,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useFormatters } from '@/hooks/useFormatters'
import {
  applicationApi,
  identityIssue,
  type ExpertApplication,
  type IdentityKind,
} from '../api/applicationApi'
import { messageFor } from '../hooks/useApplicationLifecycle'
import { useEvidencePreview } from '../hooks/useEvidencePreview'
import type { RegistrationMessage } from '../types/messages'

const actionClass =
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 @min-[740px]:px-3 !text-[13px] font-medium !min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-accent-text) disabled:cursor-wait disabled:opacity-50'

const MAX_BYTES = 5 * 1024 * 1024
const icons = {
  IDENTITY_FRONT: IdCard,
  IDENTITY_BACK: CreditCard,
  PASSPORT: BookOpen,
  RESIDENCE: House,
}
const PAPERS = {
  CCCD: ['IDENTITY_FRONT', 'IDENTITY_BACK'],
  PASSPORT: ['PASSPORT'],
} satisfies Record<string, IdentityKind[]>
type Paper = keyof typeof PAPERS

export interface IdentityDocumentsProps {
  application: ExpertApplication | null
  setApplication: (app: ExpertApplication) => void
  disabled?: boolean
  /** The reviewer asked for EV-01 again: a residence paper may be added */
  residenceRequested?: boolean
  onError: (message: RegistrationMessage | null) => void
}

/** EV-01 images: CCCD front and back or the passport information page, kept apart from other evidence */
export function IdentityDocuments({
  application,
  setApplication,
  disabled = false,
  residenceRequested = false,
  onError: setMessage,
}: IdentityDocumentsProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const { fileError, openingId, openFile } = useEvidencePreview()
  const docs = application?.identity ?? []
  const [paper, setPaper] = useState<Paper>(
    docs.some((d) => d.kind === 'PASSPORT') ? 'PASSPORT' : 'CCCD'
  )
  const [busy, setBusy] = useState<IdentityKind | null>(null)
  const [dragging, setDragging] = useState<IdentityKind | null>(null)
  const [upload, setUpload] = useState<{
    bytes: number
    type: string
    percent?: number
  } | null>(null)
  const locked = disabled || application?.canUpload === false
  // Images already kept of another kind stay listed, so nothing is hidden from the applicant
  const kinds = [
    ...new Set<IdentityKind>([
      ...PAPERS[paper],
      ...docs.map((d) => d.kind).filter((k) => k !== 'RESIDENCE'),
      ...(residenceRequested ? (['RESIDENCE'] as const) : []),
    ]),
  ]
  const latest = (kind: IdentityKind) =>
    docs
      .filter((d) => d.kind === kind)
      .sort((a, b) => b.uploadedAt.localeCompare(a.uploadedAt))[0]

  const allUploaded = kinds.every((kind) => latest(kind))

  async function run(
    kind: IdentityKind,
    action: () => Promise<ExpertApplication>,
    remove = false
  ) {
    setDragging(null)
    setBusy(kind)
    setMessage(null)
    try {
      const updated = await action()
      setApplication(updated)
      const remaining = updated.identity ?? []
      const problem = identityIssue(remaining)
      if (remove && problem) setMessage({ key: problem })
      if (remaining.some((d) => d.kind === 'PASSPORT')) setPaper('PASSPORT')
      else if (remaining.some((d) => d.kind !== 'RESIDENCE')) setPaper('CCCD')
    } catch (e) {
      const failure = messageFor(e)
      setMessage(
        failure.key === 'messages.serverFailed'
          ? { key: remove ? 'identity.removeFailed' : 'identity.uploadFailed' }
          : failure
      )
    } finally {
      setUpload(null)
      setBusy(null)
    }
  }

  function choose(kind: IdentityKind, file: File | undefined) {
    if (!file || locked || busy) return
    if (!/^image\/(png|jpeg)$/.test(file.type))
      return setMessage({ key: 'identity.invalidType' })
    if (file.size > MAX_BYTES) return setMessage({ key: 'identity.tooLarge' })
    const transfer = {
      bytes: file.size,
      type: file.type === 'image/png' ? 'PNG' : 'JPG',
    }
    setUpload(transfer)
    void run(kind, () =>
      applicationApi.uploadIdentity(kind, file, (percent) =>
        setUpload((current) => current && { ...current, percent })
      )
    )
  }

  return (
    <div className="expert-file-uploader @container mb-6">
      <div className="mb-5 flex flex-col gap-3 @min-[650px]:flex-row @min-[650px]:items-center @min-[650px]:justify-between">
        <div
          id="identity-paper-choice"
          className="text-ex-muted text-sm @min-[650px]:order-last"
        >
          <Trans
            ns="expertRegistration"
            i18nKey="identity.chooseOne"
            components={{
              strong: <strong className="text-ex-ink font-semibold" />,
            }}
          />
        </div>
        <div
          className="inline-flex max-w-full items-stretch gap-1 self-start rounded-xl bg-(--ui-surface-muted) p-1"
          role="radiogroup"
          aria-describedby="identity-paper-choice"
          aria-label={t('identity.paper')}
        >
          {(Object.keys(PAPERS) as Paper[]).map((p) => {
            const PaperIcon = p === 'CCCD' ? IdCard : BookOpen
            const selected = paper === p
            return (
              <label
                key={p}
                className={`relative flex min-h-11 items-center justify-center gap-2 rounded-lg px-3 py-2 text-center text-sm font-medium has-focus-visible:ring-2 has-focus-visible:ring-(--ui-accent-text) ${locked || busy ? 'cursor-default' : 'cursor-pointer'} ${selected ? 'bg-(--ui-surface) shadow-sm ring-1 ring-(--ui-border)' : 'hover:bg-(--ui-surface)'}`}
              >
                <input
                  type="radio"
                  name="identity-paper"
                  checked={selected}
                  className="sr-only"
                  disabled={locked || busy !== null}
                  onChange={() => {
                    if (
                      docs.some(
                        (d) =>
                          d.kind !== 'RESIDENCE' &&
                          !PAPERS[p].some((kind) => kind === d.kind)
                      )
                    ) {
                      setMessage({ key: 'identity.switchPaper' })
                      return
                    }
                    setMessage(null)
                    setPaper(p)
                  }}
                />
                <PaperIcon
                  aria-hidden
                  size={19}
                  className={`hidden shrink-0 @min-[410px]:block ${selected ? 'text-(--ui-accent-text)' : 'text-ex-muted'}`}
                />
                <span
                  className={
                    selected
                      ? 'font-semibold text-(--ui-accent-text)'
                      : 'text-ex-muted'
                  }
                >
                  {t(`identity.papers.${p}`)}
                </span>
                <Check
                  aria-hidden
                  size={16}
                  strokeWidth={2.5}
                  className={`shrink-0 text-(--ui-accent-text) ${selected ? '' : 'invisible'}`}
                />
              </label>
            )
          })}
        </div>
      </div>
      <ul
        className={`!m-0 grid list-none !p-0 ${allUploaded ? 'divide-y divide-(--ui-border) rounded-2xl border border-(--ui-border)' : 'gap-4'} ${!allUploaded && kinds.length > 1 && !kinds.some((kind) => latest(kind)) ? '@min-[540px]:grid-cols-2' : ''}`}
        aria-label={t('identity.paper')}
      >
        {kinds.map((kind) => {
          const doc = latest(kind)
          const Icon = icons[kind]
          const empty = !doc && !locked
          const canDrop = empty && !busy
          const label = t(`identity.kinds.${kind}`)
          const inputId = `identity-${kind}`
          if (busy === kind && upload) {
            return (
              <li
                key={kind}
                onDragOver={(e) => {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'none'
                }}
                onDrop={(e) => e.preventDefault()}
                className={`flex items-center justify-center bg-(--ui-surface-muted) px-5 py-6 ${allUploaded ? 'first:rounded-t-2xl last:rounded-b-2xl' : 'rounded-2xl border border-(--ui-border)'} ${empty ? 'min-h-[280px]' : ''} ${kind === 'RESIDENCE' ? 'col-span-full' : ''}`}
              >
                <UploadProgress
                  label={label}
                  upload={upload}
                  icon={Icon}
                  identity
                />
              </li>
            )
          }
          return (
            <li
              key={kind}
              className={
                empty
                  ? 'expert-file-dropzone relative'
                  : `grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 p-4 @min-[740px]:grid-cols-[auto_minmax(0,1fr)_auto_auto] @min-[740px]:gap-x-5 @min-[740px]:p-5 ${allUploaded ? '' : 'rounded-2xl border border-(--ui-border)'}`
              }
              style={
                kind === 'RESIDENCE' ? { gridColumn: '1 / -1' } : undefined
              }
              data-dragging={dragging === kind}
              data-clickable={canDrop}
              onClick={(e) => {
                if (
                  !canDrop ||
                  (e.target instanceof Element &&
                    e.target.closest(
                      'button, input, label, a, [role="button"]'
                    ))
                )
                  return
                e.currentTarget.querySelector('input')?.click()
              }}
              aria-busy={busy === kind || undefined}
              onDragOver={(e) => {
                e.preventDefault()
                e.dataTransfer.dropEffect = canDrop ? 'copy' : 'none'
                if (canDrop) setDragging(kind)
              }}
              onDragLeave={(e) => {
                if (!(
                  e.relatedTarget instanceof Node &&
                  e.currentTarget.contains(e.relatedTarget)
                ))
                  setDragging(null)
              }}
              onDrop={(e) => {
                e.preventDefault()
                setDragging(null)
                if (!canDrop) return
                if (e.dataTransfer.files.length !== 1)
                  return setMessage({ key: 'identity.singleImage' })
                choose(kind, e.dataTransfer.files[0])
              }}
            >
              <span
                className={
                  empty
                    ? 'expert-file-dropzone-icon'
                    : 'flex h-11 w-14 items-center justify-center rounded-lg bg-(--ui-accent-soft) text-(--ui-accent-text) @min-[740px]:h-12 @min-[740px]:w-16'
                }
                aria-hidden
              >
                <Icon
                  size={empty ? 30 : 29}
                  className={empty ? 'text-(--ui-accent-text)' : undefined}
                />
              </span>
              <span className="contents">
                <span
                  className={
                    empty
                      ? 'expert-file-dropzone-text'
                      : 'flex min-w-0 flex-col gap-1'
                  }
                >
                  <strong
                    className={empty ? undefined : 'text-[15px] font-semibold'}
                  >
                    {empty
                      ? t('identity.dropImage', {
                          name: label.charAt(0).toLowerCase() + label.slice(1),
                        })
                      : label}
                    {kind === 'RESIDENCE' && (
                      <HelpTip label={t('helpFor', { label })}>
                        <p className="!mb-0">{t('identity.residenceRedact')}</p>
                      </HelpTip>
                    )}
                  </strong>
                  {doc?.expiresAt && !doc.submittedAt && (
                    <span className="text-ex-muted flex items-center gap-1.5 text-[13px] leading-5 tabular-nums">
                      <Clock size={14} className="shrink-0" aria-hidden />
                      <span>
                        {t('identity.expires', {
                          at: format.timestamp(
                            doc.expiresAt,
                            'Asia/Ho_Chi_Minh',
                            {
                              hour: '2-digit',
                              minute: '2-digit',
                              day: '2-digit',
                              month: '2-digit',
                              year: 'numeric',
                            }
                          ),
                        })}
                      </span>
                    </span>
                  )}
                </span>
                <span
                  className={`flex items-center gap-1.5 text-[13px] font-medium empty:hidden ${empty ? 'text-ex-muted justify-center' : 'col-span-full w-fit rounded-full px-2.5 py-1 @min-[740px]:col-span-1 ' + (doc && busy !== kind ? 'bg-success-soft text-success' : 'text-ex-muted')}`}
                  role="status"
                >
                  {busy === kind ? (
                    <>
                      <Loader2
                        size={12}
                        aria-hidden="true"
                        className="animate-spin motion-reduce:animate-none"
                      />
                      {t('identity.removing')}
                    </>
                  ) : empty ? null : !doc ? (
                    t('identity.missing')
                  ) : (
                    <>
                      <CheckCircle2 size={15} aria-hidden />
                      {t(
                        doc.submittedAt ? 'identity.sent' : 'identity.uploaded'
                      )}
                    </>
                  )}
                </span>
                {doc && fileError?.id === doc.id && (
                  <span role="alert" className="expert-doc-error">
                    {fileError.message}
                  </span>
                )}
              </span>
              <div
                className={
                  empty
                    ? 'order-3'
                    : 'col-span-full flex flex-wrap items-center gap-2 empty:hidden @min-[740px]:col-span-1 @min-[740px]:border-l @min-[740px]:border-(--ui-border) @min-[740px]:pl-5'
                }
              >
                {doc?.canRemove && (
                  <button
                    type="button"
                    className={`${actionClass} border border-(--ui-border) bg-(--ui-surface) hover:bg-(--ui-surface-muted)`}
                    aria-label={t('files.openNamed', { name: label })}
                    title={t('files.openNamed', { name: label })}
                    disabled={openingId !== null || busy !== null}
                    onClick={() =>
                      void openFile({
                        id: doc.id,
                        name: label,
                        size: 0,
                        canRemove: true,
                        identityKind: kind,
                      })
                    }
                  >
                    {openingId === doc.id ? (
                      <Loader2
                        size={16}
                        aria-hidden="true"
                        className="animate-spin motion-reduce:animate-none"
                      />
                    ) : (
                      <Eye size={16} aria-hidden="true" />
                    )}
                    {t('identity.viewImage')}
                  </button>
                )}
                {!locked && (
                  <>
                    <button
                      type="button"
                      className={
                        empty
                          ? 'btn btn-primary registration-cv-choose'
                          : `${actionClass} border border-(--ui-border) hover:bg-(--ui-surface-muted)`
                      }
                      disabled={busy !== null}
                      onClick={() => document.getElementById(inputId)?.click()}
                      aria-label={t(
                        doc ? 'identity.replace' : 'identity.upload',
                        { name: label }
                      )}
                      title={t(doc ? 'identity.replace' : 'identity.upload', {
                        name: label,
                      })}
                    >
                      {empty ? (
                        <Upload size={16} aria-hidden />
                      ) : (
                        <RefreshCw size={15} aria-hidden />
                      )}
                      {t(
                        doc ? 'identity.replaceImage' : 'identity.chooseImage'
                      )}
                    </button>
                    <input
                      hidden
                      id={inputId}
                      type="file"
                      aria-label={t(
                        doc ? 'identity.replace' : 'identity.upload',
                        { name: label }
                      )}
                      accept="image/png,image/jpeg"
                      className="sr-only"
                      disabled={busy !== null}
                      onChange={(e) => {
                        choose(kind, e.target.files?.[0])
                        e.target.value = ''
                      }}
                    />
                  </>
                )}
                {!locked && doc?.canRemove && (
                  <button
                    type="button"
                    className={`${actionClass} text-ex-muted ml-auto hover:bg-(--ui-danger-soft) hover:text-(--ui-danger)`}
                    aria-label={t('files.remove', { name: label })}
                    title={t('files.remove', { name: label })}
                    disabled={busy !== null}
                    onClick={() =>
                      void run(
                        kind,
                        () => applicationApi.removeIdentity(kind),
                        true
                      )
                    }
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    <span className="@min-[740px]:sr-only">
                      {t('identity.deleteImage')}
                    </span>
                  </button>
                )}
              </div>
              {empty && (
                <span className="expert-file-dropzone-formats">
                  {t('identity.formats')}
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
