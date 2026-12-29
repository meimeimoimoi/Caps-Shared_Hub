import {
  CheckCircle2,
  FileImage,
  FileText,
  Loader2,
  type LucideIcon,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@/hooks/useFormatters'

interface Transfer {
  bytes: number
  type: string
  percent?: number
}

export function UploadProgress({
  label,
  upload,
  icon: Icon,
  identity = false,
  index = 1,
  total = 1,
}: {
  label: string
  upload: Transfer
  icon: LucideIcon
  identity?: boolean
  index?: number
  total?: number
}) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const processing = upload.percent === 100
  const size =
    upload.bytes < 1024 * 1024
      ? format.number(Math.ceil(upload.bytes / 1024)) + ' KB'
      : format.number(upload.bytes / (1024 * 1024), {
          maximumFractionDigits: 1,
        }) + ' MB'
  return (
    <div className="w-full max-w-md min-w-0">
      <div className="flex items-center gap-3">
        <div className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-(--ui-border) bg-(--ui-surface) text-(--ui-accent-text)">
          <Icon size={26} aria-hidden />
        </div>
        <div className="min-w-0">
          <strong className="block text-[15px] font-semibold [overflow-wrap:anywhere]">
            {label}
          </strong>
          <span className="text-ex-muted text-[13px] tabular-nums">
            {upload.type} &middot; {size}
            {total > 1 && (
              <> &middot; {t('files.batchPosition', { index, total })}</>
            )}
          </span>
        </div>
      </div>
      <progress
        max={100}
        value={upload.percent}
        aria-label={label}
        className="mt-5 block h-1.5 w-full overflow-hidden rounded-full bg-(--ui-border) accent-(--ui-accent) [&::-moz-progress-bar]:bg-(--ui-accent) [&::-webkit-progress-bar]:bg-(--ui-border) [&::-webkit-progress-value]:rounded-full [&::-webkit-progress-value]:bg-(--ui-accent) [&[value]]:appearance-none"
      />
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[13px]">
        <span role="status" className="flex items-center gap-2 font-medium">
          <Loader2
            aria-hidden
            size={16}
            className="shrink-0 text-(--ui-accent-text) motion-safe:animate-spin"
          />
          {t(
            processing
              ? identity
                ? 'identity.processing'
                : 'files.processing'
              : 'files.uploading'
          )}
        </span>
        {processing ? (
          <span className="text-success inline-flex items-center gap-1.5">
            <CheckCircle2 size={15} aria-hidden />
            {t(identity ? 'identity.transferred' : 'files.transferred')}
          </span>
        ) : (
          upload.percent != null && (
            <span className="font-semibold text-(--ui-accent-text) tabular-nums">
              {upload.percent}%
            </span>
          )
        )}
      </div>
    </div>
  )
}

export function FileUploadProgress({
  file,
  percent,
  index,
  total,
}: {
  file: { name: string; size: number }
  percent?: number
  index?: number
  total?: number
}) {
  const type = file.name.split('.').pop()?.toUpperCase() || ''
  return (
    <div
      className="flex min-h-[280px] items-center justify-center rounded-2xl border border-(--ui-border) bg-(--ui-surface-muted) px-5 py-6"
      onDragOver={(event) => {
        event.preventDefault()
        event.dataTransfer.dropEffect = 'none'
      }}
      onDrop={(event) => event.preventDefault()}
    >
      <UploadProgress
        label={file.name}
        upload={{ type, bytes: file.size, percent }}
        icon={type === 'PDF' ? FileText : FileImage}
        index={index}
        total={total}
      />
    </div>
  )
}
