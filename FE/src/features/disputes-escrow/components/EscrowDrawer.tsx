import { Toast } from '@/components/ui/feedback/toast'
import { RequiredMark } from '@/components/ui/forms/required-mark'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  CircleCheck,
  RotateCw,
  TriangleAlert,
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  History,
  UserRound,
} from 'lucide-react'
import { formatDateTime } from '@/lib/utils'
import { formatVnd } from '@/lib/format-money'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { ESCROW_STATUS } from '@/lib/constants'
import { isExpertDemo } from '@/lib/expert-data-source'
import { Modal } from '@/components/ui/feedback/modal'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { TERMINATION_MATRIX } from '../constants'
import { escrowSplit } from '../utils/escrow'
import { caseCode } from '@/features/review-case/mapper'
import type { Escrow } from '../types'

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid gap-2 py-3 sm:grid-cols-[160px_minmax(0,1fr)] sm:gap-5">
      <dt className="text-fg-muted">{label}</dt>
      <dd className="text-fg-strong min-w-0 [overflow-wrap:anywhere]">
        {children}
      </dd>
    </div>
  )
}

/* Case funds are inspected separately from the payout orders that move them. */
export function EscrowDrawer({
  escrow: e,
  platformShare,
  retrying,
  onRetry,
  onMarkRefunded,
  onClose,
  onViewPayouts,
}: {
  escrow: Escrow
  platformShare: number
  retrying: boolean
  onRetry: () => void
  /** Keep the form and show the error when the request fails. */
  onMarkRefunded: (ref: string) => Promise<unknown>
  onClose: () => void
  onViewPayouts: () => void
}) {
  const { t } = useTranslation(['admin', 'common'])
  const split = escrowSplit(e, platformShare)
  const [retryConfirm, setRetryConfirm] = useState(false)
  const refundOpen =
    isExpertDemo &&
    (e.status === 'REFUND_PENDING' || e.status === 'REFUND_FAILED')
  // Step 2 of "Mark refunded": enter the transaction reference, then confirm
  const [confirming, setConfirming] = useState(false)
  const [ref, setRef] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const confirmRefund = () => {
    if (!ref.trim()) return setError(t('escrow.refund.missingRef'))
    setBusy(true)
    setError(null)
    onMarkRefunded(ref.trim())
      .then(() => setConfirming(false))
      .catch(() => setActionError(t('common:states.actionFailed')))
      .finally(() => setBusy(false))
  }

  return (
    <div className="mx-auto w-full max-w-[1440px] min-w-0">
      <button
        type="button"
        onClick={onClose}
        className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {t('disputes.back')}
      </button>
      <PageHeader
        title={
          <>
            {t('payouts.ui.escrowTab')}{' '}
            <span className="inline-block whitespace-nowrap">
              · {caseCode(e.caseId)}
            </span>
          </>
        }
        badge={
          <StatusBadge
            showIndicator={false}
            status={{
              ...ESCROW_STATUS[e.status],
              label: t(`escrow.status.${e.status}`),
            }}
          />
        }
      />
      <div className="mt-6 grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-6">
          <section className="paper overflow-hidden">
            <div className="divide-border-subtle grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              {[
                [t('escrow.col.client'), e.client],
                [t('escrow.col.expert'), e.expert],
              ].map(([label, name]) => (
                <div key={label} className="min-w-0 p-5 md:p-6">
                  <div className="text-fg-muted flex items-center gap-2 text-sm">
                    <UserRound size={16} aria-hidden="true" />
                    {label}
                  </div>
                  <p className="text-fg-strong mt-2 text-base font-semibold break-words">
                    {name}
                  </p>
                </div>
              ))}
            </div>
            <dl className="border-border-subtle bg-sunken/30 grid gap-4 border-t p-5 text-sm sm:grid-cols-2 md:px-6">
              {[
                [t('escrow.drawer.paidAt'), e.paidAt],
                [
                  e.nextLabel ? t(e.nextLabel) : t('payouts.ui.updated'),
                  e.nextAt,
                ],
              ].map(([label, date]) => (
                <div key={label}>
                  <dt className="text-fg-muted flex items-center gap-2">
                    <CalendarDays size={15} aria-hidden="true" />
                    {label}
                  </dt>
                  <dd className="text-fg-strong mt-1.5 font-medium tabular-nums">
                    {formatDateTime(date)}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          {e.failure && (
            <section role="alert" className="paper p-5 md:p-6">
              <h2 className="text-danger flex items-center gap-2 font-serif text-xl font-semibold">
                <TriangleAlert size={19} aria-hidden="true" />
                {t('escrow.drawer.failure')}
              </h2>
              <p className="text-fg mt-4 text-sm leading-relaxed [overflow-wrap:anywhere]">
                {e.failure.reason}
              </p>
              {!e.failure.retryable && (
                <p className="text-fg-muted mt-3 text-sm">
                  {t(
                    refundOpen
                      ? 'escrow.drawer.fixRefund'
                      : 'escrow.drawer.fixAccount'
                  )}
                </p>
              )}
            </section>
          )}
          <section className="paper p-5 md:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-serif text-xl font-semibold">
                {t('escrow.drawer.split')}
              </h2>
              {e.split === undefined && (
                <StatusBadge
                  showIndicator={false}
                  status={{
                    label: t('escrow.drawer.expected'),
                    tone: 'neutral',
                  }}
                />
              )}
              <HelpTip label={t('escrow.drawer.split')}>
                {t('payouts.ui.splitHelp')}
              </HelpTip>
            </div>
            <dl className="divide-border-subtle mt-4 divide-y text-sm">
              {[
                [t('escrow.drawer.total'), e.amount],
                [t('escrow.drawer.toClient'), split?.client],
                [t('escrow.drawer.toExpert'), split?.expert],
                [t('escrow.drawer.toPlatform'), split?.platform],
              ].map(([label, amount]) => (
                <div
                  key={label}
                  className="flex items-center justify-between gap-4 py-3"
                >
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="text-fg-strong font-semibold whitespace-nowrap tabular-nums">
                    {/* A held fee is not split yet */}
                    {amount == null ? '—' : formatVnd(Number(amount))}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          {(e.payosRef !== '—' ||
            e.payoutAccount !== '—' ||
            e.refundAccount ||
            e.refundRef ||
            e.termination) && (
            <section className="paper p-5 md:p-6">
              <h2 className="font-serif text-xl font-semibold">
                {t('payouts.ui.reconciliation')}
              </h2>
              <dl className="divide-border-subtle mt-4 divide-y text-sm">
                {e.payosRef !== '—' && (
                  <Row label={t('escrow.drawer.payosRef')}>{e.payosRef}</Row>
                )}
                {e.payoutAccount !== '—' && (
                  <Row label={t('escrow.drawer.account')}>
                    {e.payoutAccount}
                  </Row>
                )}
                {e.refundAccount && (
                  <Row label={t('escrow.drawer.refundAccount')}>
                    {e.refundAccount}
                  </Row>
                )}
                {e.refundRef && (
                  <Row label={t('escrow.drawer.refundRef')}>{e.refundRef}</Row>
                )}
                {e.termination && (
                  <Row label={t('escrow.drawer.reason')}>
                    {t(TERMINATION_MATRIX[e.termination].label)}
                  </Row>
                )}
              </dl>
            </section>
          )}
          <details className="paper group">
            <summary className="rounded-control flex cursor-pointer list-none items-center gap-3 p-5 font-semibold md:p-6 [&::-webkit-details-marker]:hidden">
              <History size={18} className="text-fg-muted" aria-hidden="true" />
              {t('escrow.drawer.history')}
              <ChevronDown
                size={18}
                aria-hidden="true"
                className="text-fg-muted ml-auto transition-transform group-open:rotate-180"
              />
            </summary>
            <ol className="border-border-subtle space-y-4 border-t p-5 text-sm md:p-6">
              {e.history.length ? (
                e.history.map((item, index) => (
                  <li key={index}>
                    <p className="text-fg-strong font-medium [overflow-wrap:anywhere]">
                      {item.text}
                    </p>
                    <p className="text-fg-muted mt-1 tabular-nums">
                      {formatDateTime(item.at)}
                    </p>
                  </li>
                ))
              ) : (
                <li className="text-fg-muted">{t('payouts.ui.noHistory')}</li>
              )}
            </ol>
          </details>
        </div>
        <aside className="min-w-0 space-y-6 xl:sticky xl:top-24">
          <section className="paper p-5 md:p-6">
            <p className="text-fg-muted text-sm">{t('escrow.col.amount')}</p>
            <p className="text-fg-strong mt-2 text-3xl font-semibold break-words tabular-nums">
              {formatVnd(e.amount)}
            </p>
          </section>
          <section className="paper p-5 md:p-6">
            <h2 className="font-serif text-xl font-semibold">
              {t('payouts.ui.processing')}
            </h2>
            <div className="mt-5 grid gap-3">
              <button
                type="button"
                onClick={onViewPayouts}
                className="btn btn-primary justify-between"
              >
                {t('payouts.ui.viewOrders')}
                <ArrowRight size={16} aria-hidden="true" />
              </button>
              {isExpertDemo && e.status === 'PAYOUT_FAILED' && (
                <button
                  type="button"
                  disabled={retrying || !e.failure?.retryable}
                  onClick={() => setRetryConfirm(true)}
                  className="btn btn-secondary"
                >
                  <RotateCw size={16} aria-hidden="true" />
                  {retrying ? t('escrow.retrying') : t('escrow.retry')}
                </button>
              )}
              {refundOpen && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirming(true)
                    setRef('')
                    setError(null)
                  }}
                  className="btn btn-secondary"
                >
                  <CircleCheck size={16} aria-hidden="true" />
                  {t('escrow.refund.mark')}
                </button>
              )}
              {e.status === 'DISPUTE_LOCKED' && (
                <Link
                  to={`/admin/disputes/${e.caseId}`}
                  className="btn btn-secondary no-underline"
                >
                  {t('escrow.drawer.dispute')}
                </Link>
              )}
            </div>
          </section>
        </aside>
      </div>
      {retryConfirm && (
        <Modal
          title={t('escrow.retryConfirm.title', {
            amount: formatVnd(split?.expert ?? 0),
          })}
          description={t('escrow.retryConfirm.body', {
            id: caseCode(e.caseId),
          })}
          onClose={() => setRetryConfirm(false)}
          footer={
            <>
              <button
                type="button"
                autoFocus
                onClick={() => setRetryConfirm(false)}
                className="btn btn-press btn-secondary"
              >
                {t('common:actions.cancel')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setRetryConfirm(false)
                  onRetry()
                }}
                className="btn btn-press btn-primary"
              >
                {t('escrow.retry')}
              </button>
            </>
          }
        />
      )}
      {/* Marking a refund records money already sent: same confirm pattern as every other money action */}
      {confirming && (
        <Modal
          title={t('escrow.refund.title', {
            amount: formatVnd(split?.client ?? 0),
          })}
          description={t('escrow.refund.body', {
            account: e.refundAccount ?? '',
          })}
          onClose={() => setConfirming(false)}
          preventClose={busy}
          onSubmit={confirmRefund}
          footer={
            <>
              <button
                type="button"
                onClick={() => setConfirming(false)}
                disabled={busy}
                className="btn btn-press btn-secondary"
              >
                {t('escrow.refund.cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="btn btn-press btn-primary"
              >
                {t('escrow.refund.confirm')}
              </button>
            </>
          }
        >
          <label className="mt-4 flex flex-col gap-2 text-sm font-semibold">
            <span className="flex items-center gap-2">
              <span>{t('escrow.refund.ref')}<RequiredMark /></span>
              <HelpTip label={t('escrow.refund.ref')}>
                {t('escrow.refund.refHint')}
              </HelpTip>
            </span>
            <input
              autoFocus
              value={ref}
              aria-required="true"
              onChange={(ev) => setRef(ev.target.value)}
              aria-invalid={!!error}
              aria-describedby={error ? 'refund-ref-error' : undefined}
              className="border-border-control rounded-control shadow-control bg-paper h-control num aria-[invalid=true]:border-danger border px-3 text-base font-normal"
            />
          </label>
          {actionError && <Toast message={{ tone: 'error', text: actionError }} onDone={() => setActionError(null)} />}
      {error && (
            <p
              id="refund-ref-error"
              role="alert"
              className="text-danger mt-2 text-sm"
            >
              {error}
            </p>
          )}
        </Modal>
      )}
    </div>
  )
}
