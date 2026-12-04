import { useTranslation } from 'react-i18next'
import { useFormatters } from '@/hooks/useFormatters'
import { caseCode } from '@/features/review-case/mapper'
import { useBankAccounts } from '@/features/bank-accounts/hooks/useBankAccounts'
import { BankAccountsSection } from '@/features/bank-accounts/components/BankAccountsSection'
import '@/app/layouts/expert/expert-theme.css'
import { useMyPayouts } from '../hooks/useMyPayouts'
import type { MyPayout } from '../types'

/**
 * A client's case fees on their way back by bank transfer, like a "track refund" page: where each one stands and,
 * once sent, the bank reference to trace it. Staff send them from the payout queue.
 */
export function MyRefundsSection() {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { data } = useMyPayouts()
  const { accounts } = useBankAccounts()
  const items = data?.items ?? []
  // A refund recorded before the client added an account keeps an empty snapshot until staff send it
  const hasAccount = accounts.some((a) => a.isDefault)
  if (items.length === 0) return null

  const stage = (p: MyPayout) =>
    p.status === 'SUCCEEDED'
      ? {
          tone: 'text-success',
          text: t('wallet.refunds.sent', {
            date: p.completedAt
              ? format.timestamp(p.completedAt, 'Asia/Ho_Chi_Minh')
              : '',
          }),
        }
      : p.status === 'FAILED'
        ? { tone: 'text-danger', text: t('wallet.refunds.failed') }
        : !p.bankName && !hasAccount
          ? { tone: 'text-warning', text: t('wallet.refunds.needAccount') }
          : { tone: 'text-fg-muted', text: t('wallet.refunds.processing') }

  return (
    <section aria-labelledby="w-refunds" className="mt-10">
      <h2 id="w-refunds" className="text-h2">
        {t('wallet.refunds.title')}
      </h2>
      <ul className="paper divide-border-subtle mt-4 divide-y">
        {items.map((p) => {
          const s = stage(p)
          return (
            <li
              key={p.id}
              className="flex flex-wrap items-start justify-between gap-3 p-4"
            >
              <div className="min-w-0">
                <p className="text-fg-strong font-semibold">
                  {p.reviewCaseId
                    ? caseCode(p.reviewCaseId)
                    : t('wallet.refunds.case')}
                </p>
                <p className={`mt-0.5 text-sm ${s.tone}`}>{s.text}</p>
                {p.bankRef && (
                  <p className="text-fg-muted num mt-0.5 text-xs">
                    {t('wallet.refunds.bankRef', { ref: p.bankRef })}
                  </p>
                )}
              </div>
              <p className="num text-fg-strong font-semibold">
                {format.number(p.amount)} ₫
              </p>
            </li>
          )
        })}
      </ul>
      {/* Where the refunds go; the section is the experts' one, so it takes the expert theme without its layout */}
      <div className="expert-portal !block !min-h-0 !bg-transparent">
        <BankAccountsSection />
      </div>
    </section>
  )
}
