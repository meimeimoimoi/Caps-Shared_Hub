import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Modal } from '@/components/ui/feedback/modal'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { FormField } from '@/components/ui/forms/form-field'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import {
  CheckCircle2,
  LoaderCircle,
  Send,
  ShieldCheck,
  TriangleAlert,
  Wallet,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { SETTLEMENT_POLICY, settle } from '../settlement'
import type { IssueCode } from '../types'
import { fieldClass, useCaseFormat } from '../ui'

const ISSUES: IssueCode[] = [
  'DELIVERABLE_INCOMPLETE',
  'OBLIGATION_NOT_MET',
  'PROFESSIONAL_JUDGMENT',
  'SERIOUS_BREACH',
]
// Mirrors ReviewCase.MaxFixItems in the workflow service
const MAX_FIX_ITEMS = 20

export function AcceptDialog({
  onConfirm,
  onClose,
  refund,
  busy = false,
  error,
  withdrawDispute = false,
  fixIgnored = false,
}: {
  onConfirm: () => void
  onClose: () => void
  /** What accepting returns to the client, in VND; omitted for the demo, which has no terms */
  refund?: number
  busy?: boolean
  error?: string | null
  withdrawDispute?: boolean
  /** The dispute is there because the expert never answered the fix request: withdrawing gives that up */
  fixIgnored?: boolean
}) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const f = useCaseFormat()
  return (
    <Modal
      title={t(
        withdrawDispute
          ? 'dialogs.withdrawDispute.title'
          : 'dialogs.accept.title'
      )}
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
      preventClose={busy}
      titleAddon={
        <HelpTip
          label={t(
            withdrawDispute
              ? 'dialogs.withdrawDispute.title'
              : 'dialogs.accept.title'
          )}
        >
          {t(
            withdrawDispute
              ? 'dialogs.withdrawDispute.help'
              : 'dialogs.accept.help'
          )}
        </HelpTip>
      }
      onClose={onClose}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn btn-secondary max-sm:w-full"
          >
            {t(
              withdrawDispute
                ? 'dialogs.withdrawDispute.back'
                : 'dialogs.accept.back'
            )}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy}
            className="btn btn-press btn-primary min-w-44 disabled:opacity-60 max-sm:w-full"
          >
            {busy ? (
              <LoaderCircle
                size={17}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <CheckCircle2 size={17} aria-hidden="true" />
            )}
            {t(
              withdrawDispute
                ? 'dialogs.withdrawDispute.confirm'
                : 'dialogs.accept.confirm'
            )}
          </button>
        </>
      }
    >
      <div className="mt-5 space-y-4">
        <div className="border-border-subtle divide-border-subtle divide-y rounded-lg border">
          <div className="flex items-center gap-3 p-4">
            <span className="bg-success-soft text-success grid size-9 shrink-0 place-items-center rounded-lg">
              <CheckCircle2 size={19} aria-hidden="true" />
            </span>
            <div>
              <h3 className="text-fg-strong text-sm font-semibold">
                {t(
                  withdrawDispute
                    ? 'dialogs.withdrawDispute.completedTitle'
                    : 'dialogs.accept.completedTitle'
                )}
              </h3>
            </div>
          </div>
          <div className="flex items-start gap-3 p-4">
            <span className="bg-accent-soft text-accent-text grid size-9 shrink-0 place-items-center rounded-lg">
              <Wallet size={19} aria-hidden="true" />
            </span>
            <div className="flex min-w-0 items-center gap-2">
              <h3 className="text-fg-strong text-sm font-semibold">
                {t(
                  withdrawDispute
                    ? 'dialogs.withdrawDispute.paymentTitle'
                    : 'dialogs.accept.paymentTitle'
                )}
              </h3>
              <HelpTip
                label={t(
                  withdrawDispute
                    ? 'dialogs.withdrawDispute.paymentTitle'
                    : 'dialogs.accept.paymentTitle'
                )}
              >
                {t(
                  withdrawDispute
                    ? 'dialogs.withdrawDispute.paymentBody'
                    : 'dialogs.accept.paymentBody'
                )}
              </HelpTip>
            </div>
          </div>
        </div>
        {refund != null && (
          <dl className="bg-sunken/60 flex flex-wrap items-center justify-between gap-2 rounded-lg px-4 py-3 text-sm">
            <dt className="text-fg font-medium">
              {t('dialogs.accept.refundLabel')}
            </dt>
            <dd
              className={cn(
                'num font-semibold',
                refund > 0 ? 'text-success' : 'text-fg-strong'
              )}
            >
              {refund > 0 ? f.money(refund) : t('dialogs.accept.noRefundShort')}
            </dd>
          </dl>
        )}
        {withdrawDispute && refund == null && (
          <p role="status" className="text-fg text-sm">
            {t('dialogs.withdrawDispute.refundUnknownShort')}
          </p>
        )}
        {withdrawDispute && refund != null && refund > 0 && (
          <p className="text-fg text-sm">
            {t('dialogs.withdrawDispute.refundTransferShort')}
          </p>
        )}
        <div className="bg-warning-soft text-warning flex items-start gap-2 rounded-lg p-3.5 text-sm leading-relaxed">
          <TriangleAlert
            size={18}
            aria-hidden="true"
            className="mt-0.5 shrink-0"
          />
          <div className="space-y-1">
            {fixIgnored && <p>{t('dialogs.withdrawDispute.fixIgnored')}</p>}
            <p>
              {t(
                withdrawDispute
                  ? 'dialogs.withdrawDispute.warningShort'
                  : 'dialogs.accept.finalWarning'
              )}
            </p>
          </div>
        </div>
        {error && (
          <p role="alert" className="text-danger text-sm">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function CancelDialog({
  amount,
  onConfirm,
  onClose,
}: {
  amount: number
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const s = settle(amount, 'USER_CANCELLED')
  const pct = SETTLEMENT_POLICY.USER_CANCELLED.split
  return (
    <Modal
      title={t('dialogs.cancel.title')}
      description={t('dialogs.cancel.body')}
      onClose={onClose}
      footer={
        <>
          <button type="button" onClick={onClose} className="btn btn-secondary">
            {t('dialogs.cancel.keep')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="btn btn-press bg-danger text-paper hover:opacity-90"
          >
            {t('dialogs.cancel.confirm')}
          </button>
        </>
      }
    >
      <dl className="mt-4 text-sm">
        {(
          [
            ['refund', s.refund, pct[0]],
            ['expert', s.expert, pct[1]],
            ['platform', s.platform, pct[2]],
          ] as const
        ).map(([k, v, p]) => (
          <div
            key={k}
            className="border-border-subtle flex justify-between gap-4 border-b py-2.5"
          >
            <dt>
              {t(`settlement.${k}`)}{' '}
              <span className="num text-fg-muted">{p}%</span>
            </dt>
            <dd className="num text-fg-strong font-semibold">{f.money(v)}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  )
}

/** Withdraw or cancel before the expert starts: nothing is charged, or the payment is refunded in full */
export function EarlyCancelDialog({
  stage,
  live,
  amount,
  busy = false,
  onConfirm,
  onClose,
}: {
  stage: 'PENDING_EXPERT_RESPONSE' | 'AWAITING_PAYMENT' | 'PAYMENT_CONFIRMED'
  /** A real case is already paid while it waits for the expert */
  live?: boolean
  amount?: number
  busy?: boolean
  onConfirm: () => void
  onClose: () => void
}) {
  const { t } = useTranslation('reviewCase')
  const unpaid = stage === 'AWAITING_PAYMENT'
  const paidWaiting = live && stage === 'PENDING_EXPERT_RESPONSE'
  const f = useCaseFormat()
  return (
    <Modal
      title={t(`dialogs.earlyCancel.${stage}.title`)}
      description={
        unpaid || paidWaiting
          ? undefined
          : live && stage === 'PENDING_EXPERT_RESPONSE'
            ? t('live.earlyCancelPaid')
            : t(`dialogs.earlyCancel.${stage}.body`)
      }
      onClose={onClose}
      preventClose={busy}
      showCloseButton={!unpaid && !paidWaiting}
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl [&_h2]:font-semibold"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="btn btn-press btn-secondary min-w-32 disabled:opacity-60 max-sm:flex-1"
          >
            {t('dialogs.earlyCancel.keep')}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            aria-busy={busy}
            className="btn btn-press btn-primary min-w-36 disabled:opacity-60 max-sm:flex-1"
          >
            {busy && (
              <LoaderCircle
                size={16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            )}
            {t(`dialogs.earlyCancel.${stage}.confirm`)}
          </button>
        </>
      }
    >
      {unpaid && (
        <div className="mt-4 space-y-4 text-sm">
          <p className="text-fg-strong leading-relaxed">
            {t('dialogs.earlyCancel.AWAITING_PAYMENT.outcome')}
          </p>
          <div className="bg-sunken/60 text-fg flex items-center gap-2.5 rounded-lg p-3">
            <Wallet
              size={18}
              aria-hidden="true"
              className="text-accent-text shrink-0"
            />
            <p>{t('dialogs.earlyCancel.AWAITING_PAYMENT.moneySafe')}</p>
          </div>
        </div>
      )}
      {paidWaiting && (
        <div className="mt-4 space-y-4 text-sm">
          <p className="text-fg-strong leading-relaxed">
            {t('dialogs.earlyCancel.paidOutcome')}
          </p>
          <dl className="bg-sunken/60 flex flex-wrap items-center justify-between gap-3 rounded-lg p-4">
            <dt className="text-fg">{t('dialogs.earlyCancel.fullRefund')}</dt>
            <dd className="text-accent-text text-xl font-semibold tabular-nums">
              {amount == null
                ? t('dialogs.earlyCancel.fullRefundUnknown')
                : f.money(amount)}
            </dd>
          </dl>
          <p className="text-fg leading-relaxed">
            {t('dialogs.earlyCancel.refundTiming')}
          </p>
        </div>
      )}
    </Modal>
  )
}

/**
 * Challenge a USER_NON_RESPONSE termination (a separate dispute; the case stays TERMINATED), or report the
 * expert for suspected fraud or abuse: both are one free-text reason of 20 to 2000 characters.
 */
export function ChallengeDialog({
  kind = 'challenge',
  onSubmit,
  onClose,
  busy = false,
  error,
}: {
  kind?: 'challenge' | 'reportExpert'
  onSubmit: (description: string) => void
  onClose: () => void
  busy?: boolean
  error?: string | null
}) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const id = useId()
  const [text, setText] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const textError = submitted && text.trim().length < 20

  return (
    <Modal
      title={t(`dialogs.${kind}.title`)}
      titleAddon={
        kind === 'reportExpert' ? (
          <HelpTip label={t('dialogs.reportExpert.title')}>
            {t('dialogs.reportExpert.body')}
          </HelpTip>
        ) : undefined
      }
      description={
        kind === 'reportExpert' ? undefined : t(`dialogs.${kind}.body`)
      }
      bodyClassName={
        kind === 'reportExpert' ? '[&_h2]:font-sans [&_h2]:text-xl' : undefined
      }
      preventClose={busy}
      onClose={onClose}
      onSubmit={() => {
        if (busy) return
        setSubmitted(true)
        if (text.trim().length >= 20) onSubmit(text.trim())
      }}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn btn-secondary"
          >
            {t('common:actions.cancel')}
          </button>
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className="btn btn-press btn-primary min-w-36 disabled:opacity-60"
          >
            {kind === 'reportExpert' &&
              (busy ? (
                <LoaderCircle
                  size={16}
                  aria-hidden="true"
                  className="animate-spin motion-reduce:animate-none"
                />
              ) : (
                <Send size={16} aria-hidden="true" />
              ))}
            {t(`dialogs.${kind}.submit`)}
          </button>
        </>
      }
    >
      {kind === 'reportExpert' && (
        <div className="bg-info-soft text-info mt-5 flex items-center gap-2 rounded-lg px-3 py-2.5 text-sm font-medium">
          <ShieldCheck size={18} aria-hidden="true" className="shrink-0" />
          {t('dialogs.reportExpert.private')}
        </div>
      )}
      <FormField
        label={t(`dialogs.${kind}.description`)}
        htmlFor={`${id}-desc`}
        help={t(`dialogs.${kind}.descriptionHint`)}
        error={
          textError
            ? t(
                kind === 'reportExpert'
                  ? 'dialogs.reportExpert.required'
                  : 'dialogs.report.descriptionRequired'
              )
            : undefined
        }
        errorId={`${id}-error`}
        className={cn(
          'mt-5 mb-0',
          kind === 'reportExpert' &&
            "[&_label>span]:after:text-danger [&_label>span]:after:ml-1 [&_label>span]:after:content-['*']"
        )}
      >
        <textarea
          id={`${id}-desc`}
          rows={4}
          maxLength={2000}
          aria-required={kind === 'reportExpert'}
          placeholder={
            kind === 'reportExpert'
              ? t('dialogs.reportExpert.placeholder')
              : undefined
          }
          value={text}
          aria-invalid={textError}
          aria-describedby={textError ? `${id}-error` : undefined}
          onChange={(e) => setText(e.target.value)}
          className={cn(
            fieldClass,
            'resize-y',
            kind === 'reportExpert' &&
              'focus:!border-accent rounded-lg !shadow-none focus:!outline-none'
          )}
        />
      </FormField>
      {kind === 'reportExpert' && (
        <p
          className="text-fg-muted num mt-2 text-right text-xs"
          aria-hidden="true"
        >
          {text.length}/2000
        </p>
      )}
      {error && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {error}
        </p>
      )}
    </Modal>
  )
}

/** Sends the result back to the same expert, once per case: one box per error, no new demands or documents. */
export function RequestFixDialog({
  onSubmit,
  onClose,
  busy = false,
  error,
}: {
  onSubmit: (errors: string[]) => void
  onClose: () => void
  busy?: boolean
  error?: string | null
}) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const id = useId()
  const [items, setItems] = useState([''])
  const [submitted, setSubmitted] = useState(false)
  const listed = items.map((x) => x.trim()).filter(Boolean)
  return (
    <Modal
      title={t('fix.dialogTitle')}
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
      titleAddon={
        <HelpTip label={t('fix.dialogTitle')}>{t('fix.dialogHelp')}</HelpTip>
      }
      preventClose={busy}
      onClose={onClose}
      onSubmit={() => {
        if (busy) return
        setSubmitted(true)
        if (listed.length) onSubmit(listed)
      }}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn btn-secondary max-sm:w-full"
          >
            {t('dialogs.accept.back')}
          </button>
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className="btn btn-press btn-primary min-w-40 disabled:opacity-60 max-sm:w-full"
          >
            {busy ? (
              <LoaderCircle
                size={17}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Send size={17} aria-hidden="true" />
            )}
            {t('fix.send')}
          </button>
        </>
      }
    >
      <div className="mt-5 space-y-4">
        <p className="bg-warning-soft text-warning rounded-lg p-3 text-sm leading-relaxed">
          {t('fix.once')}
        </p>
        {items.map((value, i) => (
          <div key={i} className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor={`${id}-${i}`}
                className="text-fg-strong text-sm font-semibold"
              >
                {t('fix.error', { n: i + 1 })}
              </label>
              {items.length > 1 && (
                <button
                  type="button"
                  disabled={busy}
                  aria-label={t('fix.removeError', { n: i + 1 })}
                  onClick={() => setItems(items.filter((_, at) => at !== i))}
                  className="text-fg-muted hover:text-danger text-sm underline underline-offset-2"
                >
                  {t('fix.remove')}
                </button>
              )}
            </div>
            <textarea
              id={`${id}-${i}`}
              rows={2}
              maxLength={2000}
              placeholder={t('fix.placeholder')}
              value={value}
              aria-invalid={submitted && listed.length === 0}
              onChange={(e) =>
                setItems(items.map((x, at) => (at === i ? e.target.value : x)))
              }
              className={cn(fieldClass, 'resize-y rounded-lg')}
            />
          </div>
        ))}
        {items.length < MAX_FIX_ITEMS && (
          <button
            type="button"
            disabled={busy}
            onClick={() => setItems([...items, ''])}
            className="btn btn-secondary"
          >
            {t('fix.addError')}
          </button>
        )}
        {(error || (submitted && listed.length === 0)) && (
          <p role="alert" className="text-danger text-sm">
            {error ?? t('fix.required')}
          </p>
        )}
      </div>
    </Modal>
  )
}

export function ReportDialog({
  onSubmit,
  onClose,
  disputeRefund,
  seriousOnly = false,
  busy = false,
  error,
}: {
  onSubmit: (issue: IssueCode, description: string) => void
  onClose: () => void
  /** What an upheld dispute returns to the client, in VND; omitted for the demo */
  disputeRefund?: number
  /** The expert still has a fix round, so only a serious breach can be reported */
  seriousOnly?: boolean
  busy?: boolean
  error?: string | null
}) {
  const { t } = useTranslation(['reviewCase', 'common'])
  const id = useId()
  const f = useCaseFormat()
  const issues: IssueCode[] = seriousOnly ? ['SERIOUS_BREACH'] : ISSUES
  const [issue, setIssue] = useState<IssueCode | ''>(
    seriousOnly ? 'SERIOUS_BREACH' : ''
  )
  const [text, setText] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const issueError = submitted && !issue
  const textError = submitted && text.trim().length < 20

  return (
    <Modal
      title={t('dialogs.report.title')}
      bodyClassName="[&_h2]:font-sans [&_h2]:text-xl"
      titleAddon={
        <HelpTip label={t('dialogs.report.title')}>
          {t('dialogs.report.help')}
        </HelpTip>
      }
      preventClose={busy}
      onClose={onClose}
      onSubmit={() => {
        if (busy) return
        setSubmitted(true)
        if (issue && text.trim().length >= 20) onSubmit(issue, text.trim())
      }}
      footer={
        <>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="btn btn-secondary max-sm:w-full"
          >
            {t('dialogs.accept.back')}
          </button>
          <button
            type="submit"
            disabled={busy}
            aria-busy={busy}
            className="btn btn-press btn-primary min-w-40 disabled:opacity-60 max-sm:w-full"
          >
            {busy ? (
              <LoaderCircle
                size={17}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : (
              <Send size={17} aria-hidden="true" />
            )}
            {t('dialogs.report.submit')}
          </button>
        </>
      }
    >
      <div className="mt-5">
        <div className="border-border-subtle divide-border-subtle mb-5 divide-y rounded-lg border">
          <div className="flex items-center gap-3 p-3.5">
            <span className="bg-warning-soft text-warning grid size-9 shrink-0 place-items-center rounded-lg">
              <TriangleAlert size={19} aria-hidden="true" />
            </span>
            <span className="text-fg-strong text-sm font-semibold">
              {t('dialogs.report.disputedTitle')}
            </span>
          </div>
          <div className="flex items-center gap-3 p-3.5">
            <span className="bg-info-soft text-info grid size-9 shrink-0 place-items-center rounded-lg">
              <ShieldCheck size={19} aria-hidden="true" />
            </span>
            <span className="text-fg-strong text-sm font-semibold">
              {t('dialogs.report.heldTitle')}
            </span>
          </div>
        </div>
        {disputeRefund != null && (
          <dl className="bg-sunken/60 mb-5 flex flex-wrap items-center justify-between gap-2 rounded-lg px-4 py-3 text-sm">
            <dt className="text-fg font-medium">
              {t('dialogs.report.refundIfApproved')}
            </dt>
            <dd className="text-fg-strong num font-semibold">
              {/* An upheld serious breach refunds the whole fee (BLDS art. 423, 427) */}
              {issue === 'SERIOUS_BREACH'
                ? t('dialogs.report.refundAll')
                : f.money(disputeRefund)}
            </dd>
          </dl>
        )}
        <CustomSelect
          label={t('dialogs.report.issue')}
          placeholder={t('dialogs.report.issuePlaceholder')}
          value={issue}
          options={issues.map((v) => ({
            value: v,
            label: t(`dialogs.report.issues.${v}`),
          }))}
          onChange={setIssue}
          disabled={busy}
          error={issueError ? t('dialogs.report.issueRequired') : undefined}
          className="[&>span:first-child]:after:text-danger mb-5 flex flex-col gap-[7px] text-sm font-semibold [&>span:first-child]:after:ml-1 [&>span:first-child]:after:content-['*']"
        />
        <FormField
          label={t('dialogs.report.description')}
          htmlFor={`${id}-desc`}
          help={t('dialogs.report.descriptionHint')}
          error={
            textError ? t('dialogs.report.descriptionRequired') : undefined
          }
          errorId={`${id}-error`}
          className="[&_label>span]:after:text-danger mb-0 [&_label>span]:after:ml-1 [&_label>span]:after:content-['*']"
        >
          <textarea
            id={`${id}-desc`}
            rows={4}
            aria-required="true"
            placeholder={t('dialogs.report.placeholder')}
            maxLength={2000}
            value={text}
            aria-invalid={textError}
            aria-describedby={textError ? `${id}-error` : undefined}
            onChange={(e) => setText(e.target.value)}
            className={cn(
              fieldClass,
              'focus:!border-accent resize-y rounded-lg !shadow-none focus:!outline-none'
            )}
          />
        </FormField>
        <p
          className="text-fg-muted num mt-2 text-right text-xs"
          aria-hidden="true"
        >
          {text.length}/2000
        </p>
        <p className="bg-warning-soft text-warning mt-4 rounded-lg p-3 text-sm leading-relaxed">
          {t('dialogs.report.outcomeWarning')}
        </p>
        {error && (
          <p role="alert" className="text-danger mt-3 text-sm">
            {error}
          </p>
        )}
      </div>
    </Modal>
  )
}
