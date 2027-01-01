import { useTranslation } from 'react-i18next'
import { settle } from '../settlement'
import type { ReviewCase } from '../types'
import { useCaseFormat } from '../ui'
import { SettlementStatement } from './SettlementStatement'
import { useSettlementReason } from '../hooks/useSettlementReason'
import { useCaseRefundLine } from '@/features/payouts/hooks/useCaseRefundLine'
import { Link } from 'react-router-dom'
import { ChevronDown } from 'lucide-react'
import { HelpTip } from '@/components/ui/feedback/help-tip'

/* The client's settlement receipt: what came back to them out of what they paid. The expert's and the
   platform's shares are internal and never shown here. */
export function SettlementReceipt({
  caseId,
  amount,
  settlement,
  code,
  serviceName,
  paidAt,
  bare = false,
}: {
  caseId: string
  amount: number
  settlement: NonNullable<ReviewCase['settlement']>
  code: string
  serviceName: string
  paidAt?: string | null
  bare?: boolean
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const reason = useSettlementReason()
  // Where the refund transfer stands, so the statement never reads as money already back
  const refundLine = useCaseRefundLine(caseId)
  // The backend's settled refund wins; the policy split is only an estimate for fixture cases
  const refund = settlement.amounts
    ? (settlement.amounts.clientRefund ?? 0)
    : settle(amount, settlement.rule).refund

  const isDispute = settlement.rule.startsWith('RESOLVE_')
    const actualRefund = settlement.amounts
      ? settlement.amounts.clientRefund
      : refund
    return (
      <section
        className={
          bare
            ? 'border-border-subtle border-t pt-5'
            : 'paper border-border-subtle rounded-2xl border p-5 shadow-none md:p-6'
        }
        aria-labelledby="settlement-title"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <h2
              id="settlement-title"
              className="text-fg-strong scroll-mt-24 font-sans text-xl font-semibold"
            >
              {t('settlement.resolvedTitle')}
            </h2>
            <HelpTip label={t('settlement.resolvedTitle')}>
              {t('settlement.resolvedHelp')}
            </HelpTip>
          </div>
        </div>
        <dl className="mt-5 grid gap-3 sm:grid-cols-3">
          {[
            [
              t('settlement.approvedRefund'),
              actualRefund == null
                ? t('settlement.unknownAmount')
                : f.money(actualRefund),
            ],
            [
              t('settlement.allocated'),
              actualRefund == null
                ? t('settlement.unknownAmount')
                : f.money(amount - actualRefund),
            ],
            [t('settlement.gross'), f.money(amount)],
          ].map(([label, value], index) => (
            <div
              key={label}
              className={
                index === 0 && actualRefund != null && actualRefund > 0
                  ? 'bg-success-soft rounded-lg p-4'
                  : 'bg-sunken/60 rounded-lg p-4'
              }
            >
              <dt className="text-fg text-sm">{label}</dt>
              <dd
                className={
                  index === 0 && actualRefund != null && actualRefund > 0
                    ? 'text-success num mt-2 text-2xl font-semibold'
                    : 'text-fg-strong num mt-2 text-xl font-semibold'
                }
              >
                {value}
              </dd>
            </div>
          ))}
        </dl>
        {actualRefund != null && actualRefund > 0 ? (
          // Transfer status is a quiet line under the figures, not a second tinted box
          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-sm">
            <p className="text-fg leading-relaxed">
              {refundLine ?? t('settlement.transferUnknown')}
            </p>
            <Link
              to="/wallet"
              className="text-accent-text inline-flex min-h-10 items-center rounded-md font-medium underline underline-offset-4"
            >
              {t('wallet.refunds.open')}
            </Link>
          </div>
        ) : actualRefund === 0 ? (
          <p className="text-fg mt-4 text-sm">
            {t('settlement.noRefundResolved')}
          </p>
        ) : null}
        <details className="group border-border-subtle mt-4 border-t pt-3">
          <summary className="text-fg-strong focus-visible:outline-accent flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 [&::-webkit-details-marker]:hidden">
            {t('settlement.details')}
            <ChevronDown
              size={18}
              aria-hidden="true"
              className="text-fg-muted shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            />
          </summary>
          <dl className="mt-3 space-y-3 text-sm">
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-fg-muted">{t('settlement.policy')}</dt>
              <dd className="text-fg-strong font-medium">
                {isDispute ? t('settlement.resolvedPolicy') : settlement.amounts ? reason(settlement.amounts.refundReason) : t(`settlement.rules.${settlement.rule}`)}
              </dd>
            </div>
            <div className="flex flex-wrap justify-between gap-2">
              <dt className="text-fg-muted">{t('settlement.settledAt')}</dt>
              <dd className="text-fg-strong num">
                {f.at(settlement.settledAt)}
              </dd>
            </div>
          </dl>
          {settlement.amounts && actualRefund != null && (
            <SettlementStatement
              role="CLIENT"
              code={code}
              serviceName={serviceName}
              fee={amount}
              paidAt={paidAt}
              settlement={settlement.amounts}
              refundStatus={refundLine}
            />
          )}
        </details>
      </section>
    )
}
