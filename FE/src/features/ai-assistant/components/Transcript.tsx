import {
  Fragment,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowUp,
  BadgeCheck,
  CalendarDays,
  ChevronDown,
  Copy,
  FilePenLine,
  Flag,
  MessageCircleQuestion,
  SlidersHorizontal,
  Sparkles,
  TriangleAlert,
  UserCheck,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { MotionReveal, MotionStagger } from '@/components/ui/motion'
import type { ChatStreamStage } from '../api/ai-assistantApi'
import type {
  ChatMessage,
  Citation,
  SuggestedAction,
  SuggestedActionType,
} from '../types'
import type { AnswerReportTarget } from './ReportAnswerDialog'

type TranscriptProps = {
  messages: ChatMessage[]
  isSending: boolean
  activeStage?: ChatStreamStage | null
  isTransferring?: boolean
  onCopy: (text: string) => void
  onTransferDraft?: (messageId: string) => void
  onContactExpert?: (message: ChatMessage, action: SuggestedAction) => void
  onOpenTaxContext?: (action: SuggestedAction) => void
  /** Omitted in demo mode, where messages have no server id */
  onReport?: (target: AnswerReportTarget) => void
  reportedIds?: ReadonlySet<string>
}

const actionButtonClass =
  'motion-interactive text-text-muted hover:bg-sunken hover:text-text-strong focus-visible:outline-accent inline-flex min-h-9 items-center justify-center gap-2 rounded-lg focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50'
const iconButtonClass = cn(actionButtonClass, 'w-9 shrink-0')
const referenceBadgeClass =
  'font-num bg-accent-soft text-accent-text inline-flex min-h-6 min-w-6 shrink-0 items-center justify-center rounded-md px-1 text-xs font-semibold'
const answerInsetClass = 'px-4 sm:px-5'
const answerSectionClass = 'flex min-w-0 flex-col gap-2'
const answerHeadingClass = 'text-text-strong font-sans text-sm font-semibold'
const answerBandClass = '-mx-3 rounded-xl ring-1 ring-inset'
const answerCalloutClass = cn(answerBandClass, 'px-3 py-3')
const answerListClass = 'flex flex-col gap-3'
const answerListItemClass = 'grid grid-cols-[2rem_minmax(0,1fr)] items-start gap-2'

/** Text the user selected inside the answer body, so the report can point at the wrong passage. */
function selectionWithin(container: HTMLElement | null) {
  const selection = window.getSelection()
  if (!container || !selection || selection.isCollapsed) return undefined
  if (!container.contains(selection.anchorNode)) return undefined
  return selection.toString().trim().slice(0, 2000) || undefined
}

const citationAnchor = (messageId: string, index: string | number) =>
  `${messageId}-cite-${index}`

const pendingCitationFlashes = new WeakMap<Element, () => void>()
const citationOrigins = new WeakMap<Element, HTMLAnchorElement>()

async function revealCitation(sourceId: string, origin?: HTMLAnchorElement) {
  const source = document.getElementById(sourceId)
  if (!source) return
  if (origin) citationOrigins.set(source, origin)

  const scrollArea = source.closest<HTMLElement>('[data-assistant-scroll]')
  if (scrollArea) pendingCitationFlashes.get(scrollArea)?.()
  for (const animation of (scrollArea ?? source).getAnimations({ subtree: true })) {
    if (animation.id === 'citation-flash') animation.cancel()
  }

  const reduceMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)'
  ).matches
  const details = source.querySelector('details')
  const previous = source.closest('section')?.querySelector('details[open]')
  if (details) details.open = true

  if (scrollArea && previous && previous !== details && !reduceMotion) {
    // The source below a closing excerpt moves until its disclosure transition finishes.
    let cancelled = false
    pendingCitationFlashes.set(scrollArea, () => { cancelled = true })
    await Promise.allSettled(
      previous.getAnimations({ subtree: true }).map((animation) => animation.finished)
    )
    if (cancelled) return
    pendingCitationFlashes.delete(scrollArea)
  }

  if (!source.isConnected) return
  window.location.hash = sourceId

  const flash = () => {
    if (!source.isConnected) return
    const tint = 'color-mix(in srgb, var(--color-accent) 9%, transparent)'
    source.animate(
      [
        { backgroundColor: tint },
        {
          backgroundColor: tint,
          offset: 0.45,
          easing: reduceMotion ? 'steps(1, end)' : 'ease-out',
        },
        { backgroundColor: 'transparent' },
      ],
      {
        id: 'citation-flash',
        duration: reduceMotion ? 950 : 1450,
      }
    )
  }

  if (!scrollArea) {
    flash()
    return
  }

  // Let the fragment update first, then align the source in the chat scroll area.
  const alignSource = () => {
    const inset = Number.parseFloat(getComputedStyle(source).scrollMarginTop)
    const offset =
      source.getBoundingClientRect().top - scrollArea.getBoundingClientRect().top
    scrollArea.scrollTo({
      top: scrollArea.scrollTop + offset - inset,
      behavior: reduceMotion ? 'instant' : 'smooth',
    })
  }

  if (reduceMotion) {
    window.requestAnimationFrame(() => {
      alignSource()
      flash()
    })
    return
  }

  const cancelWait = () => {
    window.clearTimeout(waitForScroll)
    window.cancelAnimationFrame(scrollFrame)
    scrollArea.removeEventListener('scrollend', finish)
    pendingCitationFlashes.delete(scrollArea)
  }
  const finish = () => {
    cancelWait()
    alignSource()
    flash()
  }
  const waitForScroll = window.setTimeout(finish, 700)
  const scrollFrame = window.requestAnimationFrame(alignSource)
  pendingCitationFlashes.set(scrollArea, cancelWait)
  scrollArea.addEventListener('scrollend', finish, { once: true })
}

const threePartAnswer =
  /^Dữ[ \t]+kiện[ \t]*:[ \t]*([\s\S]*?)^[ \t]*Căn[ \t]+cứ[ \t]*:[ \t]*([\s\S]*?)^[ \t]*Kết[ \t]+luận[ \t]*:[ \t]*([\s\S]*)/im

function CitationMarker({
  messageId,
  number,
  inline = false,
}: {
  messageId: string
  number: number
  inline?: boolean
}) {
  const sourceId = citationAnchor(messageId, number)

  return (
    <a
      href={`#${sourceId}`}
      onClick={(event) => {
        if (!event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
          event.preventDefault()
          void revealCitation(sourceId, event.currentTarget)
        }
      }}
      className={cn(
        'hover:bg-accent/15 focus-visible:outline-accent no-underline transition-colors focus-visible:outline-2',
        inline
          ? 'font-num bg-accent-soft text-accent-text mx-0.5 inline-block rounded px-1 align-super text-[0.6875rem] leading-4 font-semibold'
          : cn(referenceBadgeClass, 'mt-0.5 justify-self-start')
      )}
    >
      [{number}]
    </a>
  )
}

/* Link numbered citations in the answer to their source cards. */
function AnswerParagraph({
  content,
  message,
}: {
  content: string
  message: ChatMessage
}) {
  const parts = content.split(/\[(\d+)\]/)
  const known = message.citations?.length ?? 0
  return (
    <p className="text-text-strong text-[0.9375rem] leading-7 whitespace-pre-line [overflow-wrap:anywhere]">
      {parts.map((part, index) => {
        if (index % 2 === 0) return <Fragment key={index}>{part}</Fragment>
        const number = Number(part)
        if (number < 1 || number > known) return `[${part}]`
        return (
          <CitationMarker
            key={index}
            messageId={message.id}
            number={number}
            inline
          />
        )
      })}
    </p>
  )
}

function LegalBasis({
  content,
  message,
}: {
  content: string
  message: ChatMessage
}) {
  const markers = [...content.matchAll(/^[ \t]*\[(\d+)\][ \t]+/gm)]
  const citationCount = message.citations?.length ?? 0
  if (
    markers[0]?.index !== 0 ||
    markers.some(
      (marker) => Number(marker[1]) < 1 || Number(marker[1]) > citationCount
    )
  ) {
    return <AnswerParagraph content={content} message={message} />
  }

  return (
    <ul role="list" className={answerListClass}>
      {markers.map((marker, index) => (
        <li
          key={marker.index}
          className={answerListItemClass}
        >
          <CitationMarker
            messageId={message.id}
            number={Number(marker[1])}
          />
          <AnswerParagraph
            content={content
              .slice(marker.index + marker[0].length, markers[index + 1]?.index)
              .trim()}
            message={message}
          />
        </li>
      ))}
    </ul>
  )
}

function ClarificationText({ message }: { message: ChatMessage }) {
  const content = message.content.trim()
  const options = [...content.matchAll(/^[ \t]*\((\d+)\)[ \t]+/gm)]
  if (
    options.length < 2 ||
    options.some((option, index) => Number(option[1]) !== index + 1)
  ) {
    return <AnswerParagraph content={message.content} message={message} />
  }

  const intro = content.slice(0, options[0].index).trim()
  return (
    <div className="flex flex-col gap-4">
      {intro && <AnswerParagraph content={intro} message={message} />}
      <ol role="list" className={answerListClass}>
        {options.map((option, index) => (
          <li key={option.index} className={answerListItemClass}>
            <span className={cn(referenceBadgeClass, 'mt-0.5 justify-self-start')}>
              ({option[1]})
            </span>
            <AnswerParagraph
              content={content
                .slice(option.index + option[0].length, options[index + 1]?.index)
                .trim()}
              message={message}
            />
          </li>
        ))}
      </ol>
    </div>
  )
}

function AnswerText({ message }: { message: ChatMessage }) {
  const match = threePartAnswer.exec(message.content.trim())
  if (match?.index !== 0) {
    return message.answerStatus === 'NEED_CLARIFICATION' ? (
      <ClarificationText message={message} />
    ) : (
      <AnswerParagraph content={message.content} message={message} />
    )
  }

  const sections = [
    { title: 'Dữ kiện', content: match[1].trim() },
    { title: 'Căn cứ', content: match[2].trim(), legalBasis: true },
    { title: 'Kết luận', content: match[3].trim(), emphasized: true },
  ]
  if (sections.some(({ content }) => !content)) {
    return <AnswerParagraph content={message.content} message={message} />
  }

  return (
    <div className="flex flex-col gap-4">
      {sections.map(({ title, content, legalBasis, emphasized }) => (
        <section
          key={title}
          className={cn(
            answerSectionClass,
            emphasized
              ? cn(answerCalloutClass, 'bg-accent-soft/65 ring-accent/20')
              : 'border-border-subtle border-b pb-4'
          )}
        >
          <h3 className={cn(answerHeadingClass, emphasized && 'text-accent-text')}>
            {title}
          </h3>
          {legalBasis ? (
            <LegalBasis content={content} message={message} />
          ) : (
            <AnswerParagraph content={content} message={message} />
          )}
        </section>
      ))}
    </div>
  )
}

function Question({ message }: { message: ChatMessage }) {
  const { t } = useTranslation('aiAssistant')
  return (
    <section aria-label={t('transcript.question')} className="flex justify-end">
      <p className="border-accent/15 bg-accent-soft text-text-strong max-w-[88%] rounded-2xl rounded-br-md border px-4 py-2.5 text-sm leading-6 whitespace-pre-wrap [overflow-wrap:anywhere] sm:max-w-[82%] sm:text-[0.9375rem]">
        {message.content}
      </p>
    </section>
  )
}

function CitationSource({
  id,
  groupName,
  index,
  citation,
  children,
}: {
  id: string
  groupName: string
  index: number
  citation: Citation
  children?: ReactNode
}) {
  const { t } = useTranslation('aiAssistant')
  const title = citation.docNumber || citation.docTitle || citation.source
  const fullTitle = citation.docTitle || citation.source
  const location = [citation.article, citation.clause, citation.point]
    .filter(Boolean)
    .join(' · ')

  function returnToAnswer() {
    const source = document.getElementById(id)
    if (!source) return

    const scrollArea = source.closest('[data-assistant-scroll]')
    if (scrollArea) pendingCitationFlashes.get(scrollArea)?.()
    const answer = source.closest('article')
    const origin = citationOrigins.get(source)
    const hash = CSS.escape(`#${id}`)
    const target = origin?.isConnected
      ? origin
      : (answer?.querySelector<HTMLAnchorElement>(`a[href="${hash}"]`) ?? answer)

    target?.focus({ preventScroll: true })
    target?.scrollIntoView({
      block: target === answer ? 'start' : 'center',
      inline: 'nearest',
    })
  }

  return (
    <div id={id} className="relative scroll-mt-6">
      <details name={groupName} className="ai-citation-disclosure group/citation">
        <summary
          onClick={(event) => {
            if (event.currentTarget.closest('details')?.open) {
              const scrollArea = event.currentTarget.closest('[data-assistant-scroll]')
              if (scrollArea) pendingCitationFlashes.get(scrollArea)?.()
              return
            }
            event.preventDefault()
            void revealCitation(id)
          }}
          className={cn(
            'hover:bg-surface-muted focus-visible:outline-accent flex h-14 cursor-pointer list-none items-center gap-2 px-3 focus-visible:outline-2 focus-visible:-outline-offset-2 [&::-webkit-details-marker]:hidden',
            children && 'pr-12'
          )}
        >
          <span className="flex w-8 shrink-0">
            <span className={referenceBadgeClass}>[{index + 1}]</span>
          </span>
          <span className="min-w-0 flex-1">
            <span
              className="text-text-strong block truncate text-sm font-semibold"
              title={citation.source}
            >
              {title}
            </span>
            {location && (
              <span className="text-text-muted mt-0.5 block truncate text-xs">
                {location}
              </span>
            )}
          </span>
          <span className="text-text-muted grid size-8 shrink-0 place-items-center">
            <ChevronDown
              size={16}
              aria-hidden="true"
              className="transition-transform duration-260 ease-out group-open/citation:rotate-180 motion-reduce:transition-none"
            />
          </span>
        </summary>
        <div className="border-border-subtle bg-surface grid grid-cols-[2rem_minmax(0,1fr)] gap-2 border-t px-3 py-3 [&>*]:col-start-2">
          {(fullTitle !== title || !citation.docNumber) && (
            <p className="text-text-strong text-sm leading-snug font-medium [overflow-wrap:anywhere]">
              {fullTitle}
            </p>
          )}
          {citation.excerpt.trim() ? (
            <blockquote className="border-accent/35 text-text border-l-2 pl-3 text-sm leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere]">
              {citation.excerpt}
            </blockquote>
          ) : (
            <p className="text-text-muted text-sm">
              {t('transcript.noSourceExcerpt')}
            </p>
          )}
          <button
            type="button"
            onClick={returnToAnswer}
            className={cn(
              actionButtonClass,
              'text-accent-text hover:bg-accent-soft hover:text-accent-text justify-self-start px-2.5 text-xs font-semibold'
            )}
          >
            <ArrowUp size={14} aria-hidden="true" />
            {t('transcript.returnToAnswer')}
          </button>
        </div>
      </details>
      {children && <div className="absolute top-3 right-2">{children}</div>}
    </div>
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
  onCopy,
  onTransferDraft,
  onContactExpert,
  onOpenTaxContext,
  onReport,
  reported = false,
}: {
  message: ChatMessage
  isTransferring?: boolean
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
      aria-label={t('transcript.answer')}
      tabIndex={-1}
      className="bg-surface border-border min-w-0 scroll-mt-6 rounded-2xl border shadow-xs"
    >
      <header
        className={cn(
          'flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-4 pb-3',
          answerInsetClass
        )}
      >
        <div className="text-text-strong flex min-w-0 items-center gap-2.5 text-sm font-semibold">
          <span className="bg-accent-soft text-accent-text grid size-8 shrink-0 place-items-center rounded-lg">
            <Sparkles size={16} aria-hidden="true" />
          </span>
          <span>{t('transcript.assistantName')}</span>
        </div>
        <span
          className={cn(
            'inline-flex max-w-full items-center gap-1.5 rounded-full px-2.5 py-1 text-xs leading-snug font-medium [&>svg]:shrink-0',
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

      <div ref={body} className={cn('flex flex-col gap-4 pb-4', answerInsetClass)}>
        <AnswerText message={message} />

        {grounded ? (
          <section
            aria-labelledby={sourcesTitleId}
            className={answerSectionClass}
          >
            <h3 id={sourcesTitleId} className={answerHeadingClass}>
              {t('transcript.sources')}
            </h3>
            <MotionStagger
              className={cn(
                answerBandClass,
                'bg-sunken/60 ring-border-subtle divide-border-subtle flex flex-col divide-y overflow-hidden'
              )}
            >
              {citations.map((citation, index) => (
                <MotionReveal key={citation.id} preset="reveal">
                  <CitationSource
                    id={citationAnchor(message.id, index + 1)}
                    groupName={sourcesTitleId}
                    citation={citation}
                    index={index}
                  >
                    {onReport && (
                      <button
                        {...reportButtonProps}
                        onClick={() => report(index)}
                        aria-label={t('report.openCitation', {
                          index: index + 1,
                        })}
                        className={cn(iconButtonClass, 'min-h-8 w-8')}
                      >
                        <Flag size={16} aria-hidden="true" />
                      </button>
                    )}
                  </CitationSource>
                </MotionReveal>
              ))}
            </MotionStagger>
          </section>
        ) : !needsClarification ? (
          <p
            role="note"
            className={cn(
              answerCalloutClass,
              answerListItemClass,
              'bg-warning-soft text-warning ring-warning/20 text-sm leading-relaxed'
            )}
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

      {suggestedActions.length > 0 && (
        <div
          role="group"
          aria-label={t('transcript.suggestedActionsLabel')}
          className={cn('flex flex-wrap items-center gap-2 pb-4', answerInsetClass)}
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
                  'motion-interactive focus-visible:outline-accent inline-flex min-h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-left text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-50 [&>svg]:shrink-0',
                  isDraftAction
                    ? 'border-accent/40 bg-accent-soft text-accent-text hover:bg-accent/15'
                    : 'border-border bg-surface text-text-strong hover:bg-surface-muted'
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

      <footer
        className={cn(
          'border-border-subtle bg-sunken/40 flex items-center justify-between gap-2 rounded-b-2xl border-t py-1.5',
          answerInsetClass
        )}
      >
        <HelpTip label={t('transcript.disclaimerLabel')}>
          {t('transcript.disclaimer')}
        </HelpTip>
        <div className="flex flex-wrap items-center justify-end gap-1">
          <button
            type="button"
            onClick={() => onCopy(message.content)}
            aria-label={t('transcript.copy')}
            title={t('transcript.copy')}
            className={cn(actionButtonClass, 'min-w-9 px-2 text-xs font-medium')}
          >
            <Copy size={15} aria-hidden="true" />
            <span className="hidden sm:inline">{t('transcript.copy')}</span>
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
                className={cn(
                  actionButtonClass,
                  'text-accent-text hover:bg-accent-soft hover:text-accent-text px-2.5 text-xs font-semibold'
                )}
              >
                <FilePenLine size={14} aria-hidden="true" />
                {t('transcript.createDraft')}
              </button>
            )}
        </div>
      </footer>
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
    <div className={cn('bg-surface border-border flex items-center gap-3 rounded-2xl border py-3 shadow-xs', answerInsetClass)}>
      <span
        aria-hidden="true"
        className="bg-accent-soft flex h-8 shrink-0 items-center gap-1 rounded-lg px-2"
      >
        {[0, 150, 300].map((delay) => (
          <span
            key={delay}
            className="bg-accent block size-1.5 rounded-full motion-safe:animate-bounce"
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
      className="mx-auto flex w-full max-w-3xl flex-col gap-5 py-5 md:gap-6 md:py-7"
    >
      {messages.map((message) => (
        <MotionReveal key={message.id} preset="reveal">
          {message.role === 'user' ? (
            <Question message={message} />
          ) : (
            <Answer
              message={message}
              isTransferring={isTransferring}
              onCopy={onCopy}
              onTransferDraft={onTransferDraft}
              onContactExpert={onContactExpert}
              onOpenTaxContext={onOpenTaxContext}
              onReport={onReport}
              reported={reportedIds?.has(message.id)}
            />
          )}
        </MotionReveal>
      ))}
      {isSending && (
        <MotionReveal preset="fade">
          <Thinking activeStage={activeStage} />
        </MotionReveal>
      )}
    </div>
  )
}
