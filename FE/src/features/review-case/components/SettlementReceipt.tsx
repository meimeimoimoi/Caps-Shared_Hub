import { useTranslation } from 'react-i18next'
import { SETTLEMENT_POLICY, settle } from '../settlement'
import type { ReviewCase } from '../types'
import { useCaseFormat } from '../ui'
import { SettlementStatement } from './SettlementStatement'
import { useSettlementReason } from '../hooks/useSettlementReason'
import { useCaseRefundLine } from '@/features/payouts/hooks/useCaseRefundLine'

/* The client's settlement receipt: what came back to them out of what they paid. The expert's and the
   platform's shares are internal and never shown here. */
export function SettlementReceipt({
  caseId,
  amount,
  settlement,
  code,
  serviceName,
  paidAt,
}: {
  caseId: string
  amount: number
  settlement: NonNullable<ReviewCase['settlement']>
  code: string
  serviceName: string
  paidAt?: string | null
}) {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const reason = useSettlementReason()
  // Where the refund transfer stands, so the statement never reads as money already back
  const refundLine = useCaseRefundLine(caseId)
  const { type } = SETTLEMENT_POLICY[settlement.rule]
  // The backend's settled refund wins; the policy split is only an estimate for fixture cases
  const refund = settlement.amounts
    ? (settlement.amounts.clientRefund ?? 0)
    : settle(amount, settlement.rule).refund

  return (
    <section className="paper p-6 md:p-8" aria-labelledby="settlement-title">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="eyebrow">{t(`settlement.types.${type}`)}</p>
          <h2 id="settlement-title" className="text-h2 mt-1 font-serif">
            {t('settlement.title')}
          </h2>
        </div>
        <p className="num text-fg-muted text-sm">{settlement.ref}</p>
      </div>

      <dl className="mt-5">
        <div className="border-border-subtle flex items-center justify-between gap-4 border-b py-3">
          <dt>{t('settlement.refund')}</dt>
          <dd className="num text-fg-strong font-semibold">{f.money(refund)}</dd>
        </div>
        <div className="border-border-strong flex items-center justify-between gap-4 border-t-2 pt-3">
          <dt className="text-fg-strong font-semibold">
            {t('settlement.gross')}
          </dt>
          <dd className="num text-fg-strong text-h2 font-semibold">
            {f.money(amount)}
          </dd>
        </div>
      </dl>

      <dl className="mt-6 grid gap-x-8 gap-y-3 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-fg-muted">{t('settlement.policy')}</dt>
          <dd className="text-fg-strong mt-0.5">
            {/* The backend names the rule; the estimate only stands in for fixture cases */}
            {settlement.amounts
              ? reason(settlement.amounts.refundReason)
              : t(`settlement.rules.${settlement.rule}`)}
          </dd>
        </div>
        <div>
          <dt className="text-fg-muted">{t('settlement.settledAt')}</dt>
          <dd className="num text-fg-strong mt-0.5">
            {f.at(settlement.settledAt)}
          </dd>
        </div>
      </dl>
      <p className="text-fg-muted text-caption mt-5">{t('settlement.once')}</p>
      {settlement.amounts && (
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
    </section>
  )
}
