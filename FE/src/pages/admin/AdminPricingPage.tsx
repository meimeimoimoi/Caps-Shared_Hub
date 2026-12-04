import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { ArrowUpRight, Info } from 'lucide-react'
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

const range = (min: number, max: number) =>
  `${formatVnd(min)} – ${formatVnd(max)}`

const headCls =
  'bg-sunken text-fg-muted [&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold'
const rowCls = 'border-border-subtle border-t [&>td]:px-4 [&>td]:py-3'

/**
 * Read-only pricing overview. The shared range lives on the expert policy page, the platform's cut on the
 * platform fees page, and each expert sets their own price; this page only brings them together.
 */
export default function AdminPricingPage() {
  const nav = useAdminNav()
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

  return (
    <AdminLayout {...nav} section="pricing" breadcrumb={t('pricing.title')}>
      <PageHeader
        title={t('pricing.title')}
        help={t('pricing.overview.intro')}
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
      ) : error ? (
        <LoadError className="paper mt-8 px-4 py-10" />
      ) : data ? (
        <>
          <section className="paper mt-8 flex flex-wrap items-center justify-between gap-4 p-5">
            <div>
              <h2 className="text-h2">{t('pricing.overview.rangeTitle')}</h2>
              <p className="num text-fg-strong mt-1 text-3xl font-semibold">
                {range(data.min, data.max)}
              </p>
              <p className="text-fg-muted mt-1 text-sm">
                {data.updatedAt
                  ? t('pricing.overview.rangeUpdated', {
                      at: formatDateTime(data.updatedAt),
                    })
                  : t('pricing.overview.rangeDefault')}
              </p>
            </div>
            <Link
              to="/admin/experts/policy"
              className="btn btn-press btn-secondary no-underline"
            >
              {t('pricing.overview.rangeManage')}
            </Link>
          </section>

          <div className="mt-8 flex items-center gap-2">
            <h2 className="text-h2">{t('pricing.overview.servicesTitle')}</h2>
            <HelpTip label={t('pricing.overview.servicesTitle')}>
              {t('pricing.overview.servicesHelp')}
            </HelpTip>
          </div>
          {data.services.length === 0 ? (
            <section className="paper mt-3 px-6 py-10">
              <EmptyState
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
                    <th scope="col" className="text-left">
                      {t('pricing.overview.col.service')}
                    </th>
                    <th scope="col" className="text-right">
                      {t('pricing.overview.col.platform')}
                    </th>
                    <th scope="col" className="text-left">
                      {t('pricing.overview.col.range')}
                    </th>
                    <th scope="col" className="text-right">
                      {t('pricing.overview.col.accepting')}
                    </th>
                    <th scope="col" className="text-right">
                      {t('pricing.overview.col.outside')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.services.map((service) => (
                    <tr key={service.serviceCode} className={rowCls}>
                      <td className="text-fg-strong font-semibold">
                        {service.serviceName}
                      </td>
                      <td className="num text-right">
                        {service.platformPercent == null
                          ? t('pricing.overview.platformNotSet')
                          : `${service.platformPercent}%`}
                      </td>
                      <td className="num whitespace-nowrap">
                        {range(service.min, service.max)}
                      </td>
                      <td className="num text-right">
                        {service.expertsAccepting}
                      </td>
                      <td
                        className={
                          service.outsideRange > 0
                            ? 'num text-warning text-right font-semibold'
                            : 'num text-right'
                        }
                      >
                        {service.outsideRange}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}

          <div className="mt-8 flex items-center gap-2">
            <h2 className="text-h2">{t('pricing.overview.outsideTitle')}</h2>
            <HelpTip label={t('pricing.overview.outsideTitle')}>
              {t('pricing.overview.outsideHelp')}
            </HelpTip>
          </div>
          {outside.length === 0 ? (
            <section className="paper text-fg-muted mt-3 flex gap-2 px-5 py-4 text-sm">
              <Info size={16} aria-hidden="true" className="mt-0.5 shrink-0" />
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
                    <th scope="col" className="text-left">
                      {t('pricing.overview.outsideCol.expert')}
                    </th>
                    <th scope="col" className="text-left">
                      {t('pricing.overview.outsideCol.service')}
                    </th>
                    <th scope="col" className="text-right">
                      {t('pricing.overview.outsideCol.fee')}
                    </th>
                    <th scope="col" className="text-left">
                      {t('pricing.overview.outsideCol.position')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {outside.map((expert) => (
                    <tr key={`${expert.serviceName}-${expert.id}`} className={rowCls}>
                      <td className="text-fg-strong font-semibold">
                        {expert.name}
                      </td>
                      <td>{expert.serviceName}</td>
                      <td className="num text-right">{formatVnd(expert.fee)}</td>
                      <td className="text-warning">
                        {expert.below
                          ? t('pricing.overview.outsideBelow')
                          : t('pricing.overview.outsideAbove')}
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
              className="text-accent-text inline-flex items-center gap-1 font-semibold underline-offset-4 hover:underline"
            >
              {t('pricing.overview.platformManage')}
              <ArrowUpRight size={14} aria-hidden="true" />
            </Link>
            <Link
              to="/admin/experts"
              className="text-accent-text inline-flex items-center gap-1 font-semibold underline-offset-4 hover:underline"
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
