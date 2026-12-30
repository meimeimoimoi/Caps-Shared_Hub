import { SigningPanel, useSigning } from './SigningPanel'
import { useFormatters } from '@/hooks/useFormatters'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { ArrowRight, Check, Clock3 } from 'lucide-react'
import type { ExpertContext } from '@/features/expert-context'
import { operationReadiness } from '@/features/expert-dashboard/utils/operationReadiness'
import { useExpertPresentation } from '@/features/expert-dashboard/hooks/useExpertPresentation'

export interface ApprovedSetupState {
  serviceCode: string
  context?: ExpertContext
  loading: boolean
  failed: boolean
}
const btnPrimary = 'btn btn-primary no-underline'

export function ApprovedSetup({ setup, currentStep }: { setup?: ApprovedSetupState; currentStep?: 'pricing' | 'availability' }) {
  const { t } = useTranslation('expertRegistration')
  const { t: expertT } = useTranslation('expert')
  const display = useExpertPresentation()
  const format = useFormatters()
  const context = setup?.context
  const service = context?.services.find((item) => item.serviceId === setup?.serviceCode)
  const { query: signing } = useSigning(service?.qualificationStatus === 'APPROVED_FOR_SERVICE')
  if (setup?.loading) return <p role="status">{t('approvedSetup.loading')}</p>
  if (setup?.failed || !context || !service) return <p role="alert">{t('approvedSetup.loadFailed')}</p>
  if (service.qualificationStatus === 'APPROVED_FOR_SERVICE') {
    if (signing.isPending) return <p role="status">{t('approvedSetup.loading')}</p>
    if (signing.isError) return <button type="button" className="btn btn-secondary" onClick={()=>void signing.refetch()}>{t('signing.retry')}</button>
    if (signing.data.enabled && !signing.data.signedAt) return <SigningPanel key={signing.data.digest} data={signing.data} />
  }
  const readiness = operationReadiness({ ...context, services: [service] })
  const missing = readiness.steps.filter((step) => (step.id === 'pricing' || step.id === 'availability') && step.state !== 'done')
  const canManage = context.portalAccess.allowed && context.portalAccess.capabilities.includes('services.manage')
  const next = canManage ? missing.find((step) => step.state === 'action' && step.id !== currentStep) : undefined
  const blockers = readiness.reasons.filter((reason) => !(
    (missing.some((step) => step.id === 'pricing') && ['PRICING_PENDING', 'PRICING_IN_REVIEW'].includes(reason)) ||
    (missing.some((step) => step.id === 'availability') && ['CAPACITY_NOT_SET', 'REQUESTS_TURNED_OFF', 'AVAILABILITY_PENDING'].includes(reason))
  ))
  return (
    <>
      {signing.data?.enabled && signing.data.signedAt && <SigningPanel key={signing.data.digest} data={signing.data} />}
      {readiness.ready ? (
        <p role="status" className="inline-flex items-center gap-2 rounded-lg bg-success-soft px-4 py-3 text-success font-semibold"><Check size={18} aria-hidden="true" />{t('approvedSetup.ready')}</p>
      ) : (
        <>
          {missing.length > 0 && (
            <ol className="!my-5 list-none divide-y divide-border-subtle !pl-0">
              {missing.map((step) => (
                <li key={step.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <strong className="inline-flex items-center gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-full bg-accent-soft text-accent-text" aria-hidden="true">{step.state === 'waiting' ? <Clock3 size={16} /> : step.id === 'pricing' ? 1 : 2}</span>{expertT(`operation.steps.${step.id}`)}</strong>
                  <span className="text-sm text-fg-muted">{expertT(step.state === 'waiting' ? 'operation.waiting' : 'operation.incomplete')}</span>
                </li>
              ))}
            </ol>
          )}
          {blockers.length > 0 && (
            <ul className="!my-4 list-disc space-y-2 !pl-5 text-sm">
              {blockers.map((reason) => <li key={reason}>{display.reason(reason)}</li>)}
            </ul>
          )}
          {!missing.length && <p>{t('approvedSetup.notReady')}</p>}
        </>
      )}
      {service.pricing && <dl className="mt-4 flex flex-wrap gap-x-8 gap-y-3 border-t border-border-subtle pt-4 text-sm"><div><dt className="text-fg-muted">{t('approvedSetup.savedFee')}</dt><dd className="mt-1 font-semibold text-accent-text">{format.money(service.pricing.fee)}</dd></div><div><dt className="text-fg-muted">{t('approvedSetup.delivery')}</dt><dd className="mt-1 font-semibold text-fg-strong">{t('approvedSetup.deliveryValue')}</dd></div></dl>}
      {currentStep && readiness.ready && canManage && context.portalAccess.capabilities.includes('cases.work') && <div className="mt-5 flex justify-end"><Link to="/expert/cases" className={btnPrimary}>{t('approvedSetup.openCases')}<ArrowRight size={16} aria-hidden="true" /></Link></div>}
      {canManage && (!currentStep || next) ? (
        <div className="mt-5 flex justify-end">
          <Link to={next?.to ?? '/expert/availability'} className={btnPrimary}>
            {t(next?.id === 'pricing' ? 'approvedSetup.pricing' : readiness.ready ? 'approvedSetup.manage' : 'approvedSetup.availability')}<ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      ) : !canManage ? <p>{t('approvedSetup.noAccess')}</p> : null}
    </>
  )
}
