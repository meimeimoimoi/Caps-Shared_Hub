import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  ArrowDown,
  CircleSlash,
  Clock3,
  Check,
  Hourglass,
  LoaderCircle,
  Scale,
  ShieldCheck,
  Star,
  TriangleAlert,
} from 'lucide-react'
import {
  CaseStatusCard as Frame,
  CaseStatusLayout,
  CaseStatusNotice,
  CaseStatusActions,
  CaseReviewLinks,
} from './CaseStatusCard'
import { FormField } from '@/components/ui/forms/form-field'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { DISPUTE_SLA_DAYS } from '@/features/disputes-escrow/constants'
import { cn } from '@/lib/utils'
import type { ReviewCase, TaskCode } from '../types'
import { Deadline, FilePicker } from './CaseUi'
import { FixRequestList } from './FixRequestList'
import { CaseAttachments, EvidenceUpload } from './CaseAttachments'
import { useAuthStore } from '@/features/auth'
import { CaseRefundStatus } from '@/features/payouts/components/MyRefundsSection'
import { caseText, evidenceOpen, fieldClass, useCaseFormat } from '../ui'

const TASKS: TaskCode[] = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6']
export interface PanelActions {
  accept?: () => void
  /** An action is running: its buttons wait */
  busy?: boolean
  pay: () => void
  answer: (text: string) => void
  expire: () => void
  /** Absent in a real case: the API has no client cancel once the expert accepted */
  requestCancel?: () => void
  requestEarlyCancel: () => void
  /** Absent in a real case: the API has no challenge of a termination */
  requestChallenge?: () => void
  rate: (stars: number, comment: string) => void
  withdrawDispute?: () => void
  /** Only while the signed contract still gives the client a fix round */
  requestFix?: () => void
  /** After the fix round: the result goes to a system admin */
  report?: () => void
}

const Body = ({
  children,
  className,
}: {
  children: ReactNode
  className?: string
}) => <p className={cn('max-w-[65ch]', className)}>{children}</p>

export function CasePanel({
  c,
  actions,
  resolvedSettlement,
}: {
  c: ReviewCase
  actions: PanelActions
  resolvedSettlement?: ReactNode
}) {
  // The client is the viewer here, so their files group as the client's
  const me = useAuthStore((s) => s.user?.id)
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const name = c.expert.name
  const who = {
    you: t('next.you'),
    expert: t('next.expert'),
    admin: t('next.admin'),
    // A closed case already says so in its title and header badge; no third label
    closed: undefined,
  }
  // A real case pays before the expert answers, so some of the demo's sentences would be wrong there
  const tr = t as unknown as (key: string, options?: object) => string
  const copy = (key: string, options: object = {}) =>
    (c.live && caseText(`live.panel.${key}`, options)) ||
    tr(`panel.${key}`, options)
  const cancelButton = actions.requestCancel && (
    <button
      type="button"
      onClick={actions.requestCancel}
      disabled={actions.busy}
      className="btn btn-secondary disabled:opacity-60"
    >
      {t('panel.IN_REVIEW.cancel')}
    </button>
  )
  // Withdraw (before ACCEPT) or cancel (before START); the label depends on the stage
  const earlyCancelButton = (label: string) => (
    <button
      type="button"
      onClick={actions.requestEarlyCancel}
      disabled={actions.busy}
      className="btn btn-secondary disabled:opacity-60"
    >
      {label}
    </button>
  )

  const reviewLinks = c.live ? (
    <CaseReviewLinks
      links={[
        {
          target: '#case-original-request',
          label: t('panel.PENDING_EXPERT_RESPONSE.viewRequest'),
        },
        {
          target: '#case-files',
          label: t('panel.PENDING_EXPERT_RESPONSE.viewFiles'),
        },
      ]}
    />
  ) : (
    <Body>{t('live.originalRequest')}</Body>
  )

  switch (c.status) {
    case 'PENDING_EXPERT_RESPONSE':
      return (
        <Frame
          title={t('panel.PENDING_EXPERT_RESPONSE.title', { name })}
          help={copy('PENDING_EXPERT_RESPONSE.body')}
        >
          <CaseStatusLayout
            aside={
              c.due?.response && (
                <Deadline
                  presentation="clock"
                  label={t('panel.PENDING_EXPERT_RESPONSE.due')}
                  dueAt={c.due.response}
                  onExpire={actions.expire}
                />
              )
            }
          >
            {reviewLinks}
          </CaseStatusLayout>
          <div className="bg-warning-soft text-warning flex items-center gap-2 rounded-lg p-3 text-sm leading-relaxed">
            <ShieldCheck size={18} aria-hidden="true" className="shrink-0" />
            <span>
              {t(
                c.live
                  ? 'panel.PENDING_EXPERT_RESPONSE.paidNotice'
                  : 'panel.PENDING_EXPERT_RESPONSE.unpaidNotice'
              )}
            </span>
          </div>
          <CaseStatusActions>
            <button
              type="button"
              disabled={actions.busy}
              onClick={actions.requestEarlyCancel}
              className="btn btn-secondary ml-auto disabled:opacity-60 max-sm:w-full"
            >
              {t('panel.PENDING_EXPERT_RESPONSE.cancel')}
            </button>
          </CaseStatusActions>
        </Frame>
      )

    case 'DECLINED_BY_EXPERT':
    case 'EXPERT_RESPONSE_TIMEOUT':
    case 'WITHDRAWN':
    case 'CANCELLED_UNPAID': {
      const k = c.status
      const expired =
        k === 'CANCELLED_UNPAID' && !c.expertWithdrew && !c.expertReturned
      // The expert's step after accepting has its own copy: handed back without fault, or withdrew
      const ended = c.expertReturned
        ? 'EXPERT_RETURNED'
        : c.expertLocked
          ? 'EXPERT_LOCKED'
          : c.fieldRevoked
            ? 'EXPERT_FIELD_REVOKED'
            : c.expertWithdrew
              ? 'EXPERT_WITHDREW'
              : k
      const rebookParams = c.rebook
        ? new URLSearchParams({
            // Same service and document, so only the expert and the payment are left to choose
            ...(c.rebook.service ? { service: c.rebook.service } : {}),
            document: c.rebook.document,
            draftVersion: c.rebook.draftVersion,
          }).toString()
        : ''
      return (
        <Frame
          who={who.closed}
          expired={expired}
          icon={<CircleSlash size={14} aria-hidden="true" />}
          title={copy(`${ended}.title`, { name })}
        >
          <div
            className={
              expired
                ? 'grid items-stretch gap-5 sm:grid-cols-[minmax(0,1fr)_14rem]'
                : undefined
            }
          >
            {expired ? (
              reviewLinks
            ) : (
              <Body className="bg-warning-soft text-warning rounded-lg p-4 text-sm leading-relaxed">
                {expired && c.live ? (
                  <Trans
                    ns="reviewCase"
                    i18nKey="live.panel.CANCELLED_UNPAID.body"
                    components={{
                      strong: (
                        <strong className="text-fg-strong font-semibold" />
                      ),
                    }}
                  />
                ) : (
                  copy(`${ended}.body`)
                )}
              </Body>
            )}
            {expired && (
              <div className="border-border-subtle flex flex-col items-center justify-center px-4 py-4 text-center max-sm:border-t sm:border-l">
                <p className="text-fg-muted text-sm font-medium">
                  {t('panel.AWAITING_PAYMENT.timer')}
                </p>
                <p className="text-danger my-1 flex items-center gap-2 text-xl font-semibold">
                  <Clock3 size={20} aria-hidden="true" />
                  {t('countdown.expired')}
                </p>
                {c.due?.payment && (
                  <time
                    dateTime={c.due.payment}
                    className="text-fg-muted num text-xs"
                  >
                    {f.at(c.due.payment)}
                  </time>
                )}
              </div>
            )}
          </div>
          {expired && (
            <div className="bg-warning-soft text-warning flex items-start gap-2 rounded-lg p-3 text-sm leading-relaxed">
              <TriangleAlert
                size={18}
                aria-hidden="true"
                className="mt-0.5 shrink-0"
              />
              <div>
                {c.live ? (
                  <Trans
                    ns="reviewCase"
                    i18nKey="live.panel.CANCELLED_UNPAID.body"
                    components={{
                      strong: (
                        <strong className="text-fg-strong font-semibold" />
                      ),
                    }}
                  />
                ) : (
                  copy('CANCELLED_UNPAID.body')
                )}
              </div>
            </div>
          )}
          {c.declineReason && (
            <Body className="text-fg-muted text-sm">
              {t('live.declineReason', { reason: c.declineReason })}
            </Body>
          )}
          {c.expertReturned && (
            <Body className="text-fg-muted text-sm">
              {t('live.declineReason', {
                reason: `${tr(`live.returnReasons.${c.expertReturned.code}`)}: ${c.expertReturned.detail}`,
              })}
            </Body>
          )}
          {c.live && !c.settlement && <CaseRefundStatus caseId={c.id} />}
          {/* An expert who accepted and then gave the case up can be rated (TMĐT law art. 17(2)(h)) */}
          {c.ratable && (
            <Rating
              rating={c.rating}
              since={c.updatedAt}
              onRate={actions.rate}
              busy={actions.busy}
            />
          )}
          {/* Its own line: next to the verdict text it read as part of the sentence */}
          <CaseStatusActions>
            {/* Retry directly with the original document and request, using current booking terms. */}
            <Link
              to={
                k === 'CANCELLED_UNPAID' && c.rebook && !c.expertWithdrew
                  ? c.rebook.service
                    ? `/cases/new?expert=${encodeURIComponent(c.rebook.expertId)}&${rebookParams}&retry=${encodeURIComponent(c.id)}`
                    : `/experts/${encodeURIComponent(c.rebook.expertId)}?${rebookParams}`
                  : `/marketplace${rebookParams ? `?${rebookParams}` : ''}`
              }
              className="btn btn-press btn-primary order-2"
            >
              {t(`panel.${k}.cta`)}
            </Link>
            {k === 'CANCELLED_UNPAID' && c.rebook && !c.expertWithdrew && (
              <Link
                to={`/marketplace?${rebookParams}`}
                className="btn btn-press btn-secondary"
              >
                {t('panel.DECLINED_BY_EXPERT.cta')}
              </Link>
            )}
          </CaseStatusActions>
        </Frame>
      )
    }

    case 'AWAITING_PAYMENT':
      return (
        <Frame
          who={who.you}
          title={t('panel.AWAITING_PAYMENT.title')}
          help={copy('AWAITING_PAYMENT.body', { name })}
        >
          <CaseStatusLayout
            aside={
              c.due?.payment && (
                <Deadline
                  presentation="clock"
                  label={t('panel.AWAITING_PAYMENT.timer')}
                  dueAt={c.due.payment}
                  onExpire={actions.expire}
                />
              )
            }
          >
            <div className="flex h-full flex-col justify-center">
              <div className="flex items-center gap-2">
                <span className="text-fg text-sm">
                  {t('panel.AWAITING_PAYMENT.amount')}
                </span>
                <HelpTip label={t('panel.AWAITING_PAYMENT.amount')}>
                  {copy('AWAITING_PAYMENT.method')}
                </HelpTip>
              </div>
              <p className="num text-fg-strong mt-2 text-3xl font-semibold">
                {f.money(c.amount)}
              </p>
            </div>
          </CaseStatusLayout>
          <CaseStatusNotice>
            {t('panel.AWAITING_PAYMENT.escrow')}
          </CaseStatusNotice>
          {!c.live && (
            <HelpTip label={t('panel.AWAITING_PAYMENT.title')}>
              {t('panel.AWAITING_PAYMENT.link')}
            </HelpTip>
          )}
          <CaseStatusActions>
            {earlyCancelButton(t('panel.AWAITING_PAYMENT.cancel'))}
            <button
              type="button"
              onClick={actions.pay}
              disabled={actions.busy}
              className="btn btn-primary min-w-44 disabled:opacity-60"
            >
              {t('panel.AWAITING_PAYMENT.cta', { amount: f.money(c.amount) })}
            </button>
          </CaseStatusActions>
        </Frame>
      )

    case 'PAYMENT_CONFIRMED':
      return (
        <Frame
          who={who.expert}
          title={t('panel.PAYMENT_CONFIRMED.title')}
          icon={<Hourglass size={13} aria-hidden="true" />}
        >
          <CaseStatusLayout
            aside={
              c.due?.start && (
                <Deadline
                  presentation="clock"
                  label={t('panel.PAYMENT_CONFIRMED.due')}
                  dueAt={c.due.start}
                  onExpire={actions.expire}
                />
              )
            }
          >
            {reviewLinks}
          </CaseStatusLayout>
          <CaseStatusNotice>
            {t('panel.PAYMENT_CONFIRMED.body')}
          </CaseStatusNotice>
          <CaseStatusActions>
            {earlyCancelButton(t('panel.PAYMENT_CONFIRMED.cancel'))}
          </CaseStatusActions>
        </Frame>
      )

    case 'IN_REVIEW': {
      const current = TASKS.find((k) => !c.tasks.includes(k) && k !== 'T4')
      // After the delivery deadline the countdown switches to the grace period
      const deliveryDue = c.due?.grace ?? c.due?.delivery
      return (
        <Frame
          title={t('panel.IN_REVIEW.title')}
          help={t('panel.IN_REVIEW.body')}
        >
          <CaseStatusLayout
            aside={
              deliveryDue && (
                <Deadline
                  presentation="clock"
                  label={t(
                    c.overdue ? 'panel.IN_REVIEW.grace' : 'panel.IN_REVIEW.due'
                  )}
                  dueAt={deliveryDue}
                  onExpire={actions.expire}
                />
              )
            }
          >
            {reviewLinks}
          </CaseStatusLayout>
          {c.overdue && (
            <CaseStatusNotice tone="warning">
              {t('panel.IN_REVIEW.overdue')}
            </CaseStatusNotice>
          )}
          {c.clientTerms && (
            <CaseStatusNotice tone="warning">
              {t('panel.IN_REVIEW.lateTerms', {
                hours: c.clientTerms.latePenaltyHours,
                late: f.money(c.clientTerms.lateRefund),
                none: f.money(c.clientTerms.noDeliveryRefund),
              })}
            </CaseStatusNotice>
          )}
          {!c.live && (
            <div>
              <h3 className="text-fg-strong text-sm font-semibold">
                {t('panel.IN_REVIEW.progress')}
              </h3>
              <ol className="mt-3 grid gap-x-8 sm:grid-cols-2">
                {TASKS.map((k) => {
                  const state = c.tasks.includes(k)
                    ? 'done'
                    : k === current
                      ? 'current'
                      : 'todo'
                  return (
                    <li
                      key={k}
                      className="border-border-subtle flex items-center gap-3 border-b py-2.5"
                    >
                      <span
                        aria-hidden="true"
                        className={cn(
                          'grid size-6 shrink-0 place-items-center rounded-full border text-[11px] font-bold',
                          state === 'done' &&
                            'bg-success border-success text-paper',
                          state === 'current' &&
                            'border-indicator text-accent-text border-2',
                          state === 'todo' &&
                            'border-border-control text-fg-muted'
                        )}
                      >
                        {state === 'done' ? (
                          <Check size={13} strokeWidth={3} />
                        ) : (
                          k.slice(1)
                        )}
                      </span>
                      <span
                        className={cn(
                          'min-w-0 flex-1 text-sm',
                          state === 'todo' ? 'text-fg-muted' : 'text-fg-strong'
                        )}
                      >
                        {t(`tasks.${k}`)}
                      </span>
                      <span
                        className={cn(
                          'text-caption shrink-0',
                          state === 'current'
                            ? 'text-accent-text font-semibold'
                            : 'text-fg-muted'
                        )}
                      >
                        {t(`tasks.${state}`)}
                      </span>
                    </li>
                  )
                })}
              </ol>
            </div>
          )}
          {c.infoRequest?.response && (
            <details className="text-sm">
              <summary className="text-fg-strong cursor-pointer font-semibold">
                {t('panel.AWAITING_USER_INFORMATION.answered')}
              </summary>
              <p className="mnote mnote-cite mt-2">{c.infoRequest.response}</p>
            </details>
          )}
          {cancelButton && (
            <CaseStatusActions>{cancelButton}</CaseStatusActions>
          )}
        </Frame>
      )
    }

    case 'AWAITING_USER_INFORMATION':
      return (
        <Frame who={who.you} title={t('panel.AWAITING_USER_INFORMATION.title')}>
          {c.infoRequest && (
            <CaseStatusLayout
              aside={
                c.due?.info && (
                  <Deadline
                    presentation="clock"
                    label={t('panel.AWAITING_USER_INFORMATION.due')}
                    dueAt={c.due.info}
                    onExpire={actions.expire}
                  />
                )
              }
            >
              <div className="border-accent/25 bg-accent-soft/60 flex min-w-0 flex-col justify-center rounded-lg border p-4 text-sm leading-relaxed sm:p-5">
                <span className="text-fg-strong block text-base leading-relaxed font-semibold break-words whitespace-pre-wrap sm:text-lg">
                  {c.infoRequest.message}
                </span>
                {!!c.infoRequest.items?.length && (
                  <>
                    <span className="text-fg-muted mt-2 text-sm">
                      {t('panel.AWAITING_USER_INFORMATION.items')}
                    </span>
                    <ul className="list-disc space-y-1 pl-5">
                      {c.infoRequest.items.map((i) => (
                        <li key={i}>{i}</li>
                      ))}
                    </ul>
                  </>
                )}
              </div>
            </CaseStatusLayout>
          )}
          <CaseStatusNotice tone="warning">
            {c.clientTerms
              ? c.clientTerms.noResponseRefund > 0
                ? t('panel.AWAITING_USER_INFORMATION.warningRefund', {
                    amount: f.money(c.clientTerms.noResponseRefund),
                  })
                : t('panel.AWAITING_USER_INFORMATION.warningNoRefund')
              : copy('AWAITING_USER_INFORMATION.warning')}
          </CaseStatusNotice>
          <InfoResponseForm
            caseId={c.id}
            live={c.live}
            busy={actions.busy}
            onSubmit={actions.answer}
          />
          {cancelButton && (
            <CaseStatusActions>{cancelButton}</CaseStatusActions>
          )}
        </Frame>
      )

    case 'AWAITING_ACCEPTANCE':
      return (
        <Frame
          who={who.you}
          title={t('panel.AWAITING_ACCEPTANCE.reviewTitle')}
          help={t('panel.AWAITING_ACCEPTANCE.principle')}
        >
          <CaseStatusLayout
            aside={
              c.due?.acceptance && (
                <Deadline
                  presentation="clock"
                  label={t('panel.AWAITING_ACCEPTANCE.due')}
                  dueAt={c.due.acceptance}
                  onExpire={actions.expire}
                />
              )
            }
          >
            <CaseReviewLinks
              links={[
                {
                  target: '#result-title',
                  label: t('panel.AWAITING_ACCEPTANCE.readConclusion'),
                },
              ]}
            />
          </CaseStatusLayout>
          <CaseStatusNotice tone="warning">
            {t('panel.AWAITING_ACCEPTANCE.autoAccept')}
          </CaseStatusNotice>
          {c.fixRequest && <FixRequestList fix={c.fixRequest} />}
          {actions.accept && (
            <CaseStatusActions>
              {(actions.requestFix ?? actions.report) && (
                <button
                  type="button"
                  onClick={actions.requestFix ?? actions.report}
                  disabled={actions.busy}
                  className="btn btn-secondary disabled:opacity-60 max-sm:w-full"
                >
                  {t(actions.requestFix ? 'fix.request' : 'fix.sendToAdmin')}
                </button>
              )}
              <button
                type="button"
                onClick={actions.accept}
                disabled={actions.busy}
                className="btn btn-press btn-primary min-w-40 disabled:opacity-60 max-sm:w-full"
              >
                <Check size={17} aria-hidden="true" />
                {t('panel.AWAITING_ACCEPTANCE.accept')}
              </button>
            </CaseStatusActions>
          )}
        </Frame>
      )

    case 'AWAITING_FIX':
      return (
        <Frame
          who={who.expert}
          title={t('fix.waitingTitle')}
          help={t('fix.waitingHelp')}
        >
          <CaseStatusLayout
            aside={
              c.due?.fix && (
                <Deadline
                  presentation="clock"
                  label={t('fix.due')}
                  dueAt={c.due.fix}
                  onExpire={actions.expire}
                />
              )
            }
          >
            {c.fixRequest && <FixRequestList fix={c.fixRequest} />}
          </CaseStatusLayout>
        </Frame>
      )

    case 'COMPLETED':
      return (
        <Frame who={who.closed} title={t('panel.COMPLETED.title')}>
          <CaseStatusNotice tone="success">
            {t(
              c.settlement?.rule === 'AUTO_CONFIRMED'
                ? 'panel.COMPLETED.AUTO_CONFIRMED'
                : 'panel.COMPLETED.USER_ACCEPTED'
            )}
          </CaseStatusNotice>
          <Rating
            rating={c.rating}
            since={c.settlement?.settledAt ?? c.updatedAt}
            onRate={actions.rate}
            busy={actions.busy}
          />
        </Frame>
      )

    case 'DISPUTED': {
      const dispute = c.dispute
      const open = Boolean(dispute && evidenceOpen(dispute))
      const evidenceDue = dispute?.extended
        ? dispute.decideBy
        : dispute?.statementDueBy
      return (
        <Frame
          who={t('panel.DISPUTED.handler')}
          title={t('panel.DISPUTED.title')}
          help={t('panel.DISPUTED.escalation')}
          icon={<Scale size={13} aria-hidden="true" />}
        >
          <CaseStatusLayout
            aside={
              open && evidenceDue ? (
                <Deadline
                  presentation="clock"
                  label={t('panel.DISPUTED.evidenceDue')}
                  dueAt={evidenceDue}
                  onExpire={actions.expire}
                />
              ) : dispute?.decideBy ? (
                <Deadline
                  presentation="clock"
                  label={t('panel.DISPUTED.decisionDue')}
                  dueAt={dispute.decideBy}
                  onExpire={actions.expire}
                />
              ) : (
                <div className="border-border-subtle flex flex-col justify-center border-t pt-4 sm:border-t-0 sm:border-l sm:pt-0 sm:pl-5">
                  <span className="text-fg-muted text-sm">
                    {t('panel.DISPUTED.decisionDue')}
                  </span>
                  <strong className="text-fg-strong num mt-1 text-base">
                    {dispute?.decideBy
                      ? f.at(dispute.decideBy)
                      : t('panel.DISPUTED.sla', { days: DISPUTE_SLA_DAYS })}
                  </strong>
                </div>
              )
            }
          >
            <CaseReviewLinks
              links={[
                {
                  target: '#dispute-report',
                  label: t('panel.DISPUTED.reportSummary'),
                },
                ...(c.live
                  ? [
                      {
                        target: '#dispute-evidence',
                        label: t('panel.DISPUTED.evidenceAndResponse'),
                      },
                    ]
                  : []),
              ]}
            />
          </CaseStatusLayout>
          {dispute?.decideBy && open && (
            <div className="text-fg flex flex-wrap items-center justify-between gap-2 text-sm">
              <span>{t('panel.DISPUTED.decisionDue')}</span>
              <span className="num text-fg-strong font-medium">
                {f.at(dispute.decideBy)}
                {dispute.extended && (
                  <span className="bg-info-soft text-info ml-2 rounded px-2 py-1 text-xs">
                    {t('panel.DISPUTED.extendedLabel')}
                  </span>
                )}
              </span>
            </div>
          )}
          {dispute?.extensionReason && open && (
            <p className="text-fg text-sm break-words">
              {t('panel.DISPUTED.extensionReason', {
                reason: dispute.extensionReason,
              })}
            </p>
          )}
          {dispute?.decisionLate && (
            <p
              role="status"
              className="bg-warning-soft text-warning rounded-lg p-3 text-sm leading-relaxed"
            >
              {t('panel.DISPUTED.late')}
            </p>
          )}
          <details
            data-dispute-context
            className="border-border-subtle group border-t pt-3 [&:not([open])]:hidden"
          >
            <summary className="text-fg-strong focus-visible:outline-accent flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold focus:outline-none focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
              {t('panel.DISPUTED.contextTitle')}
              <ArrowDown
                size={16}
                aria-hidden="true"
                className="text-fg-muted transition-transform group-open:rotate-180"
              />
            </summary>
            <div className="mt-3 space-y-4">
              {dispute && (
                <details
                  id="dispute-report"
                  className="border-border-subtle border-t pt-3"
                >
                  <summary className="text-fg-strong min-h-11 cursor-pointer text-sm font-semibold focus:outline-none focus-visible:outline-2">
                    {t('panel.DISPUTED.reportSummary')}
                  </summary>
                  <dl className="mt-3 space-y-3 text-sm">
                    <div>
                      <dt className="text-fg-muted">
                        {t('panel.DISPUTED.issue')}
                      </dt>
                      <dd className="text-fg-strong mt-1 font-semibold">
                        {dispute.issue
                          ? t(`dialogs.report.issues.${dispute.issue}`)
                          : t('panel.TERMINATED.challengeIssue')}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-fg-muted">
                        {t('panel.DISPUTED.description')}
                      </dt>
                      <dd className="text-fg-strong mt-2 leading-relaxed break-words whitespace-pre-wrap">
                        {dispute.description}
                      </dd>
                    </div>
                    <div className="flex flex-wrap justify-between gap-2">
                      <dt className="text-fg-muted">
                        {t('panel.DISPUTED.opened')}
                      </dt>
                      <dd className="num">{f.at(dispute.openedAt)}</dd>
                    </div>
                  </dl>
                </details>
              )}
              {c.live && dispute && (
                <details
                  id="dispute-evidence"
                  className="border-border-subtle scroll-mt-24 border-t pt-3"
                >
                  <summary className="text-fg-strong min-h-11 cursor-pointer text-sm font-semibold focus:outline-none focus-visible:outline-2">
                    {t('panel.DISPUTED.evidenceTitle')}
                  </summary>
                  <div className="mb-2">
                    <HelpTip label={t('panel.DISPUTED.evidenceTitle')}>
                      {t('panel.DISPUTED.evidenceHelp')}
                    </HelpTip>
                  </div>
                  <CaseAttachments
                    bare
                    presentation="review"
                    uploadPresentation="panel"
                    sourceFileName={null}
                    emptyMessage={t('panel.DISPUTED.noEvidence')}
                    caseId={c.id}
                    since={dispute.openedAt}
                    requesterUserId={me}
                    canUpload={open}
                    uploadLabel={t('live.files.evidence.add')}
                  />
                </details>
              )}
              <details
                aria-labelledby="dispute-expert-response"
                className="border-border-subtle border-t pt-3"
              >
                <summary
                  id="dispute-expert-response"
                  className="text-fg-strong min-h-11 cursor-pointer text-sm font-semibold focus:outline-none focus-visible:outline-2"
                >
                  {t('panel.DISPUTED.expertResponse')}
                </summary>
                {dispute?.expertStatement ? (
                  <div className="bg-sunken/60 mt-3 rounded-lg p-4">
                    <p className="text-fg-strong text-sm leading-relaxed break-words whitespace-pre-wrap">
                      {dispute.expertStatement}
                    </p>
                    {dispute.expertStatementAt && (
                      <time
                        dateTime={dispute.expertStatementAt}
                        className="text-fg-muted num mt-2 block text-xs"
                      >
                        {f.at(dispute.expertStatementAt)}
                      </time>
                    )}
                  </div>
                ) : (
                  <p className="text-fg mt-3 text-sm">
                    {t('panel.DISPUTED.noExpertResponse')}
                  </p>
                )}
              </details>
            </div>
          </details>
          <div className="bg-warning-soft text-warning flex items-center gap-2 rounded-lg p-3 text-sm leading-relaxed">
            <ShieldCheck size={18} aria-hidden="true" className="shrink-0" />
            <span>{t('panel.DISPUTED.holdShort')}</span>
            <HelpTip label={t('panel.DISPUTED.holdCompact')}>
              {t('panel.DISPUTED.holdNotice')}
            </HelpTip>
          </div>
          <CaseStatusActions>
            {actions.withdrawDispute && (
              <div className="ml-auto flex items-center gap-1">
                <button
                  type="button"
                  disabled={actions.busy}
                  onClick={actions.withdrawDispute}
                  className="btn btn-primary disabled:opacity-60"
                >
                  {t('live.withdrawDispute')}
                </button>
                <HelpTip label={t('live.withdrawDispute')}>
                  {t('panel.DISPUTED.withdrawHelp')}
                </HelpTip>
              </div>
            )}
          </CaseStatusActions>
        </Frame>
      )
    }

    case 'RESOLVED': {
      const decision = c.dispute?.decision
      const verdict =
        decision?.outcome === 'RESOLVE_REFUND_USER'
          ? 'upheldFull'
          : decision?.outcome === 'RESOLVE_PARTIAL'
            ? 'upheldPartial'
            : 'rejectedTitle'
      return (
        <Frame
          who={who.closed}
          title={t('panel.RESOLVED.title')}
          help={t('panel.RESOLVED.help')}
        >
          {decision ? (
            <>
              <div
                className={cn(
                  'flex items-start gap-3 rounded-lg p-4',
                  decision.outcome === 'RESOLVE_PAY_EXPERT'
                    ? 'bg-sunken'
                    : 'bg-success-soft'
                )}
              >
                <ShieldCheck
                  size={24}
                  aria-hidden="true"
                  className={cn(
                    'mt-0.5 shrink-0',
                    decision.outcome === 'RESOLVE_PAY_EXPERT'
                      ? 'text-fg-muted'
                      : 'text-success'
                  )}
                />
                <div>
                  <p className="text-fg-strong text-lg font-semibold">
                    {t(`panel.RESOLVED.${verdict}`)}
                  </p>
                  <time
                    dateTime={decision.decidedAt}
                    className="text-fg num mt-2 block text-sm"
                  >
                    {f.at(decision.decidedAt)}
                  </time>
                </div>
              </div>
              {resolvedSettlement}
              {!c.settlement && (
                <p role="status" className="text-fg text-sm">
                  {t('panel.RESOLVED.settlementPending')}
                </p>
              )}
              <details className="border-border-subtle group border-t pt-3">
                <summary className="text-fg-strong focus-visible:outline-accent flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold focus:outline-none focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                  {t('panel.RESOLVED.contextTitle')}
                  <ArrowDown
                    size={16}
                    aria-hidden="true"
                    className="text-fg-muted transition-transform group-open:rotate-180"
                  />
                </summary>
                <div className="mt-3 space-y-4">
                  <details className="border-border-subtle group border-t pt-4">
                    <summary className="text-fg-strong focus-visible:outline-accent flex min-h-11 cursor-pointer items-center justify-between gap-2 text-sm font-semibold focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2">
                      {t('panel.RESOLVED.reason')}
                      <ArrowDown
                        size={16}
                        aria-hidden="true"
                        className="text-fg-muted transition-transform group-open:rotate-180"
                      />
                    </summary>
                    <p className="text-fg-strong mt-3 text-base leading-relaxed break-words whitespace-pre-wrap">
                      {decision.reason || t('panel.RESOLVED.reasonUnavailable')}
                    </p>
                  </details>
                  <details className="border-border-subtle group border-t pt-4">
                    <summary className="text-fg-strong focus-visible:outline-border-control flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold focus:outline-none focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                      {t('panel.DISPUTED.reportSummary')}
                      <ArrowDown
                        size={16}
                        aria-hidden="true"
                        className="text-fg-muted transition-transform group-open:rotate-180"
                      />
                    </summary>
                    <p className="text-fg-strong mt-3 text-sm leading-relaxed break-words whitespace-pre-wrap">
                      {c.dispute?.description}
                    </p>
                  </details>
                  <details className="border-border-subtle group border-t pt-4">
                    <summary className="text-fg-strong focus-visible:outline-border-control flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-semibold focus:outline-none focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                      {t('panel.RESOLVED.optionalRating')}
                      <ArrowDown
                        size={16}
                        aria-hidden="true"
                        className="text-fg-muted transition-transform group-open:rotate-180"
                      />
                    </summary>
                    <div className="mt-4">
                      <Rating
                        rating={c.rating}
                        since={c.settlement?.settledAt ?? c.updatedAt}
                        onRate={actions.rate}
                        busy={actions.busy}
                      />
                    </div>
                  </details>
                </div>
              </details>
            </>
          ) : (
            <div className="space-y-3">
              <p role="status" className="text-fg">
                {t('panel.RESOLVED.loadingDecision')}
              </p>
              <button
                type="button"
                onClick={actions.expire}
                className="btn btn-secondary"
              >
                {t('retry')}
              </button>
            </div>
          )}
        </Frame>
      )
    }

    case 'CANCELLED': {
      // No settlement means the client cancelled before paying
      const rule = c.settlement?.rule
      const k =
        rule === 'EXPERT_START_TIMEOUT' ||
        rule === 'USER_CANCELLED_BEFORE_START'
          ? rule
          : 'UNPAID'
      return (
        <Frame who={who.closed} title={t(`panel.CANCELLED.${k}.title`)}>
          <CaseStatusNotice tone="success">
            {t(`panel.CANCELLED.${k}.body`)}
          </CaseStatusNotice>
        </Frame>
      )
    }

    case 'TERMINATED': {
      const rule = c.termination ?? 'SYSTEM_ERROR'
      const challenge = c.dispute?.kind === 'USER_NON_RESPONSE_CHALLENGE'
      return (
        <Frame who={who.closed} title={t('panel.TERMINATED.title')}>
          <CaseStatusNotice
            tone={
              rule === 'EXPERT_ABANDON' || rule === 'SYSTEM_ERROR'
                ? 'success'
                : 'danger'
            }
          >
            {copy(`TERMINATED.${rule}`)}
          </CaseStatusNotice>
          {/* A client left without a result may still rate the expert (TMĐT law art. 17(2)(h)) */}
          {rule === 'EXPERT_ABANDON' && (
            <Rating
              rating={c.rating}
              since={c.settlement?.settledAt ?? c.updatedAt}
              onRate={actions.rate}
              busy={actions.busy}
            />
          )}
          {rule === 'USER_NON_RESPONSE' &&
            !c.settlement &&
            !challenge &&
            actions.requestChallenge && (
              <>
                <Body>{t('panel.TERMINATED.challengeBody')}</Body>
                {c.due?.challenge && (
                  <Deadline
                    presentation="clock"
                    label={t('panel.TERMINATED.challengeDue')}
                    dueAt={c.due.challenge}
                    onExpire={actions.expire}
                  />
                )}
                <CaseStatusActions>
                  <button
                    type="button"
                    onClick={actions.requestChallenge}
                    disabled={actions.busy}
                    className="btn btn-press btn-secondary disabled:opacity-60"
                  >
                    {t('panel.TERMINATED.challenge')}
                  </button>
                </CaseStatusActions>
              </>
            )}
          {challenge && c.dispute && !c.dispute.decision && (
            <>
              <CaseStatusNotice>
                {t('panel.TERMINATED.challengeOpen')}
              </CaseStatusNotice>
              <dl className="grid gap-x-8 gap-y-4 text-sm sm:grid-cols-[10rem_minmax(0,1fr)]">
                <dt className="text-fg-muted">
                  {t('panel.DISPUTED.description')}
                </dt>
                <dd className="text-fg-strong max-w-[65ch]">
                  {c.dispute.description}
                </dd>
                <dt className="text-fg-muted">{t('panel.DISPUTED.opened')}</dt>
                <dd className="num text-fg-strong">
                  {f.at(c.dispute.openedAt)}
                </dd>
              </dl>
              <p className="text-fg-muted max-w-[65ch] text-sm">
                {t('panel.DISPUTED.sla', { days: DISPUTE_SLA_DAYS })}
              </p>
            </>
          )}
        </Frame>
      )
    }
  }
}

function InfoResponseForm({
  caseId,
  onSubmit,
  live,
  busy,
}: {
  caseId: string
  onSubmit: (text: string) => void
  live?: boolean
  busy?: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const id = useId()
  const [text, setText] = useState('')
  const [files, setFiles] = useState(0)
  const [error, setError] = useState(false)
  // A file sent for this question is an answer too; the text becomes optional (2026-12-23)
  const [sent, setSent] = useState(false)
  const textRequired = live && !sent

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() && (live ? !sent : files === 0)) return setError(true)
    onSubmit(text.trim())
  }

  return (
    <form noValidate onSubmit={submit} className="space-y-5">
      {live && (
        // Supporting documents go on the case file with who added them and when, so a later dispute can weigh them
        <div className="space-y-2">
          <h3 className="text-fg-strong text-sm font-semibold">
            {t('live.files.evidence.attachAnswer')}
          </h3>
          <EvidenceUpload
            caseId={caseId}
            presentation="panel"
            label={t('live.files.evidence.attachAnswer')}
            onUploaded={() => {
              setSent(true)
              setError(false)
            }}
          />
        </div>
      )}
      <FormField
        label={t('panel.AWAITING_USER_INFORMATION.response')}
        className={
          textRequired
            ? "[&_label>span]:after:text-danger [&_label>span]:after:ml-1 [&_label>span]:after:content-['*']"
            : undefined
        }
        htmlFor={`${id}-text`}
        help={t('panel.AWAITING_USER_INFORMATION.responseHint')}
        error={
          error
            ? live
              ? t('live.answerRequired')
              : t('panel.AWAITING_USER_INFORMATION.required')
            : undefined
        }
        errorId={`${id}-error`}
      >
        <textarea
          id={`${id}-text`}
          rows={3}
          required={textRequired}
          aria-required={textRequired}
          maxLength={2000}
          value={text}
          aria-invalid={error}
          aria-describedby={error ? `${id}-error` : undefined}
          onChange={(e) => {
            setText(e.target.value)
            setError(false)
          }}
          className={cn(
            fieldClass,
            'focus:!border-accent focus-visible:!outline-accent resize-y rounded-lg !shadow-none focus:!shadow-none focus:!outline-none focus-visible:!outline-2 focus-visible:!outline-offset-2'
          )}
        />
      </FormField>
      {/* Fills the answer instead of sending it: only one answer is allowed, so a stray tap must not use it up */}
      <div className="flex flex-wrap gap-2">
        {(['notHave', 'alreadySent'] as const).map((key) => (
          <button
            key={key}
            type="button"
            className="btn btn-secondary max-sm:w-full"
            onClick={() => {
              const quick = t(`panel.AWAITING_USER_INFORMATION.${key}Text`)
              if (!text.includes(quick))
                setText([text.trim(), quick].filter(Boolean).join('\n'))
              setError(false)
              document.getElementById(`${id}-text`)?.focus()
            }}
          >
            {t(`panel.AWAITING_USER_INFORMATION.${key}`)}
          </button>
        ))}
      </div>
      {!live && (
        <FormField
          label={t('panel.AWAITING_USER_INFORMATION.files')}
          htmlFor={`${id}-files`}
          help={t('panel.AWAITING_USER_INFORMATION.filesHint')}
        >
          <FilePicker
            id={`${id}-files`}
            onCount={(n) => {
              setFiles(n)
              setError(false)
            }}
          />
        </FormField>
      )}
      <CaseStatusActions>
        <button
          type="submit"
          disabled={busy}
          className="btn btn-press btn-primary min-w-36 disabled:opacity-60 max-sm:w-full"
        >
          {t('panel.AWAITING_USER_INFORMATION.submit')}
        </button>
      </CaseStatusActions>
    </form>
  )
}

function Stars({ n }: { n: number }) {
  return (
    <span className="flex gap-0.5" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star
          key={i}
          size={20}
          className={
            i <= n ? 'fill-indicator text-indicator' : 'text-border-control'
          }
        />
      ))}
    </span>
  )
}

/* Đánh giá một lần sau khi hồ sơ đóng có kết quả; hiện công khai trên hồ sơ chuyên gia */
function Rating({
  rating,
  since,
  onRate,
  busy = false,
}: {
  busy?: boolean
  rating: ReviewCase['rating']
  /** When the case closed; the form stays open 30 days (ReviewCase.RatingWindowDays) */
  since?: string
  onRate: (stars: number, comment: string) => void
}) {
  const { t } = useTranslation('reviewCase')
  const id = useId()
  const [stars, setStars] = useState(0)
  const [comment, setComment] = useState('')
  const [hovered, setHovered] = useState(0)
  const [error, setError] = useState(false)
  const [now] = useState(Date.now)

  if (!rating && since && now > Date.parse(since) + 30 * 86_400_000) return null

  if (rating)
    return (
      <div className="space-y-4">
        <h3 className="text-fg-strong text-sm font-semibold">
          {t('rating.yours')}
        </h3>
        <div className="mt-2 flex items-center gap-3">
          <Stars n={rating.stars} />
          <span className="text-fg-strong text-sm font-semibold">
            {t('rating.star', { count: rating.stars })}
          </span>
        </div>
        {rating.comment && (
          <p className="mt-2 max-w-[65ch]">{rating.comment}</p>
        )}
      </div>
    )

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault()
        if (busy) return
        if (!stars) return setError(true)
        onRate(stars, comment.trim())
      }}
    >
      <fieldset
        disabled={busy}
        aria-describedby={error ? `${id}-error` : undefined}
      >
        <legend className="text-fg-strong font-semibold">
          <span className="inline-flex items-center gap-2">
            {t('rating.title')}
            <span className="text-danger" aria-hidden="true">
              *
            </span>
            <HelpTip label={t('rating.title')}>{t('rating.hint')}</HelpTip>
          </span>
        </legend>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="flex gap-1" onMouseLeave={() => setHovered(0)}>
            {[1, 2, 3, 4, 5].map((n) => (
              <label
                key={n}
                onMouseEnter={() => setHovered(n)}
                className="has-[:focus-visible]:bg-accent-soft hover:bg-accent-soft relative grid size-11 cursor-pointer place-items-center rounded-lg transition-colors has-disabled:cursor-wait"
              >
                <input
                  type="radio"
                  required
                  name={`${id}-stars`}
                  value={n}
                  checked={stars === n}
                  onChange={() => {
                    setStars(n)
                    setError(false)
                  }}
                  className="sr-only"
                />
                <Star
                  size={28}
                  aria-hidden="true"
                  className={
                    n <= (hovered || stars)
                      ? 'fill-accent text-accent-text'
                      : 'text-border-control'
                  }
                />
                <span className="sr-only">
                  {t('rating.star', { count: n })}
                </span>
              </label>
            ))}
          </div>
          <span
            aria-live="polite"
            className="text-accent-text text-sm font-semibold"
          >
            {(hovered || stars) > 0
              ? t(`rating.levels.${(hovered || stars) as 1 | 2 | 3 | 4 | 5}`)
              : t('rating.selectStars')}
          </span>
        </div>
        {error && (
          <p
            id={`${id}-error`}
            role="alert"
            className="text-danger mt-1 text-sm"
          >
            {t('rating.required')}
          </p>
        )}
      </fieldset>
      <FormField
        label={t('rating.commentOptional')}
        htmlFor={`${id}-comment`}
        help={t('rating.commentHint')}
        className="mt-5"
      >
        <textarea
          id={`${id}-comment`}
          rows={3}
          maxLength={1000}
          disabled={busy}
          placeholder={t('rating.commentPlaceholder')}
          value={comment}
          onChange={(e) => setComment(e.target.value)}
          className={cn(fieldClass, 'resize-y')}
        />
      </FormField>
      <CaseStatusActions>
        <button
          type="submit"
          disabled={busy}
          aria-busy={busy}
          className="btn btn-press btn-primary min-w-36 disabled:opacity-60 max-sm:w-full"
        >
          {busy && (
            <LoaderCircle
              size={16}
              aria-hidden="true"
              className="animate-spin motion-reduce:animate-none"
            />
          )}
          {t('rating.submit')}
        </button>
      </CaseStatusActions>
    </form>
  )
}
