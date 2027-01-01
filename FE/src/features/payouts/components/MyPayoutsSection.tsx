import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Clock } from 'lucide-react'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { Pagination } from '@/components/ui/navigation/pagination'
import { useMyPayouts } from '../hooks/useMyPayouts'
import type { MyPayout } from '../types'
import { caseCode } from '@/features/review-case/mapper'

type PayoutState =
  | 'cancelled'
  | 'paid'
  | 'processing'
  | 'failed'
  | 'accountNeeded'
  | 'held'
  | 'holding'
  | 'due'
  | 'waiting'
  | 'needsVerifiedAccount'

/** What the expert should understand from a payout, in the order billing decides it */
function payoutState(payout: MyPayout, now: number): PayoutState {
  if (payout.status === 'SUCCEEDED') return 'paid'
  if (payout.status === 'CANCELLED') return 'cancelled'
  if (payout.status === 'PROCESSING') return 'processing'
  if (payout.status === 'FAILED')
    return payout.attemptsExhausted ? 'accountNeeded' : 'failed'
  if (payout.isHeld) return 'held'
  if (Date.parse(payout.transferableFrom) > now) return 'holding'
  // Past the hold, the deadline only starts once a verified account exists
  if (!payout.dueAt) return 'needsVerifiedAccount'
  return Date.parse(payout.dueAt) > now ? 'due' : 'waiting'
}

const pillClass: Record<PayoutState, string> = {
  cancelled: 'bg-sunken text-fg-muted',
  paid: 'bg-success-soft text-success',
  processing: 'bg-accent-soft text-accent-text',
  failed: 'bg-danger-soft text-danger',
  accountNeeded: 'bg-danger-soft text-danger',
  held: 'bg-warning-soft text-warning',
  holding: 'bg-sunken text-fg-muted',
  due: 'bg-accent-soft text-accent-text',
  waiting: 'bg-accent-soft text-accent-text',
  needsVerifiedAccount: 'bg-warning-soft text-warning',
}

export function MyPayoutsSection() {
  const { t } = useTranslation('expert')
  const display = useExpertPresentation()
  const { data, isLoading, error, page, setPage, pageSize, setPageSize, sort, onSort } = useMyPayouts()
  // Read once per mount: hold ends are whole days, so a stale clock within a visit is fine
  const [now] = useState(Date.now)
  // API times are full timestamps: show the Vietnam calendar day
  const day = (at: string) =>
    display.timestamp(at, 'Asia/Ho_Chi_Minh', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })

  const stats = [
    { label: t('payouts.paid'), value: data?.paidAmount, icon: CheckCircle2, help: t('incomeUi.paidHelp') },
    { label: t('payouts.unsent'), value: data?.unsentAmount, icon: Clock, help: t('incomeUi.unsentHelp') },
  ]

  const rows = (data?.items ?? []).map((payout) => {
    const state = payoutState(payout, now)
    return {
      payout,
      state,
      label: t(`payouts.state.${state}`, {
        date: day(state === 'due' ? payout.dueAt! : payout.transferableFrom),
      }),
      account: payout.accountLast4
        ? `${payout.bankName ?? ''} ••${payout.accountLast4}`.trim()
        : t('payouts.noAccount'),
      paidOn: payout.completedAt ? day(payout.completedAt) : '—',
    }
  })

  return (
    <section aria-labelledby="my-payouts">
      <div className="mb-6">
        <div className="grid gap-4 sm:grid-cols-2">
          {stats.map((stat) => (
            <div
              key={stat.label}
              className="rounded-2xl border border-border-subtle bg-paper p-5 sm:p-6"
            >
              <div className="flex items-center gap-2 text-sm font-medium text-fg-muted">
                <stat.icon size={17} aria-hidden="true" className="text-accent-text" /> <span>{stat.label}</span><HelpTip label={stat.label}>{stat.help}</HelpTip>
              </div>
              <div className="mt-3 text-2xl font-semibold tracking-tight text-fg-strong tabular-nums sm:text-[28px]">
                {stat.value == null ? '—' : display.money(stat.value)}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="mb-4 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2"><h2 id="my-payouts" className="font-sans text-[17px]! font-semibold">{t('payouts.title')}</h2><HelpTip label={t('payouts.title')}>{t('payouts.empty')}</HelpTip></div>
        {data && <span className="text-sm text-fg-muted tabular-nums">{t('incomeUi.count', { count: data.total })}</span>}
      </div>

      {rows.length === 0 ? (
        <div
          className="flex min-h-36 flex-col items-center justify-center gap-3 rounded-2xl border border-border-subtle bg-paper px-5 py-6 text-center text-sm"
          role={error ? 'alert' : undefined}
        >
          <span className="grid size-10 place-items-center rounded-xl bg-accent-soft text-accent-text"><Clock size={20} aria-hidden="true" /></span>
          {isLoading
            ? t('payouts.loading')
            : error
              ? t('payouts.loadFailed')
              : t('incomeUi.empty')}
        </div>
      ) : (
        <div className="shared-table-frame">
          {/* Table on wide screens */}
          <div className="ep-cases-table-wrapper max-md:hidden">
            <table className="ep-cases-table">
              <thead>
                <tr>
                  <SortableTh column="createdAt" sort={sort} onSort={onSort}>{t('payouts.recordedOn')}</SortableTh>
                  <th scope="col">{t('payouts.case')}</th>
                  <th scope="col">{t('payouts.account')}</th>
                  <SortableTh column="amount" sort={sort} onSort={onSort} className="text-right">{t('amount')}</SortableTh>
                  <SortableTh column="status" sort={sort} onSort={onSort}>{t('status')}</SortableTh>
                  <SortableTh column="completedAt" sort={sort} onSort={onSort}>{t('payouts.paidOn')}</SortableTh>
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.payout.id}>
                    <td className="text-xs">
                      <time dateTime={row.payout.createdAt}>
                        {day(row.payout.createdAt)}
                      </time>
                    </td>
                    <td>
                      <span className="font-medium text-sm whitespace-nowrap">
                        {row.payout.reviewCaseId ? caseCode(row.payout.reviewCaseId) : '—'}
                      </span>
                    </td>
                    <td className="text-xs">{row.account}</td>
                    <td className="text-right text-sm font-semibold whitespace-nowrap tabular-nums">
                      {display.money(row.payout.amount)}
                    </td>
                    <td>
                      <StatusPill state={row.state} text={row.label} />
                    </td>
                    <td className="text-xs">{row.paidOn}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Cards on small screens */}
          <ul className="flex flex-col gap-3 md:hidden">
            {rows.map((row) => (
              <li
                key={row.payout.id}
                className="data-row rounded-2xl border border-[var(--ep-line)] bg-[var(--ep-surface)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><span className="text-sm font-semibold">{row.payout.reviewCaseId ? caseCode(row.payout.reviewCaseId) : '—'}</span><div className="mt-1 text-xs text-fg-muted break-words">{row.account}</div></div>
                  <span className="text-sm font-semibold whitespace-nowrap tabular-nums">
                    {display.money(row.payout.amount)}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <time dateTime={row.payout.createdAt}>
                    {day(row.payout.createdAt)}
                  </time>
                  <StatusPill state={row.state} text={row.label} />
                </div>
              </li>
            ))}
          </ul>

          {data && (
            <Pagination
              page={page}
              pageSize={pageSize}
              total={data.total}
              onPageChange={setPage}
              onPageSizeChange={setPageSize}
            />
          )}
        </div>
      )}
    </section>
  )
}

function StatusPill({ state, text }: { state: PayoutState; text: string }) {
  return (
    <span className={`inline-flex rounded-md px-2.5 py-1 text-xs font-semibold ${pillClass[state]}`}>
      {text}
    </span>
  )
}
