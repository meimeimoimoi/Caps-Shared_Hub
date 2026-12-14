import { OverviewReadiness } from '@/features/expert-dashboard/components/OverviewReadiness'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import {
  RefreshCw,
  ArrowRight,
  Clock3,
  CheckCircle2,
  Inbox,
  FileCheck2,
  TriangleAlert,
} from 'lucide-react'
import { useExpertContext } from '@/features/expert-context'
import { isExpertDemo } from '@/lib/expert-data-source'
import { ApiError } from '@/lib/api-client'
import { PageHeader } from '@/components/ui/layout/page-header'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { CaseDisclosure } from '@/features/review-case/components/CaseDisclosure'
import { Countdown } from '@/features/review-case/components/CaseUi'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { useExpertDashboard } from '@/features/expert-dashboard/hooks/useExpertDashboard'
import { toDashboardViewModel } from '@/features/expert-dashboard/utils/toDashboardViewModel'
import {
  DashboardSectionState,
  DashboardSkeleton,
} from '@/features/expert-dashboard/components/DashboardSectionState'
import { ReviewTrendChart } from '@/features/expert-dashboard/components/ReviewTrendChart'
import { OverviewCharts } from '@/features/expert-dashboard/components/OverviewCharts'
import type { QueueFilter } from '@/features/expert-dashboard/types'

export default function ExpertDashboardPage() {
  const display = useExpertPresentation()

  const { t } = useTranslation('expert')

  const context = useExpertContext()
  const dashboard = useExpertDashboard()
  const location = useLocation()
  const navigate = useNavigate()
  const returnState = {
    expertCaseReturnTo: location.pathname + location.search,
  }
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
  const actionable =
    model?.queue.status === 'available'
      ? model.queue.data.items
          .filter(
            (item) => item.deadline.actor === 'EXPERT' && !item.deadline.paused
          )
          .toSorted(
            (a, b) =>
              Number(b.deadline.overdue) - Number(a.deadline.overdue) ||
              (a.deadline.at
                ? Date.parse(a.deadline.at) || Infinity
                : Infinity) -
                (b.deadline.at
                  ? Date.parse(b.deadline.at) || Infinity
                  : Infinity) ||
              a.priority - b.priority
          )
      : []
  const performance =
    model?.performance.status === 'available' ? model.performance.data : null
  const hasTrend =
    model?.analytics?.status === 'available' &&
    model.analytics.data.daily.length > 0
  return (
    <div className="mx-auto grid max-w-[1360px] gap-6 font-sans tabular-nums [&_h1]:font-sans [&_h2]:font-sans [&_h3]:font-sans">
      <PageHeader
        title={t('overview')}
        badge={
          isExpertDemo ? (
            <span className="badge">{t('demoData')}</span>
          ) : undefined
        }
        actions={
          <>
            <button
              className="btn btn-secondary"
              onClick={refresh}
              disabled={refreshing}
              aria-busy={refreshing}
            >
              <RefreshCw
                size={18}
                aria-hidden="true"
                className={
                  refreshing ? 'animate-spin motion-reduce:animate-none' : ''
                }
              />
              {t('refresh')}
            </button>
            <Link className="btn btn-primary" to="/expert/cases">
              {t('overviewUi.allCases')}
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
          </>
        }
      />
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
          <section className="" aria-labelledby="totals-heading">
            <h2 id="totals-heading" className="sr-only">
              {t('acrossYourWorkload')}
            </h2>
            {model.counts.status !== 'available' ? (
              <DashboardSectionState
                title={t('workloadTotalsUnavailable')}
                message={model.counts.message}
                retry={refresh}
              />
            ) : (
              <div
                className={`grid gap-3 sm:gap-4 ${model.counts.data.readyToStart !== null ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}
              >
                {(
                  [
                    {
                      label: t('awaitingResponse'),
                      value: model.counts.data.pendingResponse,
                      filter: 'PENDING_EXPERT_RESPONSE',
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
                    ...(model.counts.data.readyToStart !== null
                      ? [
                          {
                            label: t('readyToStart'),
                            value: model.counts.data.readyToStart,
                            filter: 'PAYMENT_CONFIRMED',
                          },
                        ]
                      : []),
                  ] as {
                    label: string
                    value: number
                    filter: QueueFilter
                  }[]
                ).map((stat) => (
                  <button
                    key={stat.filter}
                    onClick={() => openCases(stat.filter)}
                    className="group border-border-subtle bg-paper hover:border-accent-text/40 focus-visible:bg-accent-soft relative flex min-h-32 flex-col justify-center gap-2 rounded-2xl border px-5 py-5 text-left transition-colors focus-visible:outline-none motion-reduce:transition-none sm:px-6"
                  >
                    <span
                      className={`absolute top-5 right-5 hidden rounded-xl p-2.5 sm:block ${stat.filter === 'OVERDUE' ? 'bg-danger-soft text-danger' : 'bg-accent-soft text-accent-text'}`}
                    >
                      {stat.filter === 'OVERDUE' ? (
                        <TriangleAlert size={20} aria-hidden="true" />
                      ) : stat.filter === 'PENDING_EXPERT_RESPONSE' ? (
                        <Inbox size={20} aria-hidden="true" />
                      ) : (
                        <FileCheck2 size={20} aria-hidden="true" />
                      )}
                    </span>
                    <span className="text-fg-muted text-sm sm:pr-12">
                      {stat.label}
                    </span>
                    <strong
                      className={`block text-3xl ${stat.filter === 'OVERDUE' && stat.value > 0 ? 'text-danger' : 'text-fg-strong'}`}
                    >
                      {display.number(stat.value)}
                    </strong>
                  </button>
                ))}
              </div>
            )}
          </section>

          {context.data && !context.data.services[0]?.bookingAllowed && (
            <OverviewReadiness context={context.data} />
          )}
          <div className="grid gap-6">
            <div className="grid min-w-0 gap-6">
              <CaseDisclosure
                className="!rounded-2xl !shadow-none"
                title={
                  <span className="flex items-center gap-2">
                    <span>{t('overviewUi.actionable')}</span>
                    {model.queue.status === 'available' && (
                      <span className="bg-accent-soft text-accent-text rounded-lg px-2.5 py-1 text-sm">
                        {display.number(actionable.length)}
                        {model.queue.data.hasMore ? '+' : ''}
                      </span>
                    )}
                  </span>
                }
              >
                {model.queue.status !== 'available' ? (
                  <DashboardSectionState
                    title={t('overviewUi.queueUnavailable')}
                    message={model.queue.message}
                    retry={refresh}
                  />
                ) : actionable.length === 0 ? (
                  <div className="border-border flex items-center gap-3 border-t px-6 py-10">
                    <CheckCircle2
                      className="text-success shrink-0"
                      size={24}
                      aria-hidden="true"
                    />
                    <p>
                      {t(
                        model.queue.data.hasMore
                          ? 'overviewUi.noLoadedWork'
                          : 'overviewUi.noWork'
                      )}
                    </p>
                  </div>
                ) : (
                  <ul className="divide-border border-border divide-y border-t">
                    {actionable.slice(0, 5).map((item) => (
                      <li key={item.id}>
                        <Link
                          to={`/expert/cases/${encodeURIComponent(item.id)}`}
                          state={returnState}
                          className="group hover:bg-accent-soft/40 focus-visible:bg-accent-soft grid gap-4 px-5 py-5 transition-colors focus-visible:outline-none motion-reduce:transition-none sm:grid-cols-[minmax(0,1fr)_minmax(280px,0.8fr)] sm:items-center sm:px-6"
                        >
                          <div className="min-w-0">
                            <h3 className="text-fg-strong group-hover:text-accent-text text-base font-semibold break-words">
                              {display.demoCopy(item.title)}
                            </h3>
                            <div className="mt-2 flex flex-wrap items-center gap-2">
                              <StatusBadge
                                status={{
                                  label: display.status(item.status),
                                  tone:
                                    item.status === 'PENDING_EXPERT_RESPONSE'
                                      ? 'warning'
                                      : 'info',
                                }}
                                showIndicator={false}
                              />
                              {item.deadline.overdue && (
                                <span className="text-danger text-sm font-semibold">
                                  {t('overdue')}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-4">
                            <div className="text-fg-muted min-w-0 text-sm">
                              <span className="flex items-center gap-1.5">
                                <Clock3 size={15} aria-hidden="true" />
                                {display.deadlineKind(item.deadline.kind)}
                              </span>
                              {item.deadline.at &&
                              Number.isFinite(Date.parse(item.deadline.at)) ? (
                                <>
                                  <Countdown
                                    dueAt={item.deadline.at}
                                    showSeconds
                                    className="text-accent-text mt-1 block text-lg font-semibold"
                                  />
                                  <time
                                    dateTime={item.deadline.at}
                                    className="mt-1 block text-xs"
                                  >
                                    {display.deadline(
                                      item.deadline.at,
                                      model.timezone
                                    )}
                                  </time>
                                </>
                              ) : (
                                <span>{t('noDeadlineSupplied')}</span>
                              )}
                            </div>
                            <span className="text-accent-text inline-flex items-center gap-2 text-sm font-semibold">
                              {t(
                                item.status === 'PENDING_EXPERT_RESPONSE'
                                  ? 'overviewUi.reviewRequest'
                                  : 'viewCase'
                              )}
                              <ArrowRight size={17} aria-hidden="true" />
                            </span>
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {(actionable.length > 5 ||
                  (model.queue.status === 'available' &&
                    model.queue.data.hasMore)) && (
                  <div className="border-border border-t p-4 text-right">
                    <button
                      className="btn btn-secondary"
                      onClick={() => openCases('EXPERT')}
                    >
                      {t('overviewUi.viewAllWork')}
                      <ArrowRight size={16} aria-hidden="true" />
                    </button>
                  </div>
                )}
              </CaseDisclosure>
            </div>
          </div>
          <OverviewCharts queue={model.queue} generatedAt={model.generatedAt} />
          {hasTrend && (
            <ReviewTrendChart
              analytics={model.analytics}
              timezone={model.timezone}
            />
          )}
          <div className="grid items-start gap-6 lg:grid-cols-2">
            <div className="grid min-w-0 gap-6">
              <CaseDisclosure
                className="!rounded-2xl !shadow-none"
                title={t('recentActivity')}
                defaultOpen
              >
                {model.activity.status !== 'available' ? (
                  <p className="text-fg-muted pt-4 text-sm">
                    {display.demoCopy(model.activity.message)}
                  </p>
                ) : (
                  <ol className="divide-border mt-4 divide-y">
                    {model.activity.data.events.slice(0, 3).map((event) => (
                      <li key={event.id} className="py-3">
                        {event.caseId ? (
                          <Link
                            className="hover:text-accent-text font-medium"
                            to={`/expert/cases/${encodeURIComponent(event.caseId)}`}
                            state={returnState}
                          >
                            {display.demoCopy(event.title)}
                          </Link>
                        ) : (
                          <span className="font-medium">
                            {display.demoCopy(event.title)}
                          </span>
                        )}
                        <time
                          dateTime={event.timestamp}
                          className="text-fg-muted mt-1 block text-xs"
                        >
                          {display.deadline(event.timestamp, model.timezone)}
                        </time>
                      </li>
                    ))}
                    {model.activity.data.events.length === 0 && (
                      <li className="text-fg-muted py-3 text-sm">
                        {t('overviewUi.noActivity')}
                      </li>
                    )}
                  </ol>
                )}
              </CaseDisclosure>
            </div>
            <div className="grid min-w-0 gap-6">
              <CaseDisclosure
                className="!rounded-2xl !shadow-none"
                title={t('deliveryQuality')}
              >
                {performance ? (
                  <dl className="divide-border mt-4 divide-y text-sm">
                    {[
                      [
                        t('completedThisMonth', {
                          total: display.number(performance.completedThisMonth),
                        }),
                        null,
                      ],
                      [
                        t('ontimeDelivery'),
                        display.number(performance.onTimeDeliveryRate / 100, {
                          style: 'percent',
                          maximumFractionDigits: 1,
                        }),
                      ],
                      [
                        t('averageResponse'),
                        t('hoursValue', {
                          value: display.number(performance.avgResponseHours, {
                            maximumFractionDigits: 1,
                          }),
                        }),
                      ],
                      [
                        t('averageReview'),
                        t('daysValue', {
                          value: display.number(performance.avgReviewDays, {
                            maximumFractionDigits: 1,
                          }),
                        }),
                      ],
                      [
                        t('clientSatisfaction'),
                        performance.satisfactionScore === null
                          ? t('notAvailable')
                          : `${display.number(performance.satisfactionScore, { maximumFractionDigits: 1 })} / 5`,
                      ],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="flex justify-between gap-3 py-3"
                      >
                        <dt>{label}</dt>
                        {value && (
                          <dd className="shrink-0 font-semibold">{value}</dd>
                        )}
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-fg-muted pt-4 text-sm">
                    {model.performance.status !== 'available'
                      ? display.demoCopy(model.performance.message)
                      : t('performanceUnavailable')}
                  </p>
                )}
              </CaseDisclosure>
              {context.data?.services[0]?.bookingAllowed && (
                <OverviewReadiness context={context.data} />
              )}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
