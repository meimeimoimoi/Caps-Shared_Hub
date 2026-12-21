import { DEFAULT_PAGE_SIZE, PAGE_SIZE_OPTIONS } from '@/lib/pagination'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { getTopupStatus } from '@/features/credits/api/creditsApi'
import { useAuthStore } from '@/features/auth/store/authStore'
import { ChevronDown, Plus } from 'lucide-react'
import { PageHeader } from '@/components/ui/layout/page-header'
import { Trans, useTranslation } from 'react-i18next'
import { MyRefundsSection } from '@/features/payouts/components/MyRefundsSection'
import { usePageTitle } from '@/hooks/usePageTitle'
import { Link } from 'react-router-dom'
import { mockPricing } from '@/features/service-pricing/api/fixtures'
import { useClientCases } from '@/features/review-case/hooks/useReviewCases'
import { fundsOf, useCaseFormat } from '@/features/review-case/ui'
import { useFormatters } from '@/hooks/useFormatters'
import { isExpertDemo } from '@/lib/expert-data-source'
import { useCreditOverview } from '@/features/credits/hooks/useCreditOverview'
import { TopupDialog } from '@/features/credits/components/TopupDialog'
import type { PaymentTransaction } from '@/features/credits/types'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { Pagination } from '@/components/ui/navigation/pagination'
import type { StatusMeta } from '@/lib/constants'
import { cn } from '@/lib/utils'

const PAYMENT_TONE = {
  PENDING: 'warning',
  SUCCEEDED: 'success',
  FAILED: 'danger',
  CANCELLED: 'plain',
  EXPIRED: 'plain',
} as const satisfies Record<PaymentTransaction['status'], StatusMeta['tone']>

// Package availability and pricing come from the existing admin fixtures until a public API is available.
export default function WalletPage() {
  const scope = useAuthStore((state) => state.sessionScope)
  return <Wallet key={scope} />
}

function Wallet() {
  const { t } = useTranslation('reviewCase')
  const { t: tc } = useTranslation('client')
  const f = useCaseFormat()
  const { number } = useFormatters()
  const payments = useCreditOverview()
  const wallet = payments.data?.wallet
  const ledger = payments.data?.ledger ?? []
  // The API returns the latest movements in one go; show them a page at a time
  const [ledgerPage, setLedgerPage] = useState(1)
  const [ledgerSize, setLedgerSize] = useState(DEFAULT_PAGE_SIZE)
  const sorting = useTableSort(ledger, {
    date: (entry) => entry.createdAt,
    entry: (entry) => t(`wallet.types.${entry.entryType}`),
    amount: (entry) => entry.amount,
    balance: (entry) => entry.balanceAfter,
  })
  const ledgerRows = sorting.rows.slice(
    (ledgerPage - 1) * ledgerSize,
    ledgerPage * ledgerSize
  )
  const [paymentPage, setPaymentPage] = useState(1)
  const [paymentSize, setPaymentSize] = useState(DEFAULT_PAGE_SIZE)
  const [checkedPayments, setCheckedPayments] = useState<Record<string, PaymentTransaction['status']>>({})
  const transactions = payments.data?.payments.map((payment) => ({
    ...payment,
    status: payment.status === 'PENDING' ? checkedPayments[payment.id] ?? payment.status : payment.status,
  })) ?? []
  const paymentSorting = useTableSort(transactions, {
    date: (entry) => entry.createdAt,
    purpose: (entry) => tc(`credits.purpose.${entry.purpose}`),
    amount: (entry) => entry.amount,
    status: (entry) => tc(`credits.paymentStatus.${entry.status}`),
  })
  const paymentRows = paymentSorting.rows.slice((paymentPage - 1) * paymentSize, paymentPage * paymentSize)
  const { creditPackages } = mockPricing
  const packagesAvailable = creditPackages.some((p) => p.onSale && p.price != null)
  const PackagesContainer = packagesAvailable ? 'section' : 'details'
  // null = closed; 0 = opened without a package, the user types the amount
  const [topupAmount, setTopupAmount] = useState<number | null>(null)
  const [unknownPaymentReturn, setUnknownPaymentReturn] = useState(false)
  const [checkingPayment, setCheckingPayment] = useState<string | null>(null)
  const [paymentError, setPaymentError] = useState(false)
  const location = useLocation()
  const navigate = useNavigate()
  useEffect(() => {
    const orderCode = new URLSearchParams(location.search).get('orderCode')
    if (!orderCode) return
    if (!payments.data) return
    const recovered = payments.data.payments.find((payment) => payment.orderCode === orderCode)
    setUnknownPaymentReturn(!recovered)
    if (recovered) {
      const session = useAuthStore.getState().sessionScope
      void getTopupStatus(recovered.id).then((status) => {
        if (useAuthStore.getState().sessionScope !== session) return
        setCheckedPayments((current) => ({ ...current, [recovered.id]: status.status }))
        return payments.refetch()
      }).catch(() => undefined)
    }
    navigate(location.pathname, { replace: true })
  }, [location.search, location.pathname, navigate, payments.data, payments.refetch])

  const resumePayment = async (id: string) => {
    const session = useAuthStore.getState().sessionScope
    setCheckingPayment(id)
    setPaymentError(false)
    try {
      const payment = await getTopupStatus(id)
      if (useAuthStore.getState().sessionScope !== session) return
      setCheckedPayments((current) => ({ ...current, [id]: payment.status }))
      if (payment.status === 'PENDING' && payment.checkoutUrl) {
        window.location.assign(payment.checkoutUrl)
      } else if (payment.status === 'PENDING') {
        setPaymentError(true)
      } else {
        void payments.refetch()
      }
    } catch {
      if (useAuthStore.getState().sessionScope === session) setPaymentError(true)
    } finally {
      if (useAuthStore.getState().sessionScope === session) setCheckingPayment(null)
    }
  }
  const paymentAction = (payment: PaymentTransaction) =>
    payment.status === 'PENDING' && payment.canResume && (
      <button
        type="button"
        disabled={checkingPayment !== null}
        onClick={() => void resumePayment(payment.id)}
        className="text-accent-text block min-h-10 text-left text-sm underline"
      >
        {tc('credits.resumePayment')}
      </button>
    )
  const [heldPage, setHeldPage] = useState(1)
  const [heldSize, setHeldSize] = useState(DEFAULT_PAGE_SIZE)
  const clientCases = useClientCases()
  const held = clientCases.cases.filter((c) =>
    ['held', 'locked'].includes(fundsOf(c))
  )
  const loadError = payments.isError ? (
    <EmptyState
      tone="error"
      title={t('errors.failed')}
      actions={
        <button
          type="button"
          onClick={() => void payments.refetch()}
          className="btn btn-secondary"
        >
          {t('retry')}
        </button>
      }
    />
  ) : null

  usePageTitle(t('nav.wallet'))

  return (
    <>
      <PageHeader className="[&_h1]:font-sans [&_h1]:text-3xl [&_h1]:font-semibold" title={t('nav.wallet')} help={<><p>{t('wallet.lead')}</p><p className="mt-2"><Trans ns="reviewCase" i18nKey="wallet.aiFree" /></p></>} actions={
        <button type="button" onClick={() => setTopupAmount(0)} className="btn btn-primary"><Plus size={18} aria-hidden="true" />{t('wallet.topup.open')}</button>
      } />

      {unknownPaymentReturn && <div role="status" className="bg-info-soft text-info mt-5 rounded-lg p-4 text-sm">{t('wallet.topup.unknownReturn')}</div>}
      {paymentError && <p role="alert" className="text-danger mt-5 text-sm">{t('wallet.topup.checkFailed')}</p>}
      <section
        aria-label={t('wallet.available')}
        className="mt-6 grid gap-5 sm:grid-cols-2"
      >
        <div className="border-accent/20 bg-accent-soft min-w-0 rounded-xl border p-5 md:p-6">
          <p className="text-accent-text text-sm font-semibold">
            {t('wallet.available')}
          </p>
          {/* The unit sits beside the figure once, instead of repeating the number on a second line */}
          <p className="text-fg-strong mt-2 flex flex-wrap items-baseline gap-2">
            <span className="num text-3xl leading-none font-bold tracking-tight break-all sm:text-4xl">
              {wallet ? number(wallet.balance) : '—'}
            </span>
            {wallet && (
              <span className="text-fg-muted text-sm font-medium">
                {t('wallet.unitLabel')}
              </span>
            )}
          </p>
        </div>
        <div className="border-border-subtle bg-paper rounded-xl border p-5 md:p-6">
          <div className="flex items-center gap-1.5">
            <p className="text-fg-muted text-sm font-semibold">
              {t('wallet.held')}
            </p>
            <HelpTip label={t('wallet.held')}>{t('wallet.heldHint')}</HelpTip>
          </div>
          <p className="num text-fg-strong mt-3 text-3xl font-semibold">
            {wallet ? t('wallet.unit', { count: wallet.held }) : '—'}
          </p>
        </div>
      </section>

        {/* Holds the closed escrow row's height (90px) while cases load, so the page below does not jump */}
        {clientCases.isPending && <div aria-hidden="true" className="bg-sunken mt-5 h-[90px] rounded-xl" />}
        {held.length > 0 && (
          <details className="client-wallet-disclosure group border-border-subtle bg-paper mt-5 min-w-0 rounded-xl border p-5">
            <summary className="text-fg-strong focus:outline-none focus-visible:outline-accent flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-semibold focus-visible:outline-2 [&::-webkit-details-marker]:hidden"><span id="w-escrow" className="flex min-w-0 items-center gap-2">{t('wallet.escrow')} <span onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}><HelpTip label={t('wallet.escrow')}><Trans ns="reviewCase" i18nKey="wallet.escrowNote" /></HelpTip></span><span className="bg-sunken text-fg-muted shrink-0 rounded px-2 py-1 text-xs">{held.length}</span></span><span className="flex items-center gap-3"><span className="num text-sm">{f.money(held.reduce((sum, c) => sum + c.amount, 0))}</span><ChevronDown size={18} aria-hidden="true" className="transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" /></span></summary>
            <section aria-labelledby="w-escrow">
              <ul className="mt-3 grid gap-x-6 lg:grid-cols-2">
                {held.slice((heldPage - 1) * heldSize, heldPage * heldSize).map((c) => (
                  <li
                    key={c.code ?? c.id}
                    className="border-border-subtle border-b py-3 text-sm"
                  >
                    <Link
                      to={`/cases/${c.id}`}
                      className="hover:bg-sunken focus-visible:outline-accent flex min-h-14 items-center justify-between gap-4 rounded-lg p-2 focus-visible:outline-2"
                    >
                      <span className="min-w-0">
                        <span className="text-fg-strong block truncate font-semibold">
                          {c.title}
                        </span>
                        <span className="text-fg-muted block truncate">
                          {t(`status.${c.status}`)}
                        </span>
                      </span>
                      <span className="num text-fg-strong shrink-0 font-semibold">
                        {f.money(c.amount)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
              <div className="mt-3"><Pagination page={heldPage} pageSize={heldSize} total={held.length} onPageChange={setHeldPage} onPageSizeChange={(size) => { setHeldSize(size); setHeldPage(1) }} pageSizeOptions={PAGE_SIZE_OPTIONS} label={t('wallet.escrow')} /></div>
            </section>
          </details>
        )}
      <div className="mt-7">
        <div className="min-w-0 space-y-7">
          <PackagesContainer aria-labelledby="w-packages" className={packagesAvailable ? undefined : 'client-wallet-disclosure group border-border-subtle bg-paper rounded-xl border p-5'}>
            {!packagesAvailable ? (
              <summary id="w-packages" className="text-fg-strong focus:outline-none focus-visible:outline-accent flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 font-sans text-lg font-semibold focus-visible:outline-2 [&::-webkit-details-marker]:hidden">
                <span>{t('wallet.packages')}</span>
                <span className="text-fg-muted flex items-center gap-3 text-sm font-normal">{t('wallet.priceTbd')}<ChevronDown size={18} aria-hidden="true" className="transition-transform duration-200 group-open:rotate-180 motion-reduce:transition-none" /></span>
              </summary>
            ) : <h2
              id="w-packages"
              className="text-fg-strong font-sans text-lg font-semibold"
            >
              {t('wallet.packages')}
            </h2>}
            <ul className="mt-4 grid gap-4 sm:grid-cols-3">
              {[...creditPackages]
                .filter((p) => p.onSale)
                .sort((a, b) => a.order - b.order)
                .map((p) => (
                  <li
                    key={p.id}
                    className={cn(
                      'bg-paper flex min-w-0 flex-col rounded-xl border p-4',
                      p.recommended && p.price != null
                        ? 'border-accent'
                        : 'border-border'
                    )}
                  >
                    {/* Localized from the credit count: the admin fixture name is Vietnamese only */}
                    <p className="text-fg-strong flex flex-wrap items-center justify-between gap-2 font-semibold">
                      {t('wallet.packageName', { count: p.credits })}
                      {p.recommended && p.price != null && (
                        <span className="text-accent-text text-caption font-bold uppercase">
                          {t('wallet.recommended')}
                        </span>
                      )}
                    </p>
                    <p
                      className={cn(
                        'num mt-3 text-sm font-medium',
                        p.price == null ? 'text-warning' : 'text-fg-strong'
                      )}
                    >
                      {p.price == null
                        ? t('wallet.priceTbd')
                        : f.money(p.price)}
                    </p>
                    <button
                      type="button"
                      disabled={p.price == null}
                      onClick={() => setTopupAmount(p.price ?? 0)}
                      title={
                        p.price == null ? t('wallet.buyUnavailable') : undefined
                      }
                      className="btn btn-press btn-primary mt-5 min-h-11"
                    >
                      {t('wallet.buy')}
                    </button>
                  </li>
                ))}
            </ul>
          </PackagesContainer>

          <section aria-labelledby="w-ledger">
            <h2
              id="w-ledger"
              className="text-fg-strong font-sans text-lg font-semibold"
            >
              {t('wallet.ledger')}
            </h2>
            <div className="border-border bg-paper mt-3 rounded-xl border max-md:hidden">
              <div className="overflow-x-auto rounded-t-xl">
              <table className="w-full text-sm sm:min-w-[36rem]">
                <thead className="bg-sunken text-fg-muted text-left">
                  <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <SortableTh column="date" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setLedgerPage(1) }} className="max-sm:hidden">{t('wallet.ledgerCols.date')}</SortableTh>
                    <SortableTh column="entry" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setLedgerPage(1) }}>{t('wallet.ledgerCols.entry')}</SortableTh>
                    <SortableTh column="amount" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setLedgerPage(1) }} className="text-right">{t('wallet.ledgerCols.amount')}</SortableTh>
                    <SortableTh column="balance" sort={sorting.sort} onSort={(key) => { sorting.onSort(key); setLedgerPage(1) }} className="text-right">{t('wallet.ledgerCols.balance')}</SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {ledgerRows.map((e) => (
                    <tr
                      key={e.id}
                      className="border-border-subtle border-t [&>td]:px-4 [&>td]:py-3"
                    >
                      <td className="num text-fg-muted whitespace-nowrap max-sm:hidden">
                        {f.at(e.createdAt)}
                      </td>
                      <td>
                        <span className="text-fg-strong font-semibold">
                          {t(`wallet.types.${e.entryType}`)}
                        </span>
                        {/* Billing's notes are technical English with case ids */}
                        {isExpertDemo && (
                          <span className="text-fg-muted block">{e.note}</span>
                        )}
                        <span className="num text-fg-muted block text-xs sm:hidden">
                          {f.at(e.createdAt)}
                        </span>
                      </td>
                      <td
                        className={cn(
                          'num text-right font-semibold',
                          e.amount > 0 ? 'text-success' : 'text-fg-strong'
                        )}
                      >
                        {e.amount > 0
                          ? `+${number(e.amount)}`
                          : number(e.amount)}
                      </td>
                      <td className="num text-fg-muted text-right">
                        {number(e.balanceAfter)}
                      </td>
                    </tr>
                  ))}
                  {payments.isLoading && <SkeletonRows cols={4} />}
                  {!payments.isLoading && ledger.length === 0 && (
                    <tr className="border-border-subtle border-t">
                      <td colSpan={4}>
                        {loadError ?? (
                          <EmptyState title={t('wallet.ledgerEmpty')} />
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
              {ledger.length > 0 && <div className="shared-table-footer"><Pagination page={ledgerPage} pageSize={ledgerSize} total={ledger.length} onPageChange={setLedgerPage} onPageSizeChange={(size) => { setLedgerSize(size); setLedgerPage(1) }} pageSizeOptions={PAGE_SIZE_OPTIONS} label={t('wallet.ledger')} /></div>}
            </div>
            {/* Below md the ledger reads as cards instead of a scrolling table */}
            <ul className="mt-4 space-y-3 md:hidden">
              {ledgerRows.map((e) => (
                <li
                  key={e.id}
                  className="border-border bg-paper flex justify-between gap-4 rounded-xl border p-4"
                >
                  <span className="min-w-0">
                    <span className="text-fg-strong block font-semibold">
                      {t(`wallet.types.${e.entryType}`)}
                    </span>
                    <span className="num text-fg-muted block text-xs">
                      {f.at(e.createdAt)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right">
                    <span
                      className={cn(
                        'num block font-semibold',
                        e.amount > 0 ? 'text-success' : 'text-fg-strong'
                      )}
                    >
                      {e.amount > 0 ? `+${number(e.amount)}` : number(e.amount)}
                    </span>
                    <span className="num text-fg-muted block text-xs">
                      {t('wallet.ledgerCols.balance')}: {number(e.balanceAfter)}
                    </span>
                  </span>
                </li>
              ))}
              {/* Card-sized placeholders, so the sections below move less when entries arrive */}
              {payments.isLoading &&
                [0, 1, 2].map((i) => (
                  <li
                    key={i}
                    role={i ? undefined : 'status'}
                    aria-label={i ? undefined : t('live.loading')}
                    aria-hidden={i ? true : undefined}
                    className="bg-sunken h-[74px] rounded-xl motion-safe:animate-pulse"
                  />
                ))}
              {!payments.isLoading && ledger.length === 0 && (
                <li className="paper">
                  {loadError ?? <EmptyState title={t('wallet.ledgerEmpty')} />}
                </li>
              )}
            </ul>
            {ledger.length > 0 && (
              <div className="shared-table-footer md:hidden">
                <Pagination
                  page={ledgerPage}
                  pageSize={ledgerSize}
                  total={ledger.length}
                  onPageChange={setLedgerPage}
                  onPageSizeChange={(size) => {
                    setLedgerSize(size)
                    setLedgerPage(1)
                  }}
                  pageSizeOptions={PAGE_SIZE_OPTIONS}
                  label={t('wallet.ledger')}
                />
              </div>
            )}
          </section>

          <section aria-labelledby="w-payments">
            <h2
              id="w-payments"
              className="text-fg-strong font-sans text-lg font-semibold"
            >
              {tc('credits.paymentsTitle')}
            </h2>
            <div className="border-border bg-paper mt-3 rounded-xl border max-md:hidden">
              <div className="overflow-x-auto rounded-t-xl">
              <table className="w-full text-sm sm:min-w-[36rem]">
                <thead className="bg-sunken text-fg-muted text-left">
                  <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <SortableTh column="date" sort={paymentSorting.sort} onSort={(key) => { paymentSorting.onSort(key); setPaymentPage(1) }}>{tc('credits.col.time')}</SortableTh>
                    <SortableTh column="purpose" sort={paymentSorting.sort} onSort={(key) => { paymentSorting.onSort(key); setPaymentPage(1) }}>{tc('credits.col.purpose')}</SortableTh>
                    <SortableTh column="amount" sort={paymentSorting.sort} onSort={(key) => { paymentSorting.onSort(key); setPaymentPage(1) }} className="text-right">{tc('credits.col.amount')}</SortableTh>
                    <SortableTh column="status" sort={paymentSorting.sort} onSort={(key) => { paymentSorting.onSort(key); setPaymentPage(1) }}>{tc('credits.col.status')}</SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {paymentRows.map((p) => (
                    <tr
                      key={p.id}
                      className="border-border-subtle border-t [&>td]:px-4 [&>td]:py-3"
                    >
                      <td className="num text-fg-muted whitespace-nowrap max-sm:hidden">
                        {f.at(p.createdAt)}
                      </td>
                      <td>
                        <span className="text-fg-strong font-semibold">
                          {tc(`credits.purpose.${p.purpose}`)}
                        </span>
                        <span className="num text-fg-muted block text-xs">
                          {p.orderCode}
                        </span>
                      </td>
                      <td className="num text-right">{f.money(p.amount)}</td>
                      <td>
                        <StatusBadge
                          status={{
                            label: tc(`credits.paymentStatus.${p.status}`),
                            tone: PAYMENT_TONE[p.status],
                          }}
                          showIndicator={false}
                        />
                        {paymentAction(p)}
                      </td>
                    </tr>
                  ))}
                  {payments.isLoading && <SkeletonRows cols={4} />}
                  {!payments.isLoading && !payments.data?.payments?.length && (
                    <tr className="border-border-subtle border-t">
                      <td colSpan={4}>
                        {loadError ?? (
                          <EmptyState title={tc('credits.emptyPayments')} />
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
              </div>
              {transactions.length > 0 && <div className="shared-table-footer"><Pagination page={paymentPage} pageSize={paymentSize} total={transactions.length} onPageChange={setPaymentPage} onPageSizeChange={(size) => { setPaymentSize(size); setPaymentPage(1) }} pageSizeOptions={PAGE_SIZE_OPTIONS} label={tc('credits.paymentsTitle')} /></div>}
            </div>
            <ul className="mt-4 space-y-3 md:hidden">
              {paymentRows.map((p) => (
                <li
                  key={p.id}
                  className="border-border bg-paper space-y-2 rounded-xl border p-4"
                >
                  <div className="flex justify-between gap-4">
                    <span className="text-fg-strong min-w-0 font-semibold">
                      {tc(`credits.purpose.${p.purpose}`)}
                    </span>
                    <span className="num shrink-0">{f.money(p.amount)}</span>
                  </div>
                  <div className="flex items-center justify-between gap-4">
                    <span className="num text-fg-muted min-w-0 text-xs">
                      {f.at(p.createdAt)} · {p.orderCode}
                    </span>
                    <StatusBadge
                      status={{
                        label: tc(`credits.paymentStatus.${p.status}`),
                        tone: PAYMENT_TONE[p.status],
                      }}
                      showIndicator={false}
                    />
                  </div>
                  {paymentAction(p)}
                </li>
              ))}
              {/* Card-sized placeholders, so the sections below move less when entries arrive */}
              {payments.isLoading &&
                [0, 1, 2].map((i) => (
                  <li
                    key={i}
                    role={i ? undefined : 'status'}
                    aria-label={i ? undefined : t('live.loading')}
                    aria-hidden={i ? true : undefined}
                    className="bg-sunken h-[74px] rounded-xl motion-safe:animate-pulse"
                  />
                ))}
              {!payments.isLoading && !payments.data?.payments?.length && (
                <li className="paper">
                  {loadError ?? (
                    <EmptyState title={tc('credits.emptyPayments')} />
                  )}
                </li>
              )}
            </ul>
            {transactions.length > 0 && <div className="shared-table-footer md:hidden"><Pagination page={paymentPage} pageSize={paymentSize} total={transactions.length} onPageChange={setPaymentPage} onPageSizeChange={(size) => { setPaymentSize(size); setPaymentPage(1) }} pageSizeOptions={PAGE_SIZE_OPTIONS} label={tc('credits.paymentsTitle')} /></div>}
          </section>
        </div>


      </div>

      {!isExpertDemo && (
        <div className="mt-10">
          <MyRefundsSection />
        </div>
      )}
      {topupAmount !== null && (
        <TopupDialog
          initialAmount={topupAmount || undefined}
          onClose={() => setTopupAmount(null)}
        />
      )}
    </>
  )
}
