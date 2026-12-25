import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { useMutation } from '@tanstack/react-query'
import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  CircleCheck,
  ChevronDown,
  LoaderCircle,
  MessageSquareText,
  RefreshCw,
} from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Modal } from '@/components/ui/feedback/modal'
import { formatDateTime } from '@/lib/utils'
import { ApiError } from '@/lib/api-client'
import { AdminCaseChat } from '@/features/review-case/components/CaseChat'
import { caseCode } from '@/features/review-case/mapper'
import type { ManagedUser } from '@/features/user-management/types'
import type { ExpertInfo } from '../api/bankReviewApi'
import { closeExpertReport, type ExpertReport } from '../api/disputesApi'

const MIN_OUTCOME = 10

/** Reports record an investigation; linked account and payout actions retain their own workflows. */
export function ExpertReportDetail({
  report,
  expert,
  expertName,
  reporter,
  reporterName,
  onBack,
  onRefresh,
  refreshing,
  refreshFailed,
  onClosed,
}: {
  report: ExpertReport
  expert: ExpertInfo | null
  expertName: string
  reporter: ManagedUser | null
  reporterName: string
  onBack: () => void
  onRefresh: () => void
  refreshing: boolean
  refreshFailed: boolean
  onClosed: () => Promise<unknown>
}) {
  const { t } = useTranslation(['admin', 'common'])
  const id = useId()
  const [outcome, setOutcome] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [showChat, setShowChat] = useState(false)
  const [confirming, setConfirming] = useState(false)
  const [refund, setRefund] = useState(false)
  const close = useMutation({
    mutationFn: () => closeExpertReport(report, outcome.trim(), refund),
    onSuccess: async () => {
      setConfirming(false)
      await onClosed()
    },
  })
  const done = !!report.closedAt || close.isSuccess
  const tooShort = submitted && outcome.trim().length < MIN_OUTCOME
  const known: Record<string, string> = {
    EXPERT_REPORT_CLOSED: t('reports.errors.EXPERT_REPORT_CLOSED'),
    REPORT_REASON_INVALID: t('reports.errors.REPORT_REASON_INVALID'),
  }
  const serverError =
    close.error instanceof ApiError && close.error.code
      ? (known[close.error.code] ?? t('reports.ui.closeFailed'))
      : close.error
        ? t('reports.ui.closeFailed')
        : null
  return (
    <div className="mx-auto w-full max-w-[1440px] min-w-0">
      <button
        type="button"
        onClick={onBack}
        className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {t('disputes.back')}
      </button>
      <PageHeader
        title={
          <>
            {t('reports.title')}{' '}
            <span className="inline-block whitespace-nowrap">
              · {caseCode(report.reviewCaseId)}
            </span>
          </>
        }
        help={t('reports.help')}
        badge={
          <StatusBadge
            showIndicator={false}
            variant="solid"
            status={{
              label: t(done ? 'reports.closed' : 'reports.open'),
              tone: done ? 'success' : 'warning',
            }}
          />
        }
        actions={
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || close.isPending}
            aria-busy={refreshing}
            className="btn btn-secondary min-w-32"
          >
            <RefreshCw
              size={16}
              className={refreshing ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('disputes.ui.refresh')}
          </button>
        }
      />
      {refreshFailed && (
        <p role="alert" className="text-warning mt-4 text-sm">
          {t('disputes.ui.refreshFailed')}
        </p>
      )}
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-6">
          <section
            className="paper overflow-hidden"
            aria-label={t('disputes.ui.information')}
          >
            <div className="divide-border-subtle grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              {[
                [t('reports.reporter'), reporterName, reporter?.email],
                [t('reports.expert'), expertName, expert?.email],
              ].map(([label, name, email]) => (
                <div key={label} className="min-w-0 p-5 md:p-6">
                  <div className="text-fg-muted text-sm">{label}</div>
                  <p className="text-fg-strong mt-2 text-base font-semibold break-words">
                    {label === t('reports.reporter') && reporter ? (
                      <Link
                        to={`/admin/users?user=${report.reporterUserId}`}
                        className="hover:text-accent-text no-underline hover:underline"
                      >
                        {name}
                      </Link>
                    ) : (
                      name
                    )}
                  </p>
                  {email && (
                    <p className="text-fg-muted mt-1 text-sm break-all">
                      {email}
                    </p>
                  )}
                </div>
              ))}
            </div>
            <dl className="border-border-subtle bg-sunken/30 grid gap-4 border-t p-5 text-sm sm:grid-cols-2 md:px-6">
              {[
                [t('reports.at'), report.createdAt],
                ...(report.closedAt
                  ? [[t('reports.closedAt'), report.closedAt]]
                  : []),
              ].map(([label, date]) => (
                <div key={label}>
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="text-fg-strong mt-1.5 font-medium tabular-nums">
                    {formatDateTime(date)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="paper p-5 md:p-6">
            {/* Same plain heading as the dispute detail sections */}
            <h2 className="font-serif text-xl font-semibold">
              {t('reports.ui.content')}
            </h2>
            <p className="text-fg-strong mt-5 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
              {report.reason}
            </p>
          </section>
          <details
            className="paper group"
            onToggle={(event) => setShowChat(event.currentTarget.open)}
          >
            <summary className="rounded-control focus-visible:outline-accent flex cursor-pointer list-none items-center gap-3 p-5 font-semibold md:p-6 [&::-webkit-details-marker]:hidden">
              <MessageSquareText
                size={18}
                className="text-fg-muted shrink-0"
                aria-hidden="true"
              />
              {t('reports.ui.messages')}
              <ChevronDown
                size={18}
                aria-hidden="true"
                className="text-fg-muted ml-auto shrink-0 transition-transform group-open:rotate-180"
              />
            </summary>
            {showChat && (
              <div className="border-border-subtle border-t p-5 md:p-6">
                <AdminCaseChat caseId={report.reviewCaseId} bare />
              </div>
            )}
          </details>
          {done && (
            <section className="paper p-5 md:p-6">
              <h2 className="flex items-center gap-2 font-serif text-xl font-semibold">
                <CircleCheck
                  size={20}
                  className="text-success"
                  aria-hidden="true"
                />
                {t('reports.outcome')}
              </h2>
              <p className="text-fg-strong mt-4 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
                {report.outcome ?? outcome}
              </p>
            </section>
          )}
        </div>
        <aside className="min-w-0 space-y-6 xl:sticky xl:top-24">
          {!done ? (
            <section className="paper overflow-hidden">
              <div className="border-border-subtle bg-sunken/50 flex items-center gap-2 border-b p-5 md:px-6">
                <h2 className="font-serif text-xl font-semibold">
                  {t('reports.ui.processing')}
                </h2>
                <HelpTip label={t('reports.ui.processing')}>
                  {t('reports.ui.processingHelp')}
                </HelpTip>
              </div>
              <form
                noValidate
                className="p-5 md:p-6"
                onSubmit={(event) => {
                  event.preventDefault()
                  setSubmitted(true)
                  if (
                    outcome.trim().length >= MIN_OUTCOME &&
                    !close.isPending
                  ) {
                    close.reset()
                    setConfirming(true)
                  }
                }}
              >
                <div className="mb-2 flex items-center gap-2">
                  <label
                    htmlFor={`${id}-outcome`}
                    className="text-fg-strong text-sm font-semibold"
                  >
                    {t('reports.ui.resultLabel')}
                  </label>
                  <HelpTip label={t('reports.outcome')}>
                    {t('reports.outcomeShort', { min: MIN_OUTCOME })}
                  </HelpTip>
                </div>
                <textarea
                  id={`${id}-outcome`}
                  rows={5}
                  maxLength={2000}
                  value={outcome}
                  disabled={close.isPending}
                  onChange={(event) => setOutcome(event.target.value)}
                  aria-invalid={tooShort || undefined}
                  aria-describedby={
                    tooShort || serverError ? `${id}-error` : undefined
                  }
                  className="border-border-control rounded-control bg-paper text-fg-strong placeholder:text-fg-muted focus-visible:border-accent aria-invalid:border-danger block w-full resize-none border px-3 py-3 text-sm focus-visible:outline-none"
                  placeholder={t('reports.ui.resultPlaceholder')}
                />
                <div className="mt-2 flex min-h-5 items-start justify-between gap-3 text-xs">
                  <span
                    id={`${id}-error`}
                    role={tooShort || serverError ? 'alert' : undefined}
                    className="text-danger"
                  >
                    {tooShort
                      ? t('reports.outcomeShort', { min: MIN_OUTCOME })
                      : !confirming
                        ? serverError
                        : null}
                  </span>
                  <span className="text-fg-muted shrink-0 tabular-nums">
                    {outcome.trim().length}/2000
                  </span>
                </div>
                {report.canRefundCase && (
                  <button
                    type="submit"
                    disabled={close.isPending}
                    onClick={() => setRefund(true)}
                    className="btn btn-primary mt-3 w-full"
                  >
                    {t('reports.ui.refund')}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={close.isPending}
                  onClick={() => setRefund(false)}
                  className={`btn mt-3 w-full ${report.canRefundCase ? 'btn-secondary' : 'btn-primary'}`}
                >
                  {t('reports.close')}
                </button>
              </form>
            </section>
          ) : null}
          <section className="paper p-5 md:p-6">
            <div className="flex items-center gap-2">
              <h2 className="font-serif text-xl font-semibold">
                {t('reports.ui.related')}
              </h2>
              <HelpTip label={t('reports.ui.related')}>
                {t('reports.ui.processingHelp')}
              </HelpTip>
            </div>
            <div className="divide-border-subtle mt-4 grid divide-y">
              <Link
                to={`/admin/escrow?recipient=${report.expertUserId}`}
                className="text-fg-strong hover:text-accent-text focus-visible:outline-accent flex min-h-12 items-center justify-between gap-3 py-3 text-sm font-medium no-underline"
              >
                {t('reports.holdPayout')}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link
                to={`/admin/users?user=${report.expertUserId}`}
                className="text-fg-strong hover:text-accent-text focus-visible:outline-accent flex min-h-12 items-center justify-between gap-3 py-3 text-sm font-medium no-underline"
              >
                {t('reports.ui.manageAccount')}
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              {expert?.email && (
                <Link
                  to={`/admin/experts?q=${encodeURIComponent(expert.email)}`}
                  className="text-fg-strong hover:text-accent-text focus-visible:outline-accent flex min-h-12 items-center justify-between gap-3 py-3 text-sm font-medium no-underline"
                >
                  {t('reports.viewExpert')}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
            </div>
          </section>
        </aside>
      </div>
      {confirming && (
        <Modal
          title={t(
            refund ? 'reports.ui.refundConfirmTitle' : 'reports.ui.confirmTitle'
          )}
          preventClose={close.isPending}
          onClose={() => setConfirming(false)}
          footer={
            <>
              <button
                type="button"
                autoFocus
                disabled={close.isPending}
                onClick={() => setConfirming(false)}
                className="btn btn-secondary"
              >
                {t('common:actions.cancel')}
              </button>
              <button
                type="button"
                disabled={close.isPending}
                aria-busy={close.isPending}
                onClick={() => close.mutate()}
                className="btn btn-primary"
              >
                {close.isPending && (
                  <LoaderCircle
                    size={16}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                )}
                {t(refund ? 'reports.ui.refund' : 'reports.close')}
              </button>
            </>
          }
        >
          <div className="mt-5 space-y-5">
            <div className="bg-sunken/50 border-border-subtle rounded-control border p-4">
              <div className="flex items-center gap-3">
                <CheckCheck
                  size={21}
                  className="text-accent-text shrink-0"
                  aria-hidden="true"
                />
                <p className="text-fg-strong text-sm font-semibold">
                  {caseCode(report.reviewCaseId)}
                </p>
              </div>
              <p className="text-fg mt-3 text-sm leading-relaxed">
                {t(
                  refund
                    ? 'reports.ui.refundConfirmBody'
                    : 'reports.ui.confirmBody'
                )}
              </p>
            </div>
            <div>
              <h3 className="text-fg-strong text-sm font-semibold">
                {t('reports.outcome')}
              </h3>
              <p className="border-border-subtle rounded-control text-fg mt-2 max-h-40 overflow-y-auto border p-3 text-sm leading-relaxed [overflow-wrap:anywhere] whitespace-pre-wrap">
                {outcome.trim()}
              </p>
            </div>
            {serverError && (
              <p role="alert" className="text-danger text-sm">
                {serverError}
              </p>
            )}
          </div>
        </Modal>
      )}
    </div>
  )
}
