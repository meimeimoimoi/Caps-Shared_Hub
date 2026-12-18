import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { Bell, Check } from 'lucide-react'
import { cn } from '@/lib/utils'

export interface ShellNotification {
  id: string
  text: string
  to?: string
  tone?: 'warning'
  /** Read state from the server; ignored unless the bell gets onMarkRead */
  read?: boolean
}

interface NotificationBellProps {
  notifications: ShellNotification[]
  /** Match the size of the containing header. */
  className?: string
  /** Server-backed read state: called with the ids to mark; without it, read state stays in the browser */
  onMarkRead?: (ids: string[]) => void
  onMarkAllRead?: () => void
}

// Browser read state is used when server callbacks are unavailable.
const STORAGE_KEY = 'shared-hub-read-notifications'
/** Include content so changed aggregate counts become unread again. */
const keyOf = (n: ShellNotification) => `${n.id}:${n.text}`

function loadRead(): string[] {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]')
  } catch {
    return []
  }
}

/** Native popover handles dismissal; CSS starts entry motion on the opening frame. */
export function NotificationBell({
  notifications,
  className,
  onMarkRead,
  onMarkAllRead,
}: NotificationBellProps) {
  const id = useId()
  const [read, setRead] = useState(loadRead)
  const serverBacked = (n: ShellNotification) =>
    Boolean(onMarkRead && typeof n.read === 'boolean')
  const isReadItem = (n: ShellNotification) =>
    serverBacked(n) ? Boolean(n.read) : read.includes(keyOf(n))
  const unread = notifications.filter((n) => !isReadItem(n))

  const markRead = (items: ShellNotification[], all = false) => {
    const serverItems = items.filter(serverBacked).filter((n) => !n.read)
    if (onMarkRead && serverItems.length > 0) {
      if (all && onMarkAllRead) onMarkAllRead()
      else onMarkRead(serverItems.map((n) => n.id))
    }
    const localItems = items.filter((n) => !serverBacked(n))
    if (!localItems.length) return
    // Retain only keys for notifications that still exist.
    const current = new Set(notifications.map(keyOf))
    const next = [...new Set([...read, ...localItems.map(keyOf)])].filter((k) =>
      current.has(k)
    )
    setRead(next)
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next))
    } catch {
      /* Keep session read state if browser storage is blocked. */
    }
  }

  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label={`Thông báo, ${unread.length} chưa đọc`}
        className={cn(
          'rounded-control text-text-muted hover:bg-surface-muted hover:text-text-strong focus-visible:ring-accent relative grid size-11 shrink-0 place-items-center outline-none focus-visible:ring-2 focus-visible:ring-inset',
          className
        )}
      >
        <Bell size={18} aria-hidden="true" />
        {unread.length > 0 && (
          <span className="bg-indicator absolute top-[22%] right-[22%] size-2 rounded-full" />
        )}
      </button>
      <div
        id={id}
        popover="auto"
        className="notification-popover bg-paper border-hairline rounded-overlay shadow-overlay text-fg fixed inset-auto top-18 right-4 m-0 max-h-[calc(100dvh-6rem)] w-80 max-w-[calc(100vw-32px)] overflow-y-auto overscroll-contain border p-0"
      >
        <div className="border-border-subtle flex items-center justify-between gap-3 border-b px-4 py-3">
          <p className="text-fg-strong text-sm font-semibold">Thông báo</p>
          {unread.length > 0 && (
            <button
              type="button"
              onClick={() => markRead(notifications, true)}
              className="text-accent-text text-caption font-semibold underline-offset-4 hover:underline"
            >
              Đánh dấu đã đọc tất cả
            </button>
          )}
        </div>
        {notifications.length ? (
          <ul className="divide-border-subtle divide-y">
            {notifications.map((n) => {
              const isRead = isReadItem(n)
              return (
                <li key={n.id} className="flex items-stretch">
                  {n.to ? <Link
                    to={n.to}
                    onClick={() => {
                      markRead([n])
                      document.getElementById(id)?.hidePopover()
                    }}
                    className={cn(
                      'hover:bg-desk-2 flex min-w-0 flex-1 gap-2 px-4 py-3 text-sm no-underline',
                      isRead ? 'text-fg-muted' : 'text-fg-strong'
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn(
                        'mt-1.5 size-2 shrink-0 rounded-full',
                        isRead
                          ? 'bg-transparent'
                          : n.tone === 'warning'
                            ? 'bg-warning'
                            : 'bg-indicator'
                      )}
                    />
                    {n.text}
                    {!isRead && <span className="sr-only">, chưa đọc</span>}
                  </Link> : (
                    <div className={cn(
                      'flex min-w-0 flex-1 px-4 py-3 text-sm [overflow-wrap:anywhere]',
                      isRead ? 'text-fg-muted' : 'text-fg-strong',
                    )}>
                      {n.text}
                      {!isRead && <span className="sr-only">, chưa đọc</span>}
                    </div>
                  )}
                  {/* Mark an item read without navigating to its destination. */}
                  {!isRead && (
                    <button
                      type="button"
                      onClick={() => markRead([n])}
                      aria-label={`Đánh dấu đã đọc: ${n.text}`}
                      title="Đánh dấu đã đọc"
                      className="text-fg-muted hover:bg-desk-2 hover:text-fg-strong grid w-11 shrink-0 place-items-center"
                    >
                      <Check size={16} aria-hidden="true" />
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        ) : (
          <p className="text-fg-muted px-4 py-6 text-center text-sm">
            Không có thông báo mới.
          </p>
        )}
      </div>
    </>
  )
}
