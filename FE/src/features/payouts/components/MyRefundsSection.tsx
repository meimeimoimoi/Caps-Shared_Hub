import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { Pagination } from '@/components/ui/navigation/pagination'
import { PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useFormatters } from '@/hooks/useFormatters'
import { caseCode } from '@/features/review-case/mapper'
import { StatusBadge } from '@/components/ui/display/status-badge'
import type { BankAccount } from '@/features/bank-accounts/types'
import { useBankAccounts } from '@/features/bank-accounts/hooks/useBankAccounts'
import { caseRefundOf } from '../hooks/useCaseRefundLine'
import { useMyPayouts } from '../hooks/useMyPayouts'
import type { MyPayout } from '../types'

const TONE = {
  sent: 'success',
  cancelled: 'neutral',
  paused: 'warning',
  needAccount: 'warning',
  failed: 'danger',
  processingBy: 'info',
  processing: 'info',
} as const

/** Where one refund stands, in the client's words: needs an account, on its way (by a date), sent or failed */
function useRefundStage() {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { accounts, isLoading, error } = useBankAccounts()
  // Same choice as billing: the account copied on the refund, else the default one. A rejected account counts as
  // none; one still waiting for staff does not need anything from the client
  const hasAccount = (p: MyPayout) =>
    isLoading ||
    !!error ||
    accounts.some(
      (a) =>
        a.status !== 'REJECTED' &&
        (a.isDefault ||
          (a.bankName === p.bankName && a.accountLast4 === p.accountLast4))
    )
  const keyOf = (p: MyPayout): keyof typeof TONE =>
    p.status === 'SUCCEEDED'
      ? 'sent'
      : p.status === 'CANCELLED'
        ? 'cancelled'
        : p.isHeld
          ? 'paused'
          : !hasAccount(p)
            ? 'needAccount'
            : p.status === 'FAILED'
              ? 'failed'
              : p.dueAt
                ? 'processingBy'
                : 'processing'
  return (p: MyPayout) => {
    const key = keyOf(p)
    const at = key === 'sent' ? p.completedAt : p.dueAt
    const date = at
      ? format.timestamp(at, 'Asia/Ho_Chi_Minh', {
          day: '2-digit',
          month: '2-digit',
          year: 'numeric',
        })
      : ''
    return {
      key,
      date,
      tone: TONE[key],
      text: t(`wallet.refunds.${key}`, { date }),
    }
  }
}

const TEXT_TONE = {
  success: 'text-success',
  neutral: 'text-fg-muted',
  warning: 'text-warning',
  danger: 'text-danger',
  info: 'text-fg-muted',
} as const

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
      <p className={`mt-0.5 ${TEXT_TONE[s.tone]}`}>{s.text}</p>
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

/** Refunds that cannot leave because no account can receive them: says why and opens the form that fixes it */
export function RefundAccountAlert({
  onFix,
}: {
  onFix: (account: BankAccount | 'new') => void
}) {
  const { t } = useTranslation('reviewCase')
  // ponytail: reads the newest page of refunds only, like CaseRefundStatus
  const { data } = useMyPayouts()
  const { accounts } = useBankAccounts()
  const stage = useRefundStage()
  if (!data?.items.some((p) => stage(p).key === 'needAccount')) return null
  const rejected = accounts.find((a) => a.isDefault)
  return (
    <div
      role="status"
      className="bg-danger-soft mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl px-5 py-4"
    >
      <TriangleAlert
        size={22}
        aria-hidden="true"
        className="text-danger shrink-0"
      />
      <div className="min-w-0 flex-1 basis-64">
        <p className="text-fg-strong font-semibold">
          {t('wallet.account.waiting')}
        </p>
        <p className="text-danger mt-0.5 text-sm">
          {rejected
            ? [
                t('wallet.account.rejected', {
                  account: `${rejected.bankName} •••• ${rejected.accountLast4}`,
                }),
                rejected.rejectionReason,
              ]
                .filter(Boolean)
                .join(': ')
            : t('wallet.account.missing')}
        </p>
      </div>
      <button
        type="button"
        className="btn btn-primary"
        onClick={() => onFix(rejected ?? 'new')}
      >
        {t(rejected ? 'wallet.account.fix' : 'wallet.account.addFirst')}
      </button>
    </div>
  )
}

/**
 * A client's case fees on their way back by bank transfer, like a "track refund" page: where each one stands and,
 * once sent, the bank reference to trace it. Staff send them from the payout queue.
 */
export function MyRefundsTable() {
  const { t } = useTranslation('reviewCase')
  const format = useFormatters()
  const { data, isLoading, error, page, setPage, pageSize, setPageSize, sort, onSort } =
    useMyPayouts()
  const stage = useRefundStage()

  if (!data?.total)
    return (
      <EmptyState
        tone={error ? 'error' : 'empty'}
        title={
          isLoading
            ? t('live.loading')
            : error
              ? t('errors.failed')
              : t('wallet.refunds.empty')
        }
      />
    )
  return (
    <>
      <table className="w-full text-left text-sm">
        <thead className="text-fg-muted">
          <tr>
            <th scope="col" className="py-3 pr-4 font-semibold">
              {t('wallet.refunds.case')}
            </th>
            <SortableTh column="status" sort={sort} onSort={onSort} className="py-3 pr-4 font-semibold">{t('wallet.status')}</SortableTh>
            <SortableTh column="amount" sort={sort} onSort={onSort} className="py-3 text-right font-semibold">{t('wallet.amount')}</SortableTh>
          </tr>
        </thead>
        <tbody>
          {data.items.map((p) => {
            const s = stage(p)
            return (
              <tr key={p.id} className="data-row border-border-subtle border-t">
                <td className="py-3 pr-4">
                  {p.reviewCaseId ? (
                    <Link
                      to={`/cases/${p.reviewCaseId}`}
                      className="text-fg-strong hover:text-accent-text num font-semibold"
                    >
                      {caseCode(p.reviewCaseId)}
                    </Link>
                  ) : (
                    t('wallet.refunds.case')
                  )}
                  {p.isExtra && (
                    <span className="text-fg-muted block">
                      {t('wallet.refunds.extra')}
                    </span>
                  )}
                </td>
                <td className="py-3 pr-4">
                  <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                    <StatusBadge
                      showIndicator={false}
                      className="whitespace-normal"
                      status={{
                        label: t(`wallet.refunds.badge.${s.key}`),
                        tone: s.tone,
                      }}
                    />
                    <span className="text-fg-muted num break-words">
                      {t(`wallet.refunds.detail.${s.key}`, { date: s.date })}
                      {p.bankRef &&
                        `, ${t('wallet.refunds.detail.ref', { ref: p.bankRef })}`}
                    </span>
                  </span>
                </td>
                <td className="text-fg-strong num py-3 text-right font-semibold whitespace-nowrap">
                  {format.money(p.amount)}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Pagination
        page={page}
        pageSize={pageSize}
        total={data.total}
        onPageChange={setPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={PAGE_SIZE_OPTIONS}
        label={t('wallet.refunds.title')}
      />
    </>
  )
}
