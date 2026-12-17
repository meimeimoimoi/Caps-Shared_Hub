import { useState } from 'react'
import { FileText, Upload, X } from 'lucide-react'
import { cn, revealOnMount } from '@/lib/utils'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { MetaFields } from './MetaFields'
import type { UploadMeta } from '../types'

interface UploadDialogProps {
  initialMeta?: Partial<UploadMeta>
  onClose: () => void
  onUpload: (
    file: File,
    meta: UploadMeta,
    onProgress: (percent: number) => void
  ) => Promise<void>
}

const ACCEPT = '.pdf,.docx'
// Same limit as ingestion (DocumentFiles.MaxBytes)
const MAX_BYTES = 20 * 1024 * 1024

const emptyMeta: UploadMeta = {
  title: '',
  number: '',
  docType: '',
  issuer: '',
  issuedAt: '',
  effectiveAt: '',
}

/** Upload one original document with its required metadata. */
export function UploadDialog({
  initialMeta,
  onClose,
  onUpload,
}: UploadDialogProps) {
  const [file, setFile] = useState<File | null>(null)
  const [meta, setMeta] = useState<UploadMeta>(() => ({
    title: initialMeta?.title ?? emptyMeta.title,
    number: initialMeta?.number ?? emptyMeta.number,
    docType: initialMeta?.docType ?? emptyMeta.docType,
    issuer: initialMeta?.issuer ?? emptyMeta.issuer,
    issuedAt: initialMeta?.issuedAt ?? emptyMeta.issuedAt,
    effectiveAt: initialMeta?.effectiveAt ?? emptyMeta.effectiveAt,
  }))
  const [progress, setProgress] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dragging, setDragging] = useState(false)
  const uploading = progress !== null

  // Drag and drop bypasses the file input accept filter.
  const pick = (f?: File) => {
    if (!f) return
    if (!/\.(pdf|docx)$/i.test(f.name))
      return setError('Chỉ nhận PDF hoặc DOCX.')
    if (f.size > MAX_BYTES) return setError('Tài liệu vượt quá 20 MB.')
    setError(null)
    setFile(f)
  }

  return (
    <Modal
      title="Tải văn bản lên"
      size="lg"
      bodyClassName="max-h-[calc(100dvh-9rem)] overscroll-contain"
      preventClose={uploading}
      titleAddon={
        <HelpTip label="Hướng dẫn tải văn bản">
          Chọn bản gốc PDF hoặc DOCX, tối đa 20 MB; ưu tiên nguồn vbpl.vn. Hệ
          thống kiểm tra trùng phiên bản, bóc tách nội dung rồi đưa vào hàng đợi
          duyệt. Văn bản chỉ được dùng để tra cứu sau khi được duyệt và lập chỉ
          mục.
        </HelpTip>
      }
      onClose={onClose}
      noValidate
      onSubmit={() => {
        if (uploading) return
        if (!file) return setError('Chọn một tài liệu để tải lên.')
        if (Object.values(meta).some((value) => !value?.trim()))
          return setError('Vui lòng điền đủ thông tin văn bản.')
        if (meta.effectiveAt < meta.issuedAt)
          return setError('Ngày hiệu lực không được trước ngày ban hành.')
        setProgress(0)
        onUpload(file, meta, setProgress)
          .then(onClose)
          .catch((e: Error) => {
            setProgress(null)
            setError(e.message)
          })
      }}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={uploading}
            className="btn btn-press btn-secondary"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={uploading}
            className="btn btn-press btn-primary"
          >
            {uploading ? 'Đang tải lên…' : 'Tải lên'}
          </button>
        </>
      }
    >
      <fieldset disabled={uploading} className="mt-6 space-y-5">
        {file ? (
          <div className="border-border rounded-control flex items-center gap-3 border p-3 text-sm">
            <FileText size={18} aria-hidden="true" className="shrink-0" />
            <div className="min-w-0 flex-1">
              <p className="text-fg-strong truncate font-semibold">
                {file.name}
              </p>
              <p className="text-fg-muted num text-caption">
                {(file.size / 1_048_576).toFixed(1)} MB
              </p>
            </div>
            {uploading && (
              <>
                <progress
                  value={progress}
                  max={100}
                  aria-label="Tiến độ tải lên"
                  className="accent-accent h-1.5 w-24"
                />
                <span className="num text-fg-muted text-caption">
                  {progress}%
                </span>
              </>
            )}
            <button
              type="button"
              onClick={() => setFile(null)}
              aria-label={`Bỏ tài liệu ${file.name}`}
              className="btn btn-ghost px-2"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <label
            onDragOver={(e) => {
              e.preventDefault()
              setDragging(true)
            }}
            // Ignore drag events between descendants of the drop zone.
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null))
                setDragging(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              setDragging(false)
              pick(e.dataTransfer.files[0])
            }}
            className={cn(
              'rounded-surface bg-accent-soft/40 hover:bg-accent-soft text-accent-text border-accent/30 focus-within:outline-accent flex min-h-36 cursor-pointer flex-col items-center justify-center gap-3 border p-5 text-center text-sm transition-colors focus-within:outline-2 focus-within:outline-offset-2',
              dragging ? 'border-accent bg-accent-soft' : 'border-accent/30'
            )}
          >
            <Upload size={28} strokeWidth={1.75} aria-hidden="true" />
            <span className="font-semibold">
              {dragging
                ? 'Thả tài liệu để chọn'
                : 'Chọn hoặc kéo thả tài liệu vào đây'}
            </span>
            <span className="text-fg-muted text-caption">
              PDF, DOCX · tối đa 20 MB
            </span>
            <input
              type="file"
              accept={ACCEPT}
              aria-label="Chọn tài liệu PDF hoặc DOCX"
              className="sr-only"
              onChange={(event) => pick(event.target.files?.[0])}
            />
          </label>
        )}
        {error && (
          <p ref={revealOnMount} role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}

        <MetaFields value={meta} onChange={setMeta} />
      </fieldset>
    </Modal>
  )
}
