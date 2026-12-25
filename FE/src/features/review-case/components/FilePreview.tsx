import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Download, LoaderCircle } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { cn } from '@/lib/utils'
import { blockedShortcut, devtoolsLookOpen } from './viewGuard'
import { XlsxView } from './XlsxView'

/** One file of the case the viewer may open: its name, the type the server detected, and how to fetch it. */
export interface PreviewFile {
  key: string
  name: string
  contentType?: string
  load: () => Promise<Blob>
}

type Kind = 'pdf' | 'image' | 'docx' | 'xlsx' | 'other'
type Shown =
  | { state: 'loading' }
  | { state: 'ready'; kind: Kind; url: string; blob: Blob }
  | { state: 'failed' }

const DOCX =
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

// The server detects the type from the bytes (PDF, JPEG, PNG, WebP, .docx, .xlsx only), so no HTML or SVG can reach
// here; the name's extension is a fallback for the source document, whose type the download does not carry
const kindOf = (type: string, name: string): Kind => {
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf'
  if (
    /^image\/(jpeg|png|webp)$/.test(type) ||
    /\.(jpe?g|png|webp)$/i.test(name)
  )
    return 'image'
  if (type === DOCX || /\.docx$/i.test(name)) return 'docx'
  if (type === XLSX || /\.xlsx$/i.test(name)) return 'xlsx'
  return 'other'
}

/**
 * The expert viewing a client's file: blocks the DevTools, save and print shortcuts, and covers the file on
 * Print Screen or while DevTools look docked open. A browser cannot really stop a capture (Snipping Tool, a
 * phone camera, DevTools opened from the menu, keys pressed inside the PDF viewer), so this only deters.
 */
function useViewOnlyGuard(active: boolean) {
  const [reason, setReason] = useState<'screenshot' | 'devtools' | null>(null)
  useEffect(() => {
    if (!active) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (blockedShortcut(e)) e.preventDefault()
    }
    // Windows sends no keydown for Print Screen; by keyup the copy is on the clipboard, so overwrite it
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== 'PrintScreen') return
      navigator.clipboard?.writeText('').catch(() => undefined)
      setReason('screenshot')
    }
    // shortcut: a page zoom other than 100% also widens the gap, so it reads as DevTools; check the zoom then
    const checkDevtools = () => {
      const open = devtoolsLookOpen(window)
      setReason((r) => (open ? 'devtools' : r === 'devtools' ? null : r))
    }
    checkDevtools()
    window.addEventListener('keydown', onKeyDown, true)
    window.addEventListener('keyup', onKeyUp, true)
    window.addEventListener('resize', checkDevtools)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      window.removeEventListener('keyup', onKeyUp, true)
      window.removeEventListener('resize', checkDevtools)
    }
  }, [active])
  return { reason: active ? reason : null, dismiss: () => setReason(null) }
}

/** One case file laid out in the page (PDF, image, Word or Excel), in the viewer or next to the expert's form. */
export function FileView({
  file,
  downloadable,
  className = 'h-[70dvh]',
}: {
  file: PreviewFile
  /** False: the expert viewing the client's file, guarded against saving and screenshots */
  downloadable: boolean
  className?: string
}) {
  const { t } = useTranslation('reviewCase')
  const [shown, setShown] = useState<{ key: string; value: Shown }>()
  const current: Shown =
    shown?.key === file.key ? shown.value : { state: 'loading' }
  const docxBox = useRef<HTMLDivElement>(null)
  const guard = useViewOnlyGuard(!downloadable)
  // Callers build the list each render; only another file should fetch again
  const latest = useRef(file)
  useEffect(() => {
    latest.current = file
  })

  useEffect(() => {
    const file = latest.current
    let url: string | undefined
    let cancelled = false
    file
      .load()
      .then((blob) => {
        if (cancelled) return
        url = URL.createObjectURL(blob)
        const kind = kindOf(blob.type || file.contentType || '', file.name)
        setShown({ key: file.key, value: { state: 'ready', kind, url, blob } })
      })
      .catch(
        () =>
          !cancelled && setShown({ key: file.key, value: { state: 'failed' } })
      )
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [file.key])

  // Word files are laid out as HTML by the same renderer the template pages use
  const docx =
    current.state === 'ready' && current.kind === 'docx' ? current.blob : null
  useEffect(() => {
    const box = docxBox.current
    if (!docx || !box) return
    let cancelled = false
    let observer: ResizeObserver | undefined
    import('docx-preview')
      .then(({ renderAsync }) =>
        renderAsync(docx, box, undefined, { inWrapper: false })
      )
      .then(() => {
        // The file comes from the other party: keep only web links, never javascript: or file: ones
        if (cancelled) return
        box.querySelectorAll('a').forEach((a) => {
          if (!/^https?:\/\//i.test(a.getAttribute('href') ?? ''))
            a.removeAttribute('href')
          else
            Object.assign(a, { target: '_blank', rel: 'noopener noreferrer' })
        })
        // Word pages keep their real width; shrink them to the box, as the template layout does, so the
        // page never scrolls sideways, and again whenever the box changes width
        const pages = [...box.querySelectorAll<HTMLElement>(':scope > section')]
        const width = Math.max(...pages.map((page) => page.offsetWidth))
        const fit = () => {
          const room = box.clientWidth - 32 // p-4 on both sides
          if (room > 0 && width > 0)
            for (const page of pages)
              page.style.zoom = String(Math.min(1, room / width))
        }
        fit()
        observer = new ResizeObserver(fit)
        observer.observe(box)
      })
      .catch(
        () =>
          !cancelled && setShown({ key: file.key, value: { state: 'failed' } })
      )
    return () => {
      cancelled = true
      observer?.disconnect()
      box.replaceChildren()
    }
  }, [docx, file.key])

  return (
    <div
      className={cn(
        'bg-sunken relative flex items-center justify-center overflow-auto rounded-md',
        className
      )}
    >
      {/* Covers the file instead of unmounting it, so a rendered Word file survives the warning */}
      {guard.reason && (
        <div
          role="alert"
          className="bg-sunken absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 p-6 text-center"
        >
          <p className="text-danger max-w-md text-sm font-medium">
            {t(`live.files.guard.${guard.reason}`)}
          </p>
          {guard.reason === 'screenshot' && (
            <button
              type="button"
              onClick={guard.dismiss}
              className="btn btn-secondary"
            >
              {t('live.files.guard.resume')}
            </button>
          )}
        </div>
      )}
      {current.state === 'loading' ? (
        <LoaderCircle
          size={24}
          aria-label={t('live.files.previewLoading')}
          className="text-fg-muted animate-spin"
        />
      ) : current.state === 'failed' ? (
        <p role="alert" className="text-danger text-sm">
          {t(
            downloadable
              ? 'live.files.previewFailed'
              : 'live.files.previewViewOnly'
          )}
        </p>
      ) : current.kind === 'pdf' ? (
        <iframe
          title={file.name}
          // Chromium's viewer then hides its save and print buttons; it deters, it cannot stop a copy
          src={downloadable ? current.url : `${current.url}#toolbar=0`}
          className="h-full w-full border-0"
        />
      ) : current.kind === 'image' ? (
        <img
          src={current.url}
          alt={file.name}
          draggable={downloadable}
          onContextMenu={downloadable ? undefined : (e) => e.preventDefault()}
          className="max-h-full max-w-full object-contain"
        />
      ) : current.kind === 'docx' ? (
        // A document reads as paper in either theme: the rendered Word file inherits no dark colours
        <div
          ref={docxBox}
          className="h-full w-full overflow-auto bg-white p-4 text-black [color-scheme:light] [&_input:focus]:!bg-white [&_input:focus]:!text-black [&_p]:!text-black [&_span]:!text-black"
        />
      ) : current.kind === 'xlsx' ? (
        <XlsxView
          key={file.key}
          blob={current.blob}
          onFail={() => setShown({ key: file.key, value: { state: 'failed' } })}
        />
      ) : (
        <p className="text-fg-muted text-sm">
          {t(
            downloadable
              ? 'live.files.previewUnsupported'
              : 'live.files.previewViewOnly'
          )}
        </p>
      )}
    </div>
  )
}

/** Shows a case file inside the page (PDF, image, Word or Excel), with previous and next across the case's files. */
export function FilePreview({
  files,
  index,
  onIndex,
  onDownload,
  canDownload = () => true,
  onClose,
}: {
  files: PreviewFile[]
  index: number
  onIndex: (index: number) => void
  onDownload: (file: PreviewFile) => void
  /** False shows the file without a download (the expert viewing the client's files); defaults to true */
  canDownload?: (file: PreviewFile) => boolean
  onClose: () => void
}) {
  const { t } = useTranslation('reviewCase')
  const file = files[index]
  const downloadable = canDownload(file)

  return (
    <Modal
      title={file.name}
      size="xl"
      onClose={onClose}
      closeOnBackdrop
      footer={
        <>
          {files.length > 1 && (
            <>
              <button
                type="button"
                disabled={index === 0}
                onClick={() => onIndex(index - 1)}
                className="btn btn-secondary"
              >
                <ChevronLeft size={16} aria-hidden="true" />
                {t('live.files.previous')}
              </button>
              <span className="text-fg-muted num text-sm">
                {index + 1}/{files.length}
              </span>
              <button
                type="button"
                disabled={index === files.length - 1}
                onClick={() => onIndex(index + 1)}
                className="btn btn-secondary"
              >
                {t('live.files.next')}
                <ChevronRight size={16} aria-hidden="true" />
              </button>
            </>
          )}
          {downloadable && (
            <button
              type="button"
              onClick={() => onDownload(file)}
              className="btn btn-primary"
            >
              <Download size={16} aria-hidden="true" />
              {t('live.files.downloadThis')}
            </button>
          )}
        </>
      }
    >
      <FileView key={file.key} file={file} downloadable={downloadable} />
    </Modal>
  )
}
