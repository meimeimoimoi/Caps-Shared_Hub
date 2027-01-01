import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowUp,
  CircleAlert,
  Coins,
  FileImage,
  FileText,
  LoaderCircle,
  Paperclip,
  X,
} from 'lucide-react'
import { Button } from '@/components/ui/actions/button'
import { mergeRefs } from '@/lib/merge-refs'
import { cn } from '@/lib/utils'
import type { PendingChatAttachment } from '../types'

const MAX_ATTACHMENT_FILES = 3
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024
const MAX_ATTACHMENT_TOTAL_BYTES = 10 * 1024 * 1024
const ATTACHMENT_ACCEPT =
  '.pdf,.docx,.png,.jpg,.jpeg,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,image/png,image/jpeg'

const ALLOWED_EXTENSIONS = new Set(['.pdf', '.docx', '.png', '.jpg', '.jpeg'])
const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/png',
  'image/jpeg',
])

const EXTENSION_DEFAULT_MIME: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.docx':
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
}

function getFileExtension(fileName: string): string {
  const dotIndex = fileName.lastIndexOf('.')
  return dotIndex >= 0 ? fileName.slice(dotIndex).toLowerCase() : ''
}

function isSupportedAttachment(file: File): boolean {
  const ext = getFileExtension(file.name)
  const mime = file.type.trim().toLowerCase()
  if (ALLOWED_EXTENSIONS.has(ext)) {
    return !mime || ALLOWED_MIME_TYPES.has(mime)
  }
  return !ext && ALLOWED_MIME_TYPES.has(mime)
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string') {
        reject(new Error('Unexpected FileReader result'))
        return
      }
      const commaIndex = reader.result.indexOf(',')
      resolve(
        commaIndex >= 0 ? reader.result.slice(commaIndex + 1) : reader.result
      )
    }
    reader.onerror = () => reject(reader.error ?? new Error('File read failed'))
    reader.readAsDataURL(file)
  })
}

type ChatComposerProps = {
  ref?: Ref<HTMLTextAreaElement>
  value: string
  onChange: (value: string) => void
  onSend: () => void
  isSending: boolean
  attachments?: PendingChatAttachment[]
  onAttachmentsChange?: (attachments: PendingChatAttachment[]) => void
  /** Translated validation or API error linked via aria-describedby */
  error?: string | null
  /** Centered empty-state composer; larger and displays the hint on mobile too */
  prominent?: boolean
  /** Caption below the input; defaults to keyboard shortcut hint */
  hint?: string
  /** Optional compact context controls rendered directly above the composer box */
  contextBar?: ReactNode
}

// Centered welcome composer can grow taller than the docked bottom composer.
const MAX_HEIGHT = { prominent: 320, docked: 200 }

/** Auto-resizing composer: Enter sends, Shift+Enter inserts a newline, IME composition is respected. */
export function ChatComposer({
  ref,
  value,
  onChange,
  onSend,
  isSending,
  attachments,
  onAttachmentsChange,
  error,
  prominent = false,
  hint,
  contextBar,
}: ChatComposerProps) {
  const { t } = useTranslation('aiAssistant')
  const textarea = useRef<HTMLTextAreaElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const attachButtonRef = useRef<HTMLButtonElement>(null)
  const latestAttachments = useRef<PendingChatAttachment[] | null>(null)
  const inputId = useId()
  const hintId = useId()
  const errorId = useId()
  const [internalAttachments, setInternalAttachments] = useState<
    PendingChatAttachment[]
  >([])
  const [attachmentError, setAttachmentError] = useState<string | null>(null)
  const [isReadingAttachments, setIsReadingAttachments] = useState(false)
  const currentAttachments = attachments ?? internalAttachments
  const updateAttachments = onAttachmentsChange ?? setInternalAttachments
  const displayError = attachmentError ?? error ?? null
  const canSend =
    value.trim().length > 0 && !isSending && !isReadingAttachments
  const [overflowing, setOverflowing] = useState(false)

  useLayoutEffect(() => {
    latestAttachments.current = currentAttachments
    return () => {
      latestAttachments.current = null
    }
  }, [currentAttachments])

  // Grow with content up to the cap; above the cap allow scrolling with edge fade masks.
  useLayoutEffect(() => {
    const element = textarea.current
    if (!element) return
    const max = prominent ? MAX_HEIGHT.prominent : MAX_HEIGHT.docked
    element.style.height = 'auto'
    element.style.height = `${Math.min(element.scrollHeight, max)}px`
    setOverflowing(element.scrollHeight > max)
  }, [value, prominent])

  function handleKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (
      event.key === 'Enter' &&
      !event.shiftKey &&
      !event.nativeEvent.isComposing
    ) {
      event.preventDefault()
      if (canSend) {
        setAttachmentError(null)
        onSend()
      }
    }
  }

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? [])
    event.target.value = ''
    if (files.length === 0 || isSending || isReadingAttachments) return

    if (currentAttachments.length + files.length > MAX_ATTACHMENT_FILES) {
      setAttachmentError(
        t('composer.attachments.tooMany', { max: MAX_ATTACHMENT_FILES })
      )
      return
    }

    let runningTotal = currentAttachments.reduce(
      (sum, item) => sum + item.sizeBytes,
      0
    )

    for (const file of files) {
      if (!isSupportedAttachment(file)) {
        setAttachmentError(
          t('composer.attachments.unsupportedType', { fileName: file.name })
        )
        return
      }
      if (file.size <= 0) {
        setAttachmentError(
          t('composer.attachments.emptyFile', { fileName: file.name })
        )
        return
      }
      if (file.size > MAX_ATTACHMENT_BYTES) {
        setAttachmentError(
          t('composer.attachments.fileTooLarge', {
            fileName: file.name,
            maxMb: 5,
          })
        )
        return
      }
      runningTotal += file.size
      if (runningTotal > MAX_ATTACHMENT_TOTAL_BYTES) {
        setAttachmentError(
          t('composer.attachments.totalTooLarge', { maxMb: 10 })
        )
        return
      }
    }

    setAttachmentError(null)
    setIsReadingAttachments(true)
    try {
      const encoded = await Promise.all(
        files.map(async (file) => {
          const ext = getFileExtension(file.name)
          const contentType =
            file.type.trim() || EXTENSION_DEFAULT_MIME[ext] || null
          const contentBase64 = await readFileAsBase64(file)
          return {
            id: crypto.randomUUID(),
            fileName: file.name,
            contentType,
            sizeBytes: file.size,
            contentBase64,
          } satisfies PendingChatAttachment
        })
      )
      if (latestAttachments.current === currentAttachments) {
        updateAttachments([...currentAttachments, ...encoded])
      }
    } catch {
      if (latestAttachments.current === currentAttachments) {
        setAttachmentError(t('composer.attachments.readFailed'))
      }
    } finally {
      if (latestAttachments.current) setIsReadingAttachments(false)
    }
  }

  function handleRemoveAttachment(id: string) {
    setAttachmentError(null)
    updateAttachments(currentAttachments.filter((item) => item.id !== id))
  }

  function handleOpenFilePicker() {
    if (isSending || isReadingAttachments) return
    if (currentAttachments.length >= MAX_ATTACHMENT_FILES) {
      setAttachmentError(
        t('composer.attachments.tooMany', { max: MAX_ATTACHMENT_FILES })
      )
      return
    }
    fileInputRef.current?.click()
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-2">
      {contextBar}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (canSend) {
            setAttachmentError(null)
            onSend()
          }
        }}
        className="flex w-full flex-col gap-2"
      >
      {displayError && (
        <p
          id={errorId}
          role="alert"
          className="bg-danger-soft text-danger flex items-start gap-2 rounded-md px-3 py-2 text-sm"
        >
          <CircleAlert
            size={16}
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          {displayError}
        </p>
      )}
      <div
        className={cn(
          'bg-surface compound-field focus-within:border-border-control/60 flex flex-col border transition-[border-color,box-shadow] duration-200',
          'border-border rounded-2xl shadow-[0_1px_2px_rgb(0_0_0/0.04),0_12px_32px_-16px_rgb(0_0_0/0.18)] focus-within:shadow-[0_1px_2px_rgb(0_0_0/0.06),0_16px_40px_-14px_rgb(0_0_0/0.26)]',
          prominent ? 'p-2' : 'gap-1.5 p-1.5',
          displayError && 'border-danger'
        )}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept={ATTACHMENT_ACCEPT}
          onChange={(event) => {
            void handleFileChange(event)
          }}
          className="sr-only"
          tabIndex={-1}
          aria-hidden="true"
        />
        {currentAttachments.length > 0 && (
          <ul
            aria-label={t('composer.attachments.listLabel')}
            className="flex flex-wrap gap-2 px-2 pt-1.5"
          >
            {currentAttachments.map((item) => {
              const FileIcon = item.contentType?.startsWith('image/')
                ? FileImage
                : FileText
              return (
                <li
                  key={item.id}
                  className="border-border bg-sunken/60 text-text-strong flex w-full min-w-0 items-center gap-2 rounded-xl border py-1 pr-1 pl-2 min-[480px]:max-w-56"
                >
                  <span className="bg-accent-soft text-accent-text grid size-8 shrink-0 place-items-center rounded-lg">
                    <FileIcon size={16} aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p
                      className="truncate text-xs font-semibold"
                      title={item.fileName}
                    >
                      {item.fileName}
                    </p>
                    <p className="font-num text-text-muted mt-0.5 text-xs tabular-nums">
                      {formatFileSize(item.sizeBytes)}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={isSending || isReadingAttachments}
                    onClick={(event) => {
                      handleRemoveAttachment(item.id)
                      if (event.detail === 0) attachButtonRef.current?.focus()
                    }}
                    aria-label={t('composer.attachments.remove', {
                      fileName: item.fileName,
                    })}
                    title={t('composer.attachments.remove', {
                      fileName: item.fileName,
                    })}
                    className="text-text-muted hover:bg-danger-soft hover:text-danger size-9 shrink-0 rounded-lg"
                  >
                    <X size={16} aria-hidden="true" />
                  </Button>
                </li>
              )
            })}
          </ul>
        )}
        {isReadingAttachments && (
          <p
            role="status"
            className="text-text-muted flex items-center gap-2 px-2 pt-1.5 text-xs"
          >
            <LoaderCircle
              size={14}
              aria-hidden="true"
              className="motion-safe:animate-spin"
            />
            {t('composer.attachments.reading')}
          </p>
        )}
        <div
          className={cn('flex', prominent ? 'flex-col' : 'items-end gap-2')}
        >
          <label htmlFor={inputId} className="sr-only">
            {t('composer.label')}
          </label>
          <textarea
            id={inputId}
            ref={mergeRefs(textarea, ref)}
            rows={prominent ? 2 : 1}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t('composer.placeholder')}
            aria-describedby={cn(hintId, displayError && errorId)}
            aria-invalid={displayError ? true : undefined}
            className={cn(
              'text-text placeholder:text-text-muted min-h-11 resize-none bg-transparent px-3 py-2.5 text-base leading-relaxed [overflow-wrap:anywhere] outline-none',
              // Stacked layout: flex-1 would shrink height to 0 and ignore auto-resize.
              prominent ? 'min-h-24 w-full flex-none' : 'min-w-0 flex-1',
              overflowing
                ? 'overflow-y-auto [mask-image:linear-gradient(to_bottom,transparent,black_12px,black_calc(100%-12px),transparent)]'
                : 'overflow-y-hidden'
            )}
          />
          {/* Prominent layout keeps credit note and action buttons inside the rounded box. */}
          <div
            className={cn(
              'flex items-center gap-2',
              prominent ? 'justify-between pl-1' : 'shrink-0'
            )}
          >
            <div className="flex min-w-0 items-center gap-2">
              <Button
                ref={attachButtonRef}
                type="button"
                variant="outline"
                disabled={isSending || isReadingAttachments}
                onClick={handleOpenFilePicker}
                aria-label={t('composer.attachments.add')}
                title={t('composer.attachments.add')}
                className="border-border text-text-strong h-10 min-w-10 shrink-0 gap-1.5 rounded-lg px-2.5 text-xs font-semibold hover:border-border-strong"
              >
                <Paperclip
                  size={16}
                  aria-hidden="true"
                  className="text-accent-text"
                />
                <span
                  className={cn('hidden', prominent ? 'min-[360px]:inline' : 'sm:inline')}
                >
                  {t('composer.attachments.button')}
                </span>
              </Button>
              {prominent && (
                <p
                  id={hintId}
                  className="text-text-muted text-caption flex min-w-0 items-center gap-1.5"
                >
                  <Coins size={14} aria-hidden="true" className="shrink-0" />
                  {hint ?? t('composer.hint')}
                </p>
              )}
            </div>
            <Button
              type="submit"
              size="icon"
              disabled={!canSend}
              aria-label={
                isSending ? t('composer.sending') : t('composer.send')
              }
              className={cn(
                'disabled:text-text-muted shrink-0 disabled:opacity-100 disabled:shadow-none',
                'disabled:border-border size-10 rounded-full disabled:border disabled:bg-transparent'
              )}
            >
              <ArrowUp size={18} aria-hidden="true" />
            </Button>
          </div>
        </div>
      </div>
      {!prominent && (
        <p
          id={hintId}
          className="text-text-muted text-caption hidden px-1 md:block"
        >
          {hint ?? t('composer.hint')}
        </p>
      )}
      </form>
    </div>
  )
}
