import { Link, Navigate, useLocation } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useExpertContext } from '@/features/expert-context'
import { DashboardSectionState, DashboardSkeleton } from '@/features/expert-dashboard/components/DashboardSectionState'

/** Existing service links resolve to the single service's pricing page. */
export default function ExpertServicesPage() {
  const { t } = useTranslation('expert')
  const context = useExpertContext()
  const location = useLocation()
  if (context.isPending) return <DashboardSkeleton />
  if (!context.data) return <DashboardSectionState title={t('serviceSetup.title')} message={t('serviceSetup.loadFailed')} retry={() => void context.refetch()} />
  const service = context.data.services[0]
  if (!service) return <EmptyState title={t('noServicesRegistered')} actions={<Link to="/expert/qualifications" className="btn btn-primary btn-press">{t('serviceSetup.review')}</Link>} />
  return <Navigate to={`/expert/services/${encodeURIComponent(service.serviceId)}/pricing${location.search}`} replace />
}
