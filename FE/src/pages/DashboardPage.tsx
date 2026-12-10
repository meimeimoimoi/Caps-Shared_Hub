import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { usePageTitle } from '@/hooks/usePageTitle'
import { Link } from 'react-router-dom'
import {
  ArrowRight,
  Bot,
  CircleCheck,
  FilePlus2,
  Store,
  RefreshCw,
} from 'lucide-react'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Countdown } from '@/features/review-case/components/CaseUi'
import { useClientCases } from '@/features/review-case/hooks/useReviewCases'
import { ACTION_STATUSES, useCaseFormat } from '@/features/review-case/ui'
import { useCreditOverview } from '@/features/credits/hooks/useCreditOverview'
import { CreditFlowChart } from '@/features/credits/components/CreditFlowChart'
import { CaseStatusSummary } from '@/features/review-case/components/CaseStatusSummary'
import { useFormatters } from '@/hooks/useFormatters'
import { CASE_STATUS } from '@/lib/constants'

/** Customer overview; expert portal access does not change the selected workspace. */
export default function DashboardPage() {
  const { t } = useTranslation('reviewCase')
  const f = useCaseFormat()
  const caseQuery = useClientCases()
  const { cases } = caseQuery
  const [refreshing, setRefreshing] = useState(false)
  const { number } = useFormatters()
  const creditQuery = useCreditOverview()
  const credit = creditQuery.data
  const wallet = credit?.wallet
  const todo = cases.filter((c) => ACTION_STATUSES.includes(c.status))

  const recent = [...cases]
    .sort((a, b) =>
      (b.timeline[0]?.at ?? '').localeCompare(a.timeline[0]?.at ?? '')
    )
    .slice(0, 5)
  const caseUnavailable =
    caseQuery.isPending || (caseQuery.isError && cases.length === 0)
  const refresh = async () => {
    setRefreshing(true)
    try {
      await Promise.allSettled([caseQuery.refetch(), creditQuery.refetch()])
    } finally {
      setRefreshing(false)
    }
  }

  usePageTitle(t('nav.dashboard'))

  const quick = [
    { to: '/drafts', label: t('dashboard.newDraft'), icon: FilePlus2 },
    { to: '/marketplace', label: t('dashboard.findExpert'), icon: Store },
    { to: '/ai-assistant', label: t('dashboard.askAi'), icon: Bot },
  ]

  return (
    <>
      <PageHeader
        title={t('nav.dashboard')}
        help={t('dashboard.lead')}
        actions={
          <>
            <button
              type="button"
              onClick={() => void refresh()}
              disabled={refreshing}
              aria-busy={refreshing}
              className="btn btn-secondary"
            >
              <RefreshCw
                size={16}
                aria-hidden="true"
                className={
                  refreshing
                    ? 'animate-spin motion-reduce:animate-none'
                    : undefined
                }
              />
              {t('dashboard.ui.refresh')}
            </button>
            <Link to="/marketplace" className="btn btn-primary">
              <Store size={16} aria-hidden="true" />
              {t('dashboard.findExpert')}
            </Link>
          </>
        }
      />
      {(caseQuery.isError || creditQuery.isError) && (
        <div
          role="alert"
          className="border-danger/30 bg-danger-soft text-danger mt-5 rounded-lg border p-4 text-sm"
        >
          {t('dashboard.ui.loadError')}
        </div>
      )}

      <div className="mt-5 grid items-stretch gap-5 xl:grid-cols-[minmax(0,1fr)_20rem] [&>.paper]:min-w-0">
        <section
          className="paper overflow-hidden p-5 md:p-6"
          aria-labelledby="d-todo"
        >
          <h2 id="d-todo" className="text-h2">
            {t('dashboard.todo')}{' '}
            <span className="num bg-accent-soft text-accent-text ml-2 rounded-md px-2 py-0.5 text-sm">
              {caseUnavailable ? '—' : number(todo.length)}
            </span>
          </h2>
          {caseQuery.isPending ? (
            <div
              role="status"
              className="text-fg-muted flex min-h-28 items-center justify-center gap-2 text-sm"
            >
              <RefreshCw
                size={16}
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
              {t('dashboard.ui.loading')}
            </div>
          ) : caseQuery.isError && cases.length === 0 ? (
            <EmptyState
              tone="error"
              title={t('errors.failed')}
              actions={
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => void refresh()}
                  disabled={refreshing}
                >
                  {t('retry')}
                </button>
              }
            />
          ) : todo.length === 0 ? (
            <p className="text-fg-muted mt-4 flex items-center gap-2">
              <CircleCheck
                size={18}
                aria-hidden="true"
                className="text-success"
              />
              {t('dashboard.todoEmpty')}
            </p>
          ) : (
            <ul className="mt-4">
              {todo.map((c) => {
                const due = c.due?.payment ?? c.due?.info ?? c.due?.acceptance
                return (
                  <li
                    key={c.id}
                    className="border-border-subtle border-t first:border-t-0"
                  >
                    <Link
                      to={`/cases/${c.id}`}
                      className="group hover:bg-sunken/50 focus-visible:outline-accent flex flex-wrap items-center gap-x-6 gap-y-3 rounded-lg py-4 focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      <div className="min-w-0 flex-1 basis-64">
                        <StatusBadge
                          showIndicator={false}
                          status={{
                            label: t(`status.${c.status}`),
                            tone: CASE_STATUS[c.status].tone,
                          }}
                        />
                        <p className="text-fg-strong group-hover:text-accent-text mt-1.5 line-clamp-2 font-semibold">
                          {c.title}
                        </p>
                        <p className="text-fg-muted num text-sm">
                          {c.code}
                          {due && (
                            <>
                              {c.code && ' · '}
                              <Countdown
                                dueAt={due}
                                urgentMs={3_600_000}
                              />{' '}
                              {t('countdown.left')}
                            </>
                          )}
                        </p>
                      </div>
                      <span className="text-accent-text inline-flex min-h-10 shrink-0 items-center gap-2 text-sm font-semibold">
                        {t(`dashboard.cta.${c.status as 'AWAITING_PAYMENT'}`)}
                        <ArrowRight size={16} aria-hidden="true" />
                      </span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="paper p-5" aria-labelledby="d-credits">
          <div className="border-border-subtle mb-5 grid grid-cols-2 gap-4 border-b pb-5">
            <Link to="/cases" className="hover:text-accent-text">
              <span className="text-fg-muted block text-sm">
                {t('nav.cases')}
              </span>
              <span className="num text-fg-strong mt-2 block text-2xl font-semibold">
                {caseUnavailable ? '—' : number(cases.length)}
              </span>
            </Link>
            <Link to="/cases?filter=action" className="hover:text-accent-text">
              <span className="text-fg-muted block text-sm">
                {t('dashboard.charts.bucket.action')}
              </span>
              <span className="num text-accent-text mt-2 block text-2xl font-semibold">
                {caseUnavailable ? '—' : number(todo.length)}
              </span>
            </Link>
          </div>
          <h2 id="d-credits" className="text-h3">
            {t('dashboard.credits')}
          </h2>
          <p className="num text-fg-strong mt-2 text-[2.25rem] leading-none font-semibold">
            {wallet ? number(wallet.balance) : '—'}
          </p>
          <p className="text-fg-muted mt-1 text-sm">
            {t('wallet.held')}:{' '}
            {wallet ? t('wallet.unit', { count: wallet.held }) : '—'}
          </p>
          <Link to="/wallet" className="btn btn-primary mt-4 w-full">
            {t('dashboard.topUp')}
          </Link>
        </section>
        <div className="min-w-0 space-y-5 self-start">
          <section
            className="paper overflow-hidden p-5 md:p-6"
            aria-labelledby="d-recent"
          >
            <div className="flex items-baseline justify-between gap-4">
              <h2 id="d-recent" className="text-h2">
                {t('dashboard.recent')}
              </h2>
              <Link
                to="/cases"
                className="text-fg-strong text-sm font-semibold underline underline-offset-2"
              >
                {t('dashboard.viewAll')}
              </Link>
            </div>
            <ul className="border-border mt-3 border-t">
              {recent.map((c) => (
                <li key={c.id} className="border-border-subtle border-b">
                  <Link
                    to={`/cases/${c.id}`}
                    className="group flex flex-col items-start gap-2 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
                  >
                    <span className="w-full min-w-0 sm:w-auto sm:flex-1">
                      <span className="text-fg-strong group-hover:text-accent-text block truncate font-semibold">
                        {c.title}
                      </span>
                      <span className="text-fg-muted num block text-sm">
                        {c.code && <>{c.code} · </>}
                        {c.timeline[0] && f.at(c.timeline[0].at)}
                      </span>
                    </span>
                    <span className="shrink-0">
                      <StatusBadge
                        showIndicator={false}
                        status={{
                          label: t(`status.${c.status}`),
                          tone: CASE_STATUS[c.status].tone,
                        }}
                      />
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
            {recent.length === 0 && (
              <EmptyState
                title={t(
                  caseUnavailable
                    ? caseQuery.isPending
                      ? 'dashboard.ui.loading'
                      : 'errors.failed'
                    : 'cases.emptyAll'
                )}
                actions={
                  !caseUnavailable && (
                    <Link to="/marketplace" className="btn btn-secondary">
                      {t('dashboard.findExpert')}
                    </Link>
                  )
                }
              />
            )}
          </section>
          {credit ? (
            <CreditFlowChart ledger={credit.ledger} />
          ) : (
            <section className="paper p-5" aria-busy={creditQuery.isPending}>
              <h2 className="text-h2">{t('dashboard.charts.creditTitle')}</h2>
              <p role="status" className="text-fg-muted py-8 text-sm">
                {t(
                  creditQuery.isError ? 'errors.failed' : 'dashboard.ui.loading'
                )}
              </p>
            </section>
          )}
        </div>
        <aside className="min-w-0 space-y-5 self-start">
          <section aria-labelledby="d-quick" className="paper p-5">
            <h2 id="d-quick" className="text-h3">
              {t('dashboard.quick')}
            </h2>
            <ul className="mt-2">
              {quick.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <Link
                    to={to}
                    className="text-fg-strong hover:bg-desk rounded-control flex items-center gap-3 px-2 py-2.5 text-sm font-semibold"
                  >
                    <Icon
                      size={17}
                      aria-hidden="true"
                      className="text-fg-muted"
                    />
                    <span className="min-w-0 flex-1">{label}</span>
                    <ArrowRight size={15} aria-hidden="true" />
                  </Link>
                </li>
              ))}
            </ul>
          </section>
          {!caseUnavailable && <CaseStatusSummary cases={cases} />}
        </aside>
      </div>
    </>
  )
}
