import { useTableSort } from '@/hooks/useTableSort'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useQueryClient, useIsFetching } from '@tanstack/react-query'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { RefreshCw, CheckCircle2, ArrowUpRight } from 'lucide-react'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { AiBillingCard } from '@/features/service-pricing/components/AiBillingCard'
import { usePricingOverview } from '@/features/service-pricing/hooks/usePricingOverview'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { isExpertDemo } from '@/lib/expert-data-source'
import { formatDateTime } from '@/lib/utils'
import { formatVnd } from '@/lib/format-money'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { HelpTip } from '@/components/ui/feedback/help-tip'

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap'
const rowCls =
  'border-border-subtle data-row border-t [&>td:first-child]:min-w-48 [&>td]:px-4 [&>td]:py-4'

/**
 * Read-only pricing overview. The shared range lives on the expert policy page, the platform's cut on the
 * platform fees page, and each expert sets their own price; this page only brings them together.
 */
export default function AdminPricingPage() {
  const nav = useAdminNav()
  const queryClient = useQueryClient()
  const fetching =
    useIsFetching({
      predicate: (query) =>
        query.queryKey[0] === 'private' &&
        ['pricing', 'pricing-overview'].includes(String(query.queryKey[2])),
    }) > 0
  const { t } = useTranslation(['admin', 'common'])
  const user = useAuthStore((s) => s.user)
  const canSetAiBilling =
    !isExpertDemo && hasAnyPermission(user, [Permission.PricingManage])
  const canSeeOverview =
    hasAnyPermission(user, [Permission.ExpertApprove]) &&
    hasAnyPermission(user, [Permission.PricingManage])
  const overview = usePricingOverview(canSeeOverview)
  const { data, isLoading, error } = overview

  const outside = (data?.services ?? []).flatMap((service) =>
    service.experts.map((expert) => ({
      ...expert,
      serviceName: service.serviceName,
      below: expert.fee < service.min,
    }))
  )

  const services = useTableSort(data?.services ?? [], {
    service: (row) => row.serviceName,
    platform: (row) => row.platformPercent,
    accepting: (row) => row.expertsAccepting,
    outside: (row) => row.outsideRange,
  })
  const experts = useTableSort(outside, {
    expert: (row) => row.name,
    service: (row) => row.serviceName,
    fee: (row) => row.fee,
    position: (row) => Number(row.below),
  })

  return (
    <AdminLayout {...nav} section="pricing" breadcrumb={t('pricing.title')}>
      <PageHeader
        title={t('pricing.title')}
        help={t('pricing.overview.intro')}
        actions={
          <button
            type="button"
            disabled={fetching}
            onClick={() =>
              void queryClient.refetchQueries({
                type: 'active',
                predicate: (query) =>
                  query.queryKey[0] === 'private' &&
                  ['pricing', 'pricing-overview'].includes(
                    String(query.queryKey[2])
                  ),
              })
            }
            className="btn btn-primary"
          >
            <RefreshCw
              size={16}
              className={fetching ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('listUi.refresh')}
          </button>
        }
      />
      {/* Workflow serves the paid-AI switch, so it works while the overview loads */}
      {canSetAiBilling && <AiBillingCard />}

      {!canSeeOverview ? (
        <section className="paper text-fg-muted mt-8 px-6 py-10 text-center text-sm">
          {t('pricing.overview.noAccess')}
        </section>
      ) : isLoading ? (
        <div
          role="status"
          className="paper mt-8 h-72 motion-safe:animate-pulse"
        >
          <span className="sr-only">{t('common:loading')}</span>
        </div>
      ) : error && !data ? (
        <LoadError
          error={error}
          className="paper [&_.btn-secondary]:bg-accent [&_.btn-secondary]:text-on-accent mt-6 px-4 py-10 [&_.btn-secondary]:border-transparent"
        />
      ) : data ? (
        <>
          {error && (
            <p
              role="alert"
              className="bg-warning-soft text-warning mt-4 rounded-lg px-4 py-3 text-sm"
            >
              {t('listUi.stale')}
            </p>
          )}
          <section className="paper mt-6 flex flex-wrap items-center justify-between gap-5 p-5 md:p-6">
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-h3">{t('pricing.overview.rangeTitle')}</h2>
                <HelpTip label={t('pricing.overview.rangeTitle')}>
                  {data.updatedAt
                    ? t('pricing.overview.rangeUpdated', {
                        at: formatDateTime(data.updatedAt),
                      })
                    : t('pricing.overview.rangeDefault')}
                </HelpTip>
              </div>
              <dl className="mt-4 grid gap-4 sm:grid-cols-2 sm:gap-8">
                {[
                  [t('pricing.ui.minimum'), data.min],
                  [t('pricing.ui.maximum'), data.max],
                ].map(([label, value]) => (
                  <div key={label}>
                    <dt className="text-fg-muted text-sm">{label}</dt>
                    <dd className="num text-fg-strong mt-1 text-xl font-semibold sm:text-2xl">
                      {formatVnd(Number(value))}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>
            <Link
              to="/admin/experts/policy"
              className="btn btn-press btn-secondary no-underline"
            >
              {t('pricing.overview.rangeManage')}
            </Link>
          </section>

          <div className="mt-8 flex items-center gap-2">
            <h2 className="text-h3">{t('pricing.overview.servicesTitle')}</h2>
            <HelpTip label={t('pricing.overview.servicesTitle')}>
              {t('pricing.overview.servicesHelp')}
            </HelpTip>
          </div>
          {data.services.length === 0 ? (
            <section className="paper mt-3 px-6 py-10">
              <EmptyState appearance="accent"
                title={t('pricing.overview.empty')}
                actions={
                  <Link
                    to="/admin/platform-fees"
                    className="btn btn-press btn-secondary no-underline"
                  >
                    {t('pricing.overview.platformManage')}
                  </Link>
                }
              />
            </section>
          ) : (
            <section className="paper mt-3 overflow-x-auto">
              <table className="w-full min-w-160 text-sm">
                <caption className="sr-only">
                  {t('pricing.overview.servicesTitle')}
                </caption>
                <thead>
                  <tr className={headCls}>
                    <SortableTh column="service" sort={services.sort} onSort={services.onSort} className="text-left">{t('pricing.overview.col.service')}</SortableTh>
                    <SortableTh column="platform" sort={services.sort} onSort={services.onSort} className="text-right">{t('pricing.overview.col.platform')}</SortableTh>

                    <SortableTh column="accepting" sort={services.sort} onSort={services.onSort} className="text-right">{t('pricing.overview.col.accepting')}</SortableTh>
                    <SortableTh column="outside" sort={services.sort} onSort={services.onSort} className="text-right">{t('pricing.overview.col.outside')}</SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {services.rows.map((service) => (
                    <tr key={service.serviceCode} className={rowCls}>
                      <td className="text-fg-strong font-semibold">
                        {service.serviceName}
                      </td>
                      <td className="num text-right">
                        {service.platformPercent == null ? (
                          <StatusBadge
                            showIndicator={false}
                            status={{
                              tone: 'warning',
                              label: t('pricing.overview.platformNotSet'),
                            }}
                          />
                        ) : (
                          <span className="font-semibold">
                            {service.platformPercent}%
                          </span>
                        )}
                      </td>

                      <td className="num text-right">
                        <span className="font-medium">
                          {service.expertsAccepting}
                        </span>
                      </td>
                      <td
                        className={
                          service.outsideRange > 0
                            ? 'num text-warning text-right font-semibold'
                            : 'num text-right'
                        }
                      >
                        <StatusBadge
                          variant="soft"
                          showIndicator={false}
                          status={{
                            tone:
                              service.outsideRange > 0 ? 'warning' : 'success',
                            label: String(service.outsideRange),
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <div className="mt-8 flex items-center gap-2">
            <h2 className="text-h3">{t('pricing.overview.outsideTitle')}</h2>
            <HelpTip label={t('pricing.overview.outsideTitle')}>
              {t('pricing.overview.outsideHelp')}
            </HelpTip>
          </div>
          {outside.length === 0 ? (
            <section className="paper text-fg mt-3 flex items-center gap-3 px-5 py-4 text-sm">
              <CheckCircle2
                size={18}
                aria-hidden="true"
                className="text-success shrink-0"
              />
              <span>{t('pricing.overview.outsideEmpty')}</span>
            </section>
          ) : (
            <section className="paper mt-3 overflow-x-auto">
              <table className="w-full min-w-150 text-sm">
                <caption className="sr-only">
                  {t('pricing.overview.outsideTitle')}
                </caption>
                <thead>
                  <tr className={headCls}>
                    <SortableTh column="expert" sort={experts.sort} onSort={experts.onSort} className="text-left">{t('pricing.overview.outsideCol.expert')}</SortableTh>
                    <SortableTh column="service" sort={experts.sort} onSort={experts.onSort} className="text-left">{t('pricing.overview.outsideCol.service')}</SortableTh>
                    <SortableTh column="fee" sort={experts.sort} onSort={experts.onSort} className="text-right">{t('pricing.overview.outsideCol.fee')}</SortableTh>
                    <SortableTh column="position" sort={experts.sort} onSort={experts.onSort} className="text-left">{t('pricing.overview.outsideCol.position')}</SortableTh>
                  </tr>
                </thead>
                <tbody>
                  {experts.rows.map((expert) => (
                    <tr
                      key={`${expert.serviceName}-${expert.id}`}
                      className={rowCls}
                    >
                      <td className="text-fg-strong font-semibold">
                        {expert.name}
                      </td>
                      <td>{expert.serviceName}</td>
                      <td className="num text-right">
                        {formatVnd(expert.fee)}
                      </td>
                      <td className="text-warning">
                        <StatusBadge
                          variant="soft"
                          showIndicator={false}
                          status={{
                            tone: expert.below ? 'warning' : 'danger',
                            label: t(
                              expert.below
                                ? 'pricing.overview.outsideBelow'
                                : 'pricing.overview.outsideAbove'
                            ),
                          }}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-sm">
            <Link
              to="/admin/platform-fees"
              className="text-accent-text inline-flex items-center gap-1 font-semibold action-compact"
            >
              {t('pricing.overview.platformManage')}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
            <Link
              to="/admin/experts"
              className="text-accent-text inline-flex items-center gap-1 font-semibold action-compact"
            >
              {t('pricing.overview.expertsManage')}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
          </div>
        </>
      ) : null}
    </AdminLayout>
  )
}
