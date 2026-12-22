import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Pagination } from '@/components/ui/navigation/pagination'
import { PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useFormatters } from '@/hooks/useFormatters'
import { caseCode } from '@/features/review-case/mapper'
import { useBankAccounts } from '@/features/bank-accounts/hooks/useBankAccounts'
import { BankAccountsSection } from '@/features/bank-accounts/components/BankAccountsSection'
import '@/app/layouts/expert/expert-theme.css'
import { caseRefundOf } from '../hooks/useCaseRefundLine'
import { useMyPayouts } from '../hooks/useMyPayouts'
import type { MyPayout } from '../types'

/** Where one refund stands, in the client's words: needs an account, on its way (by a date), sent or failed */
function useRefundStage() {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { accounts } = useBankAccounts()
  // A refund recorded before the client added an account keeps an empty snapshot until staff send it; a rejected
  // account counts as none, the client has to give another one
  const hasAccount = accounts.some(
    (a) => a.isDefault && a.status !== 'REJECTED'
  )
  const day = (at: string) =>
    format.timestamp(at, 'Asia/Ho_Chi_Minh', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  return (p: MyPayout) =>
    p.status === 'SUCCEEDED'
      ? {
          tone: 'text-success',
          text: t('wallet.refunds.sent', {
            date: p.completedAt
              ? format.timestamp(p.completedAt, 'Asia/Ho_Chi_Minh')
              : '',
          }),
        }
      : p.status === 'CANCELLED'
        ? { tone: 'text-fg-muted', text: t('wallet.refunds.cancelled') }
        : p.isHeld
          ? { tone: 'text-warning', text: t('wallet.refunds.paused') }
          : p.status === 'FAILED'
            ? { tone: 'text-danger', text: t('wallet.refunds.failed') }
            : !p.bankName && !hasAccount
              ? { tone: 'text-warning', text: t('wallet.refunds.needAccount') }
              : p.dueAt
                ? {
                    tone: 'text-fg-muted',
                    text: t('wallet.refunds.processingBy', {
                      date: day(p.dueAt),
                    }),
                  }
                : {
                    tone: 'text-fg-muted',
                    text: t('wallet.refunds.processing'),
                  }
}

/** On a closed case: how much comes back for it and where that transfer stands, with the way to the Wallet */
export function CaseRefundStatus({ caseId }: { caseId: string }) {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const stage = useRefundStage()
  const { data } = useMyPayouts()
  const refund = caseRefundOf(data?.items, caseId)
  if (!refund) return null
  const s = stage(refund)
  return (
    <div className="border-border-subtle mt-4 max-w-[65ch] rounded-md border p-3 text-sm">
      <p className="text-fg-strong font-semibold">
        {t('wallet.refunds.forCase', { amount: format.money(refund.amount) })}
      </p>
      <p className={`mt-0.5 ${s.tone}`}>{s.text}</p>
      {refund.bankRef && (
        <p className="text-fg-muted num mt-0.5 text-xs">
          {t('wallet.refunds.bankRef', { ref: refund.bankRef })}
        </p>
      )}
      <Link
        to="/wallet"
        className="mt-1 inline-block font-semibold underline underline-offset-2"
      >
        {t('wallet.refunds.open')}
      </Link>
    </div>
  )
}

/**
 * A client's case fees on their way back by bank transfer, like a "track refund" page: where each one stands and,
 * once sent, the bank reference to trace it. Staff send them from the payout queue.
 */
export function MyRefundsSection() {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { data, isLoading, error, page, setPage, pageSize, setPageSize } = useMyPayouts()
  const stage = useRefundStage()
  const items = data?.items ?? []

  return (
    <section aria-labelledby="w-refunds" className="space-y-6">
      <div>
      <h2 id="w-refunds" className="text-fg-strong font-sans text-lg font-semibold">
        {t('wallet.refunds.title')}
      </h2>
      <ul className="border-border-subtle bg-paper divide-border-subtle mt-3 divide-y rounded-t-xl border">
        {items.length === 0 && <li><EmptyState tone={error ? 'error' : 'empty'} title={isLoading ? t('live.loading') : error ? t('errors.failed') : t('wallet.refunds.empty')} /></li>}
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
                  {p.isExtra && ` · ${t('wallet.refunds.extra')}`}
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
      {(!data || data.total === 0) && <div className="border-border-subtle rounded-b-xl border-b" />}
      {data && data.total > 0 && <div className="shared-table-footer rounded-b-xl border border-t-0 border-border-subtle bg-paper"><Pagination page={page} pageSize={pageSize} total={data.total} onPageChange={setPage} onPageSizeChange={setPageSize} pageSizeOptions={PAGE_SIZE_OPTIONS} label={t('wallet.refunds.title')} /></div>}
      </div>
      {/* Where the refunds go; the section is the experts' one, so it takes the expert theme without its layout */}
      <div className="expert-portal !block !min-h-0 !bg-transparent">
        <BankAccountsSection ownerKind="CLIENT" />
      </div>
    </section>
  )
}
