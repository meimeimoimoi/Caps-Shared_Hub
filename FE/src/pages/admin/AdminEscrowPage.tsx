import { useCallback, useState } from 'react'
import { useQueryClient, useIsFetching } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Download, FilterX, RefreshCw, Search } from 'lucide-react'
import { ESCROW_STATUS } from '@/lib/constants'
import { formatVnd } from '@/lib/format-money'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Toast } from '@/components/ui/feedback/toast'
import {
  errorToast,
  type ToastContent,
} from '@/components/ui/feedback/toast-content'
import { TablePager } from '@/components/ui/navigation/table-pager'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { ALL, useEscrows } from '@/features/disputes-escrow/hooks/useEscrows'
import { EscrowDrawer } from '@/features/disputes-escrow/components/EscrowDrawer'
import { PayoutsTable } from '@/features/disputes-escrow/components/PayoutsTable'
import { escrowSplit } from '@/features/disputes-escrow/utils/escrow'
import { disputesKeys } from '@/features/disputes-escrow/api/queryKeys'
import type { Escrow } from '@/features/disputes-escrow/types'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { caseCode } from '@/features/review-case/mapper'
import { EmptyState } from '@/components/ui/feedback/empty-state'

/** Keep held case funds separate from the transfer orders that settle them. */
export default function AdminEscrowPage() {
  const nav = useAdminNav()
  const { t } = useTranslation(['admin', 'common'])
  const [view, setView] = useState<'payouts' | 'escrows'>('payouts')
  const [payoutDetail, setPayoutDetail] = useState(false)
  const escrows = useEscrows(view === 'escrows')
  const { paged, selected } = escrows
  const client = useQueryClient()
  const payoutFetching = useIsFetching({
    queryKey: [...disputesKeys.all, 'payouts'],
  })
  const escrowFetching = useIsFetching({ queryKey: disputesKeys.escrows() })
  const fetching = view === 'payouts' ? payoutFetching > 0 : escrowFetching > 0
  const platformShare = 40
  const [retrying, setRetrying] = useState<string | null>(null)
  const [toast, setToast] = useState<ToastContent | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const retry = (id: string) => {
    setRetrying(id)
    escrows
      .retryPayout(id)
      .then(() => setToast(t('escrow.retried', { id: caseCode(id) })))
      .catch(() => setToast(errorToast(t('common:states.actionFailed'))))
      .finally(() => setRetrying(null))
  }
  const statusMeta = (status: Escrow['status']) => ({
    ...ESCROW_STATUS[status],
    label: t(`escrow.status.${status}`),
  })
  const exportCsv = () => {
    const cols = [
      'caseId',
      'client',
      'expert',
      'amount',
      'status',
      'toClient',
      'toExpert',
      'toPlatform',
      'paidAt',
      'payosRef',
      'refundRef',
    ] as const
    const lines = escrows.rows.map((e) => {
      const s = escrowSplit(e, platformShare)
      const v: Record<(typeof cols)[number], string | number> = {
        caseId: `${caseCode(e.caseId)} (${e.caseId})`,
        client: e.client,
        expert: e.expert,
        amount: e.amount,
        status: t(`escrow.status.${e.status}`),
        toClient: s.client,
        toExpert: s.expert,
        toPlatform: s.platform,
        paidAt: e.paidAt,
        payosRef: e.payosRef,
        refundRef: e.refundRef ?? '',
      }
      return cols
        .map((c) => `"${String(v[c]).replaceAll('"', '""')}"`)
        .join(',')
    })
    const header = cols.map((c) => `"${t(`escrow.csv.${c}`)}"`).join(',')
    // Include a BOM so Excel recognizes Vietnamese text.
    const url = URL.createObjectURL(
      new Blob(['\uFEFF' + [header, ...lines].join('\n')], {
        type: 'text/csv;charset=utf-8',
      })
    )
    const a = document.createElement('a')
    a.href = url
    a.download = `doi-soat-escrow-${new Date().toISOString().slice(0, 10)}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (view === 'escrows' && selected)
    return (
      <AdminLayout {...nav} section="escrow" breadcrumb={t('escrow.title')}>
        <EscrowDrawer
          key={selected.caseId}
          escrow={selected}
          platformShare={platformShare}
          retrying={retrying === selected.caseId}
          onRetry={() => retry(selected.caseId)}
          onMarkRefunded={(ref) =>
            escrows
              .markRefunded(selected.caseId, ref)
              .then(() =>
                setToast(
                  t('escrow.refund.done', { id: caseCode(selected.caseId) })
                )
              )
          }
          onClose={() => escrows.select(null)}
          onViewPayouts={() => {
            escrows.select(null)
            setView('payouts')
          }}
        />
        {toast && <Toast message={toast} onDone={clearToast} />}
      </AdminLayout>
    )
  const filtered = !!escrows.query.trim() || escrows.status !== ALL
  const clear = () => {
    escrows.setQuery('')
    escrows.setStatus(ALL)
  }
  return (
    <AdminLayout {...nav} section="escrow" breadcrumb={t('escrow.title')}>
      {!payoutDetail && (
        <>
          <PageHeader
            title={t('escrow.title')}
            help={t('escrow.intro')}
            actions={
              <>
                {view === 'escrows' && (
                  <button
                    type="button"
                    disabled={!escrows.rows.length}
                    onClick={exportCsv}
                    className="btn btn-secondary"
                  >
                    <Download size={16} aria-hidden="true" />
                    {t('escrow.export')}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    void client.invalidateQueries({
                      queryKey: disputesKeys.all,
                    })
                  }
                  disabled={fetching}
                  aria-busy={fetching}
                  className="btn btn-primary min-w-32"
                >
                  <RefreshCw
                    size={16}
                    className={fetching ? 'animate-spin' : ''}
                    aria-hidden="true"
                  />
                  {t('disputes.ui.refresh')}
                </button>
              </>
            }
          />
          <div
            role="group"
            aria-label={t('escrow.title')}
            className="border-border-subtle mt-6 flex flex-wrap gap-2 border-b pb-3"
          >
            {(['payouts', 'escrows'] as const).map((tab) => (
              <button
                type="button"
                key={tab}
                aria-pressed={view === tab}
                onClick={() => setView(tab)}
                className={`rounded-control focus-visible:outline-accent px-4 py-2.5 text-sm font-semibold transition-colors ${view === tab ? 'bg-accent text-on-accent' : 'text-fg hover:bg-sunken'}`}
              >
                {t(
                  tab === 'payouts'
                    ? 'payouts.ui.queueTitle'
                    : 'payouts.ui.escrowTab'
                )}
              </button>
            ))}
          </div>
        </>
      )}
      {view === 'payouts' ? (
        <PayoutsTable onDetailChange={setPayoutDetail} />
      ) : (
        <>
          {!escrows.isLoading && !escrows.error && (
            <dl className="paper divide-border-subtle mt-6 grid divide-y sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              {[
                [
                  t('escrow.groups.holding'),
                  escrows.matching
                    .filter((e) =>
                      [
                        'HELD',
                        'DISPUTE_LOCKED',
                        'PAYOUT_SCHEDULED',
                        'REFUND_PENDING',
                      ].includes(e.status)
                    )
                    .reduce((sum, e) => sum + e.amount, 0),
                ],
                [
                  t('escrow.groups.done'),
                  escrows.matching
                    .filter((e) => ['PAID', 'REFUNDED'].includes(e.status))
                    .reduce((sum, e) => sum + e.amount, 0),
                ],
              ].map(([label, value]) => (
                <div key={label} className="min-w-0 p-5">
                  <dt className="text-fg-muted text-sm">{label}</dt>
                  <dd className="text-fg-strong mt-2 text-2xl font-semibold tabular-nums">
                    {formatVnd(Number(value))}
                  </dd>
                </div>
              ))}
            </dl>
          )}
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <label className="relative min-w-0 flex-1 basis-72">
              <span className="sr-only">{t('escrow.searchLabel')}</span>
              <Search
                size={18}
                className="text-fg-muted pointer-events-none absolute top-1/2 left-4 -translate-y-1/2"
                aria-hidden="true"
              />
              <input
                value={escrows.query}
                onChange={(e) => escrows.setQuery(e.target.value)}
                placeholder={t('escrow.searchLabel')}
                className="border-border bg-paper text-fg-strong rounded-control focus-visible:border-accent h-11 w-full border pr-4 pl-11 text-sm focus-visible:outline-none"
              />
            </label>
            <CustomSelect
              label={t('payouts.filter')}
              value={escrows.status}
              onChange={(value) =>
                escrows.setStatus(value as Escrow['status'] | typeof ALL)
              }
              options={[
                { value: ALL, label: t('escrow.status.ALL') },
                ...Object.keys(ESCROW_STATUS).map((value) => ({
                  value,
                  label: t(`escrow.status.${value as Escrow['status']}`),
                })),
              ]}
              floating
              className="w-full sm:w-56 [&>span]:sr-only"
              triggerClassName="!h-11 !w-full"
            />
            {filtered && (
              <button
                type="button"
                onClick={clear}
                title={t('payouts.filters.clear')}
                aria-label={t('payouts.filters.clear')}
                className="btn btn-ghost !size-11 !p-0"
              >
                <FilterX size={20} aria-hidden="true" />
              </button>
            )}
          </div>
          {escrows.isFetching && !escrows.isLoading && (
            <p role="status" className="text-fg-muted mt-3 text-sm">
              {t('payouts.ui.refreshing')}
            </p>
          )}
          {escrows.error && escrows.rows.length > 0 && (
            <p role="alert" className="text-warning mt-3 text-sm">
              {t('disputes.ui.refreshFailed')}
            </p>
          )}
          <section className="paper mt-5 overflow-hidden">
            {escrows.error && !escrows.rows.length ? (
              <div className="p-6">
                <LoadError error={escrows.error} />
              </div>
            ) : !escrows.isLoading && !paged.rows.length ? (
              <EmptyState
                title={t('escrow.noMatch')}
                actions={
                  filtered ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={clear}
                    >
                      {t('payouts.filters.clear')}
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[1080px] table-fixed text-sm">
                    <caption className="sr-only">
                      {t('payouts.ui.escrowTab')}
                    </caption>
                    <colgroup>
                      {[14, 18, 17, 17, 18, 16].map((width, index) => (
                        <col key={index} style={{ width: `${width}%` }} />
                      ))}
                    </colgroup>
                    <thead>
                      <tr className="bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-4 [&>th]:text-left [&>th]:font-semibold [&>th]:whitespace-nowrap">
                        {[
                          ['caseId', 'caseId'],
                          ['client', 'client'],
                          ['expert', 'expert'],
                          ['amount', 'amount'],
                        ].map(([column, label]) => (
                          <SortableTh
                            key={column}
                            column={column}
                            sort={escrows.sort}
                            onSort={escrows.onSort}
                          >
                            {t(
                              `escrow.col.${label as 'caseId' | 'client' | 'expert' | 'amount'}`
                            )}
                          </SortableTh>
                        ))}
                        <th scope="col">{t('escrow.col.status')}</th>
                        <th
                          scope="col"
                          className="bg-sunken sticky right-0 !text-right"
                        >
                          {t('escrow.col.actions')}
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {escrows.isLoading && <SkeletonRows cols={6} />}
                      {paged.rows.map((e) => (
                        <tr
                          key={e.caseId}
                          onClick={(event) => {
                            if (
                              event.target instanceof Element &&
                              event.target.closest(
                                'a,button,input,select,textarea,summary'
                              )
                            )
                              return
                            if (
                              event.ctrlKey ||
                              event.metaKey ||
                              event.shiftKey ||
                              event.altKey ||
                              window.getSelection()?.toString()
                            )
                              return
                            escrows.select(e.caseId)
                          }}
                          className="group border-border-subtle hover:bg-sunken/60 focus-within:bg-sunken/60 cursor-pointer border-t [&>td]:px-4 [&>td]:py-5"
                        >
                          <td>
                            <button
                              type="button"
                              onClick={() => escrows.select(e.caseId)}
                              className="text-fg-strong hover:text-accent-text block truncate text-left font-semibold"
                            >
                              {caseCode(e.caseId)}
                            </button>
                          </td>
                          <td>
                            <span className="block truncate" title={e.client}>
                              {e.client}
                            </span>
                          </td>
                          <td>
                            <span className="block truncate" title={e.expert}>
                              {e.expert}
                            </span>
                          </td>
                          <td className="font-medium whitespace-nowrap tabular-nums">
                            {formatVnd(e.amount)}
                          </td>
                          <td>
                            <StatusBadge
                              showIndicator={false}
                              status={statusMeta(e.status)}
                            />
                          </td>
                          <td className="bg-paper sticky right-0 !pl-0 text-right group-focus-within:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))] group-hover:bg-[color-mix(in_oklab,var(--color-sunken)_60%,var(--color-paper))]">
                            <button
                              type="button"
                              onClick={() => escrows.select(e.caseId)}
                              className="text-accent-text rounded-control hover:bg-accent-soft inline-flex items-center gap-2 py-2 pl-2 font-semibold whitespace-nowrap"
                            >
                              {t('escrow.view')}
                              <ArrowRight size={16} aria-hidden="true" />
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <TablePager
                  paged={paged}
                  onPrev={escrows.prev}
                  onNext={escrows.next}
                  onPageChange={escrows.setPage}
                  onPageSizeChange={escrows.setPageSize}
                />
              </>
            )}
          </section>
        </>
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
