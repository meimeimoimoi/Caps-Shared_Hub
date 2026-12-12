import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { useTranslation } from 'react-i18next'
import {
  ExpertPanel,
  ExpertPanelHeader,
} from '../../features/expert-dashboard/components/ExpertPanel'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  RefreshCw,
  ArrowUpRight,
  ArrowRight,
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Star,
} from 'lucide-react'
import { useExpertContext } from '@/features/expert-context'
import { isExpertDemo } from '@/lib/expert-data-source'
import { useExpertDashboard } from '../../features/expert-dashboard/hooks/useExpertDashboard'
import { toDashboardViewModel } from '../../features/expert-dashboard/utils/toDashboardViewModel'
import {
  DashboardSectionState,
  DashboardSkeleton,
} from '../../features/expert-dashboard/components/DashboardSectionState'
import { NotificationsPanel } from '../../features/expert-dashboard/components/NotificationsPanel'
import { ReviewTrendChart } from '../../features/expert-dashboard/components/ReviewTrendChart'
import { WorkloadDistribution } from '../../features/expert-dashboard/components/WorkloadDistribution'
import type { QueueFilter } from '../../features/expert-dashboard/types'
import { OverviewReadiness } from '../../features/expert-dashboard/components/OverviewReadiness'
import { OverviewActivity } from '../../features/expert-dashboard/components/OverviewActivity'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { ApiError } from '@/lib/api-client'
import { MotionStagger, useMotion } from '@/components/ui/motion'

export default function ExpertDashboardPage() {
  const display = useExpertPresentation()

  const { t } = useTranslation('expert')

  const context = useExpertContext()
  const dashboard = useExpertDashboard()
  const location = useLocation()
  const navigate = useNavigate()
  const returnState = { expertCaseReturnTo: location.pathname + location.search }
  const refresh = () => {
    void context.refetch()
    void dashboard.refetch()
  }
  // The case list lives on the client-cases tabs; a count opens the tab and status it stands for
  const openCases = (value: QueueFilter) => {
    const next = new URLSearchParams()
    const scenario = new URLSearchParams(location.search).get('scenario')
    if (scenario) next.set('scenario', scenario)
    let path = '/expert/cases'
    if (value === 'PENDING_EXPERT_RESPONSE') path = '/expert/queue'
    // The active tab lists the expert's overdue and due-soon cases first
    else if (value === 'OVERDUE' || value === 'EXPERT') path = '/expert/active'
    else if (value !== 'ALL') next.set('status', value)
    const query = next.toString()
    navigate(query ? `${path}?${query}` : path)
  }
  const refreshing = dashboard.isFetching || context.isFetching
  const model =
    dashboard.data && context.data
      ? toDashboardViewModel(dashboard.data, context.data.version)
      : null
  const actionable = model?.queue.status === 'available'
    ? model.queue.data.items.filter((item) => item.deadline.actor === 'EXPERT' && !item.deadline.paused)
    : []
  const attention = actionable.find((item) => item.deadline.overdue) ??
    actionable.find((item) => item.status === 'PENDING_EXPERT_RESPONSE') ??
    actionable[0]
  const hasTrend = model?.analytics?.status === 'available' && model.analytics.data.daily.length > 0
  const hasDistribution = model?.queue.status === 'available' && model.queue.data.items.length > 0
  const performance =
    model?.performance.status === 'available' ? model.performance.data : null
  const workloadAvailable = model?.consistent && model.counts.status === 'available'
  const workloadMotion = useMotion<HTMLElement>({ preset: 'reveal', disabled: !workloadAvailable, replayKey: workloadAvailable ? 'loaded' : 'loading' })
  return (
    <div className="eo-overview mx-auto max-w-[1360px] tabular-nums [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans">
      <header className="eo-page-heading flex items-center justify-between gap-5 max-[720px]:flex-col max-[720px]:items-start max-[720px]:gap-4 [&_h1]:text-[30px] [&_h1]:[letter-spacing:-0.03em] max-[720px]:[&_h1]:text-[27px] [&_p]:mt-[7px] [&_p]:text-[var(--ep-muted)]">
        <div>
          <h1>{t('overview')}</h1>
        </div>
        <div className="eo-page-actions flex items-center gap-3 max-[720px]:w-full max-[720px]:justify-start max-[720px]:flex-wrap max-[720px]:gap-2">
          {model && <NotificationsPanel notifications={model.notifications} />}
          <button
            className="eo-refresh inline-flex min-w-[124px] min-h-[42px] items-center justify-center gap-2 rounded-lg bg-[var(--ep-surface)] bg-none [padding:10px_16px] [font-family:inherit] text-[13px] font-semibold [border:1px_solid_var(--ep-border)] [&:hover:not(:disabled)]:[border-color:var(--ep-border)] [&:hover:not(:disabled)]:bg-[var(--ep-surface-raised)] [&:hover:not(:disabled)]:bg-none"
            onClick={refresh}
            disabled={refreshing}
            aria-busy={refreshing}
          >
            <RefreshCw
              size={16}
              aria-hidden="true"
              className={refreshing ? 'ep-spin' : ''}
            />
            {refreshing ? t('refreshingOverview') : t('refresh')}
          </button>
          <Link
            className="eo-primary-link inline-flex min-h-[42px] items-center justify-center gap-2 rounded-lg [border-color:var(--ep-accent)] bg-[var(--ep-surface)] bg-none [padding:10px_16px] [font-family:inherit] text-[13px] font-semibold text-[var(--ui-on-accent)]! [background:var(--ep-accent)] [border:1px_solid_var(--ep-border)] [&:hover]:bg-[var(--ep-accent-hover)] [&:hover]:bg-none"
            to="/expert/queue"
          >
            {t('workQueue')}
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </header>
      {model && (
        <div className="eo-snapshot mt-3 mb-6 flex flex-wrap items-center gap-[8px_12px] text-[12px] text-[var(--ep-muted)]">
          <CalendarDays size={14} aria-hidden="true" />
          <time dateTime={model.generatedAt}>
            {display.deadline(model.generatedAt, model.timezone)}
          </time>
          {isExpertDemo && (
            <span className="eo-demo-label rounded bg-[var(--ep-warning-bg)] bg-none [padding:3px_8px] text-[var(--ep-warning)]">
              {t('demoData')}
            </span>
          )}
        </div>
      )}
      {dashboard.isPending || context.isPending ? (
        <DashboardSkeleton />
      ) : dashboard.error instanceof ApiError &&
        dashboard.error.status === 403 ? (
        <DashboardSectionState
          title={t('overviewAccessUnavailable')}
          message={t(
            'theServerDeniedAccessToThisOverviewRefreshToCheckYourCurrentPermissions'
          )}
          retry={refresh}
        />
      ) : !model ? (
        <DashboardSectionState
          title={t('overviewUnavailable')}
          message={
            dashboard.isError
              ? t('overviewLoadFailed')
              : t('theOverviewReturnedNoData')
          }
          retry={refresh}
        />
      ) : !model.consistent ? (
        <DashboardSectionState
          title={t('dataVersionsDoNotMatch')}
          message={t(
            'refreshToLoadYourOverviewAndExpertContextFromTheSameSnapshot'
          )}
          retry={refresh}
        />
      ) : (
        <>
          {(dashboard.isError || model.freshness.stale) && (
            <div className="ep-notice" role="status">
              <strong>{t('showingEarlierData')}</strong>{' '}
              {dashboard.isError
                ? t('theLatestRefreshFailed')
                : display.demoCopy(model.freshness.message ?? '')}{' '}
              <button
                className="ep-inline-button"
                onClick={refresh}
                disabled={refreshing}
              >
                {t('retryRefresh')}
              </button>
            </div>
          )}
          {attention && (
            <div
              className={`eo-attention mb-4 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3.5 rounded-[10px] border border-[var(--ep-border)] px-4 py-3.5 sm:grid-cols-[auto_minmax(0,1fr)_auto] sm:px-5 ${attention.deadline.overdue ? 'bg-[var(--ep-danger-bg)]' : 'bg-[var(--ep-surface)]'}`}
            >
              {attention.deadline.overdue ? (
                <AlertTriangle size={19} aria-hidden="true" className="text-danger" />
              ) : (
                <Clock3 size={19} aria-hidden="true" className="text-[var(--ep-accent-text)]" />
              )}
              <div className="min-w-0">
                <strong className="text-[13px]">
                  {t(attention.deadline.overdue
                    ? 'anOverdueCaseNeedsYourAttention'
                    : 'nextCaseToHandle')}
                </strong>
                <p className="mt-1! break-words text-xs text-fg-muted">
                  {attention.title}
                  {attention.deadline.at && (
                    <> · <time dateTime={attention.deadline.at}>
                      {display.deadline(attention.deadline.at, model.timezone)}
                    </time></>
                  )}
                </p>
              </div>
              <Link
                className="col-start-2 inline-flex min-h-11 w-fit items-center gap-2 text-xs font-semibold underline underline-offset-4 sm:col-start-3"
                to={`/expert/cases/${encodeURIComponent(attention.id)}`}
                state={returnState}
              >
                {t('viewCase')}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </div>
          )}
          {model.counts.status !== 'available' ? (
            <DashboardSectionState
              title={t('workloadTotalsUnavailable')}
              message={model.counts.message}
              retry={refresh}
            />
          ) : (
            <section
              ref={workloadMotion}
              className="eo-workload-strip [margin:24px_0_16px] overflow-hidden rounded-xl border border-[var(--ep-border)] bg-[var(--ep-surface)] bg-none [&_>_p]:bg-[var(--ep-surface-raised)] [&_>_p]:bg-none [&_>_p]:[padding:10px_24px] [&_>_p]:text-[11px] [&_>_p]:text-[var(--ep-muted)] [&_>_p]:[border-top:1px_solid_var(--ep-border)] max-[720px]:[&_>_p]:[padding:12px_18px]"
              aria-label={t('totalsAcrossAllActiveCases')}
            >
              <div className="eo-workload-caption flex justify-between gap-3 [padding:16px_24px_0] max-[720px]:flex-col max-[720px]:gap-[5px] max-[720px]:[padding:16px_18px_0] [&_>_span]:text-[12px] [&_>_span]:text-[var(--ep-muted)] [&_strong]:text-[13px]">
                <div className="flex items-center gap-2">
                  <h2 className="text-base!">{t('acrossYourWorkload')}</h2>
                  <HelpTip label={t('acrossYourWorkload')}>
                    {display.demoCopy(model.counts.data.definition)}
                  </HelpTip>
                </div>
                <span>
                  {isExpertDemo ? t('sampleTotals') : t('allActiveCases')}
                </span>
              </div>
              <div className="eo-workload-numbers grid grid-cols-2 gap-y-5 px-2 py-6 sm:grid-cols-4 [&_>button]:group [&_>button]:mx-2 [&_>button]:flex [&_>button]:min-h-28 [&_>button]:flex-col [&_>button]:items-start [&_>button]:gap-2 [&_>button]:rounded-lg [&_>button]:border-0 [&_>button]:bg-transparent [&_>button]:p-3 [&_>button]:text-left [&_>button]:text-[var(--ep-ink)] [&_>button:hover:not(:disabled)]:bg-[var(--ep-surface-raised)] [&_>button:disabled]:cursor-default [&_>button>span]:text-[13px] [&_>button>span]:text-[var(--ep-muted)] [&_>button>strong]:text-[32px] [&_>button>strong]:font-semibold [&_>button>strong]:leading-tight [&_small]:inline-flex [&_small]:items-center [&_small]:gap-1.5 [&_small]:text-xs [&_small]:text-[var(--ep-accent-text)] [&_.eo-danger-stat>strong]:text-[var(--ep-danger)]">
                {(
                  [
                    {
                      label: t('awaitingResponse'),
                      value: model.counts.data.pendingResponse,
                      filter: 'PENDING_EXPERT_RESPONSE',
                    },
                    {
                      label: t('readyToStart'),
                      value: model.counts.data.readyToStart,
                      filter: 'PAYMENT_CONFIRMED',
                    },
                    {
                      label: t('inReview'),
                      value: model.counts.data.inReview,
                      filter: 'IN_REVIEW',
                    },
                    {
                      label: t('overdue'),
                      value: model.counts.data.overdue,
                      filter: 'OVERDUE',
                    },
                  ] as const
                ).map((stat) => (
                  <button
                    key={stat.filter}
                    disabled={stat.value === null}
                    aria-label={
                      stat.value === null
                        ? undefined
                        : t('viewCasesByStatus', {
                            status: stat.label,
                            total: display.number(stat.value),
                          })
                    }
                    onClick={() =>
                      openCases(stat.filter)
                    }
                    className={
                      stat.filter === 'OVERDUE' && (stat.value ?? 0) > 0
                        ? 'eo-danger-stat'
                        : ''
                    }
                  >
                    <span>{stat.label}</span>
                    {stat.value === null ? (
                      <small>{t('overviewMetricUnavailable')}</small>
                    ) : (
                      <>
                        <strong>{display.number(stat.value)}</strong>
                        <small>
                          {t('viewCasesInQueue')}
                          <ArrowRight size={12} aria-hidden="true" />
                        </small>
                      </>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}
          <MotionStagger className="eo-bottom-grid mt-6 grid grid-cols-[minmax(0,_1.6fr)_minmax(340px,_1fr)] items-start gap-6 max-[1251px]:grid-cols-[minmax(0,_1fr)_300px] max-[1251px]:gap-5 max-[1101px]:grid-cols-[minmax(0,_1fr)]">
            <div className="grid gap-6 max-[1251px]:gap-5">
            <OverviewActivity
              activity={model.activity}
              timezone={model.timezone}
            />
            <ExpertPanel
              className="eo-quality"
              aria-labelledby="quality-heading"
            >
              <ExpertPanelHeader>
                <div>
                  <h2 id="quality-heading">{t('deliveryQuality')}</h2>
                  {isExpertDemo && <span className="mt-2 inline-flex rounded-md bg-[var(--ep-warning-bg)] px-2 py-1 text-xs text-[var(--ep-warning)]">{t('sampleMetrics')}</span>}
                </div>
                <CheckCircle2 size={20} aria-hidden="true" />
              </ExpertPanelHeader>
              {!performance ? (
                <DashboardSectionState
                  title={t('performanceUnavailable')}
                  message={
                    model.performance.status !== 'available'
                      ? model.performance.message
                      : t('performanceMetricsWereNotSupplied')
                  }
                  retry={refresh}
                />
              ) : (
                <>
                  <dl className="eo-quality-rows m-0 [padding:0_24px] [&_>_div]:flex [&_>_div]:items-center [&_>_div]:justify-between [&_>_div]:gap-4 [&_>_div]:[padding:15px_0] [&_>_div]:[border-top:1px_solid_var(--ep-border)] [&_dd]:m-0 [&_dd]:text-[18px] [&_dd]:font-semibold [&_dd_small]:ml-[5px] [&_dd_small]:text-[11px] [&_dd_small]:font-normal [&_dd_small]:text-[var(--ep-muted)] [&_dt]:flex [&_dt]:items-center [&_dt]:gap-[9px] [&_dt]:text-[13px] [&_dt]:text-[var(--ep-muted)]">
                    <div>
                      <dt>
                        <CheckCircle2 size={16} aria-hidden="true" />
                        {t('ontimeDelivery')}
                      </dt>
                      <dd>
                        {display.number(performance.onTimeDeliveryRate / 100, {
                          style: 'percent',
                          minimumFractionDigits: 1,
                          maximumFractionDigits: 1,
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <Clock3 size={16} aria-hidden="true" />
                        {t('averageResponse')}
                      </dt>
                      <dd>
                        {t('hoursValue', {
                          value: display.number(performance.avgResponseHours, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          }),
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <Clock3 size={16} aria-hidden="true" />
                        {t('averageReview')}
                      </dt>
                      <dd>
                        {t('daysValue', {
                          value: display.number(performance.avgReviewDays, {
                            minimumFractionDigits: 1,
                            maximumFractionDigits: 1,
                          }),
                        })}
                      </dd>
                    </div>
                    <div>
                      <dt>
                        <Star size={16} aria-hidden="true" />
                        {t('clientSatisfaction')}
                      </dt>
                      <dd>
                        {performance.satisfactionScore === null ? (
                          <span className="text-[13px] font-normal whitespace-nowrap text-[var(--ep-muted)]">
                            {t('notAvailable')}
                          </span>
                        ) : (
                          <>
                            {display.number(performance.satisfactionScore, {
                              minimumFractionDigits: 1,
                              maximumFractionDigits: 1,
                            })}
                            <small>/ 5</small>
                          </>
                        )}
                      </dd>
                    </div>
                  </dl>
                  <div className="eo-month-summary flex flex-col gap-[5px] bg-[var(--ep-success-bg)] bg-none [padding:16px_24px] text-[13px] text-[var(--ep-success)] [border-top:1px_solid_var(--ep-border)] [&_span]:text-[12px] [&_span]:text-[var(--ep-success)]">
                    <strong>
                      {t('completedThisMonth', {
                        total: display.number(performance.completedThisMonth),
                      })}
                    </strong>
                    <span>
                      {t('completedLastMonth', {
                        total: display.number(performance.completedLastMonth),
                      })}
                    </span>
                  </div>
                </>
              )}
            </ExpertPanel>
            </div>
            <OverviewReadiness services={context.data?.services ?? []} />
          </MotionStagger>
          {(hasTrend || hasDistribution) && (
            <MotionStagger className="eo-analytics-grid mt-6 grid items-stretch gap-6 lg:grid-cols-[repeat(auto-fit,minmax(300px,1fr))] max-[1251px]:gap-5">
              {hasTrend && (
                <ReviewTrendChart
                  analytics={model.analytics}
                  timezone={model.timezone}
                />
              )}
              {hasDistribution && (
                <WorkloadDistribution
                  queue={model.queue}
                  filter="ALL"
                  setFilter={openCases}
                />
              )}
            </MotionStagger>
          )}
        </>
      )}
    </div>
  )
}
