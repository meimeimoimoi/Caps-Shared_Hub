import { useState } from 'react'
import { Modal } from '@/components/ui/feedback/modal'

/** Delete is permanent: vectors, chunks and the stored file go with the document */
export function DeleteDocumentDialog({
  number,
  onClose,
  onConfirm,
}: {
  number: string
  onClose: () => void
  onConfirm: () => Promise<unknown>
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const confirm = () => {
    setBusy(true)
    setError(null)
    onConfirm()
      .catch((e: Error) => setError(e.message))
      .finally(() => setBusy(false))
  }
  return (
    <Modal
      title={`Xoá ${number}?`}
      description="Xoá vĩnh viễn văn bản, các đoạn đã index trong Qdrant và file gốc. AI/RAG không dùng được văn bản này nữa. Không hoàn tác được."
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
            disabled={busy}
            className="btn btn-press bg-danger text-paper"
          >
            {busy ? 'Đang xoá…' : 'Xoá văn bản'}
          </button>
        </>
      }
    >
      {error && (
        <p role="alert" className="text-danger text-sm">
          {error}
        </p>
      )}
    </Modal>
  )
}
