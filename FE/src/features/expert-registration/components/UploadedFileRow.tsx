import type { ReactNode } from 'react'
import {
  CheckCircle2,
  Eye,
  FileImage,
  FileText,
  Link2,
  Loader2,
  Trash2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useFormatters } from '@/hooks/useFormatters'

export const uploadedFileAction =
  'inline-flex min-h-10 cursor-pointer items-center justify-center gap-1.5 rounded-lg px-2 @min-[740px]:px-3 !text-[13px] font-medium !min-h-10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--ui-accent-text) disabled:cursor-wait disabled:opacity-50'

interface UploadedFileRowProps {
  name: string
  size: number
  link?: boolean
  opening?: boolean
  previewDisabled?: boolean
  disabled?: boolean
  onOpen?: () => void
  onRemove?: () => void
  error?: string
  children?: ReactNode
}

export const uploadedListClass =
  '@container !m-0 list-none divide-y divide-(--ui-border) rounded-2xl border border-(--ui-border) bg-(--ui-surface) !p-0'

export function UploadedFileRow({
  name,
  size,
  link,
  opening,
  previewDisabled,
  disabled,
  onOpen,
  onRemove,
  error,
  children,
}: UploadedFileRowProps) {
  const { t } = useTranslation('expertRegistration')
  const format = useFormatters()
  const extension = name.match(/\.(pdf|png|jpe?g)$/i)?.[1]?.toUpperCase()
  const Icon = link
    ? Link2
    : extension && extension !== 'PDF'
      ? FileImage
      : FileText
  const sizeText =
    size < 1024 * 1024
      ? format.number(Math.max(1, Math.ceil(size / 1024))) + ' KB'
      : format.number(size / (1024 * 1024), { maximumFractionDigits: 1 }) +
        ' MB'
  return (
    <li className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-3 p-4 @min-[740px]:grid-cols-[auto_minmax(0,1fr)_auto_auto] @min-[740px]:gap-x-5 @min-[740px]:p-5">
      <span className="flex h-11 w-14 items-center justify-center rounded-lg bg-(--ui-accent-soft) text-(--ui-accent-text) @min-[740px]:h-12 @min-[740px]:w-16">
        <Icon size={29} aria-hidden />
      </span>
      <div className="flex min-w-0 flex-col gap-1">
        <span
          title={name}
          className="text-[15px] font-semibold [overflow-wrap:anywhere]"
        >
          {name}
        </span>
        {!link && (
          <span className="text-ex-muted text-[13px] tabular-nums">
            {extension && <>{extension} &middot; </>}
            {sizeText}
          </span>
        )}
        {error && (
          <span role="alert" className="expert-doc-error">
            {error}
          </span>
        )}
      </div>
      <span className="bg-success-soft text-success col-span-full inline-flex w-fit items-center gap-1.5 rounded-full px-2.5 py-1 text-[13px] font-medium @min-[740px]:col-span-1">
        <CheckCircle2 size={15} aria-hidden />
        {t(link ? 'links.saved' : 'identity.uploaded')}
      </span>
      {(onOpen || children || onRemove) && (
        <div className="col-span-full flex flex-wrap items-center gap-2 @min-[740px]:col-span-1 @min-[740px]:border-l @min-[740px]:border-(--ui-border) @min-[740px]:pl-5">
          {onOpen && (
            <button
              type="button"
              className={`${uploadedFileAction} border border-(--ui-border) bg-(--ui-surface) hover:bg-(--ui-surface-muted)`}
              aria-label={t('files.openNamed', { name })}
              title={t('files.openNamed', { name })}
              aria-busy={opening}
              disabled={previewDisabled || opening}
              onClick={onOpen}
            >
              {opening ? (
                <Loader2
                  size={16}
                  aria-hidden
                  className="motion-safe:animate-spin"
                />
              ) : (
                <Eye size={16} aria-hidden />
              )}
              {t('identity.viewImage')}
            </button>
          )}
          {children}
          {onRemove && (
            <button
              type="button"
              className={`${uploadedFileAction} text-ex-muted ml-auto hover:bg-(--ui-danger-soft) hover:text-(--ui-danger)`}
              aria-label={t('files.remove', { name })}
              title={t('files.remove', { name })}
              disabled={disabled}
              onClick={onRemove}
            >
              <Trash2 size={16} aria-hidden />
              <span className="@min-[740px]:sr-only">
                {t('identity.deleteImage')}
              </span>
            </button>
          )}
        </div>
      )}
    </li>
  )
}
