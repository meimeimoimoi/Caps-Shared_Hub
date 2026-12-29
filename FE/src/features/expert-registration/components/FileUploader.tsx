import {
  UploadedFileRow,
  uploadedFileAction,
  uploadedListClass,
} from './UploadedFileRow'
import { FileUploadProgress } from './UploadProgress'
import { useTranslation } from 'react-i18next'
import { Upload, RefreshCw, CircleAlert, Lock, FileUp } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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
  onFilesSelected: (files: FileList | null, replaceCvId?: string) => void
  onRemoveFile: (index: number) => void
  /** Name of what the files are for, read by screen readers; defaults to the evidence group of the id */
  centered?: boolean
  categoryLabel?: string
  compact?: boolean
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
  categoryLabel,
  compact = false,
  showFilePreview = false,
  centered = id === 'CV',
}: FileUploaderProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const { fileError, openingId, openFile } = useEvidencePreview()

  const [dragging, setDragging] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const Dropzone = centered ? 'div' : 'label'
  const dragDepth = useRef(0)
  useEffect(() => {
    // Switching evidence groups resets only transient input state, preserving the upload surface DOM.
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
  const pending = files.filter((file) => file.uploading)
  const saved = files.filter((file) => !file.uploading)
  const hasFiles = compact || saved.length > 0
  const hasCv = id === 'CV' && saved.length > 0
  const canReplace =
    hasCv &&
    saved.length === 1 &&
    saved[0].canRemove &&
    saved[0].id &&
    !disabled
  const reduceCvs =
    hasCv &&
    saved.length > 1 &&
    saved.some((file) => file.canRemove) &&
    !disabled
  const full = !!quota && quota.used >= quota.max

  return (
    <div className="expert-file-uploader mb-6 flex min-w-0 flex-col gap-3">
      {pending.map((file, index) => (
        <FileUploadProgress
          key={index}
          file={file}
          percent={file.transfer?.percent}
          index={file.transfer?.index}
          total={file.transfer?.total}
        />
      ))}
      {!hasCv && !pending.length && !disabled && full && (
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
      {!hasCv && (!disabled || keepVisibleWhenDisabled) && !full && (
        <Dropzone
          className={`${hasFiles ? 'order-last flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg py-1 ' + (dragging ? 'bg-(--ui-accent-soft)' : '') : 'expert-file-dropzone'} ${pending.length ? '!hidden' : ''} ${error ? 'expert-file-dropzone--invalid' : ''}`}
          data-dragging={dragging}
          data-clickable={centered && !disabled}
          onClick={(event) => {
            if (!centered || disabled || full) return
            // Native controls handle their own click; ignore the file input's bubbled click.
            if (
              event.target instanceof Element &&
              event.target.closest('button, input, a')
            )
              return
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
          {hasFiles ? (
            <>
              <button
                type="button"
                className="inline-flex !min-h-10 cursor-pointer items-center gap-2 rounded-lg border border-(--ui-border) px-3 text-sm font-semibold text-(--ui-accent-text) hover:bg-(--ui-accent-soft)"
                disabled={disabled}
                onClick={() => picker.current?.click()}
              >
                <Upload size={16} aria-hidden />
                {t('files.addMore')}
              </button>
              <span className="text-ex-muted text-xs">
                {t('documents.formats')}
              </span>
            </>
          ) : (
            <>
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
            </>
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
            multiple={id !== 'CV'}
            className="sr-only"
            onChange={(e) => {
              onFilesSelected(e.target.files)
              e.target.value = ''
            }}
          />
        </Dropzone>
      )}
      {canReplace && (
        <input
          ref={picker}
          hidden
          type="file"
          accept=".pdf,.jpg,.jpeg,.png"
          disabled={pending.length > 0}
          onChange={(event) => {
            onFilesSelected(event.target.files, saved[0].id)
            event.target.value = ''
          }}
        />
      )}
      {reduceCvs && !error && (
        <p role="alert" className="text-danger">
          {t('validation.reduceCvs')}
        </p>
      )}
      {error && (
        <p
          id={`error-${id}`}
          className="expert-validation-message expert-upload-error"
          role="alert"
        >
          <CircleAlert size={16} aria-hidden="true" />
          <span>{error}</span>
          {!hasCv && !disabled && !full && (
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
      {saved.length > 0 && (
        <ul
          className={uploadedListClass}
          aria-label={
            id === 'CV'
              ? t('profileStep.selectedCv')
              : t('documents.filesForGroup', { group: categoryLabel ?? id })
          }
          aria-live={centered ? 'polite' : undefined}
          aria-relevant="additions text"
        >
          {saved.map((f, i) => (
            <UploadedFileRow
              key={f.id || `${f.name}-${i}`}
              name={f.name}
              size={f.size}
              link={!!f.sourceUrl}
              opening={openingId === f.id}
              previewDisabled={openingId !== null}
              error={fileError?.id === f.id ? fileError.message : undefined}
              onOpen={
                (
                  f.sourceUrl
                    ? /^https?:\/\//i.test(f.sourceUrl)
                    : showFilePreview && f.id
                )
                  ? () => void openFile(f)
                  : undefined
              }
              onRemove={
                !disabled && f.canRemove
                  ? () => onRemoveFile(files.indexOf(f))
                  : undefined
              }
              disabled={pending.length > 0}
            >
              {canReplace && (
                <button
                  id={`validation-${id}`}
                  type="button"
                  className={`${uploadedFileAction} hover:bg-(--ui-surface-muted)`}
                  disabled={pending.length > 0}
                  onClick={() => picker.current?.click()}
                >
                  <RefreshCw size={16} aria-hidden="true" />
                  {t('files.replaceCv')}
                </button>
              )}
            </UploadedFileRow>
          ))}
        </ul>
      )}
    </div>
  )
}
