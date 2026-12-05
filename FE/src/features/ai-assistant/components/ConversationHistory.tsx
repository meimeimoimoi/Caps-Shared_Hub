import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  History,
  MessageSquareText,
  PanelLeftClose,
  Plus,
  Search,
  Trash2,
  ListX,
  X,
} from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { MotionReveal, MotionStagger } from '@/components/ui/motion'
import { cn } from '@/lib/utils'
import { useFormatters } from '@/hooks/useFormatters'
import type { Conversation } from '../types'

type ConversationHistoryProps = {
  conversations: Conversation[]
  activeConversationId: string | null
  disabled: boolean
  onSelect: (id: string) => void
  onNewQuestion: () => void
  /** Resolves once deleted; rejects so the page can report the failure. */
  onDelete: (id: string) => Promise<void>
  onDeleteAll: () => Promise<void>
  deleting: boolean
  /** Có thì hiện nút thu gọn cột (desktop) */
  onCollapse?: () => void
  /** Ngăn kéo mobile: đưa focus vào ô tìm khi mở */
  autoFocusSearch?: boolean
}

const DAY = 24 * 60 * 60 * 1000
const GROUPS = ['today', 'week', 'older'] as const
type Group = (typeof GROUPS)[number]

/* Nhóm theo mốc ngày lịch (giờ máy người dùng), không theo 24 giờ trôi qua */
function groupOf(updatedAt: string, now: Date): Group {
  const startOfToday = new Date(now).setHours(0, 0, 0, 0)
  const time = new Date(updatedAt).getTime()
  if (time >= startOfToday) return 'today'
  if (time >= startOfToday - 6 * DAY) return 'week'
  return 'older'
}

/* Cột lịch sử tra cứu: Câu hỏi mới → tìm kiếm → danh sách nhóm theo thời gian */
export function ConversationHistory({
  conversations,
  activeConversationId,
  disabled,
  onSelect,
  onNewQuestion,
  onDelete,
  onDeleteAll,
  deleting,
  onCollapse,
  autoFocusSearch = false,
}: ConversationHistoryProps) {
  const { t } = useTranslation('aiAssistant')
  const format = useFormatters()
  // Giờ hiển thị theo máy người dùng, khớp với cách nhóm Hôm nay / 7 ngày qua
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [query, setQuery] = useState('')
  const searchId = useId()
  const searchInput = useRef<HTMLInputElement>(null)
  const [pendingDelete, setPendingDelete] = useState<Conversation | null>(null)
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false)

  const titleOf = (conversation: Conversation) =>
    conversation.title || t('history.untitled')

  async function confirmDelete(conversation: Conversation) {
    try {
      await onDelete(conversation.id)
    } catch {
      // The page shows the error toast; only the dialog closes here.
    } finally {
      setPendingDelete(null)
    }
  }

  // Drawer gọi showModal() sau khi con mount và đưa focus về nút đóng;
  // chờ một frame rồi đưa focus vào ô tìm kiếm, nơi người dùng cần gõ.
  useEffect(() => {
    if (!autoFocusSearch) return
    const frame = requestAnimationFrame(() => searchInput.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [autoFocusSearch])

  async function confirmClearHistory() {
    try {
      await onDeleteAll()
    } catch {
      // The page shows the error toast; only the dialog closes here.
    } finally {
      setConfirmDeleteAll(false)
    }
  }

  const normalized = query.trim().toLocaleLowerCase()
  const visible = normalized
    ? conversations.filter((item) =>
        titleOf(item).toLocaleLowerCase().includes(normalized)
      )
    : conversations
  const now = new Date()
  const grouped = GROUPS.map((group) => ({
    group,
    items: visible.filter((item) => groupOf(item.updatedAt, now) === group),
  })).filter(({ items }) => items.length > 0)

  // Hôm nay: giờ; ngày khác: dd/MM (không dùng gạch ngang dễ nhầm với khoảng)
  const stamp = (iso: string, group: Group) => {
    if (group === 'today')
      return format.timestamp(iso, timeZone, {
        hour: '2-digit',
        minute: '2-digit',
      })
    const date = new Date(iso)
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${pad(date.getDate())}/${pad(date.getMonth() + 1)}`
  }

  /* Mọi hàng dùng chung lề trong px-3 để tiêu đề, nút, ô tìm và danh sách thẳng một mép */
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 items-center justify-between gap-2 pl-3">
        <h2 className="text-text-strong flex items-center gap-2 font-sans text-sm font-semibold">
          <History size={16} aria-hidden="true" className="text-accent-text" />
          {t('history.title')}
        </h2>
        <div className="flex items-center gap-1">
          {conversations.length > 0 && (
            <button
              type="button"
              onClick={() => setConfirmDeleteAll(true)}
              disabled={disabled || deleting}
              aria-label={t('history.deleteAll')}
              title={t('history.deleteAll')}
              className="motion-interactive text-text-muted hover:bg-danger/10 hover:text-danger focus-visible:ring-accent flex size-8 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
            >
              <ListX size={16} aria-hidden="true" />
            </button>
          )}
          {onCollapse && (
            <button
              type="button"
              onClick={onCollapse}
              aria-label={t('history.collapse')}
              title={t('history.collapse')}
              className="motion-interactive text-text-muted hover:bg-surface hover:text-text-strong focus-visible:ring-accent flex size-8 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none"
            >
              <PanelLeftClose size={16} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-col gap-2">
        <button
          type="button"
          onClick={onNewQuestion}
          disabled={disabled}
          className="group motion-interactive bg-surface border-border text-text-strong hover:border-border-strong focus-visible:ring-accent flex h-9 w-full items-center gap-2 rounded-lg border px-3 text-sm font-medium hover:shadow-sm focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
        >
          <Plus
            size={16}
            aria-hidden="true"
            className="text-accent-text transition-transform duration-200 group-hover:rotate-90"
          />
          {t('history.newQuestion')}
        </button>

        <label
          htmlFor={searchId}
          className="bg-surface/60 border-border/70 focus-within:border-border-control/60 focus-within:bg-surface flex h-9 items-center gap-2 rounded-lg border px-3 transition-[border-color,background-color]"
        >
          <Search
            size={15}
            aria-hidden="true"
            className="text-text-muted shrink-0"
          />
          <span className="sr-only">{t('history.searchLabel')}</span>
          <input
            ref={searchInput}
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && query) {
                // Clear the search first instead of closing the mobile drawer
                event.preventDefault()
                event.stopPropagation()
                setQuery('')
              }
            }}
            placeholder={t('history.searchPlaceholder')}
            // Hide the browser's own clear button (a boxed blue × on Windows); ours matches the app
            className="text-text-strong placeholder:text-text-muted w-full min-w-0 bg-transparent text-sm outline-none [&::-webkit-search-cancel-button]:appearance-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => {
                setQuery('')
                searchInput.current?.focus()
              }}
              aria-label={t('history.clearSearch')}
              title={t('history.clearSearch')}
              className="motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:ring-accent -mr-1.5 flex size-6 shrink-0 items-center justify-center rounded-md focus-visible:ring-2 focus-visible:outline-none"
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
        </label>
      </div>

      <nav
        aria-label={t('history.title')}
        className="mt-4 min-h-0 flex-1 overflow-y-auto pb-3"
      >
        {grouped.length > 0 ? (
          grouped.map(({ group, items }) => (
            <section key={group} className="mt-4 first:mt-0">
              <h3 className="text-text-muted px-3 pb-1 font-sans text-xs font-semibold">
                {t(`history.groups.${group}`)}
              </h3>
              <MotionStagger className="flex flex-col gap-px">
                {items.map((conversation) => {
                  const active = conversation.id === activeConversationId
                  return (
                    <MotionReveal
                      key={conversation.id}
                      preset="reveal"
                      className="group/row relative"
                    >
                      <button
                        type="button"
                        onClick={() => onSelect(conversation.id)}
                        disabled={disabled}
                        aria-current={active ? 'page' : undefined}
                        title={titleOf(conversation)}
                        className={cn(
                          'group motion-interactive focus-visible:ring-accent flex h-9 w-full items-center gap-2.5 rounded-lg px-3 text-left text-sm focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                          active
                            ? 'bg-surface text-text-strong font-semibold shadow-xs'
                            : 'text-text-strong hover:bg-surface hover:shadow-xs'
                        )}
                      >
                        <MessageSquareText
                          size={15}
                          aria-hidden="true"
                          className={cn(
                            'shrink-0 transition-colors',
                            active
                              ? 'text-accent-text'
                              : 'text-text-muted group-hover:text-accent-text'
                          )}
                        />
                        <span className="min-w-0 flex-1 truncate transition-transform duration-200 group-hover:translate-x-0.5">
                          {titleOf(conversation)}
                        </span>
                        {/* The delete button takes the timestamp's place on hover/focus */}
                        <time
                          dateTime={conversation.updatedAt}
                          className="font-num text-text-muted shrink-0 text-xs tabular-nums transition-opacity group-focus-within/row:opacity-0 group-hover/row:opacity-0 [@media(hover:none)]:opacity-0"
                        >
                          {stamp(conversation.updatedAt, group)}
                        </time>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(conversation)}
                        disabled={disabled || deleting}
                        aria-label={t('history.delete', {
                          title: titleOf(conversation),
                        })}
                        title={t('history.deleteShort')}
                        className="motion-interactive text-text-muted hover:bg-danger/10 hover:text-danger focus-visible:ring-accent absolute top-1/2 right-1.5 flex size-7 -translate-y-1/2 items-center justify-center rounded-md opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:outline-none disabled:pointer-events-none [@media(hover:none)]:opacity-100"
                      >
                        <Trash2 size={14} aria-hidden="true" />
                      </button>
                    </MotionReveal>
                  )
                })}
              </MotionStagger>
            </section>
          ))
        ) : (
          <p role="status" className="text-text-muted px-3 py-2 text-sm">
            {normalized
              ? t('history.noMatch', { query: query.trim() })
              : t('history.empty')}
          </p>
        )}
      </nav>

      {pendingDelete && (
        <Modal
          title={t('history.deleteTitle')}
          description={t('history.deleteBody', {
            title: titleOf(pendingDelete),
          })}
          onClose={() => setPendingDelete(null)}
          preventClose={deleting}
          footer={
            <>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
                className="btn btn-press btn-secondary"
              >
                {t('history.cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => confirmDelete(pendingDelete)}
                className="btn btn-press bg-danger text-paper"
              >
                {deleting ? t('history.deleting') : t('history.deleteConfirm')}
              </button>
            </>
          }
        />
      )}

      {confirmDeleteAll && (
        <Modal
          title={t('history.deleteAllTitle')}
          description={t('history.deleteAllBody', {
            count: conversations.length,
          })}
          onClose={() => setConfirmDeleteAll(false)}
          preventClose={deleting}
          footer={
            <>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setConfirmDeleteAll(false)}
                className="btn btn-press btn-secondary"
              >
                {t('history.cancel')}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmClearHistory}
                className="btn btn-press bg-danger text-paper"
              >
                {deleting
                  ? t('history.deleting')
                  : t('history.deleteAllConfirm')}
              </button>
            </>
          }
        />
      )}
    </div>
  )
}
