import { useRef, useState, type ReactNode } from 'react'
import { Maximize2, ZoomIn, ZoomOut } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Modal } from '@/components/ui/feedback/modal'

const iconBtn = 'btn btn-ghost px-2'

/**
 * The preview dialog shared by the create page and the template page: view tabs on top, the preview on a grey
 * desk (a paper sheet lies straight on it, other views sit in a white card), zoom and full screen in the footer.
 * The header's X closes it, so there is no second close button.
 */
export function PreviewDialog<V extends string>({
  title,
  views,
  view,
  onView,
  sheet = false,
  notice,
  onClose,
  children,
}: {
  title: string
  /** Tabs to switch between; one tab hides the switch */
  views: readonly (readonly [V, string])[]
  view: V
  onView: (view: V) => void
  /** The current view is already a page (paper or Word file) and needs no card behind it */
  sheet?: boolean
  notice?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  // Content scale, in percent
  const [scale, setScale] = useState(100)
  const area = useRef<HTMLDivElement>(null)

  return (
    <Modal
      title={title}
      size="xl"
      onClose={onClose}
      closeOnBackdrop
      footer={
        // Zoom scales the content in place; full screen lifts it out of the dialog's width limit
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={scale <= 50}
            onClick={() => setScale((v) => v - 25)}
            aria-label="Thu nhỏ"
            title="Thu nhỏ"
            className={iconBtn}
          >
            <ZoomOut size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setScale(100)}
            title="Về 100%"
            className="btn btn-ghost num h-9 w-16 px-2 text-sm"
          >
            {scale}%
          </button>
          <button
            type="button"
            disabled={scale >= 200}
            onClick={() => setScale((v) => v + 25)}
            aria-label="Phóng to"
            title="Phóng to"
            className={iconBtn}
          >
            <ZoomIn size={16} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => void area.current?.requestFullscreen()}
            aria-label="Xem toàn màn hình"
            title="Toàn màn hình"
            className={iconBtn}
          >
            <Maximize2 size={16} aria-hidden="true" />
          </button>
        </div>
      }
    >
      <div className="mt-4">
        {notice && (
          <p className="bg-warning-soft text-warning rounded-surface mb-4 px-3 py-2 text-sm">
            {notice}
          </p>
        )}
        {views.length > 1 && (
          <div
            className="bg-surface-muted inline-flex gap-1 rounded-lg p-1"
            role="group"
            aria-label="Kiểu xem trước"
          >
            {views.map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={view === value}
                onClick={() => onView(value)}
                className={cn(
                  'focus-visible:outline-accent rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-2',
                  view === value
                    ? 'bg-paper text-fg-strong shadow-sm'
                    : 'text-fg-muted hover:text-fg-strong'
                )}
              >
                {label}
              </button>
            ))}
          </div>
        )}
        <div
          ref={area}
          // Only the preview scrolls, so the title, Close and tabs stay in view; full screen lifts the cap
          className={cn(
            'bg-surface-muted mt-4 max-h-[calc(100dvh-18rem)] overflow-auto rounded-lg p-4 md:p-6 [&:fullscreen]:max-h-none',
            !sheet && 'bg-paper border-border border'
          )}
        >
          <div style={{ zoom: scale / 100 }}>{children}</div>
        </div>
      </div>
    </Modal>
  )
}
