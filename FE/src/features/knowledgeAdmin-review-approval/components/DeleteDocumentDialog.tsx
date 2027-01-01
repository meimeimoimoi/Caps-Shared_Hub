import { Toast } from '@/components/ui/feedback/toast'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useId, useState } from 'react'
import { FileText, LoaderCircle, Trash2 } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'

/** Remove search content while retaining the stored document and its audit trail. */
export function DeleteDocumentDialog({
  number,
  description = 'Văn bản sẽ bị ẩn khỏi hệ thống và nội dung tra cứu AI sẽ bị xóa. Bản ghi và tệp gốc vẫn được lưu để đối chiếu.',
  onClose,
  onConfirm,
}: {
  number: string
  description?: string
  onClose: () => void
  onConfirm: (reason: string) => Promise<unknown>
}) {
  const reasonId = useId()
  const errorId = useId()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const confirm = async () => {
    if (busy) return
    if (!reason.trim()) {
      setError('Vui lòng nhập lý do xóa văn bản.')
      return
    }
    setBusy(true)
    setError(null)
    try {
      await onConfirm(reason.trim())
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Không thể xóa văn bản. Vui lòng thử lại.'
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal
      title="Xóa văn bản?"
      titleAddon={
        <HelpTip label="Thông tin về thao tác xóa">
          <p>{description}</p>
          <p>Không thể hoàn tác thao tác này trên giao diện.</p>
        </HelpTip>
      }
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl [&_h2]:leading-tight"
      closeLabel="Đóng hộp thoại xóa văn bản"
      onClose={onClose}
      onSubmit={confirm}
      preventClose={busy}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn btn-secondary h-10! rounded-lg text-sm shadow-none"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={busy || !reason.trim()}
            className="btn btn-primary h-10! rounded-lg text-sm shadow-none"
          >
            {busy ? (
              <LoaderCircle
                size={16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Trash2 size={16} aria-hidden="true" />
            )}
            {busy ? 'Đang xóa…' : 'Xóa văn bản'}
          </button>
        </>
      }
    >
      <div className="bg-sunken mt-5 flex items-start gap-3 rounded-lg px-4 py-3">
        <FileText
          size={18}
          aria-hidden="true"
          className="text-fg-muted mt-0.5 shrink-0"
        />
        <p className="text-fg-strong num min-w-0 text-sm leading-relaxed font-medium break-words">
          {number}
        </p>
      </div>
      <div className="mt-5">
        <div className="mb-2 flex items-center justify-between gap-3">
          <label
            htmlFor={reasonId}
            className="text-fg-strong text-sm font-medium"
          >
            Lý do xóa{' '}
            <RequiredMark />
            <span className="sr-only"> (bắt buộc)</span>
          </label>
          <span className="text-fg-muted num text-xs">
            {reason.length}/1.000
          </span>
        </div>
        <textarea
          id={reasonId}
          required
          rows={3}
          maxLength={1000}
          disabled={busy}
          value={reason}
          onChange={(event) => {
            setReason(event.target.value)
            if (error) setError(null)
          }}
          placeholder="Ví dụ: Văn bản trùng lặp hoặc nội dung không phù hợp."
          aria-describedby={error ? errorId : undefined}
          className="bg-sunken text-fg-strong placeholder:text-fg-muted focus:bg-paper focus:border-border focus-visible:ring-fg-muted/20 block min-h-28 w-full resize-y rounded-lg border border-transparent px-3 py-3 text-sm leading-relaxed transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:opacity-60"
        />
      </div>
      {actionError && <Toast message={{ tone: 'error', text: actionError }} onDone={() => setActionError(null)} />}
      {error && (
        <p
          id={errorId}
          role="alert"
          className="text-danger mt-3 text-sm leading-relaxed"
        >
          {error}
        </p>
      )}
    </Modal>
  )
}
