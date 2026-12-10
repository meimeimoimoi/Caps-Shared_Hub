import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from 'react'
import { LoaderCircle, MessageSquare, Minus, Send } from 'lucide-react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { useQuery } from '@tanstack/react-query'
import { listCaseMessagesForAdmin } from '../api/caseChatApi'
import { useCaseChat, useCaseUnread } from '../hooks/useCaseChat'
import { useCaseChatHub } from '../hooks/useCaseChatHub'
import { useCaseError } from '../hooks/useReviewCases'
import { fieldClass, useCaseFormat } from '../ui'
import type { CaseChatMessage } from '../types'
import { cn } from '@/lib/utils'
import { Avatar } from '@/features/marketplace/components/ListingParts'

const MAX_LENGTH = 4000

function MessageList({
  messages,
  mine,
  messenger = false,
  peerName,
  peerAvatar,
}: {
  messages: CaseChatMessage[]
  mine?: CaseChatMessage['senderRole']
  messenger?: boolean
  peerName?: string
  peerAvatar?: string
}) {
  const { t, i18n } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const messageTime = useMemo(() => {
    const locale = i18n.resolvedLanguage || 'vi'
    const timeZone = 'Asia/Ho_Chi_Minh'
    const clock = new Intl.DateTimeFormat(locale, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
    const day = new Intl.DateTimeFormat(locale, {
      timeZone,
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
    return (value: string) => {
      const date = new Date(value)
      return day.format(date) === day.format(new Date())
        ? clock.format(date)
        : `${day.format(date)} · ${clock.format(date)}`
    }
  }, [i18n.resolvedLanguage])
  if (messages.length === 0)
    return <p className="text-fg-muted mt-3 text-sm">{t('live.chat.empty')}</p>
  if (messenger)
    return (
      <ol aria-live="polite" className="mt-4 space-y-3">
        {messages.map((message, index) => {
          const own = message.senderRole === mine
          const name = peerName || t(`live.chat.${message.senderRole}`)
          const previous = messages[index - 1]
          const dayOf = (value: string) =>
            new Date(value).toLocaleDateString('vi', {
              timeZone: 'Asia/Ho_Chi_Minh',
            })
          const showTime =
            !previous ||
            Date.parse(message.createdAt) - Date.parse(previous.createdAt) >=
              5 * 60_000 ||
            dayOf(message.createdAt) !== dayOf(previous.createdAt)
          return (
            <li key={message.id} className="space-y-2">
              {showTime && (
                <time
                  dateTime={message.createdAt}
                  title={f.at(message.createdAt)}
                  aria-label={f.at(message.createdAt)}
                  className="text-fg-muted num block py-2 text-center text-xs font-medium"
                >
                  {messageTime(message.createdAt)}
                </time>
              )}
              <div className={cn('flex items-end gap-2', own && 'justify-end')}>
                {!own && (
                  <Avatar
                    src={peerAvatar}
                    text={name
                      .split(/\s+/)
                      .map((part) => part[0])
                      .slice(-2)
                      .join('')
                      .toUpperCase()}
                    className="bg-accent-soft text-accent-text grid size-7 shrink-0 place-items-center rounded-full object-cover text-[10px] font-semibold"
                  />
                )}
                <div className="max-w-[82%] min-w-0">
                  <p
                    className={cn(
                      'rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap',
                      own
                        ? 'bg-accent rounded-br-md text-white'
                        : 'bg-sunken text-fg-strong rounded-bl-md'
                    )}
                  >
                    {message.content}
                  </p>
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    )
  return (
    <ol
      aria-live="polite"
      className="mt-3 max-h-96 space-y-3 overflow-y-auto pr-1"
    >
      {messages.map((m) => (
        <li
          key={m.id}
          className={cn(
            'rounded-surface max-w-[85%] p-3 text-sm',
            m.senderRole === mine ? 'bg-sunken ml-auto' : 'border-border border'
          )}
        >
          <p className="text-fg-muted text-caption num">
            {t(`live.chat.${m.senderRole}`)} · {f.at(m.createdAt)}
          </p>
          <p className="text-fg-strong mt-1 break-words whitespace-pre-wrap">
            {m.content}
          </p>
        </li>
      ))}
    </ol>
  )
}

/** The private conversation between the case's client and expert. */
export function CaseChat({
  caseId,
  role,
  active = true,
  onMinimize,
  peerName,
  peerAvatar,
}: {
  caseId: string
  role: CaseChatMessage['senderRole']
  active?: boolean
  onMinimize?: () => void
  peerName?: string
  peerAvatar?: string
}) {
  const { t } = useTranslation('reviewCase')
  const toMessage = useCaseError()
  const id = useId()
  const { messages, send, markRead } = useCaseChat(caseId)
  const activity = useCaseChatHub(caseId)
  const [text, setText] = useState('')
  const [error, setError] = useState<string | null>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const history = useRef<HTMLDivElement>(null)
  const displayName =
    peerName || t(role === 'CLIENT' ? 'live.chat.EXPERT' : 'live.chat.CLIENT')
  const initials = displayName
    .split(/\s+/)
    .map((part) => part[0])
    .slice(-2)
    .join('')
    .toUpperCase()
  useEffect(() => {
    if (!active) activity.stopTyping()
  }, [active, activity.stopTyping])

  const list = messages.data ?? []
  const lastFromOther = list.findLast((m) => m.senderRole !== role)?.id
  const marked = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!active || !lastFromOther || marked.current === lastFromOther) return
    marked.current = lastFromOther
    markRead.mutate(lastFromOther)
  }, [active, lastFromOther, markRead])
  useEffect(() => {
    if (active && onMinimize) composer.current?.focus({ preventScroll: true })
  }, [active, onMinimize])
  useEffect(() => {
    if (active && onMinimize && history.current)
      history.current.scrollTop = history.current.scrollHeight
  }, [active, list.length, activity.typing, onMinimize])
  useEffect(() => {
    if (!active || !onMinimize || !composer.current) return
    composer.current.style.height = 'auto'
    composer.current.style.height = `${Math.min(composer.current.scrollHeight, 120)}px`
  }, [active, text, onMinimize])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const content = text.trim()
    if (!content || send.isPending) return
    activity.stopTyping()
    setError(null)
    send.mutate(content, {
      onSuccess: () =>
        setText((current) => (current.trim() === content ? '' : current)),
      onError: (err) => setError(toMessage(err)),
    })
  }

  return (
    <section
      className={
        onMinimize
          ? 'bg-paper flex h-full min-h-0 flex-col overflow-hidden rounded-xl'
          : 'paper p-5 md:p-6'
      }
      aria-labelledby={`${id}-title`}
    >
      <div
        className={
          onMinimize
            ? 'border-accent/15 bg-accent-soft/70 flex shrink-0 items-center justify-between gap-2 border-b px-4 py-3'
            : undefined
        }
      >
        <div className="flex min-w-0 items-center gap-3">
          <div className="relative shrink-0">
            <Avatar
              src={peerAvatar}
              text={initials}
              className="bg-accent-soft text-accent-text grid size-10 place-items-center rounded-full object-cover text-sm font-semibold"
            />
            {activity.online === true && (
              <span
                aria-hidden="true"
                className="bg-success border-paper absolute right-0 bottom-0 size-3 rounded-full border-2"
              />
            )}
          </div>
          <div className="min-w-0">
            <h2
              id={`${id}-title`}
              className="text-fg-strong flex items-center gap-2 font-sans text-base font-semibold"
            >
              <span className="truncate">{displayName}</span>
            </h2>
            <p className="text-fg-muted text-xs" role="status">
              {t(
                activity.online === true
                  ? 'live.chat.online'
                  : activity.online === false
                    ? 'live.chat.offline'
                    : 'live.chat.connecting'
              )}
            </p>
          </div>
        </div>
        {onMinimize && (
          <button
            type="button"
            onClick={onMinimize}
            aria-label={t('live.chat.minimize')}
            className="border-accent/25 bg-paper text-accent-text hover:border-accent hover:bg-accent-soft focus-visible:outline-accent grid size-10 shrink-0 place-items-center rounded-lg border transition-colors focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <Minus size={22} strokeWidth={2.5} aria-hidden="true" />
          </button>
        )}
      </div>
      <div
        ref={history}
        className={
          onMinimize
            ? 'bg-surface-muted/50 min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-4 [&_ol]:max-h-none [&_ol]:overflow-visible'
            : 'max-h-96 overflow-y-auto overscroll-contain'
        }
      >
        {messages.isError ? (
          <p role="alert" className="text-danger mt-3 text-sm">
            {toMessage(messages.error)}
          </p>
        ) : messages.isPending ? (
          <p role="status" className="text-fg-muted mt-4 text-sm">
            {t('live.loading')}
          </p>
        ) : (
          <MessageList
            messages={list}
            mine={role}
            messenger
            peerName={displayName}
            peerAvatar={peerAvatar}
          />
        )}
        {activity.typing && (
          <div
            role="status"
            aria-label={t('live.chat.typing', { name: displayName })}
            className="mt-3 flex items-center gap-2"
          >
            <Avatar
              src={peerAvatar}
              text={initials}
              className="bg-accent-soft text-accent-text grid size-7 place-items-center rounded-full object-cover text-[10px] font-semibold"
            />
            <span
              aria-hidden="true"
              className="bg-sunken flex gap-1 rounded-2xl px-4 py-3"
            >
              {[0, 1, 2].map((dot) => (
                <span
                  key={dot}
                  className="bg-fg-muted size-1.5 rounded-full motion-safe:animate-bounce"
                  style={{ animationDelay: `${dot * 150}ms` }}
                />
              ))}
            </span>
          </div>
        )}
      </div>
      <form
        onSubmit={submit}
        className={
          onMinimize
            ? 'border-border-subtle shrink-0 space-y-2 border-t p-3'
            : 'mt-4 space-y-3'
        }
      >
        <label htmlFor={`${id}-text`} className="sr-only">
          {t('live.chat.label')}
        </label>
        <div className={onMinimize ? 'flex items-end gap-2' : 'space-y-3'}>
          <textarea
            id={`${id}-text`}
            ref={composer}
            rows={onMinimize ? 1 : 3}
            maxLength={MAX_LENGTH}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              activity.notifyTyping(Boolean(e.target.value.trim()))
            }}
            onBlur={activity.stopTyping}
            onKeyDown={(event) => {
              if (
                !onMinimize ||
                event.key !== 'Enter' ||
                event.shiftKey ||
                event.nativeEvent.isComposing ||
                event.nativeEvent.keyCode === 229
              )
                return
              event.preventDefault()
              event.currentTarget.form?.requestSubmit()
            }}
            placeholder={t('live.chat.placeholder')}
            className={cn(
              fieldClass,
              'focus:!border-accent resize-y rounded-lg !shadow-none focus:!shadow-none',
              onMinimize &&
                'bg-sunken focus:!border-accent !m-0 !min-h-11 min-w-0 flex-1 !resize-none !rounded-3xl !border-transparent !px-4 !py-2.5 !text-sm !leading-6 focus:!outline-none'
            )}
          />
          <button
            type="submit"
            disabled={!text.trim() || send.isPending}
            aria-busy={send.isPending}
            aria-label={t('live.chat.send')}
            title={t('live.chat.send')}
            className={
              onMinimize
                ? 'text-accent-text hover:bg-accent-soft focus-visible:outline-accent disabled:text-fg-muted grid size-11 shrink-0 place-items-center rounded-full transition-colors focus-visible:outline-2 disabled:opacity-40 disabled:hover:bg-transparent'
                : 'btn btn-press btn-primary min-w-28 disabled:opacity-60'
            }
          >
            {send.isPending ? (
              <LoaderCircle
                size={onMinimize ? 22 : 16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Send size={onMinimize ? 22 : 16} aria-hidden="true" />
            )}
            {!onMinimize && t('live.chat.send')}
          </button>
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </form>
    </section>
  )
}

/** A docked conversation that keeps its composer mounted while minimized. */
export function FloatingCaseChat({
  caseId,
  peerName,
  peerAvatar,
  aboveActions = false,
}: {
  caseId: string
  peerName?: string
  peerAvatar?: string
  aboveActions?: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const unread = useCaseUnread()
  const count =
    unread.data?.find((item) => item.reviewCaseId === caseId)?.unreadCount ?? 0
  const minimize = useCallback(() => {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }, [])
  const id = useId()
  return createPortal(
    <div
      className={cn(
        'pointer-events-none fixed right-4 z-30 max-sm:right-3',
        aboveActions ? 'bottom-24' : 'bottom-4 max-sm:bottom-3'
      )}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) {
          event.stopPropagation()
          minimize()
        }
      }}
    >
      <div
        id={id}
        inert={!open}
        aria-hidden={!open}
        className={cn(
          'border-accent/25 bg-paper h-[min(30rem,calc(100dvh-2rem))] w-[min(24rem,calc(100vw-1.5rem))] origin-bottom-right overflow-hidden rounded-xl border shadow-[0_12px_48px_-8px_rgba(0,0,0,0.28),0_2px_8px_rgba(0,0,0,0.08)] transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none',
          open
            ? 'pointer-events-auto translate-y-0 scale-100 opacity-100'
            : 'pointer-events-none translate-y-4 scale-95 opacity-0',
          aboveActions && '!h-[min(30rem,calc(100dvh-8rem))]'
        )}
      >
        <CaseChat
          caseId={caseId}
          role="CLIENT"
          active={open}
          onMinimize={minimize}
          peerName={peerName}
          peerAvatar={peerAvatar}
        />
      </div>
      <div className="absolute right-0 bottom-0">
        <button
          ref={trigger}
          type="button"
          aria-expanded={open}
          aria-controls={id}
          aria-label={t('live.chat.title')}
          title={t('live.chat.title')}
          tabIndex={open ? -1 : 0}
          aria-hidden={open}
          onClick={() => (open ? minimize() : setOpen(true))}
          className={cn(
            'btn btn-primary relative size-14 shrink-0 rounded-full !p-0 shadow-lg transition-[opacity,transform] duration-200 ease-out motion-reduce:transition-none',
            open
              ? 'pointer-events-none scale-75 opacity-0'
              : 'pointer-events-auto scale-100 opacity-100'
          )}
        >
          <MessageSquare size={24} aria-hidden="true" />
          {!open && count > 0 && (
            <span className="bg-danger num absolute -top-1 -right-1 rounded-full px-2 py-0.5 text-xs text-white">
              {count}
            </span>
          )}
        </button>
      </div>
    </div>,
    document.body
  )
}

/** The conversation as a system admin reads it to decide a dispute. */
export function AdminCaseChat({
  caseId,
  bare = false,
}: {
  caseId: string
  bare?: boolean
}) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const toMessage = useCaseError()
  const messages = useQuery({
    queryKey: ['private', 'admin-case-messages', caseId],
    queryFn: ({ signal }) => listCaseMessagesForAdmin(caseId, signal),
  })
  return (
    <section className={bare ? '' : 'paper p-5 md:p-6'}>
      {!bare && <h2 className="text-h2">{t('live.chat.titleAdmin')}</h2>}
      {messages.isError ? (
        <p role="alert" className="text-danger mt-3 text-sm">
          {toMessage(messages.error)}
        </p>
      ) : messages.isLoading ? (
        <p role="status" className="text-fg-muted text-sm">
          {t('common:loading')}
        </p>
      ) : (
        <MessageList messages={messages.data ?? []} />
      )}
    </section>
  )
}
