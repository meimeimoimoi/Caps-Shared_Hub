import { Toast } from '@/components/ui/feedback/toast'
import { useState } from 'react'
import { Modal } from '@/components/ui/feedback/modal'

/* Confirms stopping a running crawl; the dialog stays open with the error if the call fails */
export function CancelRunDialog({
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
      title="Hủy lượt thu thập?"
      description="Worker dừng ở bước kế tiếp. Văn bản đã đưa vào hàng đợi trước đó vẫn được giữ; lượt này sẽ hiện là Thất bại."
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
            Tiếp tục chạy
          </button>
          <button
            type="submit"
            disabled={busy}
            className="btn btn-press btn-danger"
          >
            {busy ? 'Đang hủy…' : 'Hủy lượt thu thập'}
          </button>
        </>
      }
    >
      {error && <Toast message={{ tone: 'error', text: error }} onDone={() => setError(null)} />}
    </Modal>
  )
}
