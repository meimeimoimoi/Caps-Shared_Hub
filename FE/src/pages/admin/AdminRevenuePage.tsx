import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useSortState } from '@/hooks/useTableSort'
import { useState } from 'react'
import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Drawer } from '@/components/ui/feedback/drawer'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { ListDateFilter, ListToolbar } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import { useFormatters } from '@/hooks/useFormatters'
import { BarList } from '@/features/admin-analytics/components/BarList'
import { DeltaTile } from '@/features/admin-analytics/components/DeltaTile'
import {
  getBillingStats,
  getRevenuePage,
  getRevenueSummary,
  statsKeys,
} from '@/features/admin-analytics/api/statsApi'
import {
  isoDay,
  presetRange,
  rangeBefore,
  type RevenueGroup,
  type RevenueRow,
} from '@/features/admin-analytics/utils/revenue'
import { caseParties } from '@/features/disputes-escrow/api/disputesApi'
import { caseCode } from '@/features/review-case/mapper'
import { useSettlementReason } from '@/features/review-case/hooks/useSettlementReason'
import { useServiceText } from '@/features/marketplace/hooks/useServiceText'
import { useDocumentTypes } from '@/features/marketplace/hooks/useDocumentTypes'

const PRESETS = ['month', 'quarter', 'year'] as const
const VN = 'Asia/Ho_Chi_Minh'
// Must match RevenueRange.MaxDays in billing
const MAX_DAYS = 366
// Billing returns 50 cases per page (ListRevenueHandler.PageSize)
const REVENUE_PAGE_SIZE = 50
const MONEY_COLS = ['paid', 'refund', 'expert', 'fee'] as const

/** A passed-through amount; zero shows as a muted dash so the non-zero ones stand out. */
function MoneyCell({ value }: { value: number }) {
  const f = useFormatters()
  return (
    <td className="num text-right">
      {value ? f.money(value) : <span className="text-fg-muted">—</span>}
    </td>
  )
}

/** Words for a case's source: service and outcome; unknown for cases settled before they were recorded. */
function useRevenueText() {
  const { t } = useTranslation('admin')
  const reason = useSettlementReason()
  const service = useServiceText()
  const unknown = t('revenue.unknown')
  return {
    service: (code: string | null) =>
      code ? service.name(code, code) : unknown,
    outcome: (code: string | null) =>
      code === null ? unknown : reason(code === 'COMPLETED' ? null : code),
  }
}

/** Platform revenue (the fee) kept apart from money passed through to experts and clients, each amount traced to its case. */
export default function AdminRevenuePage() {
  const nav = useAdminNav()
  const { t } = useTranslation(['admin', 'common'])
  const f = useFormatters()
  const text = useRevenueText()
  const [range, setRange] = useState(() => presetRange('month', new Date()))
  const [open, setOpen] = useState<RevenueRow | null>(null)
  // The page belongs to its range: another range starts again at page 1
  const ordering = useSortState({ key: 'settledAt', direction: 'desc' })
  const rangeKey = `${range.from}/${range.to}/${ordering.sort.key}/${ordering.sort.direction}`
  const [paging, setPaging] = useState({ key: rangeKey, page: 1 })
  const page = paging.key === rangeKey ? paging.page : 1
  const today = isoDay(new Date())
  const days = (Date.parse(range.to) - Date.parse(range.from)) / 86_400_000 + 1
  const valid = !!range.from && !!range.to && days >= 1 && days <= MAX_DAYS
  const prev = valid ? rangeBefore(range.from, range.to) : range

  const summary = useQuery({
    queryKey: statsKeys.revenueSummary(range.from, range.to),
    queryFn: ({ signal }) => getRevenueSummary(range.from, range.to, signal),
    enabled: valid,
  })
  const previous = useQuery({
    queryKey: statsKeys.revenueSummary(prev.from, prev.to),
    queryFn: ({ signal }) => getRevenueSummary(prev.from, prev.to, signal),
    enabled: valid,
  })
  // Keyset pages of 50: billing reads only the next 50 rows, however many cases the range holds
  const pages = useInfiniteQuery({
    queryKey: [...statsKeys.revenue(range.from, range.to), ordering.sort],
    queryFn: ({ pageParam, signal }) =>
      getRevenuePage(range.from, range.to, pageParam, signal, ordering.sort),
    initialPageParam: null as { at: string; id: string } | null,
    getNextPageParam: (last) =>
      last.nextAt && last.nextId ? { at: last.nextAt, id: last.nextId } : null,
    enabled: valid,
  })
  const billing = useQuery({
    queryKey: statsKeys.billing(12),
    queryFn: ({ signal }) => getBillingStats(12, signal),
  })

  const s = summary.data
  const rows = pages.data?.pages[page - 1]?.items ?? []
  // Keyset paging goes one page at a time: a page not loaded yet is the next one
  const goTo = async (next: number) => {
    if (next > (pages.data?.pages.length ?? 0)) {
      if (pages.isFetchingNextPage) return
      const loaded = await pages.fetchNextPage()
      if (!loaded.data?.pages[next - 1]) return
    }
    setPaging({ key: rangeKey, page: next })
  }
  // Money paid for cases not settled yet: not revenue until the case ends
  const held = (billing.data?.escrows ?? [])
    .filter((e) => e.status === 'HELD' || e.status === 'DISPUTE_LOCKED')
    .reduce((sum, e) => sum + e.amount, 0)
  const money = (value: number | undefined) =>
    value === undefined ? '—' : f.money(value)
  const bars = (
    groups: RevenueGroup[] | undefined,
    label: (k: string | null) => string
  ) =>
    (groups ?? []).map((g) => ({
      key: g.key ?? '',
      label: label(g.key),
      value: g.platformFee,
      display: `${f.money(g.platformFee)} · ${t('revenue.casesCount', { count: g.cases })}`,
    }))
  const percent = (ratio: number) =>
    f.number(ratio, {
      style: 'percent',
      signDisplay: 'exceptZero',
      maximumFractionDigits: 1,
    })
  const pick = (r: { from: string; to: string }) => setRange(r)

  const flow = [
    ['paid', '', s?.paid],
    ['refund', '−', s?.userRefund],
    ['expert', '−', s?.expertPayout],
    ['fee', '=', s?.platformFee],
  ] as const

  return (
    <AdminLayout {...nav} section="revenue" breadcrumb={t('revenue.title')}>
      <PageHeader title={t('revenue.title')} help={t('revenue.help')} />

      <ListToolbar className="mt-6">
        <div
          role="group"
          aria-label={t('revenue.period')}
          className="flex flex-wrap gap-2"
        >
          {PRESETS.map((p) => {
            const r = presetRange(p, new Date())
            const active = r.from === range.from && r.to === range.to
            return (
              <button
                type="button"
                key={p}
                aria-pressed={active}
                onClick={() => pick(r)}
                className={`rounded-control focus-visible:outline-accent px-4 py-2.5 text-sm font-semibold transition-colors ${active ? 'bg-accent text-on-accent' : 'text-fg hover:bg-sunken'}`}
              >
                {t(`revenue.presets.${p}`)}
              </button>
            )
          })}
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
          <label htmlFor="revenue-from" className="sr-only">
            {t('revenue.from')}
          </label>
          <ListDateFilter
            id="revenue-from"
            name="revenueFrom"
            errorId="revenue-from-error"
            max={range.to || today}
            value={range.from}
            onChange={(from) => pick({ ...range, from })}
          />
          <span aria-hidden="true" className="text-fg-muted">
            –
          </span>
          <label htmlFor="revenue-to" className="sr-only">
            {t('revenue.to')}
          </label>
          <ListDateFilter
            id="revenue-to"
            name="revenueTo"
            errorId="revenue-to-error"
            min={range.from || undefined}
            max={today}
            value={range.to}
            onChange={(to) => pick({ ...range, to })}
          />
        </div>
      </ListToolbar>
      {!valid && (
        <p role="alert" className="text-danger mt-3 text-sm">
          {t('revenue.invalidRange', { max: MAX_DAYS })}
        </p>
      )}

      {summary.error || pages.error ? (
        <div className="paper mt-6 p-6">
          <LoadError error={summary.error ?? pages.error} />
        </div>
      ) : (
        <>
          {/* Block 1: the platform's own revenue and where it came from */}
          <h2 className="text-h2 mt-6">{t('revenue.platform.title')}</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <DeltaTile
              label={t('revenue.platform.fee')}
              value={money(s?.platformFee)}
              current={s?.platformFee ?? 0}
              previous={previous.data?.platformFee ?? 0}
              versus={t('revenue.platform.versus', {
                from: f.dateOnly(prev.from),
                to: f.dateOnly(prev.to),
              })}
              newLabel={t('revenue.platform.firstPeriod')}
              formatPercent={percent}
            />
            <div className="paper p-4">
              <p className="text-fg-muted text-sm">
                {t('revenue.platform.cases')}
              </p>
              <p className="text-fg-strong mt-2 text-2xl leading-none font-semibold tracking-tight">
                {s ? f.number(s.cases) : '—'}
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <BarList
              id="revenue-by-service"
              title={t('revenue.platform.byService')}
              rows={bars(s?.byService, text.service)}
              empty={s ? <EmptyState appearance="accent" title={t('revenue.empty')} /> : <span role="status">{t('common:loading')}</span>}
            />
            <BarList
              id="revenue-by-outcome"
              title={t('revenue.platform.byOutcome')}
              rows={bars(s?.byOutcome, text.outcome)}
              empty={s ? <EmptyState appearance="accent" title={t('revenue.empty')} /> : <span role="status">{t('common:loading')}</span>}
            />
          </div>

          {/* Block 2: money that only passes through the platform */}
          <section className="paper mt-6 p-5" aria-labelledby="revenue-pass">
            <h2 id="revenue-pass" className="text-h2">
              {t('revenue.passThrough.title')}
            </h2>
            <dl className="mt-3 max-w-xl text-sm">
              {flow.map(([key, sign, value]) => (
                <div
                  key={key}
                  className={`flex justify-between gap-4 py-2 ${key === 'fee' ? 'border-border-subtle text-fg-strong border-t font-semibold' : ''}`}
                >
                  <dt>
                    <span aria-hidden="true" className="inline-block w-4">
                      {sign}
                    </span>
                    {t(`revenue.passThrough.${key}`)}
                  </dt>
                  <dd className="num">{money(value)}</dd>
                </div>
              ))}
              <div className="border-border-subtle text-fg-muted mt-2 flex justify-between gap-4 border-t pt-3">
                <dt>{t('revenue.passThrough.held')}</dt>
                <dd className="num">{billing.data ? f.money(held) : '—'}</dd>
              </div>
            </dl>
          </section>

          {/* The figures above are the sums of these rows; the rest of each case is in its detail */}
          <section className="paper mt-6 overflow-hidden">
            <h2 className="text-h2 p-5 pb-0">{t('revenue.table')}</h2>
            {!pages.isLoading && !rows.length ? (
              <EmptyState appearance="accent" title={t('revenue.empty')} />
            ) : (
              <div className="mt-4 overflow-x-auto">
                {/* Every row shows its whole split, so paid = refund + expert + fee can be checked line by line */}
                <table className="w-full min-w-[960px] text-sm">
                  <caption className="sr-only">{t('revenue.table')}</caption>
                  <thead>
                    <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap">
                      <th scope="col" className="bg-sunken sticky left-0">
                        {t('revenue.col.case')}
                      </th>
                      <SortableTh column="settledAt" {...ordering}>{t('revenue.col.settledAt')}</SortableTh>
                      <th scope="col">{t('revenue.col.service')}</th>
                      <th scope="col">{t('revenue.col.outcome')}</th>
                      {MONEY_COLS.map((key) => (
                        <SortableTh key={key} column={key} {...ordering} className="text-right">
                          {t(`revenue.col.${key}`)}
                        </SortableTh>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="[&>tr]:border-border-subtle [&_td]:px-4 [&_td]:py-2.5 [&>tr]:border-t">
                    {pages.isLoading && <SkeletonRows cols={8} />}
                    {rows.map((r) => (
                      <tr
                        key={r.id}
                        onClick={() => setOpen(r)}
                        className="group bg-paper data-row cursor-pointer"
                      >
                        {/* The code is the keyboard way into the detail; the row click is a mouse shortcut */}
                        <td className="bg-inherit sticky left-0">
                          <button
                            type="button"
                            className="focus-visible:outline-accent cursor-pointer font-mono whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2"
                            aria-label={`${t('revenue.detail.open')} ${caseCode(r.reviewCaseId)}`}
                          >
                            {caseCode(r.reviewCaseId)}
                          </button>
                        </td>
                        <td className="whitespace-nowrap">
                          {f.timestamp(r.settledAt, VN, {
                            dateStyle: 'short',
                            timeStyle: 'short',
                          })}
                        </td>
                        <td>{text.service(r.serviceCode)}</td>
                        <td>
                          <StatusBadge
                            status={{
                              label: text.outcome(r.outcome),
                              tone:
                                r.outcome === null
                                  ? 'plain'
                                  : r.outcome === 'COMPLETED'
                                    ? 'success'
                                    : 'neutral',
                            }}
                          />
                        </td>
                        <td className="num text-right">{f.money(r.paid)}</td>
                        <MoneyCell value={r.userRefund} />
                        <MoneyCell value={r.expertPayout} />
                        <td className="num text-fg-strong text-right font-semibold">
                          {f.money(r.platformFee)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  {s && rows.length > 0 && (
                    <tfoot>
                      <tr className="border-border-subtle bg-sunken text-fg-strong border-t font-semibold [&>td]:px-4 [&>td]:py-3 [&>td]:whitespace-nowrap">
                        <td colSpan={4}>
                          {t('revenue.total', { count: s.cases })}
                        </td>
                        <td className="num text-right">{f.money(s.paid)}</td>
                        <td className="num text-right">
                          {f.money(s.userRefund)}
                        </td>
                        <td className="num text-right">
                          {f.money(s.expertPayout)}
                        </td>
                        <td className="num text-right">
                          {f.money(s.platformFee)}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            )}
            {s && rows.length > 0 && (
              <Pagination
                page={page}
                pageSize={REVENUE_PAGE_SIZE}
                total={s.cases}
                showPages={false}
                onPageChange={(next) => void goTo(next)}
              />
            )}
          </section>
        </>
      )}
      {open && <RevenueDetail row={open} onClose={() => setOpen(null)} />}
    </AdminLayout>
  )
}

/** Everything about one settled case: its source and where each part of its money went. */
function RevenueDetail({
  row,
  onClose,
}: {
  row: RevenueRow
  onClose: () => void
}) {
  const { t } = useTranslation('admin')
  const f = useFormatters()
  const text = useRevenueText()
  const docTypes = useDocumentTypes()
  // The document type lives in workflow: asked for this one case only
  const parties = useQuery({
    queryKey: ['private', 'admin', 'case-parties', row.reviewCaseId],
    queryFn: ({ signal }) => caseParties([row.reviewCaseId], signal),
  })
  const doc = parties.data?.[0]?.documentType
  const docName = doc
    ? (docTypes?.find((d) => d.code === doc)?.name ?? doc)
    : parties.isLoading
      ? '…'
      : '—'
  const facts = [
    [
      'settledAt',
      f.timestamp(row.settledAt, VN, {
        dateStyle: 'medium',
        timeStyle: 'short',
      }),
    ],
    ['service', text.service(row.serviceCode)],
    ['documentType', docName],
    ['outcome', text.outcome(row.outcome)],
  ] as const
  const flow = [
    ['paid', '', row.paid],
    ['refund', '−', row.userRefund],
    ['expert', '−', row.expertPayout],
    ['fee', '=', row.platformFee],
  ] as const
  return (
    <Drawer title={caseCode(row.reviewCaseId)} onClose={onClose}>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-3 text-sm">
        {facts.map(([key, value]) => (
          <div key={key} className="contents">
            <dt className="text-fg-muted">{t(`revenue.col.${key}`)}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <h3 className="text-h3 mt-6">{t('revenue.detail.money')}</h3>
      <dl className="mt-2 text-sm">
        {flow.map(([key, sign, value]) => (
          <div
            key={key}
            className={`flex justify-between gap-4 py-2 ${key === 'fee' ? 'border-border-subtle text-fg-strong border-t font-semibold' : ''}`}
          >
            <dt>
              <span aria-hidden="true" className="inline-block w-4">
                {sign}
              </span>
              {t(`revenue.passThrough.${key}`)}
            </dt>
            <dd className="num">{f.money(value)}</dd>
          </div>
        ))}
      </dl>
    </Drawer>
  )
}
