import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Trans, useTranslation } from 'react-i18next'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { PageHeader } from '@/components/ui/layout/page-header'
import { Pagination } from '@/components/ui/navigation/pagination'
import { useCreditOverview } from '@/features/credits/hooks/useCreditOverview'
import { MyRefundsSection } from '@/features/payouts/components/MyRefundsSection'
import { useClientCases } from '@/features/review-case/hooks/useReviewCases'
import { FUNDS_TONE, fundsOf, useCaseFormat } from '@/features/review-case/ui'
import { usePageTitle } from '@/hooks/usePageTitle'
import { isExpertDemo } from '@/lib/expert-data-source'
import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'

/** Payments and refunds: the case fees the client paid, then the money coming back and the account it goes to. */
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

      <section aria-labelledby="w-fees" className="mt-6">
        <div className="flex items-center gap-1.5">
          <h2
            id="w-fees"
            className="text-fg-strong font-sans text-lg font-semibold"
          >
            {t('wallet.fees')}
          </h2>
          <HelpTip label={t('wallet.fees')}>
            <Trans ns="reviewCase" i18nKey="wallet.escrowNote" />
          </HelpTip>
        </div>
        <ul className="border-border-subtle bg-paper divide-border-subtle mt-3 divide-y rounded-xl border">
          {fees.length === 0 && (
            <li>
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
            </li>
          )}
          {fees.slice((page - 1) * pageSize, page * pageSize).map((c) => (
            <li key={c.id}>
              <Link
                to={`/cases/${c.id}`}
                className="hover:bg-sunken focus-visible:outline-accent flex flex-wrap items-center justify-between gap-3 p-4 focus-visible:outline-2"
              >
                <span className="min-w-0 flex-1 basis-56">
                  <span className="text-fg-strong block truncate font-semibold">
                    {c.title}
                  </span>
                  <span className="num text-fg-muted mt-0.5 block text-sm">
                    {[c.code, c.paidAt && f.at(c.paidAt)]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                </span>
                <StatusBadge
                  showIndicator={false}
                  status={{
                    label: t(`funds.${c.funds}`),
                    tone: FUNDS_TONE[c.funds],
                  }}
                />
                <span className="num text-fg-strong shrink-0 font-semibold sm:min-w-28 sm:text-right">
                  {f.money(c.amount)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
        {fees.length > 0 && (
          <div className="mt-3">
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
          </div>
        )}
      </section>

      {!isExpertDemo && (
        <div className="mt-10">
          <MyRefundsSection />
        </div>
      )}
    </>
  )
}
