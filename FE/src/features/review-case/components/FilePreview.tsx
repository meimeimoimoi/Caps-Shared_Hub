import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronLeft, ChevronRight, Download, LoaderCircle } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'

/** One file of the case the viewer may open: its name, the type the server detected, and how to fetch it. */
export interface PreviewFile {
  key: string
  name: string
  contentType?: string
  load: () => Promise<Blob>
}

type Kind = 'pdf' | 'image' | 'docx' | 'other'
type Shown =
  | { state: 'loading' }
  | { state: 'ready'; kind: Kind; url: string; blob: Blob }
  | { state: 'failed' }

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'

// The server detects the type from the bytes (PDF, JPEG, PNG, WebP, .docx only), so no HTML or SVG can reach
// here; the name's extension is a fallback for the source document, whose type the download does not carry
const kindOf = (type: string, name: string): Kind => {
  if (type === 'application/pdf' || /\.pdf$/i.test(name)) return 'pdf'
  if (/^image\/(jpeg|png|webp)$/.test(type) || /\.(jpe?g|png|webp)$/i.test(name)) return 'image'
  if (type === DOCX || /\.docx$/i.test(name)) return 'docx'
  return 'other'
}

/** Shows a case file inside the page (PDF, image or Word), with previous and next across the case's files. */
export function FilePreview({
  files,
  index,
  onIndex,
  onDownload,
  onClose,
}: {
  files: PreviewFile[]
  index: number
  onIndex: (index: number) => void
  onDownload: (file: PreviewFile) => void
  onClose: () => void
}) {
  const { t } = useTranslation('reviewCase')
  const file = files[index]
  const [shown, setShown] = useState<{ key: string; value: Shown }>()
  const current: Shown = shown?.key === file.key ? shown.value : { state: 'loading' }
  const docxBox = useRef<HTMLDivElement>(null)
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
      .catch(() => !cancelled && setShown({ key: file.key, value: { state: 'failed' } }))
    return () => {
      cancelled = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [file.key])

  // Word files are laid out as HTML by the same renderer the template pages use
  const docx = current.state === 'ready' && current.kind === 'docx' ? current.blob : null
  useEffect(() => {
    const box = docxBox.current
    if (!docx || !box) return
    let cancelled = false
    import('docx-preview')
      .then(({ renderAsync }) => renderAsync(docx, box, undefined, { inWrapper: false }))
      .then(() => {
        // The file comes from the other party: keep only web links, never javascript: or file: ones
        if (cancelled) return
        box.querySelectorAll('a').forEach((a) => {
          if (!/^https?:\/\//i.test(a.getAttribute('href') ?? '')) a.removeAttribute('href')
          else Object.assign(a, { target: '_blank', rel: 'noopener noreferrer' })
        })
      })
      .catch(() => !cancelled && setShown({ key: file.key, value: { state: 'failed' } }))
    return () => {
      cancelled = true
      box.replaceChildren()
    }
  }, [docx, file.key])

  return (
    <Modal
      title={file.name}
      size="xl"
      onClose={onClose}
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
          <button type="button" onClick={() => onDownload(file)} className="btn btn-primary">
            <Download size={16} aria-hidden="true" />
            {t('live.files.downloadThis')}
          </button>
        </>
      }
    >
      <div className="bg-sunken flex h-[70dvh] items-center justify-center overflow-auto rounded-md">
        {current.state === 'loading' ? (
          <LoaderCircle
            size={24}
            aria-label={t('live.files.previewLoading')}
            className="text-fg-muted animate-spin"
          />
        ) : current.state === 'failed' ? (
          <p role="alert" className="text-danger text-sm">
            {t('live.files.previewFailed')}
          </p>
        ) : current.kind === 'pdf' ? (
          <iframe title={file.name} src={current.url} className="h-full w-full border-0" />
        ) : current.kind === 'image' ? (
          <img src={current.url} alt={file.name} className="max-h-full max-w-full object-contain" />
        ) : current.kind === 'docx' ? (
          <div ref={docxBox} className="bg-paper h-full w-full overflow-auto p-4" />
        ) : (
          <p className="text-fg-muted text-sm">{t('live.files.previewUnsupported')}</p>
        )}
      </div>
    </Modal>
  )
}
