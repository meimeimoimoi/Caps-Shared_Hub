import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { PageHeader } from '@/components/ui/layout/page-header'
import { Pagination } from '@/components/ui/navigation/pagination'
import { useCreditOverview } from '@/features/credits/hooks/useCreditOverview'
import { BankAccountsSection } from '@/features/bank-accounts/components/BankAccountsSection'
import type { BankAccount } from '@/features/bank-accounts/types'
import {
  MyRefundsTable,
  RefundAccountAlert,
} from '@/features/payouts/components/MyRefundsSection'
import { useMyPayouts } from '@/features/payouts/hooks/useMyPayouts'
import { useClientCases } from '@/features/review-case/hooks/useReviewCases'
import { FUNDS_TONE, fundsOf, useCaseFormat } from '@/features/review-case/ui'
import { usePageTitle } from '@/hooks/usePageTitle'
import { isExpertDemo } from '@/lib/expert-data-source'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'

// The demo has no billing: only the fees show there
const TABS = isExpertDemo ? (['fees'] as const) : (['refunds', 'fees'] as const)

/** Payments and refunds: the totals, then refunds and paid fees in two tabs next to the account refunds go to. */
export default function WalletPage() {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const location = useLocation()
  const navigate = useNavigate()
  const [unknownPaymentReturn, setUnknownPaymentReturn] = useState(false)
  const payments = useCreditOverview()
  // PayOS sends the client back here; billing, not the browser, knows which case the order paid
  useEffect(() => {
    const orderCode = new URLSearchParams(location.search).get('orderCode')
    if (!orderCode || !payments.data) return
    const caseId = payments.data.payments.find(
      (payment) => payment.orderCode === orderCode
    )?.reviewCaseId
    if (caseId)
      navigate(`/cases/${encodeURIComponent(caseId)}`, {
        replace: true,
        state: { pay: true },
      })
    else setUnknownPaymentReturn(true)
  }, [location.search, navigate, payments.data])

  const query = useClientCases()
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const fees = query.cases
    .filter((c) => fundsOf(c) !== 'none')
    .map((c) => ({
      ...c,
      funds: fundsOf(c) as 'held' | 'locked' | 'settled',
      paidAt: c.timeline.find((e) => e.event === 'paid')?.at,
    }))
    .sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? ''))

  const sorted = useTableSort(fees, {
    title: (c) => c.title,
    paidAt: (c) => Date.parse(c.paidAt ?? ''),
    amount: (c) => c.amount,
    status: (c) => ['held', 'locked', 'settled'].indexOf(c.funds),
  })
  const onFeeSort = (key: string) => {
    sorted.onSort(key)
    setPage(1)
  }
  const refunds = useMyPayouts(!isExpertDemo).data
  const [tab, setTab] = useState<(typeof TABS)[number]>(TABS[0])
  const bankForm = useState<BankAccount | 'new' | null>(null)
  const totals = [
    [
      'held',
      query.isPending || query.isError
        ? undefined
        : fees.reduce(
            (sum, c) => sum + (c.funds === 'settled' ? 0 : c.amount),
            0
          ),
    ],
    ['unsent', refunds?.unsentAmount],
    ['paid', refunds?.paidAmount],
  ] as const
  const counts = { refunds: refunds?.total, fees: fees.length }

  usePageTitle(t('nav.wallet'))

  return (
    <>
      <PageHeader
        className="[&_h1]:font-sans [&_h1]:text-3xl [&_h1]:font-semibold"
        title={t('nav.wallet')}
        help={t('wallet.lead')}
      />
      {unknownPaymentReturn && (
        <div
          role="status"
          className="bg-info-soft text-info mt-5 rounded-lg p-4 text-sm"
        >
          {t('wallet.topup.unknownReturn')}
        </div>
      )}

      {!isExpertDemo && (
        <>
          <RefundAccountAlert onFix={bankForm[1]} />
          <dl className="border-border-subtle bg-paper mt-5 grid gap-x-8 gap-y-4 rounded-2xl border px-6 py-5 sm:grid-cols-3">
            {totals.map(([key, amount]) => (
              <div
                key={key}
                className="max-sm:flex max-sm:items-center max-sm:justify-between"
              >
                <dt className="text-fg-muted flex min-h-8 items-center gap-1.5 text-sm">
                  {t(`wallet.totals.${key}`)}
                  {key === 'held' && (
                    <HelpTip label={t('wallet.totals.held')}>
                      <Trans ns="reviewCase" i18nKey="wallet.escrowNote" />
                    </HelpTip>
                  )}
                </dt>
                <dd
                  className={`num text-xl font-semibold sm:text-2xl ${key === 'unsent' && amount ? 'text-accent-text' : 'text-fg-strong'}`}
                >
                  {amount === undefined ? '–' : f.money(amount)}
                </dd>
              </div>
            ))}
          </dl>
        </>
      )}

      <div
        className={
          isExpertDemo
            ? 'mt-5'
            : 'mt-5 grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_23rem]'
        }
      >
        <div className="border-border-subtle bg-paper min-w-0 rounded-2xl border px-5 pt-1 pb-4">
          <div
            role="tablist"
            aria-label={t('nav.wallet')}
            className="border-border-subtle flex gap-7 border-b"
            onKeyDown={(event) => {
              if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
              const next = TABS.find((x) => x !== tab)
              if (!next) return
              event.preventDefault()
              setTab(next)
              document.getElementById(`w-${next}-tab`)?.focus()
            }}
          >
            {TABS.map((x) => (
              <button
                key={x}
                type="button"
                role="tab"
                id={`w-${x}-tab`}
                aria-controls="w-panel"
                aria-selected={tab === x}
                tabIndex={tab === x ? 0 : -1}
                onClick={() => setTab(x)}
                className={`min-h-12 cursor-pointer border-b-[3px] font-semibold ${tab === x ? 'border-accent text-fg-strong' : 'text-fg-muted hover:text-fg-strong border-transparent'}`}
              >
                {t(`wallet.tabs.${x}`)}{' '}
                <span className="num font-normal">{counts[x]}</span>
              </button>
            ))}
          </div>
          <div role="tabpanel" id="w-panel" aria-labelledby={`w-${tab}-tab`}>
            {tab === 'refunds' ? (
              <MyRefundsTable />
            ) : (
              <>
                <h2 className="sr-only">{t('wallet.fees')}</h2>
                {fees.length === 0 ? (
                  <EmptyState
                    tone={query.isError ? 'error' : 'empty'}
                    title={
                      query.isPending
                        ? t('live.loading')
                        : query.isError
                          ? t('errors.failed')
                          : t('wallet.feesEmpty')
                    }
                    actions={
                      query.isError && (
                        <button
                          type="button"
                          onClick={() => void query.refetch()}
                          className="btn btn-secondary"
                        >
                          {t('retry')}
                        </button>
                      )
                    }
                  />
                ) : (
                  <>
                    <table className="w-full text-left text-sm">
                      <thead className="text-fg-muted">
                        <tr>
                          <SortableTh column="title" sort={sorted.sort} onSort={onFeeSort} className="py-3 pr-4 font-semibold">{t('wallet.refunds.case')}</SortableTh>
                          <SortableTh column="paidAt" sort={sorted.sort} onSort={onFeeSort} className="py-3 pr-4 font-semibold max-sm:hidden">{t('wallet.paidAt')}</SortableTh>
                          <SortableTh column="status" sort={sorted.sort} onSort={onFeeSort} className="py-3 pr-4 font-semibold">{t('wallet.status')}</SortableTh>
                          <SortableTh column="amount" sort={sorted.sort} onSort={onFeeSort} className="py-3 text-right font-semibold">{t('wallet.amount')}</SortableTh>
                        </tr>
                      </thead>
                      <tbody>
                        {sorted.rows
                          .slice((page - 1) * pageSize, page * pageSize)
                          .map((c) => (
                            <tr
                              key={c.id}
                              className="data-row border-border-subtle border-t"
                            >
                              <td className="py-3 pr-4">
                                <Link
                                  to={`/cases/${c.id}`}
                                  className="text-fg-strong hover:text-accent-text line-clamp-2 font-semibold break-words"
                                >
                                  {c.title}
                                </Link>
                                <span className="num text-fg-muted">
                                  {c.code}
                                </span>
                                {c.paidAt && (
                                  <span className="num text-fg-muted block sm:hidden">
                                    {f.at(c.paidAt)}
                                  </span>
                                )}
                              </td>
                              <td className="num text-fg-muted py-3 pr-4 whitespace-nowrap max-sm:hidden">
                                {c.paidAt && f.at(c.paidAt)}
                              </td>
                              <td className="py-3 pr-4">
                                <StatusBadge
                                  showIndicator={false}
                                  className="whitespace-normal"
                                  status={{
                                    label: t(`funds.${c.funds}`),
                                    tone: FUNDS_TONE[c.funds],
                                  }}
                                />
                              </td>
                              <td className="num text-fg-strong py-3 text-right font-semibold whitespace-nowrap">
                                {f.money(c.amount)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                    <Pagination
                      page={page}
                      pageSize={pageSize}
                      total={fees.length}
                      onPageChange={setPage}
                      onPageSizeChange={(size) => {
                        setPageSize(size)
                        setPage(1)
                      }}
                      pageSizeOptions={PAGE_SIZE_OPTIONS}
                      label={t('wallet.fees')}
                    />
                  </>
                )}
              </>
            )}
          </div>
        </div>
        {!isExpertDemo && (
          <BankAccountsSection ownerKind="CLIENT" form={bankForm} />
        )}
      </div>
    </>
  )
}
