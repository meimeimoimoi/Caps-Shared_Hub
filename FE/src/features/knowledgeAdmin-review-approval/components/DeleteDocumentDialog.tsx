import { useState } from 'react'
import { Modal } from '@/components/ui/feedback/modal'

/** Soft delete: vectors leave Qdrant, the row and stored file stay; the reason is kept in metadata.delete */
export function DeleteDocumentDialog({
  number,
  description = 'Văn bản bị ẩn khỏi hệ thống và các đoạn đã index trong Qdrant bị xoá, AI/RAG không dùng được văn bản này nữa. Bản ghi và file gốc vẫn được lưu để đối chiếu. Không hoàn tác được trên giao diện.',
  onClose,
  onConfirm,
}: {
  number: string
  description?: string
  onClose: () => void
  onConfirm: (reason: string) => Promise<unknown>
}) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = () => {
    setBusy(true)
    setError(null)
    onConfirm(reason.trim())
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <Modal
      title={`Xoá ${number}?`}
      description={description}
      onClose={onClose}
      preventClose={busy}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn btn-press btn-secondary"
          >
            Huỷ
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={busy || !reason.trim()}
            className="btn btn-press bg-danger text-paper"
          >
            {busy ? 'Đang xoá…' : 'Xoá văn bản'}
          </button>
        </>
      }
    >
      <label className="mt-5 flex flex-col gap-2 text-sm font-semibold">
        Lý do xoá (bắt buộc)
        <textarea
          required
          rows={3}
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          className="border-border-control rounded-control shadow-control bg-paper placeholder:text-fg-muted resize-y border px-3 py-2 text-base font-normal"
        />
      </label>
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
    </Modal>
  )
}
