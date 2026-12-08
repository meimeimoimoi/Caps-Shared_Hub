import { useCallback, useId, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { ExtensionForm, ExtensionStatus } from './CaseExtension'
import { Link } from 'react-router-dom'
import { ArrowLeft, CircleX } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Toast } from '@/components/ui/feedback/toast'
import { Modal } from '@/components/ui/feedback/modal'
import { addDisputeStatement, reviewCaseActions } from '../api/reviewCaseApi'
import { useCaseError, useCaseRun, useLiveCase } from '../hooks/useReviewCases'
import { caseCode } from '../mapper'
import { caseText, evidenceOpen, fieldClass, useCaseFormat } from '../ui'
import { CaseAttachments } from './CaseAttachments'
import { CaseChat } from './CaseChat'
import { Countdown } from './CaseUi'
import { useFormatters } from '@/hooks/useFormatters'
import { RevisedContentView } from './RevisedContentView'
import { SettlementStatement } from './SettlementStatement'
import { useSettlementReason } from '../hooks/useSettlementReason'
import { fieldText } from './fieldText'
import { cn } from '@/lib/utils'

const MAX_TEXT = 4000
// Mirrors ReviewCase.MaxCitations / MaxCitationLength on the server
const MAX_CITATIONS = 20
const MAX_CITATION_LENGTH = 500
const ATTESTED_TASKS = ['T1', 'T2', 'T3'] as const
const CHAT_STATUSES = [
  'IN_REVIEW',
  'AWAITING_USER_INFORMATION',
  'AWAITING_ACCEPTANCE',
]
const UPLOAD_STATUSES = [...CHAT_STATUSES, 'DISPUTED']

/** A required text and one button; used for every action that needs the expert's words. */
// Expert-side deadlines turn amber within the last 24 hours
const DUE_SOON_MS = 24 * 60 * 60 * 1000

function TextAction({
  label,
  submit,
  busy,
  danger,
  onSubmit,
}: {
  label: string
  submit: string
  busy: boolean
  danger?: boolean
  onSubmit: (text: string) => void
}) {
  const id = useId()
  const [text, setText] = useState('')
  return (
    <form
      className="space-y-3"
      onSubmit={(e: FormEvent) => {
        e.preventDefault()
        if (text.trim()) onSubmit(text.trim())
      }}
    >
      <label
        htmlFor={id}
        className="text-fg-strong block text-sm font-semibold"
      >
        {label}
      </label>
      <textarea
        id={id}
        required
        rows={3}
        maxLength={MAX_TEXT}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className={cn(fieldClass, 'resize-y')}
      />
      <button
        type="submit"
        disabled={busy || !text.trim()}
        className={cn(
          'btn btn-press disabled:opacity-60',
          danger ? 'bg-danger text-paper hover:opacity-90' : 'btn-secondary'
        )}
      >
        {submit}
      </button>
    </form>
  )
}

function DeliverForm({
  busy,
  source,
  draft,
  onSaveDraft,
  onSubmit,
}: {
  busy: boolean
  /** The AI draft under review; its fields can be edited or removed. */
  source: Record<string, unknown> | null
  /** The revision the expert saved earlier, so edits survive leaving the page */
  draft: Record<string, unknown> | null
  onSaveDraft: (revised: Record<string, unknown> | null) => void
  onSubmit: (
    result: 'VERIFIED' | 'CANNOT_VERIFY',
    summary: string,
    reason: string | null,
    citations: string[],
    revised: Record<string, unknown> | null
  ) => void
}) {
  const { t } = useTranslation('reviewCase')
  const id = useId()
  const [result, setResult] = useState<'VERIFIED' | 'CANNOT_VERIFY'>('VERIFIED')
  const [summary, setSummary] = useState('')
  const [reason, setReason] = useState('')
  const [citeText, setCiteText] = useState('')
  // T1-T3 must be confirmed before delivery (attestation)
  const [checked, setChecked] = useState<string[]>([])
  const citations = citeText
    .split('\n')
    .map((c) => c.trim())
    .filter(Boolean)
  const [fields, setFields] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(source ?? {}).map(([k, v]) => [
        k,
        fieldText(draft && k in draft ? draft[k] : v),
      ])
    )
  )
  // A field missing from the saved draft was removed by the expert
  const [removed, setRemoved] = useState<string[]>(() =>
    draft ? Object.keys(source ?? {}).filter((k) => !(k in draft)) : []
  )
  const cannot = result === 'CANNOT_VERIFY'
  // A file the client uploaded has no AI draft (the server sends no source content), so T2 does not apply
  const tasks = ATTESTED_TASKS.filter((k) => k !== 'T2' || source)
  // What still blocks delivery, named by the field labels the expert sees
  const missing = [
    !summary.trim() && t('live.expert.summary'),
    cannot && !reason.trim() && t('live.expert.cannotVerifyReason'),
    ((!cannot && citations.length === 0) ||
      citations.length > MAX_CITATIONS ||
      citations.some((c) => c.length > MAX_CITATION_LENGTH)) &&
      t('live.expert.citations'),
    tasks.some((k) => !checked.includes(k)) &&
      t('live.expert.missingAttest', { count: tasks.length }),
  ].filter((x): x is string => Boolean(x))
  const ready = missing.length === 0
  const [tried, setTried] = useState(false)
  // Delivery goes through a confirmation step before it is sent
  const [confirming, setConfirming] = useState(false)
  // Fields that were not text go back as JSON when they still parse
  const revised = () =>
    source &&
    Object.fromEntries(
      Object.entries(fields)
        .filter(([k]) => !removed.includes(k))
        .map(([k, v]) => {
          if (typeof source[k] === 'string') return [k, v]
          try {
            return [k, JSON.parse(v)]
          } catch {
            return [k, v]
          }
        })
    )
  return (
    <form
      className="space-y-4"
      // The missing-fields line below replaces the browser's one-field-at-a-time bubbles
      noValidate
      onSubmit={(e) => {
        e.preventDefault()
        setTried(true)
        // Delivery goes through a confirmation step before it is sent
        if (ready) setConfirming(true)
      }}
    >
      <fieldset>
        <legend className="text-fg-strong text-sm font-semibold">
          {t('live.expert.result')}
        </legend>
        <div className="mt-2 flex flex-wrap gap-4 text-sm">
          {(['VERIFIED', 'CANNOT_VERIFY'] as const).map((v) => (
            <label key={v} className="flex items-center gap-2">
              <input
                type="radio"
                name={`${id}-result`}
                checked={result === v}
                onChange={() => setResult(v)}
                className="accent-ink size-4"
              />
              {t(`result.${v}`)}
            </label>
          ))}
        </div>
      </fieldset>
      {/* An empty source ({}) has nothing to edit: no heading without fields */}
      {source && Object.keys(fields).length > 0 && (
        <fieldset className="space-y-3">
          <legend className="text-fg-strong text-sm font-semibold">
            {t('live.expert.editFields')}
          </legend>
          {Object.keys(fields).map((key) => {
            const original = fieldText(source[key])
            const edited = !removed.includes(key) && fields[key] !== original
            return (
              <div key={key} className="space-y-1">
                <div className="flex flex-wrap items-center gap-x-2">
                  <label htmlFor={`${id}-f-${key}`} className="text-fg text-sm">
                    {key}
                  </label>
                  {edited && (
                    <>
                      <span className="text-accent-text text-caption font-semibold">
                        {t('live.expert.fieldChanged')}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setFields({ ...fields, [key]: original })
                        }
                        className="text-fg-muted hover:text-fg-strong text-caption underline underline-offset-2"
                      >
                        {t('live.expert.undo')}
                      </button>
                    </>
                  )}
                </div>
                <textarea
                  id={`${id}-f-${key}`}
                  rows={1}
                  disabled={removed.includes(key)}
                  value={fields[key]}
                  onChange={(e) =>
                    setFields({ ...fields, [key]: e.target.value })
                  }
                  className={cn(
                    fieldClass,
                    'field-sizing-content min-h-11 resize-y disabled:line-through disabled:opacity-60',
                    edited && 'border-accent'
                  )}
                />
                <label className="text-fg-muted flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={removed.includes(key)}
                    onChange={(e) =>
                      setRemoved(
                        e.target.checked
                          ? [...removed, key]
                          : removed.filter((r) => r !== key)
                      )
                    }
                    className="accent-ink size-4"
                  />
                  {t('live.expert.removeField')}
                </label>
              </div>
            )
          })}
        </fieldset>
      )}
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <label
            htmlFor={`${id}-summary`}
            className="text-fg-strong block text-sm font-semibold"
          >
            {t('live.expert.summary')}
          </label>
          <HelpTip label={t('live.expert.summaryHelpLabel')}>
            {t('live.expert.summaryHelp')}
          </HelpTip>
        </div>
        <textarea
          id={`${id}-summary`}
          required
          rows={6}
          maxLength={MAX_TEXT}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          className={cn(fieldClass, 'resize-y')}
        />
      </div>
      {cannot && (
        <div className="space-y-2">
          <label
            htmlFor={`${id}-reason`}
            className="text-fg-strong block text-sm font-semibold"
          >
            {t('live.expert.cannotVerifyReason')}
          </label>
          <textarea
            id={`${id}-reason`}
            required
            rows={3}
            maxLength={MAX_TEXT}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={cn(fieldClass, 'resize-y')}
          />
        </div>
      )}
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <label
            htmlFor={`${id}-citations`}
            className="text-fg-strong block text-sm font-semibold"
          >
            {t('live.expert.citations')}
          </label>
          <HelpTip label={t('live.expert.citationsHelpLabel')}>
            {t('live.expert.citationsHelp')}
          </HelpTip>
        </div>
        <textarea
          id={`${id}-citations`}
          required={!cannot}
          rows={3}
          value={citeText}
          onChange={(e) => setCiteText(e.target.value)}
          className={cn(fieldClass, 'resize-y')}
        />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-fg-strong text-sm font-semibold">
          {t('live.expert.attest')}
        </legend>
        {tasks.map((k) => (
          <label key={k} className="text-fg flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={checked.includes(k)}
              onChange={(e) =>
                setChecked(
                  e.target.checked
                    ? [...checked, k]
                    : checked.filter((c) => c !== k)
                )
              }
              className="accent-ink size-4"
            />
            {t(`tasks.${k}`)}
          </label>
        ))}
      </fieldset>
      {tried && missing.length > 0 && (
        <p role="alert" className="text-danger text-sm">
          {t('live.expert.missing', { items: missing.join(', ') })}
        </p>
      )}
      <div className="flex flex-wrap gap-3">
        {/* Always looks clickable: a greyed-out button read as "no button"; a click says what is missing */}
        <button
          type="submit"
          disabled={busy}
          className="btn btn-press btn-primary disabled:opacity-60"
        >
          {t('live.expert.deliver')}
        </button>
        {source && (
          <button
            type="button"
            disabled={busy}
            onClick={() => onSaveDraft(revised())}
            className="btn btn-press btn-secondary disabled:opacity-60"
          >
            {t('live.expert.saveDraft')}
          </button>
        )}
      </div>
      {confirming && (
        <Modal
          title={t('live.expert.confirmDeliver.title')}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button
                type="button"
                className="btn btn-press btn-secondary"
                onClick={() => setConfirming(false)}
              >
                {t('live.expert.confirmDeliver.back')}
              </button>
              <button
                type="button"
                disabled={busy}
                className="btn btn-press btn-primary disabled:opacity-60"
                onClick={() => {
                  setConfirming(false)
                  onSubmit(
                    result,
                    summary.trim(),
                    cannot ? reason.trim() : null,
                    citations,
                    revised()
                  )
                }}
              >
                {t('live.expert.deliver')}
              </button>
            </>
          }
        >
          <p className="text-fg-strong text-sm">
            {t('live.expert.confirmDeliver.body')}
          </p>
          <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
            <dt>{t('live.expert.result')}</dt>
            <dd className="font-semibold">{t(`result.${result}`)}</dd>
            {source && (
              <>
                <dt>{t('live.expert.confirmDeliver.edited')}</dt>
                <dd className="num font-semibold">
                  {
                    Object.keys(fields).filter(
                      (k) =>
                        removed.includes(k) ||
                        fields[k] !== fieldText(source[k])
                    ).length
                  }
                </dd>
              </>
            )}
            <dt>{t('live.expert.citations')}</dt>
            <dd className="num font-semibold">{citations.length}</dd>
          </dl>
        </Modal>
      )}
    </form>
  )
}

// Mirrors ReviewCase.MaxInfoRequests in the workflow service
const MAX_INFO_REQUESTS = 2

const Card = ({
  title,
  help,
  children,
}: {
  title: string
  help?: string
  children: React.ReactNode
}) => (
  <section className="paper space-y-4 rounded-xl border border-border-subtle p-5 shadow-none sm:p-6">
    <h2 className="inline-flex items-center gap-2 font-sans text-[17px] font-semibold">
      {title}
      {help && <HelpTip label={title}>{help}</HelpTip>}
    </h2>
    {children}
  </section>
)

/** The header timer stays above the case status; other steps can reuse the summary. */
function ExpertDeadline({ label, dueAt, onExpire, soonMs, compact = false }: { label: string; dueAt: string; onExpire?: () => void; soonMs?: number; compact?: boolean }) {
  const format = useFormatters()
  const { t } = useTranslation('reviewCase')
  return (
    <section aria-label={label} className={compact ? 'w-full space-y-2.5' : 'space-y-3 rounded-xl border border-border-subtle bg-paper p-4'}>
      <div className="flex w-full flex-col items-center justify-center gap-1.5 rounded-lg bg-[var(--ui-accent)] px-4 py-3 text-[var(--ui-on-accent)]">
        <span className="text-xs leading-relaxed font-medium">{t('countdown.remaining')}</span>
        <Countdown dueAt={dueAt} onExpire={onExpire} showSeconds soonMs={compact ? 0 : soonMs} className="shrink-0 whitespace-nowrap text-[22px] leading-tight font-semibold tabular-nums text-[var(--ui-on-accent)]!" />
      </div>
      {!compact && (
      <time dateTime={dueAt} className="flex items-center gap-2 text-xs tabular-nums text-fg-muted">
        <span>{format.timestamp(dueAt, 'Asia/Ho_Chi_Minh', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>
        <span aria-hidden="true">·</span>
        <span>{format.timestamp(dueAt, 'Asia/Ho_Chi_Minh', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>
      </time>
      )}
    </section>
  )
}

// Same as the server's reminder (ReviewCase.ReminderHours): from here the late rule turns into a warning
const URGENT_MS = 3 * 3_600_000

/** The expert's page of a real case. The client's name and contact details are never shown. */
export function ExpertLiveCase({
  caseId,
  returnTo,
  returnLabel,
}: {
  caseId: string
  returnTo: string
  returnLabel: string
}) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const tr = t as unknown as (key: string, options?: object) => string
  const f = useCaseFormat()
  const format = useFormatters()
  const settlementReason = useSettlementReason()
  const { dto, dispute, view, isPending, isFetching, notFound, refetch } =
    useLiveCase(caseId)
  // A decided dispute: rejected keeps the expert's share (green), upheld refunded the client from it (red)
  const disputeOutcome =
    dispute?.status === 'RESOLVED'
      ? (dispute.refundPct ?? 0) > 0
        ? ('upheld' as const)
        : ('rejected' as const)
      : null
  const { run, busy } = useCaseRun()
  const toMessage = useCaseError()
  const [toast, setToast] = useState<string | null>(null)
  const [declineOpen, setDeclineOpen] = useState(false)
  const [declineError, setDeclineError] = useState<string | null>(null)
  const [declineReason, setDeclineReason] = useState('')
  const declineReasonId = useId()
  // Failed actions stay on screen until dismissed or the next action succeeds
  const [actionError, setActionError] = useState<string | null>(null)
  const expire = useCallback(() => void refetch(), [refetch])

  if (isPending)
    return (
      <div
        role="status"
        aria-label={t('common:loading')}
        className="bg-sunken h-48 w-full rounded motion-safe:animate-pulse"
      />
    )
  if (!dto || !view)
    return (
      <div className="ep-empty">
        <h1>{t(notFound ? 'notFound.title' : 'errors.failed')}</h1>
        {!notFound && (
          <button type="button" className="ep-button mb-3" onClick={expire} disabled={isFetching}>
            {t('retry')}
          </button>
        )}
        <Link className="ep-link block" to={returnTo}>
          {returnLabel}
        </Link>
      </div>
    )

  const perform = (action: () => Promise<unknown>, success = t('live.expert.saved')) =>
    run(action, {
      onSuccess: () => {
        setActionError(null)
        setToast(success)
      },
      onError: (e) => setActionError(toMessage(e)),
    })
  const a = reviewCaseActions
  const open = dto.infoRequests?.find((q) => q.status === 'OPEN')
  const asked = dto.infoRequests?.length ?? 0
  // Whole hours past the delivery deadline, 0 when delivered on time
  const lateHours =
    dto.deliveredAt && dto.deliveryDeadline
      ? Math.max(
          0,
          Math.ceil(
            (new Date(dto.deliveredAt).getTime() -
              new Date(dto.deliveryDeadline).getTime()) /
              3_600_000
          )
        )
      : 0
  const canWithdraw =
    dto.status === 'IN_REVIEW' || dto.status === 'AWAITING_USER_INFORMATION'

  const lateRule =
    dto.expertTerms &&
    t('live.expert.lateRule', {
      hours: dto.expertTerms.latePenaltyHours,
      payout: f.money(dto.expertTerms.latePayout),
      cancel: dto.expertTerms.lateCancelHours,
    })
  const deliveryUrgent =
    !!view.due?.delivery &&
    new Date(view.due.delivery).getTime() - Date.now() < URGENT_MS

  const headerDeadline = view.due?.response
    ? { at: view.due.response, label: t('live.expert.responseDue') }
    : view.due?.delivery
      ? { at: view.due.delivery, label: t('panel.IN_REVIEW.due') }
      : view.due?.acceptance
        ? { at: view.due.acceptance, label: t('panel.AWAITING_ACCEPTANCE.due') }
        : null
  const descriptionLines = dto.problemDescription.split('\n')
  const requestBody = descriptionLines.length > 1 && descriptionLines[0].trim() === view.title
    ? descriptionLines.slice(1).join('\n').trim() || dto.problemDescription
    : dto.problemDescription

  return (
    <div className="ep-live-case mx-auto max-w-[1360px] text-sm [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans [&_.paper]:rounded-xl [&_.paper]:shadow-none [&_.eyebrow]:text-[13px] [&_.eyebrow]:font-semibold [&_.eyebrow]:normal-case [&_.eyebrow]:tracking-normal">
      <Link
        to={returnTo}
        className="text-fg-muted mb-5 inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {returnLabel}
      </Link>
      <header className="mb-6 grid items-center gap-6 rounded-xl border border-border-subtle bg-paper p-5 md:grid-cols-[minmax(0,1fr)_210px] md:gap-8 md:p-6">
        <div className="min-w-0">
          <h1 className="font-sans text-[25px] leading-[1.4] font-semibold break-words max-sm:text-[22px]">{view.title}</h1>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px]">
            <span className="rounded-md bg-sunken px-2 py-1 font-medium tabular-nums">{caseCode(dto.id)}</span>
            <span className="text-fg-muted">{t('meta.fee')} <strong className="ml-1.5 font-semibold text-fg-strong tabular-nums">{f.money(dto.fee)}</strong></span>
            {headerDeadline && <span className="inline-flex items-center gap-2 border-l border-border-subtle pl-5 text-fg-muted">
              <time dateTime={headerDeadline.at} title={headerDeadline.label} className="inline-flex items-center gap-2 tabular-nums">
                <span>{format.timestamp(headerDeadline.at, 'Asia/Ho_Chi_Minh', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span><span aria-hidden="true">·</span><span>{format.timestamp(headerDeadline.at, 'Asia/Ho_Chi_Minh', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })}</span>
              </time>
            </span>}
        <span className={cn('ep-status shrink-0 normal-case! tracking-normal! before:hidden!', dto.status === 'PENDING_EXPERT_RESPONSE' ? 'ep-status-accent' : dto.status === 'IN_REVIEW' ? 'ep-status-info' : dto.status === 'DISPUTED' ? 'ep-status-danger' : dto.status === 'AWAITING_USER_INFORMATION' ? 'ep-status-paused' : 'ep-status-neutral')}>
          {tr(`live.expert.status.${dto.status}`)}
        </span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col items-start gap-3 border-t border-border-subtle pt-5 md:border-t-0 md:border-l md:pt-0 md:pl-6">
          {headerDeadline && <ExpertDeadline compact label={headerDeadline.label} dueAt={headerDeadline.at} onExpire={expire} />}

        </div>
      </header>
      {actionError && (
        <div
          role="alert"
          className="border-danger bg-danger-soft text-danger mb-6 flex items-start justify-between gap-4 rounded border px-4 py-3 text-sm"
        >
          <p>
            <span className="font-semibold">{t('live.expert.actionFailed')}</span>{' '}
            {actionError}
          </p>
          <button
            type="button"
            onClick={() => setActionError(null)}
            className="shrink-0 font-semibold underline underline-offset-2"
          >
            {t('live.expert.dismissError')}
          </button>
        </div>
      )}

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_19rem] xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="min-w-0 space-y-6">
          <Card title={t('live.expert.request')}>
            <p className="text-fg-strong max-w-[65ch] break-words whitespace-pre-wrap">
              {requestBody}
            </p>
            {dto.expectedOutcome && (
              <div>
                <h3 className="eyebrow font-sans">{t('live.expected')}</h3>
                <p className="text-fg-strong mt-1 max-w-[65ch] break-words whitespace-pre-wrap">
                  {dto.expectedOutcome}
                </p>
              </div>
            )}
          </Card>
          <div className="[&_h2]:text-[17px] [&_h2]:font-semibold">
          <CaseAttachments
            presentation="review"
            caseId={caseId}
            until={dispute?.openedAt}
            canUpload={UPLOAD_STATUSES.includes(dto.status) && dto.status !== 'DISPUTED'}
            canRemove={UPLOAD_STATUSES.includes(dto.status) && dto.status !== 'DISPUTED'}
            removeUntilDelivery={
              dto.status === 'IN_REVIEW' || dto.status === 'AWAITING_USER_INFORMATION'
            }
            requesterUserId={dto.requesterUserId}
            // A draft written in the app has content and no file; an unnamed upload keeps the generic button
            sourceFileName={dto.sourceContent ? null : (dto.sourceFileName ?? undefined)}
          />
          </div>

          {dto.status === 'IN_REVIEW' && (
            <Card
              title={t('live.expert.deliverTitle')}
              // Far from the deadline the late rule is reference only; close to it, it becomes the warning below
              help={lateRule && !deliveryUrgent ? lateRule : undefined}
            >
              {lateRule && deliveryUrgent && (
                <p className="para-check text-warning text-sm">{lateRule}</p>
              )}
              <DeliverForm
                busy={busy}
                source={dto.sourceContent}
                draft={dto.revisedContent}
                onSaveDraft={(revisedContent) =>
                  perform(
                    () => a.saveRevision(caseId, revisedContent),
                    t('live.expert.draftSaved')
                  )
                }
                onSubmit={(
                  result,
                  summary,
                  cannotVerifyReason,
                  citations,
                  revisedContent
                ) =>
                  perform(
                    () =>
                      a.deliver(caseId, {
                        result,
                        summary,
                        cannotVerifyReason,
                        citations,
                        // The form only submits once T1-T3 are all ticked
                        attested: true,
                        revisedContent,
                      }),
                    t('live.expert.deliveredFeedback')
                  )
                }
              />
            </Card>
          )}

          {/* Right under the delivery form: it is what the client receives with the result */}
          {dto.sourceContent && dto.revisedContent && (
            <RevisedContentView
              source={dto.sourceContent}
              revised={dto.revisedContent}
            />
          )}

          {dto.status === 'IN_REVIEW' && !dto.extension && (
            <Card title={t('extension.title')}>
              <ExtensionForm
                busy={busy}
                onSubmit={(days, reason) =>
                  perform(
                    () => a.requestExtension(caseId, days, reason),
                    t('extension.requestedFeedback')
                  )
                }
              />
            </Card>
          )}

          {dto.extension && (
            <Card title={t('extension.title')}>
              <ExtensionStatus extension={dto.extension} />
            </Card>
          )}

          {dto.status === 'IN_REVIEW' && asked < MAX_INFO_REQUESTS && (
            <Card title={t('live.expert.askTitle')}>
              <p className="text-fg text-sm">
                {t('live.expert.askLeft', {
                  left: MAX_INFO_REQUESTS - asked,
                  max: MAX_INFO_REQUESTS,
                })}
              </p>
              <TextAction
                label={t('live.expert.askLabel')}
                submit={t('live.expert.ask')}
                busy={busy}
                onSubmit={(m) => perform(() => a.requestInformation(caseId, m))}
              />
            </Card>
          )}

          {open && (
            <Card title={t('live.expert.waitingTitle')}>
              <p className="text-fg-strong break-words whitespace-pre-wrap">
                {open.message}
              </p>
              <ExpertDeadline
                label={t('panel.AWAITING_USER_INFORMATION.due')}
                dueAt={open.dueAt}
                onExpire={expire}
              />
              <p className="text-fg text-sm">{t('live.expert.deliveryPaused')}</p>
            </Card>
          )}

          {dto.infoRequests?.some((q) => q.response) && (
            <Card title={t('live.expert.answers')}>
              <ul className="space-y-4">
                {dto.infoRequests
                  .filter((q) => q.response)
                  .map((q) => (
                    <li key={q.id}>
                      <div className="mnote mnote-edit !text-base">
                        <span className="mnote-label text-accent-text !text-sm">
                          {t('live.expert.asked')}
                        </span>
                        <span className="text-fg-strong font-semibold break-words">
                          {q.message}
                        </span>
                      </div>
                      <p className="text-fg-strong mt-3 break-words whitespace-pre-wrap">
                        {q.response}
                      </p>
                    </li>
                  ))}
              </ul>
            </Card>
          )}

          {dto.reviewSummary && (
            <Card title={t('result.title')}>
              <p className="text-fg-strong font-semibold">
                {t(`result.${dto.result ?? 'VERIFIED'}`)}
              </p>
              {dto.deliveredAt && (
                <p className="text-fg text-sm">
                  {lateHours > 0
                    ? t('live.expert.deliveredLate', {
                        time: f.at(dto.deliveredAt),
                        hours: lateHours,
                      })
                    : t('live.expert.deliveredOnTime', {
                        time: f.at(dto.deliveredAt),
                      })}
                </p>
              )}
              <p className="text-fg-strong break-words whitespace-pre-wrap">
                {dto.reviewSummary}
              </p>
              {dto.cannotVerifyReason && (
                <p className="text-fg break-words whitespace-pre-wrap">
                  {dto.cannotVerifyReason}
                </p>
              )}
              {dto.citations?.length > 0 && (
                <ol className="text-fg list-decimal space-y-1 pl-5 text-sm">
                  {dto.citations.map((c, i) => (
                    <li key={i} className="break-words">
                      {c}
                    </li>
                  ))}
                </ol>
              )}
            </Card>
          )}

          {dispute && (
            <Card
              title={t(disputeOutcome ? 'panel.RESOLVED.title' : 'panel.DISPUTED.title')}
            >
              <p className="text-fg-strong font-semibold">
                {caseText(`dialogs.report.issues.${dispute.reason}`) ??
                  dispute.reason}
              </p>
              <p className="text-fg-strong break-words whitespace-pre-wrap">
                {dispute.description}
              </p>
              {dispute.expertStatement ? (
                <div>
                  <h3 className="eyebrow font-sans">
                    {t('live.expert.statement')}
                  </h3>
                  <p className="text-fg-strong mt-1 break-words whitespace-pre-wrap">
                    {dispute.expertStatement}
                  </p>
                </div>
              ) : (
                dto.status === 'DISPUTED' &&
                (new Date(dispute.statementDueBy).getTime() > Date.now() ? (
                  <>
                    <ExpertDeadline
                      label={t('live.expert.statementDue')}
                soonMs={DUE_SOON_MS}
                      dueAt={dispute.statementDueBy}
                      onExpire={expire}
                    />
                    <TextAction
                      label={t('live.expert.statement')}
                      submit={t('live.expert.sendStatement')}
                      busy={busy}
                      onSubmit={(m) =>
                        perform(() => addDisputeStatement(caseId, m))
                      }
                    />
                  </>
                ) : (
                  <p className="text-fg-muted mt-3 text-sm">
                    {t('live.expert.statementClosed')}
                  </p>
                ))
              )}
              {dto.status === 'DISPUTED' && (
                <p className="text-fg-muted text-sm">
                  {new Date(dispute.decideBy).getTime() < Date.now()
                    ? t('live.expert.decisionLate')
                    : t(dispute.extended ? 'panel.DISPUTED.decideByExtended' : 'panel.DISPUTED.decideBy', {
                        at: f.at(dispute.decideBy),
                      })}
                </p>
              )}
              {/* Evidence sits under the dispute, apart from the files of the review itself */}
              <CaseAttachments
                bare
                caseId={caseId}
                since={dispute.openedAt}
                requesterUserId={dto.requesterUserId}
                canUpload={dto.status === 'DISPUTED' && evidenceOpen(dispute)}
                uploadLabel={t('live.files.evidence.add')}
              />
              {dto.status === 'DISPUTED' && !evidenceOpen(dispute) && (
                <p className="text-fg-muted text-sm">{t('live.files.evidence.closed')}</p>
              )}
              {disputeOutcome && (
                // Labelled like the statement above, so the decision is not read as one more remark
                <div>
                  <h3 className="eyebrow font-sans">{t('live.expert.decision')}</h3>
                  <p
                    className={cn(
                      'mt-1 font-semibold',
                      disputeOutcome === 'rejected' ? 'text-success' : 'text-danger'
                    )}
                  >
                    {t(`settlement.dispute.${disputeOutcome}`)}
                  </p>
                  {dispute.resolutionNote && (
                    <p className="text-fg mt-1 break-words whitespace-pre-wrap">
                      <span className="text-fg-muted">{t('panel.RESOLVED.reason')}: </span>
                      {dispute.resolutionNote}
                    </p>
                  )}
                </div>
              )}
            </Card>
          )}

          {canWithdraw && (
            <details className="paper p-6">
              <summary className="text-danger cursor-pointer font-semibold">
                {t('live.expert.withdraw')}
              </summary>
              <p className="text-fg-muted mt-3 text-sm">
                {t('live.expert.withdrawHint')}
              </p>
              <div className="mt-3">
                <TextAction
                  label={t('live.expert.withdrawReason')}
                  submit={t('live.expert.withdraw')}
                  busy={busy}
                  danger
                  onSubmit={(r) => perform(() => a.expertWithdraw(caseId, r))}
                />
              </div>
            </details>
          )}
        </div>

        {/* Chat sits beside the work instead of below every form, so the client's messages stay in view */}
        <aside className="min-w-0 space-y-6">
          {dto.status === 'PENDING_EXPERT_RESPONSE' && (
            <Card title={t('live.expert.decisionTitle')}>
              {dto.expertTerms && (
                <dl className="border-b border-border-subtle pb-5">
                  <dt className="text-xs font-medium text-fg-muted">{t('live.expert.payoutLabel')}</dt>
                  <dd className="mt-2 text-[24px] leading-tight font-semibold text-fg-strong tabular-nums">{f.money(dto.expertTerms.payout)}</dd>
                </dl>
              )}
              <div className="grid gap-2.5 pt-1">
                <button type="button" disabled={busy} onClick={() => perform(() => a.accept(caseId), t('live.expert.acceptedFeedback'))} className="btn btn-press btn-primary min-h-11 w-full shadow-none! disabled:opacity-60">
                  {t('live.expert.accept')}
                </button>
                <button type="button" disabled={busy} onClick={() => { setDeclineError(null); setDeclineReason(''); setDeclineOpen(true) }} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-lg border-0 bg-danger-soft px-4 text-sm font-semibold text-danger outline-none shadow-none transition-colors hover:bg-danger/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:opacity-60">
                  <CircleX size={16} aria-hidden="true" />
                  {t('live.expert.decline')}
                </button>
              </div>
            </Card>
          )}

          {CHAT_STATUSES.includes(dto.status) && (
            <CaseChat caseId={caseId} role="EXPERT" />
          )}
          {dto.settlement && (
            <section className="paper p-5 text-sm">
              <h2 className="eyebrow font-sans">{t('settlement.title')}</h2>
              <dl className="mt-3 space-y-2">
                <div className="flex justify-between gap-4">
                  <dt className="text-fg-muted">{t('settlement.expert')}</dt>
                  <dd
                    className={cn(
                      'num font-semibold',
                      disputeOutcome === 'rejected'
                        ? 'text-success'
                        : disputeOutcome === 'upheld'
                          ? 'text-danger'
                          : 'text-fg-strong'
                    )}
                  >
                    {f.money(dto.settlement.expertAmount ?? 0)}
                  </dd>
                </div>
              </dl>
              <p className="text-fg-muted mt-2 text-xs">{settlementReason(dto.settlement.refundReason)}</p>
              {/* The colour alone does not say why; one line names the decision */}
              {disputeOutcome && (
                <p
                  className={cn(
                    'mt-2 text-xs',
                    disputeOutcome === 'rejected' ? 'text-success' : 'text-danger'
                  )}
                >
                  {t(`settlement.dispute.${disputeOutcome}`)}
                </p>
              )}
              <SettlementStatement
                role="EXPERT"
                code={caseCode(dto.id)}
                serviceName={view.serviceName}
                fee={dto.fee}
                paidAt={dto.paidAt}
                settlement={dto.settlement}
              />
            </section>
          )}

        </aside>
      </div>
      {declineOpen && (
        <Modal
          title={t('live.expert.decline')}
          titleAddon={<HelpTip label={t('live.expert.decline')}>{t('live.expert.declineEffect')}</HelpTip>}
          onClose={() => setDeclineOpen(false)}
          preventClose={busy}
          bodyClassName="space-y-5"
          onSubmit={() => {
            if (!declineReason.trim() || busy) return
            setDeclineError(null)
            run(() => a.decline(caseId, declineReason.trim()), {
              onSuccess: () => { setDeclineOpen(false); setActionError(null); setToast(t('live.expert.declinedFeedback')) },
              onError: (error) => setDeclineError(toMessage(error)),
            })
          }}
          footer={<>
            <button type="submit" disabled={busy || !declineReason.trim()} aria-busy={busy} className="btn min-w-44 bg-danger text-white hover:enabled:opacity-90 disabled:cursor-not-allowed disabled:opacity-50">{t('live.expert.decline')}</button>
          </>}
        >
          {declineError && <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">{declineError}</p>}
          <div className="space-y-2">
            <label htmlFor={declineReasonId} className="block text-sm font-semibold text-fg-strong">{t('live.expert.declineReason')} <span aria-hidden="true" className="text-danger">*</span></label>
            <textarea id={declineReasonId} required rows={4} maxLength={MAX_TEXT} value={declineReason} disabled={busy} onChange={(event) => setDeclineReason(event.target.value)} className="w-full resize-y rounded-lg border border-border-control bg-paper px-3 py-3 text-sm text-fg-strong outline-none focus:border-accent focus-visible:ring-2 focus-visible:ring-accent/20 disabled:opacity-60" />
            <div aria-hidden="true" className="text-right text-xs text-fg-muted tabular-nums">{declineReason.length}/{MAX_TEXT}</div>
          </div>
        </Modal>
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </div>
  )
}
