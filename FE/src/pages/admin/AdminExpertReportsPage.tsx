import { useTranslation } from 'react-i18next'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { OperationsUnavailable } from '@/features/disputes-escrow/components/OperationsUnavailable'
import { ExpertReports } from '@/features/disputes-escrow/components/ExpertReports'

/** Clients' reports about experts, on their own page next to disputes (same DisputeResolve permission). */
export default function AdminExpertReportsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  return (
    <AdminLayout
      {...nav}
      section="expertReports"
      breadcrumb={t('reports.title')}
    >
      {nav.disputesUnavailable ? (
        <>
          <PageHeader title={t('reports.title')} help={t('reports.help')} />
          <OperationsUnavailable area="disputes" />
        </>
      ) : (
        <ExpertReports />
      )}
    </AdminLayout>
  )
}
