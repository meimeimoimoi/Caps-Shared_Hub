import { type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import {
  ArrowLeft,
  CalendarDays,
  ChevronDown,
  History,
  Info,
  LoaderCircle,
  RefreshCw,
  UserRound,
  Wallet,
} from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { formatDateTime } from '@/lib/utils'
import { formatVnd } from '@/lib/format-money'
import { caseCode } from '@/features/review-case/mapper'
import type { Payout } from '../api/payoutsApi'

const TONES = {
  PENDING: 'warning',
  PROCESSING: 'info',
  SUCCEEDED: 'success',
  FAILED: 'danger',
  CANCELLED: 'neutral',
} as const

/** Read the recipient, account and audit trail before invoking the existing payment workflow. */
export function PayoutDetail({
  payout: p,
  recipient,
  actions,
  signals,
  stage,
  busy,
  refreshing,
  refreshFailed,
  onBack,
  onRefresh,
}: {
  payout: Payout
  recipient: string
  actions: ReactNode
  signals: ReactNode
  stage: ReactNode
  busy: boolean
  refreshing: boolean
  refreshFailed: boolean
  onBack: () => void
  onRefresh: () => void
}) {
  const { t } = useTranslation(['admin', 'common'])
  const kind = t(
    p.isExtra
      ? 'payouts.kind.clientExtra'
      : p.payoutType === 'USER_REFUND'
        ? 'payouts.kind.clientRefund'
        : 'payouts.kind.expertPayout'
  )
  const reference = p.reviewCaseId ? caseCode(p.reviewCaseId) : '—'
  return (
    <div className="mx-auto w-full max-w-[1440px] min-w-0">
      <button
        type="button"
        disabled={busy}
        onClick={onBack}
        className="text-fg-muted hover:text-accent-text mb-5 inline-flex items-center gap-2 text-sm"
      >
        <ArrowLeft size={16} aria-hidden="true" />
        {t('disputes.back')}
      </button>
      <PageHeader
        title={
          <>
            {kind}{' '}
            <span className="inline-block whitespace-nowrap">
              · {reference}
            </span>
          </>
        }
        badge={
          <StatusBadge
            showIndicator={false}
            variant="solid"
            status={{
              label: p.holdReason
                ? t('payouts.ui.held')
                : t(`payouts.status.${p.status}`),
              tone: TONES[p.status],
            }}
          />
        }
        actions={
          <button
            type="button"
            onClick={onRefresh}
            disabled={refreshing || busy}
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
          <section className="paper overflow-hidden">
            <div className="divide-border-subtle grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="min-w-0 p-5 md:p-6">
                <div className="text-fg-muted flex items-center gap-2 text-sm">
                  <UserRound size={16} aria-hidden="true" />
                  {t('payouts.col.recipient')}
                </div>
                <p className="text-fg-strong mt-2 text-base font-semibold break-words">
                  {recipient}
                </p>
              </div>
              <div className="min-w-0 p-5 md:p-6">
                <div className="text-fg-muted flex items-center gap-2 text-sm">
                  <Wallet size={16} aria-hidden="true" />
                  {t('payouts.col.account')}
                </div>
                {p.bankName ? (
                  <>
                    <p className="text-fg-strong mt-2 text-base font-semibold break-words">
                      {p.bankName}{' '}
                      <span className="whitespace-nowrap tabular-nums">
                        •••• {p.accountLast4}
                      </span>
                    </p>
                    <p className="text-fg-muted mt-1 text-sm break-words">
                      {p.holderName}
                    </p>
                  </>
                ) : (
                  <p className="text-warning mt-2 text-sm">
                    {t(
                      p.payoutType === 'USER_REFUND'
                        ? 'payouts.noAccountClient'
                        : 'payouts.noAccount'
                    )}
                  </p>
                )}
              </div>
            </div>
            <dl className="border-border-subtle bg-sunken/30 grid gap-4 border-t p-5 text-sm sm:grid-cols-2 md:px-6">
              {[
                [t('payouts.col.createdAt'), p.createdAt],
                ...(p.completedAt
                  ? [[t('payouts.ui.completed'), p.completedAt]]
                  : []),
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
          {(p.holdReason || p.lastError || p.attemptsExhausted) && (
            <section className="paper p-5 md:p-6">
              <h2 className="font-serif text-xl font-semibold">
                {t('payouts.ui.attention')}
              </h2>
              {p.holdReason && (
                <div className="border-warning bg-sunken/40 text-fg-strong mt-4 border-l-4 px-4 py-3 text-sm leading-relaxed">
                  <p className="font-semibold">{t('payouts.ui.held')}</p>
                  <p className="mt-1 [overflow-wrap:anywhere] whitespace-pre-wrap">
                    {p.holdReason}
                  </p>
                  {p.holdReviewBy && (
                    <p className="mt-2">
                      {t('payouts.ui.reviewBy')}:{' '}
                      {formatDateTime(p.holdReviewBy)}
                    </p>
                  )}
                </div>
              )}
              {p.lastError && (
                <p
                  role="alert"
                  className="text-danger mt-4 text-sm leading-relaxed [overflow-wrap:anywhere]"
                >
                  {p.lastError}
                </p>
              )}
              {p.attemptsExhausted && (
                <p className="text-danger mt-4 text-sm">
                  {t('payouts.attemptsExhausted', { count: p.attemptCount })}
                </p>
              )}
            </section>
          )}
          <section className="paper p-5 md:p-6">
            <h2 className="font-serif text-xl font-semibold">
              {t('payouts.ui.timing')}
            </h2>
            <div className="mt-4 text-sm">{stage}</div>
            <dl className="divide-border-subtle mt-3 divide-y text-sm">
              {[
                [t('payouts.ui.transferable'), p.transferableFrom],
                ...(p.dueAt ? [[t('disputes.ui.deadline'), p.dueAt]] : []),
              ].map(([label, date]) => (
                <div
                  key={label}
                  className="grid gap-2 py-3 sm:grid-cols-[160px_minmax(0,1fr)]"
                >
                  <dt className="text-fg-muted">{label}</dt>
                  <dd className="text-fg-strong tabular-nums">
                    {formatDateTime(date)}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-4 flex flex-col items-start gap-2 empty:hidden">
              {signals}
            </div>
          </section>
          {p.history.length > 0 && (
            <details className="paper group">
              <summary className="rounded-control flex cursor-pointer list-none items-center gap-3 p-5 font-semibold md:p-6 [&::-webkit-details-marker]:hidden">
                <History
                  size={18}
                  className="text-fg-muted"
                  aria-hidden="true"
                />
                {t('payouts.history.title', { count: p.history.length })}
                <ChevronDown
                  size={18}
                  className="text-fg-muted ml-auto transition-transform group-open:rotate-180"
                  aria-hidden="true"
                />
              </summary>
              <ol className="border-border-subtle space-y-4 border-t p-5 text-sm md:p-6">
                {p.history.length ? (
                  p.history.map((entry, index) => (
                    <li key={index}>
                      <p className="text-fg-strong font-medium">
                        {entry.status === 'ON_HOLD'
                          ? t('payouts.hold.historyHeld')
                          : entry.status === 'RELEASED'
                            ? t('payouts.hold.historyReleased')
                            : entry.status === 'ADJUSTED'
                              ? t('payouts.hold.historyAdjusted')
                              : t(`payouts.status.${entry.status}`)}
                        {entry.attemptNo > 0 &&
                          ` · ${t('payouts.history.attempt', { n: entry.attemptNo })}`}
                      </p>
                      <p className="text-fg-muted mt-1 tabular-nums">
                        {formatDateTime(entry.at)}
                      </p>
                      {entry.note && (
                        <p className="text-fg mt-2 [overflow-wrap:anywhere] whitespace-pre-wrap">
                          {entry.note}
                        </p>
                      )}
                    </li>
                  ))
                ) : (
                  <li className="text-fg-muted">{t('payouts.ui.noHistory')}</li>
                )}
              </ol>
            </details>
          )}
        </div>
        <aside className="min-w-0 space-y-6 xl:sticky xl:top-24">
          <section className="paper p-5 md:p-6">
            <p className="text-fg-muted text-sm">{t('payouts.col.amount')}</p>
            <p className="text-fg-strong mt-2 text-3xl font-semibold break-words tabular-nums">
              {formatVnd(p.amount)}
            </p>
            {p.transferFee != null && (
              <p className="text-fg-muted mt-3 flex gap-2 text-xs leading-relaxed">
                <Info size={15} aria-hidden="true" className="shrink-0" />
                {t('payouts.fee', { fee: formatVnd(p.transferFee) })}
              </p>
            )}
            {actions && (
              <div className="border-border-subtle mt-6 border-t pt-5">
                <h2 className="font-serif text-xl font-semibold">
                  {t('payouts.ui.processing')}
                </h2>
                {busy && (
                  <p
                    role="status"
                    className="text-fg-muted mt-3 flex items-center gap-2 text-sm"
                  >
                    <LoaderCircle
                      size={16}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                    {t('common:loading')}
                  </p>
                )}
                <div
                  aria-busy={busy}
                  className="mt-5 [&_textarea]:max-w-full [&>div]:w-full [&>div]:max-w-full"
                >
                  {actions}
                </div>
              </div>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
