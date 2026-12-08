import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useTableSort } from '@/hooks/useTableSort'
import { useState } from 'react'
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
} as const satisfies Record<PaymentTransaction['status'], StatusMeta['tone']>

/* Ví & credit của client: số dư, gói nạp + đơn giá (cấu hình Admin), sổ credit, giao dịch thanh toán PayOS, phí thẩm định đang giữ hộ.
 * ponytail: gói/đơn giá đọc thẳng từ fixture Admin; cần endpoint công khai khi BE có. */
export default function WalletPage() {
  const { t } = useTranslation('reviewCase')
  const { t: tc } = useTranslation('client')
  const f = useCaseFormat()
  const { number } = useFormatters()
  const payments = useCreditOverview()
  const wallet = payments.data?.wallet
  const ledger = payments.data?.ledger ?? []
  // The API returns the latest movements in one go; show them a page at a time
  const [ledgerPage, setLedgerPage] = useState(1)
  const [ledgerSize, setLedgerSize] = useState(10)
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
  const { creditPackages } = mockPricing
  // null = closed; 0 = opened without a package, the user types the amount
  const [topupAmount, setTopupAmount] = useState<number | null>(null)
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
      <div className="flex items-center gap-2">
        <h1 className="text-fg-strong font-sans text-2xl leading-tight font-semibold tracking-tight">
          {t('nav.wallet')}
        </h1>
        <HelpTip label={t('nav.wallet')}>
          <p>{t('wallet.lead')}</p>
          <p className="mt-2">
            <Trans ns="reviewCase" i18nKey="wallet.aiFree" />
          </p>
        </HelpTip>
      </div>

      <section
        aria-label={t('wallet.available')}
        className="border-border bg-paper mt-5 grid gap-4 rounded-xl border p-4 sm:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] md:p-5"
      >
        <div className="bg-accent-soft min-w-0 rounded-lg p-4 md:p-5">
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
          <button
            type="button"
            onClick={() => setTopupAmount(0)}
            className="btn btn-press btn-primary mt-5 !h-10 !px-4 !text-sm"
          >
            {t('wallet.topup.open')}
          </button>
        </div>
        <div className="bg-surface-muted rounded-lg p-4 md:p-5">
          <div className="flex items-center gap-1.5">
            <p className="text-fg-muted text-sm font-semibold">
              {t('wallet.held')}
            </p>
            <HelpTip label={t('wallet.held')}>{t('wallet.heldHint')}</HelpTip>
          </div>
          <p className="num text-fg-strong mt-2 text-xl font-semibold">
            {wallet ? t('wallet.unit', { count: wallet.held }) : '—'}
          </p>
        </div>
      </section>

      <div
        className={cn(
          'mt-7 grid items-start gap-6',
          held.length > 0 && 'lg:grid-cols-[minmax(0,1fr)_19rem]'
        )}
      >
        <div className="min-w-0 space-y-7">
          <section aria-labelledby="w-packages">
            <h2
              id="w-packages"
              className="text-fg-strong font-sans text-lg font-semibold"
            >
              {t('wallet.packages')}
            </h2>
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
                    <p className="num text-fg-strong text-h2 mt-3 font-semibold">
                      {t('wallet.unit', { count: p.credits })}
                    </p>
                    <p
                      className={cn(
                        'num text-sm font-medium',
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
                      className="btn btn-press btn-primary mt-5"
                    >
                      {t('wallet.buy')}
                    </button>
                  </li>
                ))}
            </ul>
          </section>

          <section aria-labelledby="w-ledger">
            <h2
              id="w-ledger"
              className="text-fg-strong font-sans text-lg font-semibold"
            >
              {t('wallet.ledger')}
            </h2>
            <div className="border-border bg-paper mt-3 overflow-x-auto rounded-xl border max-md:hidden">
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
              {payments.isLoading && (
                <li
                  role="status"
                  aria-label={t('live.loading')}
                  className="bg-sunken h-16 rounded motion-safe:animate-pulse"
                />
              )}
              {!payments.isLoading && ledger.length === 0 && (
                <li className="paper">
                  {loadError ?? <EmptyState title={t('wallet.ledgerEmpty')} />}
                </li>
              )}
            </ul>
            {ledger.length > ledgerSize && (
              <div className="shared-table-footer">
                <Pagination
                  page={ledgerPage}
                  pageSize={ledgerSize}
                  total={ledger.length}
                  onPageChange={setLedgerPage}
                  onPageSizeChange={(size) => {
                    setLedgerSize(size)
                    setLedgerPage(1)
                  }}
                  pageSizeOptions={[10, 20, 50]}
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
            <div className="border-border bg-paper mt-3 overflow-x-auto rounded-xl border max-md:hidden">
              <table className="w-full text-sm sm:min-w-[36rem]">
                <thead className="bg-sunken text-fg-muted text-left">
                  <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <th scope="col" className="max-sm:hidden">
                      {tc('credits.col.time')}
                    </th>
                    <th scope="col">{tc('credits.col.purpose')}</th>
                    <th scope="col" className="text-right">
                      {tc('credits.col.amount')}
                    </th>
                    <th scope="col">{tc('credits.col.status')}</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.data?.payments?.map((p) => (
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
                        />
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
            <ul className="mt-4 space-y-3 md:hidden">
              {payments.data?.payments?.map((p) => (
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
                    />
                  </div>
                </li>
              ))}
              {payments.isLoading && (
                <li
                  role="status"
                  aria-label={t('live.loading')}
                  className="bg-sunken h-16 rounded motion-safe:animate-pulse"
                />
              )}
              {!payments.isLoading && !payments.data?.payments?.length && (
                <li className="paper">
                  {loadError ?? (
                    <EmptyState title={tc('credits.emptyPayments')} />
                  )}
                </li>
              )}
            </ul>
          </section>
        </div>

        {held.length > 0 && (
          <aside className="border-border bg-paper min-w-0 rounded-xl border p-5">
            <section aria-labelledby="w-escrow">
              <div className="flex items-center gap-2">
                <h2
                  id="w-escrow"
                  className="text-fg-strong font-sans text-sm font-semibold"
                >
                  {t('wallet.escrow')}
                </h2>
                <HelpTip label={t('wallet.escrow')}>
                  <Trans ns="reviewCase" i18nKey="wallet.escrowNote" />
                </HelpTip>
              </div>
              <ul className="mt-3">
                {held.map((c) => (
                  <li
                    key={c.code ?? c.id}
                    className="border-border-subtle border-b py-3 text-sm"
                  >
                    <Link
                      to={`/cases/${c.id}`}
                      className="hover:text-accent-text flex justify-between gap-4"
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
            </section>
          </aside>
        )}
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
