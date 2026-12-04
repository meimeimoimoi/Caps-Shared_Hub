import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CheckCircle2, Clock, Wallet } from 'lucide-react'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { Pagination } from '@/components/ui/navigation/pagination'
import { useMyPayouts } from '../hooks/useMyPayouts'
import type { MyPayout } from '../types'
import { caseCode } from '@/features/review-case/mapper'

type PayoutState =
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
  paid: 'ep-status-ready',
  processing: 'ep-status-info',
  failed: 'ep-status-danger',
  accountNeeded: 'ep-status-danger',
  held: 'ep-status-paused',
  holding: 'ep-status-neutral',
  due: 'ep-status-info',
  waiting: 'ep-status-info',
  needsVerifiedAccount: 'ep-status-paused',
}

export function MyPayoutsSection() {
  const { t } = useTranslation('expert')
  const display = useExpertPresentation()
  const { data, isLoading, error, page, setPage } = useMyPayouts()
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
    { label: t('payouts.paid'), value: data?.paidAmount, icon: CheckCircle2 },
    { label: t('payouts.unsent'), value: data?.unsentAmount, icon: Clock },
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
      <div className="ep-services-overview">
        <div className="ep-perf-grid grid-cols-1! sm:grid-cols-2!">
          {stats.map((stat, i) => (
            <div
              key={stat.label}
              className={`ep-perf-card ${i === 0 ? 'ep-perf-highlight' : ''}`}
            >
              <div className="ep-perf-card-top">
                <stat.icon size={16} aria-hidden="true" /> <span>{stat.label}</span>
              </div>
              <div className="ep-perf-value tabular-nums">
                {stat.value == null ? '—' : display.money(stat.value)}
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className="ep-cases-toolbar mt-8">
        <h2 id="my-payouts" className="text-h3">
          {t('payouts.title')}
        </h2>
      </div>

      {rows.length === 0 ? (
        <p
          className="rounded-lg border border-[var(--ep-line)] bg-[var(--ep-surface)] p-4 text-sm"
          role={error ? 'alert' : undefined}
        >
          {isLoading
            ? t('payouts.loading')
            : error
              ? t('payouts.loadFailed')
              : t('payouts.empty')}
        </p>
      ) : (
        <>
          {/* Table on wide screens */}
          <div className="ep-cases-table-wrapper max-md:hidden">
            <table className="ep-cases-table">
              <thead>
                <tr>
                  <th scope="col">{t('payouts.recordedOn')}</th>
                  <th scope="col">{t('payouts.case')}</th>
                  <th scope="col">{t('payouts.account')}</th>
                  <th scope="col" className="text-right">
                    {t('amount')}
                  </th>
                  <th scope="col">{t('status')}</th>
                  <th scope="col">{t('payouts.paidOn')}</th>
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
                      <span className="ep-resource-id font-mono text-xs">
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
                className="rounded-lg border border-[var(--ep-line)] bg-[var(--ep-surface)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <span className="text-sm">{row.account}</span>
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
              pageSize={data.pageSize}
              total={data.total}
              onPageChange={setPage}
            />
          )}
        </>
      )}
    </section>
  )
}

function StatusPill({ state, text }: { state: PayoutState; text: string }) {
  return (
    <span className={`ep-status ${pillClass[state]}`}>
      {state === 'paid' ? (
        <CheckCircle2 size={12} aria-hidden="true" />
      ) : state === 'processing' ? (
        <Wallet size={12} aria-hidden="true" />
      ) : (
        <Clock size={12} aria-hidden="true" />
      )}
      {text}
    </span>
  )
}
