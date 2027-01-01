import { Toast } from '@/components/ui/feedback/toast'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Info,
  LoaderCircle,
  CircleCheck,
  CalendarPlus,
  Gavel,
} from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { cn } from '@/lib/utils'
import { formatVnd } from '@/lib/format-money'
import { StatusBadge } from '@/components/ui/display/status-badge'
import type { DisputeSplit } from '../types'
import {
  DISPUTE_ESCALATION_DAYS,
  DISPUTE_OUTCOME,
  type DisputeOutcome,
} from '../constants'

// Same minimum as other audited admin decisions; the reason goes to both parties
const MIN_REASON_LENGTH = 10

interface DisputeDecisionProps {
  hoursLeft: number
  /** 48 hours, or 96 once escalated */
  slaHours: number
  decided: boolean
  escalated: boolean
  /** Set while the expert can still explain and has not: the decision waits until then */
  awaitingStatementUntil?: string
  /** Fee held for the case (VND) and the platform fee frozen at booking; shown as amounts when known */
  fee?: number
  platformFeePct?: number
  /** What each decision pays, from the server (ReviewCase.DisputeSplit); no amounts are shown without them */
  ifUpheld?: DisputeSplit
  ifRejected?: DisputeSplit
  /** Rejects when the server refuses; the error stays on the card */
  onDecide: (outcome: DisputeOutcome, reason: string) => Promise<unknown>
  /** Extends the decision deadline once; the reason is stored with who and when */
  onEscalate: (reason: string) => Promise<unknown>
}

/* Arbitration card: pick an outcome and a reason, then confirm; the decision moves escrow money
 * and cannot be taken back, so it is restated in a dialog before it is sent */
export function DisputeDecision({
  hoursLeft,
  slaHours,
  decided,
  escalated,
  awaitingStatementUntil,
  fee,
  platformFeePct,
  ifUpheld,
  ifRejected,
  onDecide,
  onEscalate,
}: DisputeDecisionProps) {
  const { t } = useTranslation(['admin', 'common'])
  const [outcome, setOutcome] = useState<DisputeOutcome>()
  const [reason, setReason] = useState('')
  const [extendReason, setExtendReason] = useState('')
  const [extendTouched, setExtendTouched] = useState(false)
  const extensionInvalid =
    extendTouched && extendReason.trim().length < MIN_REASON_LENGTH
  const [confirming, setConfirming] = useState<'decide' | 'escalate' | null>(
    null
  )
  const [pending, setPending] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const run = async () => {
    if (!confirming || pending) return
    setPending(true)
    setError(null)
    try {
      if (confirming === 'decide' && outcome) await onDecide(outcome, reason)
      else if (confirming === 'escalate') await onEscalate(extendReason.trim())
    } catch {
      setActionError(
        confirming === 'decide'
          ? t('disputes.decision.failed')
          : t('disputes.escalation.failed')
      )
    } finally {
      setPending(false)
      setConfirming(null)
    }
  }

  const allocation =
    outcome === 'RESOLVE_REFUND_USER'
      ? ifUpheld
      : outcome === 'RESOLVE_PAY_EXPERT'
        ? ifRejected
        : undefined
  const feeSummary = fee != null && (
    <dl className="bg-sunken mt-4 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl p-3">
      <div>
        <dt className="text-fg-muted text-sm">{t('disputes.meta.fee')}</dt>
        <dd className="text-fg-strong mt-1 text-xl font-semibold [overflow-wrap:anywhere] tabular-nums">
          {formatVnd(fee)}
        </dd>
      </div>
      {platformFeePct != null && (
        <div className="border-border-subtle border-l pl-3 text-right">
          <dt className="text-fg-muted text-xs">
            {t('disputes.meta.platformFee')}
          </dt>
          <dd className="text-fg-strong mt-1 text-sm font-semibold">
            {platformFeePct}%
          </dd>
        </div>
      )}
    </dl>
  )

  if (decided)
    return (
      <section className="p-5 md:p-6">
        <div className="text-success flex items-center gap-3">
          <CircleCheck size={22} aria-hidden="true" />
          <h2 className="text-lg font-semibold">
            {t('disputes.decision.done')}
          </h2>
        </div>
        {feeSummary}
      </section>
    )

  return (
    <form
      className="min-w-0 p-5"
      // Native validation handles required fields before confirmation.
      onSubmit={(e) => {
        e.preventDefault()
        if (reason.trim().length < MIN_REASON_LENGTH) {
          setError(
            t('disputes.decision.reasonMin', { count: MIN_REASON_LENGTH })
          )
          return
        }
        setError(null)
        if (outcome) setConfirming('decide')
      }}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Gavel size={19} className="text-accent-text shrink-0" aria-hidden />
          <h2 className="text-lg font-semibold">
            {t('disputes.decision.title')}
          </h2>
          <HelpTip label={t('disputes.decision.lockedTitle')}>
            {t('disputes.decision.lockedBody')}
          </HelpTip>
        </div>
        <StatusBadge
          className="text-xs font-medium"
          status={{
            // "0 of 48 hours left" reads as a glitch once the deadline has passed
            label:
              hoursLeft === 0
                ? t('disputes.filters.sla.overdue')
                : t('disputes.decision.timeLeft', {
                    left: hoursLeft,
                    total: slaHours,
                  }),
            tone:
              hoursLeft <= 12 ? 'danger' : hoursLeft <= 24 ? 'warning' : 'info',
          }}
        />
      </div>

      {feeSummary}
      {awaitingStatementUntil && !decided && (
        <p
          role="status"
          className="bg-info-soft text-info rounded-control mt-5 flex items-start gap-3 p-4 text-sm leading-relaxed"
        >
          <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
          {t('disputes.decision.awaitingStatement', {
            time: new Date(awaitingStatementUntil).toLocaleString('vi-VN', {
              hour: '2-digit',
              minute: '2-digit',
              day: '2-digit',
              month: '2-digit',
            }),
          })}
        </p>
      )}
      {!awaitingStatementUntil && (
        <fieldset disabled={pending} className="mt-5 min-w-0">
          <legend className="text-fg-strong text-sm font-semibold">
            {t('disputes.decision.outcome')}{' '}
            <RequiredMark />
          </legend>
          <div className="mt-2 space-y-2">
            {Object.entries(DISPUTE_OUTCOME).map(([key, option]) => (
              <div
                key={key}
                className={cn(
                  'has-focus-visible:ring-accent/40 relative rounded-xl border transition-colors has-focus-visible:ring-2',
                  outcome === key
                    ? 'border-accent bg-accent-soft'
                    : 'border-border hover:border-accent/60'
                )}
              >
                <label className="flex cursor-pointer items-start gap-3 p-3 text-sm has-disabled:cursor-not-allowed">
                  <input
                    type="radio"
                    name="outcome"
                    value={key}
                    required
                    checked={outcome === key}
                    onChange={() => setOutcome(key as DisputeOutcome)}
                    className="bg-paper border-border-control checked:border-accent mt-0.5 size-4 shrink-0 appearance-none rounded-full border outline-none! checked:border-[5px]"
                  />
                  <span className="min-w-0">
                    <span className="text-fg-strong block pr-7 font-semibold">
                      {t(option.label)}
                    </span>
                    <span className="text-fg-muted mt-1 block text-xs leading-relaxed">
                      {t(option.split)}
                    </span>
                  </span>
                </label>
                <div className="absolute top-2 right-2">
                  <HelpTip label={t(option.label)}>{t(option.hint)}</HelpTip>
                </div>
              </div>
            ))}
          </div>
          {allocation && (
            <section
              className="border-border-subtle mt-4 border-b pb-4"
              aria-live="polite"
            >
              <h3 className="text-sm font-semibold">
                {t('disputes.ui.previewAllocation')}
              </h3>
              <dl className="mt-2 space-y-1.5 text-xs">
                {(
                  [
                    ['escrow.drawer.toClient', allocation.client],
                    ['escrow.drawer.toExpert', allocation.expert],
                    ['escrow.drawer.toPlatform', allocation.platform],
                  ] as const
                ).map(([label, amount]) => (
                  <div
                    key={label}
                    className="flex flex-wrap justify-between gap-1"
                  >
                    <dt className="text-fg-muted">{t(label)}</dt>
                    <dd className="text-fg-strong font-semibold tabular-nums">
                      {formatVnd(amount)}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          <div className="mt-4 flex items-center gap-1 text-sm">
            <label htmlFor="dispute-reason" className="font-semibold">
              {t('disputes.ui.reason')}{' '}
              <RequiredMark />
            </label>
            <HelpTip label={t('disputes.ui.reason')}>
              {t('disputes.decision.reason')}
            </HelpTip>
          </div>
          <textarea
            id="dispute-reason"
            required
            rows={3}
            maxLength={4000}
            value={reason}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? 'dispute-reason-error' : 'dispute-reason-hint'}
            placeholder={t('disputes.decision.placeholder')}
            onChange={(e) => { setReason(e.target.value); setError(null) }}
            className="border-border focus:border-accent focus:ring-accent/15 bg-paper placeholder:text-fg-muted mt-2 block w-full resize-y rounded-xl border p-3 text-sm outline-none! focus:ring-2"
          />
          {error && <p id="dispute-reason-error" role="alert" className="text-danger text-sm">{error}</p>}
          <div
            id="dispute-reason-hint"
            className="text-fg-muted mt-2 flex flex-wrap justify-between gap-1 text-xs"
          >
            <span>
              {t('disputes.decision.minimum', { count: MIN_REASON_LENGTH })}
            </span>
            <span className="tabular-nums">{reason.length}/4000</span>
          </div>
          <button
            type="submit"
            disabled={
              pending || !outcome || reason.trim().length < MIN_REASON_LENGTH
            }
            aria-busy={pending}
            className="btn btn-press btn-primary mt-4 w-full"
          >
            {t('disputes.decision.review')}
          </button>
        </fieldset>
      )}

      {actionError && <Toast message={{ tone: 'error', text: actionError }} onDone={() => setActionError(null)} />}

      {/* One more decision window, once, with a reason; it hands the dispute to no one.
          Kept below the decision so the card has one primary path */}
      {!decided && (
        <div className="border-border-subtle mt-5 border-t pt-4 text-sm">
          {escalated ? (
            <p>{t('disputes.escalation.done')}</p>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setExtendTouched(false)
                  setConfirming('escalate')
                }}
                className="btn btn-press btn-secondary action-hover flex-1"
              >
                {t('disputes.escalation.action')}
              </button>
              <HelpTip label={t('disputes.escalation.action')}>
                {t('disputes.escalation.hint', {
                  days: DISPUTE_ESCALATION_DAYS,
                })}
              </HelpTip>
            </div>
          )}
        </div>
      )}

      {confirming && (
        <Modal
          title={
            confirming === 'decide'
              ? t('disputes.ui.confirmDecision')
              : t('disputes.escalation.action')
          }
          titleAddon={
            confirming === 'escalate' ? (
              <HelpTip label={t('disputes.escalation.action')}>
                {t('disputes.escalation.confirmBody', {
                  days: DISPUTE_ESCALATION_DAYS,
                })}
              </HelpTip>
            ) : undefined
          }
          onClose={() => setConfirming(null)}
          preventClose={pending}
          footer={
            <>
              <button
                type="button"
                autoFocus={confirming === 'decide'}
                disabled={pending}
                onClick={() => setConfirming(null)}
                className="btn btn-press btn-secondary action-hover"
              >
                {t('common:actions.cancel')}
              </button>
              <button
                type="button"
                disabled={
                  pending ||
                  (confirming === 'escalate' &&
                    extendReason.trim().length < MIN_REASON_LENGTH)
                }
                onClick={() => void run()}
                aria-busy={pending}
                className={`btn btn-press ${confirming === 'decide' ? 'btn-danger' : 'btn-primary'}`}
              >
                {pending && (
                  <LoaderCircle
                    size={16}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                )}
                {confirming === 'decide'
                  ? t('disputes.decision.submit')
                  : t('disputes.escalation.action')}
              </button>
            </>
          }
        >
          {confirming === 'escalate' && (
            <div className="mt-5 space-y-5">
              <div className="bg-sunken/50 border-border-subtle rounded-control border p-4">
                <div className="flex flex-wrap items-center gap-3">
                  <CalendarPlus
                    size={21}
                    className="text-accent-text shrink-0"
                    aria-hidden="true"
                  />
                  <p className="text-fg-strong text-sm font-semibold">
                    {t('disputes.ui.extensionDays', {
                      days: DISPUTE_ESCALATION_DAYS,
                    })}
                  </p>
                  <span className="bg-accent-soft text-accent-text rounded-control px-2 py-1 text-xs font-semibold">
                    {t('disputes.ui.extensionOnce')}
                  </span>
                </div>
                <p className="text-fg mt-3 text-sm leading-relaxed">
                  {t('disputes.ui.extensionNotify')}
                </p>
              </div>
              <div>
                <div className="mb-2 flex items-center gap-2">
                  <label
                    htmlFor="dispute-extension-reason"
                    className="text-fg-strong text-sm font-semibold"
                  >
                    <span>{t('disputes.ui.extensionReason')}<RequiredMark /></span>
                  </label>
                  <HelpTip label={t('disputes.escalation.reason')}>
                    {t('disputes.decision.reasonMin', {
                      count: MIN_REASON_LENGTH,
                    })}
                  </HelpTip>
                </div>
                <textarea
                  id="dispute-extension-reason"
                  aria-required="true"
                  autoFocus
                  rows={4}
                  disabled={pending}
                  value={extendReason}
                  onChange={(e) => setExtendReason(e.target.value)}
                  onBlur={() => setExtendTouched(true)}
                  placeholder={t('disputes.ui.extensionPlaceholder')}
                  aria-invalid={extensionInvalid || undefined}
                  aria-describedby={
                    extensionInvalid ? 'dispute-extension-error' : undefined
                  }
                  className="border-border focus:ring-accent/15 rounded-control bg-paper text-fg-strong placeholder:text-fg-muted focus-visible:border-accent aria-invalid:border-danger block w-full resize-none border px-3 py-3 text-sm font-normal outline-none! focus:ring-2 focus-visible:outline-none"
                />
                <div className="mt-2 flex min-h-5 items-start justify-between gap-3 text-xs">
                  <span
                    id="dispute-extension-error"
                    role={extensionInvalid ? 'alert' : undefined}
                    className="text-danger"
                  >
                    {extensionInvalid
                      ? t('disputes.decision.reasonMin', {
                          count: MIN_REASON_LENGTH,
                        })
                      : ''}
                  </span>
                  <span className="text-fg-muted shrink-0 tabular-nums">
                    {t('disputes.ui.characterCount', {
                      count: extendReason.trim().length,
                    })}
                  </span>
                </div>
              </div>
            </div>
          )}
          {confirming === 'decide' && outcome && (
            <div className="mt-5 space-y-5">
              <div className="bg-sunken/50 border-border-subtle rounded-control border p-4">
                <div className="flex items-start gap-3">
                  <Gavel
                    size={21}
                    className="text-accent-text mt-0.5 shrink-0"
                    aria-hidden="true"
                  />
                  <p className="text-fg-strong text-sm font-semibold">
                    {t(
                      outcome === 'RESOLVE_REFUND_USER'
                        ? 'disputes.ui.uphold'
                        : 'disputes.ui.reject'
                    )}
                  </p>
                </div>
                <p className="text-fg mt-3 text-sm leading-relaxed">
                  {t('disputes.decision.confirmBody')}
                </p>
              </div>
              {fee != null && allocation ? (
                <section aria-label={t('disputes.ui.previewAllocation')}>
                  <h3 className="text-fg-strong text-sm font-semibold">
                    {t('disputes.ui.previewAllocation')}
                  </h3>
                  <dl className="divide-border-subtle border-border-subtle rounded-control mt-2 divide-y border px-3 text-sm">
                    {(
                      [
                        ['escrow.drawer.total', fee],
                        ['escrow.drawer.toClient', allocation.client],
                        ['escrow.drawer.toExpert', allocation.expert],
                        ['escrow.drawer.toPlatform', allocation.platform],
                      ] as const
                    ).map(([label, amount], index) => (
                      <div
                        key={label}
                        className="flex items-center justify-between gap-4 py-2.5"
                      >
                        <dt
                          className={
                            index === 0
                              ? 'text-fg-strong font-semibold'
                              : 'text-fg-muted'
                          }
                        >
                          {t(label)}
                        </dt>
                        <dd
                          className={cn(
                            'text-fg-strong font-semibold whitespace-nowrap tabular-nums',
                            index === 0 && 'text-base'
                          )}
                        >
                          {formatVnd(amount)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                  <p className="text-fg mt-3 flex items-start gap-2 text-xs leading-relaxed">
                    <Info
                      size={15}
                      aria-hidden="true"
                      className="text-fg-muted mt-0.5 shrink-0"
                    />
                    {t('disputes.decision.amountsAsBooked')}
                  </p>
                </section>
              ) : (
                <p className="text-fg text-sm leading-relaxed">
                  {t(DISPUTE_OUTCOME[outcome].split)}
                </p>
              )}
              <div>
                <h3 className="text-fg-strong text-sm font-semibold">
                  {t('disputes.ui.reviewReason')}
                </h3>
                <p className="border-border-subtle rounded-control text-fg mt-2 max-h-32 overflow-y-auto border p-3 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
                  {reason.trim()}
                </p>
              </div>
            </div>
          )}
        </Modal>
      )}
    </form>
  )
}
