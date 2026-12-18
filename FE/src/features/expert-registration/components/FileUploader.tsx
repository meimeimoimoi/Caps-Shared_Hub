import { useTranslation } from 'react-i18next'
import {
  Upload,
  FileText,
  Trash2,
  CheckCircle2,
  CircleAlert,
  Loader2,
  Lock,
  Link2,
  FileImage,
  FileUp,
  ChevronDown,
  Eye,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { formControlClassName } from '@/components/ui/forms/form-control'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useFormatters } from '@/hooks/useFormatters'
import { criterionKey } from '../constants'
import { useEvidencePreview } from '../hooks/useEvidencePreview'
import type { EvidenceFile, UploadQuota } from '../types'

export interface FileUploaderProps {
  id: string
  error?: string
  files: EvidenceFile[]
  /** Submitted applications are read-only. */
  disabled?: boolean
  /** Keep the upload surface mounted during an in-flight action. */
  keepVisibleWhenDisabled?: boolean
  /** Files used across the whole application and the current limit */
  quota?: UploadQuota
  onFilesSelected: (files: FileList | null) => void
  onRemoveFile: (index: number) => void
  onAddLink?: (url: string) => Promise<boolean>
  /** Name of what the files are for, read by screen readers; defaults to the evidence group of the id */
  centered?: boolean
  categoryLabel?: string
  showFilePreview?: boolean
}

export function FileUploader({
  id,
  error,
  files,
  disabled = false,
  keepVisibleWhenDisabled = false,
  quota,
  onFilesSelected,
  onRemoveFile,
  onAddLink,
  categoryLabel,
  showFilePreview = false,
  centered = id === 'CV',
}: FileUploaderProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const { fileError, openingId, openFile } = useEvidencePreview()

  const [dragging, setDragging] = useState(false)
  const [sourceUrl, setSourceUrl] = useState('')
  const [addingLink, setAddingLink] = useState(false)
  const [linkError, setLinkError] = useState(false)
  const linkPending = useRef(false)
  const activeGroup = useRef(id)
  activeGroup.current = id
  async function addLink() {
    if (!onAddLink || linkPending.current || disabled || full) return
    const value = sourceUrl.trim()
    try {
      const parsed = new URL(value)
      if (
        !['https:', 'http:'].includes(parsed.protocol) ||
        parsed.username ||
        parsed.password ||
        value.length > 2048
      )
        throw new Error('Invalid URL')
    } catch {
      setLinkError(true)
      return
    }
    const group = id
    setLinkError(false)
    linkPending.current = true
    setAddingLink(true)
    try {
      if (await onAddLink(value) && activeGroup.current === group) setSourceUrl('')
    } finally {
      linkPending.current = false
      setAddingLink(false)
    }
  }
  const picker = useRef<HTMLInputElement>(null)
  const Dropzone = centered ? 'div' : 'label'
  const LinkContainer = centered ? 'details' : 'div'
  const dragDepth = useRef(0)
  useEffect(() => {
    // Switching evidence groups resets only transient input state, preserving the upload surface DOM.
    setSourceUrl('')
    setLinkError(false)
    setDragging(false)
    dragDepth.current = 0
  }, [id])
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault()
  }

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault()
    dragDepth.current = 0
    setDragging(false)
    if (!disabled && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      onFilesSelected(e.dataTransfer.files)
    }
  }

  // No room left: show why and how to get more instead of a drop zone that only fails
  const full = !!quota && quota.used >= quota.max

  return (
    <div className="expert-file-uploader mb-6">
      {!disabled && full && (
        <div className="expert-file-quota-full" role="status">
          <span className="expert-file-dropzone-icon" aria-hidden="true">
            <Lock size={20} strokeWidth={2} />
          </span>
          <span className="expert-file-dropzone-text">
            <strong>
              {t('quota.fullTitle', { max: format.number(quota.max) })}
            </strong>
            <span>{t('quota.fullBody')}</span>
          </span>
        </div>
      )}
      {(!disabled || keepVisibleWhenDisabled) && !full && (
        <Dropzone
          className={`expert-file-dropzone ${error ? 'expert-file-dropzone--invalid' : ''}`}
          data-dragging={dragging}
          data-clickable={centered && !disabled}
          onClick={(event) => {
            if (!centered || disabled || full) return
            // Native controls handle their own click; ignore the file input's bubbled click.
            if (event.target instanceof Element && event.target.closest('button, input, a')) return
            picker.current?.click()
          }}
          aria-busy={disabled && keepVisibleWhenDisabled}
          aria-disabled={disabled}
          onDragEnter={(e) => {
            e.preventDefault()
            if (disabled || !Array.from(e.dataTransfer.types).includes('Files'))
              return
            dragDepth.current += 1
            setDragging(true)
          }}
          onDragLeave={() => {
            dragDepth.current = Math.max(0, dragDepth.current - 1)
            if (dragDepth.current === 0) setDragging(false)
          }}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <span className="expert-file-dropzone-icon" aria-hidden="true">
            {centered ? (
              <FileUp size={30} strokeWidth={2} />
            ) : (
              <FileUp size={26} strokeWidth={2} />
            )}
          </span>
          <span className="expert-file-dropzone-text">
            <strong>
              {!centered && <Upload size={18} aria-hidden="true" />}
              {id === 'CV'
                ? t('profileStep.dropCv')
                : centered
                  ? t('documents.dropHere')
                  : t('documents.choose')}
            </strong>
            {!centered && <span>{t('documents.drop')}</span>}
          </span>
          <span className="expert-file-dropzone-formats">
            {t('documents.formats')}
          </span>
          {centered && (
            <button
              type="button"
              className="btn btn-primary registration-cv-choose"
              disabled={disabled}
              onClick={() => picker.current?.click()}
            >
              <Upload size={17} aria-hidden="true" />
              {t('profileStep.chooseCv')}
            </button>
          )}
          <input
            ref={picker}
            id={`validation-${id}`}
            aria-invalid={!!error}
            aria-describedby={error ? `error-${id}` : undefined}
            aria-label={t('files.choose', {
              category:
                categoryLabel ??
                (id === 'CV'
                  ? t('experience.cv')
                  : criterionKey(id)
                    ? t(criterionKey(id)!)
                    : id),
            })}
            disabled={disabled}
            type="file"
            accept=".pdf,.jpg,.jpeg,.png"
            multiple
            className="sr-only"
            onChange={(e) => {
              onFilesSelected(e.target.files)
              e.target.value = ''
            }}
          />
        </Dropzone>
      )}
      {error && (
        <p
          id={`error-${id}`}
          className="expert-validation-message expert-upload-error"
          role="alert"
        >
          <CircleAlert size={16} aria-hidden="true" />
          <span>{error}</span>
          {!disabled && !full && (
            // Retry: reopen the file picker after a failed or rejected upload
            <button
              type="button"
              onClick={() =>
                document.getElementById(`validation-${id}`)?.click()
              }
              className="expert-upload-retry"
            >
              <Upload size={14} aria-hidden="true" />
              {t('files.retry')}
            </button>
          )}
        </p>
      )}
      {files.length > 0 && (
        <ul
          className="expert-file-list"
          aria-label={
            id === 'CV'
              ? t('profileStep.selectedCv')
              : t('documents.filesForGroup', { group: categoryLabel ?? id })
          }
          aria-live={centered ? 'polite' : undefined}
          aria-relevant="additions text"
        >
          {files.map((f, i) => (
            <li
              className="expert-file-item"
              key={f.id || `${f.name}-${i}`}
              aria-busy={f.uploading || undefined}
            >
              <span className="expert-file-item-icon" aria-hidden="true">
                {f.sourceUrl ? (
                  <Link2 size={18} />
                ) : /\.(png|jpe?g)$/i.test(f.name) ? (
                  <FileImage size={18} />
                ) : (
                  <FileText size={18} />
                )}
              </span>
              <span className="expert-file-item-info">
                {f.sourceUrl && /^https?:\/\//i.test(f.sourceUrl) ? (
                  <a
                    className="expert-file-item-name break-all underline underline-offset-4"
                    href={f.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={t('files.openNamed', { name: f.name })}
                  >
                    {f.name}
                  </a>
                ) : (
                  <span className="expert-file-item-name" title={f.name}>
                    {f.name}
                  </span>
                )}
                <span className="expert-file-item-meta">
                  {f.uploading ? (
                    <>
                      <Loader2
                        size={12}
                        className="animate-spin motion-reduce:animate-none"
                        aria-hidden="true"
                      />
                      {t('files.uploading')}
                    </>
                  ) : (
                    <>
                      <CheckCircle2 size={12} aria-hidden="true" />
                      {f.sourceUrl
                        ? t('links.saved')
                        : t('files.uploadedSize', {
                            size: format.number(Math.max(1, f.size / 1024), {
                              maximumFractionDigits: 0,
                            }),
                          })}
                    </>
                  )}
                </span>
                {fileError?.id === f.id && (
                  <span role="alert" className="expert-doc-error">
                    {fileError.message}
                  </span>
                )}
              </span>
              {showFilePreview && f.id && !f.sourceUrl && !f.uploading && (
                <button
                  type="button"
                  className="expert-file-item-action expert-file-item-preview"
                  aria-label={t('files.openNamed', { name: f.name })}
                  title={t('files.openNamed', { name: f.name })}
                  aria-busy={openingId === f.id}
                  disabled={openingId !== null}
                  onClick={() => void openFile(f)}
                >
                  {openingId === f.id ? (
                    <Loader2
                      size={16}
                      className="animate-spin motion-reduce:animate-none"
                      aria-hidden="true"
                    />
                  ) : (
                    <Eye size={16} aria-hidden="true" />
                  )}
                </button>
              )}
              {!disabled && f.canRemove && !f.uploading && (
                <button
                  type="button"
                  className="expert-file-item-action expert-file-item-remove"
                  aria-label={t('files.remove', { name: f.name })}
                  title={t('files.remove', { name: f.name })}
                  onClick={() => onRemoveFile(i)}
                >
                  <Trash2 size={16} aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {!disabled && !full && onAddLink && (
        <LinkContainer className="registration-evidence-link motion-details mt-4 space-y-2">
          {centered && (
            <summary className="min-h-11 text-sm font-medium">
              {t('links.evidenceLabel')}
              <ChevronDown
                size={17}
                aria-hidden="true"
                className="registration-link-chevron"
              />
            </summary>
          )}
          <div className="space-y-2">
            <div className="flex items-center gap-1.5">
              <label
                htmlFor={`link-${id}`}
                className={centered ? 'sr-only' : 'block text-sm font-medium'}
              >
                {t(id === 'CV' ? 'links.label' : 'links.evidenceLabel')}
              </label>
              <HelpTip
                label={t('helpFor', {
                  label: t(id === 'CV' ? 'links.label' : 'links.evidenceLabel'),
                })}
              >
                {t(id === 'CV' ? 'links.help' : 'links.evidenceHelp')}
              </HelpTip>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
              <div className="relative min-w-0 flex-1">
                <Link2
                  size={17}
                  aria-hidden="true"
                  className="text-ex-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
                />
                <input
                  id={`link-${id}`}
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={sourceUrl}
                  maxLength={2048}
                  placeholder={
                    id === 'CV'
                      ? 'https://example.com/cv'
                      : 'https://example.com/document'
                  }
                  disabled={addingLink}
                  aria-invalid={linkError || undefined}
                  aria-describedby={linkError ? `link-error-${id}` : undefined}
                  className={`${formControlClassName} !min-h-12 min-w-0 !pl-10`}
                  onChange={(e) => {
                    setSourceUrl(e.target.value)
                    setLinkError(false)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault()
                      void addLink()
                    }
                  }}
                />
              </div>
              <button
                type="button"
                className="btn btn-secondary !min-h-12 shrink-0 disabled:cursor-not-allowed disabled:!opacity-60"
                disabled={addingLink || !sourceUrl.trim()}
                onClick={() => void addLink()}
              >
                {addingLink ? (
                  <Loader2
                    size={16}
                    className="animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : null}
                {t(addingLink ? 'links.adding' : 'links.add')}
              </button>
            </div>
            {linkError && (
              <p
                id={`link-error-${id}`}
                role="alert"
                className="expert-validation-message"
              >
                {t('links.invalid')}
              </p>
            )}
          </div>
        </LinkContainer>
      )}
    </div>
  )
}
