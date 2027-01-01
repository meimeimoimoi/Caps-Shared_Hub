import { Toast } from '@/components/ui/feedback/toast'
import { useState } from 'react'
import { Modal } from '@/components/ui/feedback/modal'

/* Confirms going back to the built-in keyword set; the dialog keeps the error if the call fails */
export function ResetKeywordSetDialog({
  onConfirm,
  onClose,
}: {
  onConfirm: () => Promise<unknown>
  onClose: () => void
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  return (
    <Modal
      size="md"
      title="Khôi phục bộ từ khoá mặc định?"
      description="Bộ đang lưu và mọi chỉnh sửa chưa lưu sẽ bị bỏ, thay bằng bộ mặc định (thuế TNDN). Lượt thu thập đang chạy vẫn dùng bộ cũ."
      onClose={onClose}
      preventClose={busy}
      onSubmit={() => {
        setBusy(true)
        setError(null)
        onConfirm()
          .then(onClose)
          .catch((e: Error) => setError(e.message))
          .finally(() => setBusy(false))
      }}
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn btn-press btn-secondary"
          >
            Giữ bộ hiện tại
          </button>
          <button
            type="submit"
            disabled={busy}
            className="btn btn-press btn-danger"
          >
            {busy ? 'Đang khôi phục…' : 'Khôi phục mặc định'}
          </button>
        </>
      }
    >
      {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
    </Modal>
  )
}
