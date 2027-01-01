import { useEffect } from 'react'
import { RegistrationJourney } from '@/features/expert-registration/components/RegistrationJourney'
import { registrationPhase } from '@/features/expert-registration/constants'
import { ApprovedSetup } from '@/features/expert-registration/components/ApprovedSetup'
import { DemoBanner } from '@/components/ui/feedback/demo-banner'
import { PageHeader } from '@/components/ui/layout/page-header'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { Link, useLocation, useParams } from 'react-router-dom'
import { ArrowRight, CalendarClock, CheckCircle2, Info } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import {
  useExpertContext,
  type ServiceReadiness,
  type ExpertContext,
} from '@/features/expert-context'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'
import { useFormatters } from '@/hooks/useFormatters'
import { isExpertDemo } from '@/lib/expert-data-source'
import { useExpertPricing } from '@/features/expert-pricing/useExpertPricing'
import type { MyService } from '@/features/expert-pricing/model'
import { DocumentTypesSection } from '@/features/expert-pricing/DocumentTypesSection'
import { useExpertBio } from '@/features/expert-bio/hooks/useExpertBio'
import '@/features/expert-pricing/pricing.css'

export default function ExpertPricingPage() {
  const { serviceId } = useParams()
  const context = useExpertContext()
  const { t } = useTranslation('expert')
  useEffect(() => {
    document.title = t('pricing.title') + ' | Shared Hub'
  }, [t])
  const service = context.data?.services.find((s) => s.serviceId === serviceId)
  if (context.isPending)
    return (
      <div role="status" className="ep-skeleton ep-skeleton-section">
        {t('pricing.loading')}
      </div>
    )
  if (context.isError && !context.data) return <div role="alert" className="rounded-2xl bg-paper p-6"><p>{t('pricing.loadFailed')}</p><button type="button" className="btn btn-secondary mt-4" onClick={() => void context.refetch()}>{t('pricing.retry')}</button></div>
  if (!service)
    return (
      <>
        <EmptyState title={t('pricing.notFound')}>
          {t('pricing.notFoundHelp')}
        </EmptyState>
      </>
    )
  return (
    <PricingService
      key={context.data!.expertId + ':' + service.serviceId}
      service={service}
      expertId={context.data!.expertId ?? ''}
      activeAccount={context.data!.accountStatus === 'ACTIVE'}
      applicationStatus={context.data!.applicationStatus}
      contextState={context.data!}
    />
  )
}

function PricingService({
  service,
  expertId,
  activeAccount,
  applicationStatus,
  contextState,
}: {
  service: ServiceReadiness
  expertId: string
  activeAccount: boolean
  applicationStatus: string | null
  contextState: ExpertContext
}) {
  const { t } = useTranslation('expert')
  const location = useLocation()
  const display = useExpertPresentation()
  const qualified =
    activeAccount && service.qualificationStatus === 'APPROVED_FOR_SERVICE'
  const { query } = useExpertPricing(
    expertId,
    service.serviceId,
    qualified
  )
  const bio = useExpertBio(qualified ? expertId : undefined)
  return (
    <div className="epr-page mx-auto w-full max-w-[1360px] [&_h1]:font-sans [&_h1]:text-[30px]! max-sm:[&_h1]:text-[27px]! [&_h2]:font-sans">
      <PageHeader
        className="mb-0"
        title={t('pricing.title')}
        help={service.serviceName}
        actions={qualified ? <Link to={`/expert/availability${location.search}`} className="btn btn-secondary"><CalendarClock size={16} aria-hidden="true" />{t('serviceList.availabilityAction')}</Link> : undefined}
        badge={<span className={`inline-flex rounded-md px-2.5 py-1.5 text-xs font-semibold ${qualified ? 'bg-success-soft text-success' : 'bg-warning-soft text-warning'}`}>
          {qualified ? t('approvedForService') : !activeAccount ? t('pricingFlow.inactive.title') : service.qualificationStatus ? display.qualification(service.qualificationStatus) : t('pricingFlow.unregistered.title')}
        </span>}
      />
      {contextState.stage === 'SERVICE_SETUP' && <><RegistrationJourney phase="setup" /><section className="rounded-2xl border border-border-subtle bg-paper p-5 sm:p-6"><h2 className="font-semibold">{t('setupActivation.title')}</h2><ApprovedSetup currentStep="pricing" setup={{ serviceCode: service.serviceId, context: contextState, loading: false, failed: false }} /></section></>}
      {!qualified ? (
        <PricingReadiness service={service} applicationStatus={applicationStatus} activeAccount={activeAccount} />
      ) : query.isError ? (
        <div className="ep-empty">
          <h2>{t('pricing.loadFailed')}</h2>
          <button className="ep-button" onClick={() => void query.refetch()}>
            {t('pricing.retry')}
          </button>
        </div>
      ) : query.data === undefined ? (
        <div role="status" className="ep-skeleton ep-skeleton-section">
          {t('pricing.loading')}
        </div>
      ) : query.data === null ? (
        <Notice title={t('pricing.notOpen')} text={t('pricing.notOpenHelp')} />
      ) : (
        <>
          <PricingNotes service={query.data} />
          {/* Prices are set per document type only */}
          {!isExpertDemo && (
            <DocumentTypesSection
              service={query.data}
              expertFields={bio.data?.expertise ?? []}
            />
          )}
        </>
      )}
    </div>
  )
}

/** Explain the actual prerequisite without changing the server's approval state. */
function PricingReadiness({ service, applicationStatus, activeAccount }: { service: ServiceReadiness; applicationStatus: string | null; activeAccount: boolean }) {
  const { t } = useTranslation('expert')
  const location = useLocation()
  const eligible = applicationStatus === 'ELIGIBLE'
  const state = !activeAccount ? 'inactive' : !eligible ? 'application' :
    service.qualificationStatus === 'PREPARING' ? 'preparing' :
    service.qualificationStatus === 'NEED_MORE_INFORMATION' ? 'supplement' :
    service.qualificationStatus === 'COMPETENCY_REVIEW' ? 'review' :
    service.qualificationStatus === 'PENDING_FINAL_APPROVAL' ? 'review' :
    service.qualificationStatus === 'SUSPENDED' ? 'suspended' :
    service.qualificationStatus === 'FAIL' ? 'failed' : 'unregistered'
  const nextPath = state === 'application' ? '/expert/application' : state === 'inactive' ? '/expert/overview' : '/expert/qualifications'
  const actionKey = state === 'preparing' || state === 'supplement' || state === 'unregistered' ? 'complete' : state === 'application' ? 'openApplication' : state === 'inactive' ? 'overview' : 'track'
  return (
    <section className="overflow-hidden rounded-2xl border border-border-subtle bg-paper">
      <RegistrationJourney phase={registrationPhase(applicationStatus, service.qualificationStatus)} />
      <div className="grid items-start gap-6 px-5 py-6 sm:px-6 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center gap-3"><h2 className="text-lg! font-semibold">{t(`pricingFlow.${state}.title`)}</h2></div>
          <p className="max-w-[70ch] text-sm leading-relaxed text-fg-strong!">{t(`pricingFlow.${state}.body`)}</p>
          <ul className="max-w-[70ch] list-disc space-y-2 pl-4 text-sm leading-relaxed text-fg">
            <li>{t(`pricingFlow.${state}.task`)}</li>
            <li>{t('pricingFlow.afterApproval')}</li>
          </ul>
        </div>
        <Link to={nextPath + location.search} className="btn btn-primary btn-press w-fit"><span>{t(`pricingFlow.actions.${actionKey}`)}</span><ArrowRight size={16} aria-hidden="true" /></Link>
      </div>
    </section>
  )
}

function Notice({ title, text }: { title: string; text: string }) {
  return (
    <div className="epr-notice" role="status">
      <Info size={20} aria-hidden="true" />
      <div>
        <h2>{title}</h2>
        <p>{text}</p>
      </div>
    </div>
  )
}

/** The platform fee and any announced change; the prices themselves are set per document type below. */
function PricingNotes({ service }: { service: MyService }) {
  const { t } = useTranslation('expert')
  const format = useFormatters()
  const pending = service.pendingPlatformFee
  return (
    <>
      {isExpertDemo && (
        <div className="mb-6">
          <DemoBanner>
            <p>{t('pricing.demo')}</p>
          </DemoBanner>
        </div>
      )}
      {pending && (
        <div className="epr-notice" role="status">
          <Info size={20} aria-hidden="true" />
          <p>
            {t('pricing.pendingFee', {
              date: format.dateOnly(pending.effectiveFrom.slice(0, 10)),
              from: service.platformFeePercent,
              to: pending.percent,
            })}
          </p>
        </div>
      )}
      <div className="epr-policy">
        <CheckCircle2 size={18} aria-hidden="true" />
        <p>
          {t('pricing.platformFeeHelp', { percent: service.platformFeePercent })}{' '}
          {t('pricing.snapshotHelp')}
        </p>
      </div>
    </>
  )
}
