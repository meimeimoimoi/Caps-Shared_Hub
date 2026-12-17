import { Fragment, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  BadgeCheck,
  CalendarDays,
  Copy,
  FilePenLine,
  FileText,
  Flag,
  MessageCircleQuestion,
  SlidersHorizontal,
  TriangleAlert,
  UserCheck,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { MotionReveal, MotionStagger } from '@/components/ui/motion'
import type { ChatStreamStage } from '../api/ai-assistantApi'
import type { ChatMessage, SuggestedAction, SuggestedActionType } from '../types'
import type { AnswerReportTarget } from './ReportAnswerDialog'

type TranscriptProps = {
  messages: ChatMessage[]
  isSending: boolean
  activeStage?: ChatStreamStage | null
  isTransferring?: boolean
  highlightedMessageId?: string | null
  onCopy: (text: string) => void
  onTransferDraft?: (messageId: string) => void
  onContactExpert?: (message: ChatMessage, action: SuggestedAction) => void
  onOpenTaxContext?: (action: SuggestedAction) => void
  /** Omitted in demo mode, where messages have no server id */
  onReport?: (target: AnswerReportTarget) => void
  reportedIds?: ReadonlySet<string>
}

const iconButtonClass =
  'motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:ring-accent inline-flex size-8 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50'

/** Text the user selected inside the answer body, so the report can point at the wrong passage. */
function selectionWithin(container: HTMLElement | null) {
  const selection = window.getSelection()
  if (!container || !selection || selection.isCollapsed) return undefined
  if (!container.contains(selection.anchorNode)) return undefined
  return selection.toString().trim().slice(0, 2000) || undefined
}

const citationAnchor = (messageId: string, index: string | number) =>
  `${messageId}-cite-${index}`

/* Thay "[1]" trong câu trả lời bằng số trích dẫn bấm được, trỏ tới thẻ căn cứ bên dưới. */
function AnswerText({ message }: { message: ChatMessage }) {
  const parts = message.content.split(/\[(\d+)\]/)
  const known = message.citations?.length ?? 0
  return (
    <p className="text-text-strong text-[0.9375rem] leading-7 text-pretty whitespace-pre-line">
      {parts.map((part, index) => {
        if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>
        const number = Number(part)
        if (number < 1 || number > known) return `[${part}]`
        return (
          <a
            key={index}
            href={`#${citationAnchor(message.id, number)}`}
            className="font-num text-accent-text hover:bg-accent-soft focus-visible:ring-accent ml-0.5 rounded px-0.5 align-super text-[0.6875rem] leading-none font-semibold no-underline transition-colors focus-visible:ring-2 focus-visible:outline-none"
          >
            [{number}]
          </a>
        )
      })}
    </p>
  )
}

/* User question bubble aligned to the right */
function Question({
  message,
  highlighted = false,
}: {
  message: ChatMessage
  highlighted?: boolean
}) {
  const { t } = useTranslation('aiAssistant')
  return (
    <section
      id={`msg-${message.id}`}
      aria-label={t('transcript.question')}
      className="flex scroll-mt-24 justify-end"
    >
      <p
        className={cn(
          'bg-surface border-border text-text-strong max-w-[85%] rounded-2xl rounded-br-md border px-4 py-3 text-base leading-relaxed text-pretty [overflow-wrap:anywhere] shadow-xs transition-shadow',
          highlighted && 'ring-accent/50 ring-2 ring-offset-2'
        )}
      >
        {message.content}
      </p>
    </section>
  )
}

function SuggestedActionIcon({ type }: { type: SuggestedActionType }) {
  switch (type) {
    case 'TRANSFER_TO_DRAFT':
      return <FilePenLine size={14} aria-hidden="true" />
    case 'CONTACT_EXPERT':
      return <UserCheck size={14} aria-hidden="true" />
    case 'PROVIDE_TAX_PERIOD':
      return <CalendarDays size={14} aria-hidden="true" />
    case 'CONFIGURE_TAX_PROFILE':
      return <SlidersHorizontal size={14} aria-hidden="true" />
  }
}

/** Answer card: header (assistant + grounding status), body, cited sources, footer actions, and proactive suggested actions. */
function Answer({
  message,
  isTransferring,
  highlighted = false,
  onCopy,
  onTransferDraft,
  onContactExpert,
  onOpenTaxContext,
  onReport,
  reported = false,
}: {
  message: ChatMessage
  isTransferring?: boolean
  highlighted?: boolean
  onCopy: (text: string) => void
  onTransferDraft?: (messageId: string) => void
  onContactExpert?: (message: ChatMessage, action: SuggestedAction) => void
  onOpenTaxContext?: (action: SuggestedAction) => void
  onReport?: (target: AnswerReportTarget) => void
  reported?: boolean
}) {
  const { t } = useTranslation('aiAssistant')
  const sourcesTitleId = useId()
  const body = useRef<HTMLDivElement>(null)
  // Read on pointer down: by click time some browsers have already cleared the selection
  const pendingQuote = useRef<string | undefined>(undefined)
  const citations = message.citations ?? []
  const grounded = citations.length > 0
  const needsClarification = message.answerStatus === 'NEED_CLARIFICATION'
  const canTransfer =
    Boolean(onTransferDraft) &&
    message.answerStatus === 'ANSWERED' &&
    !isTransferring
  const suggestedActions = message.suggestedActions ?? []
  const hasTransferAction = suggestedActions.some(
    (action) => action.type === 'TRANSFER_TO_DRAFT'
  )

  function report(citationIndex?: number) {
    const quotedText = pendingQuote.current ?? selectionWithin(body.current)
    pendingQuote.current = undefined
    onReport?.({ messageId: message.id, citations, citationIndex, quotedText })
  }

  const reportLabel = reported ? t('report.reported') : t('report.open')
  const reportButtonProps = {
    type: 'button' as const,
    disabled: reported,
    title: reportLabel,
    onPointerDown: () => {
      pendingQuote.current = selectionWithin(body.current)
    },
  }

  function handleSuggestedActionClick(action: SuggestedAction) {
    switch (action.type) {
      case 'TRANSFER_TO_DRAFT':
        onTransferDraft?.(message.id)
        break
      case 'CONTACT_EXPERT':
        onContactExpert?.(message, action)
        break
      case 'PROVIDE_TAX_PERIOD':
      case 'CONFIGURE_TAX_PROFILE':
        onOpenTaxContext?.(action)
        break
    }
  }

  return (
    <article
      id={`msg-${message.id}`}
      aria-label={t('transcript.answer')}
      className="flex scroll-mt-24 flex-col gap-2.5"
    >
      <div
        className={cn(
          'bg-surface border-border min-w-0 flex-1 overflow-hidden rounded-2xl border shadow-xs transition-shadow',
          highlighted && 'ring-accent/50 ring-2 ring-offset-2'
        )}
      >
        <header className="border-border-subtle flex flex-wrap items-center justify-between gap-2 border-b px-5 py-3">
          <span className="text-text-strong text-sm font-semibold">
            {t('transcript.assistantName')}
          </span>
          <span
            className={cn(
              'inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium',
              grounded
                ? 'bg-success-soft text-success'
                : needsClarification
                  ? 'bg-accent-soft text-accent-text'
                  : 'bg-warning-soft text-warning'
            )}
          >
            {grounded ? (
              <BadgeCheck size={13} aria-hidden="true" />
            ) : needsClarification ? (
              <MessageCircleQuestion size={13} aria-hidden="true" />
            ) : (
              <TriangleAlert size={13} aria-hidden="true" />
            )}
            {grounded
              ? t('transcript.verified', { count: citations.length })
              : needsClarification
                ? t('transcript.clarificationNeeded')
                : t('transcript.unverified')}
          </span>
        </header>

        <div ref={body} className="flex flex-col gap-5 px-5 py-4">
          <AnswerText message={message} />

          {grounded ? (
            <section
              aria-labelledby={sourcesTitleId}
              className="flex flex-col gap-2"
            >
              <h3
                id={sourcesTitleId}
                className="text-text-muted text-xs font-semibold tracking-[0.06em] uppercase"
              >
                {t('transcript.sources')}
              </h3>
              <MotionStagger className="border-border divide-border-subtle flex flex-col divide-y overflow-hidden rounded-xl border">
                {citations.map((citation, index) => (
                  <MotionReveal key={citation.id} preset="reveal">
                    <div
                      id={citationAnchor(message.id, index + 1)}
                      className="target:bg-accent-soft/60 flex scroll-mt-24 gap-3 px-3.5 py-3 transition-colors duration-500"
                    >
                      <span className="font-num text-accent-text w-6 shrink-0 pt-px text-xs font-semibold">
                        [{index + 1}]
                      </span>
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <span className="text-text-strong flex items-center gap-1.5 text-sm leading-snug font-semibold">
                          <FileText
                            size={14}
                            aria-hidden="true"
                            className="text-text-muted shrink-0"
                          />
                          {citation.source}
                        </span>
                        <blockquote className="border-border text-text-muted line-clamp-3 border-l-2 pl-2.5 text-sm leading-snug">
                          {citation.excerpt}
                        </blockquote>
                      </div>
                      {onReport && (
                        <button
                          {...reportButtonProps}
                          onClick={() => report(index)}
                          aria-label={t('report.openCitation', {
                            index: index + 1,
                          })}
                          className={cn(iconButtonClass, 'size-7 shrink-0')}
                        >
                          <Flag size={13} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </MotionReveal>
                ))}
              </MotionStagger>
            </section>
          ) : !needsClarification ? (
            <p
              role="note"
              className="bg-warning-soft text-warning flex items-start gap-2 rounded-xl px-3 py-2.5 text-sm"
            >
              <TriangleAlert
                size={16}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              {t('transcript.noCitations')}
            </p>
          ) : null}
        </div>

        {/* Compact action bar: the AI disclaimer lives in a HelpTip instead of a paragraph */}
        <footer className="border-border-subtle flex items-center justify-between gap-2 border-t px-3 py-1.5">
          <HelpTip label={t('transcript.disclaimerLabel')}>
            {t('transcript.disclaimer')}
          </HelpTip>
          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={() => onCopy(message.content)}
              aria-label={t('transcript.copy')}
              title={t('transcript.copy')}
              className="motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:ring-accent inline-flex size-8 items-center justify-center rounded-lg focus-visible:ring-2 focus-visible:outline-none"
            >
              <Copy size={15} aria-hidden="true" />
            </button>
            {onReport && (
              <button
                {...reportButtonProps}
                onClick={() => report()}
                aria-label={reportLabel}
                className={iconButtonClass}
              >
                <Flag size={15} aria-hidden="true" />
              </button>
            )}
            {onTransferDraft &&
              message.answerStatus === 'ANSWERED' &&
              !hasTransferAction && (
                <button
                  type="button"
                  disabled={!canTransfer}
                  onClick={() => onTransferDraft(message.id)}
                  className="motion-interactive text-accent-text hover:bg-accent-soft focus-visible:ring-accent inline-flex h-8 items-center gap-1.5 rounded-lg px-2.5 text-xs font-semibold focus-visible:ring-2 focus-visible:outline-none disabled:opacity-50"
                >
                  <FilePenLine size={14} aria-hidden="true" />
                  {t('transcript.createDraft')}
                </button>
              )}
          </div>
        </footer>
      </div>

      {suggestedActions.length > 0 && (
        <div
          role="group"
          aria-label={t('transcript.suggestedActionsLabel')}
          className="flex flex-wrap items-center gap-2"
        >
          {suggestedActions.map((action, index) => {
            const isDraftAction = action.type === 'TRANSFER_TO_DRAFT'
            const isDisabled =
              isDraftAction && (!onTransferDraft || Boolean(isTransferring))
            return (
              <button
                key={`${action.type}-${index}`}
                type="button"
                disabled={isDisabled}
                onClick={() => handleSuggestedActionClick(action)}
                className={cn(
                  'motion-interactive focus-visible:ring-accent inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full border px-3 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50',
                  isDraftAction
                    ? 'border-accent/40 bg-accent-soft text-accent-text hover:bg-accent/15'
                    : 'border-border-control bg-surface text-text-strong hover:bg-surface-muted'
                )}
              >
                <SuggestedActionIcon type={action.type} />
                {t(`transcript.suggestedActions.${action.type}`, {
                  defaultValue: action.label,
                })}
              </button>
            )
          })}
        </div>
      )}
    </article>
  )
}

/* Seconds after which the waiting text moves on, so a long wait never looks frozen. */
const THINKING_STAGES = [
  { after: 0, key: 'transcript.thinkingStages.search' },
  { after: 6, key: 'transcript.thinkingStages.compare' },
  { after: 15, key: 'transcript.thinkingStages.write' },
  { after: 40, key: 'transcript.thinkingStages.slow' },
] as const

/** Waiting card shaped like an answer: live dots, a stage line and elapsed seconds. */
function Thinking({ activeStage }: { activeStage?: ChatStreamStage | null }) {
  const { t } = useTranslation('aiAssistant')
  const [seconds, setSeconds] = useState(0)

  useEffect(() => {
    const timer = window.setInterval(() => setSeconds((s) => s + 1), 1000)
    return () => window.clearInterval(timer)
  }, [])

  const fallbackStage = THINKING_STAGES.filter((item) => seconds >= item.after).at(-1)!
  const stageLabel = activeStage
    ? t(`transcript.liveStages.${activeStage}`)
    : t(fallbackStage.key)

  return (
    <div className="bg-surface border-border flex items-center gap-3 rounded-2xl border px-5 py-4 shadow-xs">
      <span aria-hidden="true" className="flex shrink-0 items-center gap-1">
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="bg-accent block size-2 rounded-full motion-safe:animate-bounce"
            style={{ animationDelay: `${delay}ms` }}
          />
        ))}
      </span>
      <p role="status" className="text-text-strong min-w-0 flex-1 text-sm font-medium">
        {stageLabel}
      </p>
      <span
        aria-hidden="true"
        className="font-num text-text-muted shrink-0 text-xs tabular-nums"
      >
        {t('transcript.elapsed', { count: seconds })}
      </span>
    </div>
  )
}

/** Conversation transcript: user questions (right bubble) and cited assistant answers below. */
export function Transcript({
  messages,
  isSending,
  activeStage,
  isTransferring,
  highlightedMessageId,
  onCopy,
  onTransferDraft,
  onContactExpert,
  onOpenTaxContext,
  onReport,
  reportedIds,
}: TranscriptProps) {
  const { t } = useTranslation('aiAssistant')
  return (
    <div
      aria-label={t('transcript.label')}
      role="log"
      aria-live="polite"
      aria-relevant="additions"
      className="mx-auto flex w-full max-w-3xl flex-col gap-8 py-8 md:gap-10 md:py-10"
    >
      {messages.map((message) => {
        const highlighted = Boolean(
          highlightedMessageId && message.id === highlightedMessageId
        )
        return (
          <MotionReveal key={message.id} preset="reveal">
            {message.role === 'user' ? (
              <Question message={message} highlighted={highlighted} />
            ) : (
              <Answer
                message={message}
                isTransferring={isTransferring}
                highlighted={highlighted}
                onCopy={onCopy}
                onTransferDraft={onTransferDraft}
                onContactExpert={onContactExpert}
                onOpenTaxContext={onOpenTaxContext}
                onReport={onReport}
                reported={reportedIds?.has(message.id)}
              />
            )}
          </MotionReveal>
        )
      })}
      {isSending && (
        <MotionReveal preset="fade">
          <Thinking activeStage={activeStage} />
        </MotionReveal>
      )}
    </div>
  )
}
