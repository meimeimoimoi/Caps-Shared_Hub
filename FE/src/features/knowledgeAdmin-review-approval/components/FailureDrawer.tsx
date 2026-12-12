import { useState } from 'react'
import { CircleX, RotateCcw } from 'lucide-react'
import { formatDateTime, revealOnMount } from '@/lib/utils'
import { DOCUMENT_STATUS } from '@/lib/constants'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { INDEX_RETRY_LIMIT } from '../constants'
import type { KnowledgeDocument } from '../types'

interface FailureDrawerProps {
  doc: KnowledgeDocument & {
    failure: NonNullable<KnowledgeDocument['failure']>
  }
  onClose: () => void
  /** Keep the modal open and display the error when a retry fails. */
  onRetry: () => Promise<unknown>
}

/** Document processing failure details and manual retry inside the shared modal. */
export function FailureDrawer({ doc, onClose, onRetry }: FailureDrawerProps) {
  const f = doc.failure
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const time = (iso: string) =>
    new Date(iso).toLocaleTimeString('vi-VN', {
      hour: '2-digit',
      minute: '2-digit',
    })

  const rows: [string, string][] = [
    [
      'Tự động thử lại',
      `Lần ${f.attempts}/${INDEX_RETRY_LIMIT} · ${
        f.nextRetryAt
          ? `lần tiếp theo ${time(f.nextRetryAt)}`
          : 'đã dừng tự động'
      }`,
    ],
    ['Văn bản cũ', f.previousVersion ?? 'Không có; văn bản mới'],
    [
      'AI/RAG',
      f.previousVersion
        ? `Vẫn dùng ${f.previousVersion} cho tới khi bản mới được lập chỉ mục xong`
        : 'Chưa dùng văn bản này',
    ],
  ]

  return (
    <Modal
      title="Chi tiết lỗi văn bản"
      size="lg"
      bodyClassName="max-h-[calc(100dvh-9rem)] overscroll-contain"
      preventClose={busy}
      titleAddon={
        <HelpTip label="Về xử lý lỗi văn bản">
          Kiểm tra nguyên nhân và nhật ký trước khi thử lại. Khi hệ thống đã
          dừng tự động thử lại, bạn vẫn có thể thử lại thủ công. Nếu lỗi tiếp
          diễn, liên hệ bộ phận kỹ thuật và cung cấp số hiệu văn bản cùng thời
          điểm xảy ra lỗi.
        </HelpTip>
      }
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn btn-press btn-secondary"
          >
            Đóng
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              if (busy) return
              setBusy(true)
              setError(null)
              onRetry()
                .catch((failure: Error) => setError(failure.message))
                .finally(() => setBusy(false))
            }}
            className="btn btn-press btn-primary"
          >
            <RotateCcw
              size={16}
              aria-hidden="true"
              className={
                busy ? 'animate-spin motion-reduce:animate-none' : undefined
              }
            />
            {busy ? 'Đang thử lại…' : 'Thử lại ngay'}
          </button>
        </>
      }
    >
      <div className="mt-5 space-y-5">
        <div className="space-y-2">
          <StatusBadge status={DOCUMENT_STATUS[f.kind]} className="text-xs" />
          <h3 className="text-fg-strong text-base font-semibold break-words">
            {doc.title}
          </h3>
          <p className="text-fg-muted num text-sm break-words">{doc.number}</p>
        </div>
        <section
          aria-label="Nguyên nhân lỗi"
          className="bg-danger-soft rounded-surface border-danger/15 border p-4 text-sm"
        >
          <h3 className="text-danger flex items-center gap-2 font-semibold">
            <CircleX size={17} aria-hidden="true" className="shrink-0" />
            {f.kind === 'INDEX_FAILED'
              ? 'Không thể lập chỉ mục'
              : 'Không thể bóc tách nội dung'}
          </h3>
          <p className="text-fg-strong mt-2 leading-relaxed break-words">
            {f.message}
          </p>
        </section>
        <dl className="divide-border-subtle border-border-subtle divide-y border-y text-sm">
          {rows.map(([label, value]) => (
            <div
              key={label}
              className="grid gap-1 py-3 sm:grid-cols-[140px_minmax(0,1fr)] sm:gap-4"
            >
              <dt className="text-fg-muted">{label}</dt>
              <dd className="text-fg-strong break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <section aria-labelledby="failure-log-title">
          <h3
            id="failure-log-title"
            className="text-fg-strong text-sm font-semibold"
          >
            Nhật ký xử lý
          </h3>
          <ol className="divide-border-subtle border-border-subtle rounded-control mt-3 max-h-52 divide-y overflow-y-auto overscroll-contain border px-4 text-sm">
            {f.log.map((entry, index) => (
              <li key={`${entry.at}-${index}`} className="py-3">
                <p className="text-fg-muted num text-xs">
                  {formatDateTime(entry.at)}
                </p>
                <p className="text-fg-strong mt-1 leading-relaxed break-words">
                  {entry.text}
                </p>
              </li>
            ))}
            {f.log.length === 0 && (
              <li className="text-fg-muted py-4">Chưa có nhật ký xử lý.</li>
            )}
          </ol>
        </section>
        {error && (
          <p
            ref={revealOnMount}
            role="alert"
            className="text-danger bg-danger-soft rounded-control p-3 text-sm break-words"
          >
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
