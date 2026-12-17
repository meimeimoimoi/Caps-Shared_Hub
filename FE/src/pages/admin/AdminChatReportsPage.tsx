import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { useTranslation } from 'react-i18next'
import { ChatReports } from '@/features/chat-reports/components/ChatReports'

/** Users' reports about wrong AI chat answers (DisputeResolve permission, like expert reports). */
export default function AdminChatReportsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  return (
    <AdminLayout
      {...nav}
      section="chatReports"
      breadcrumb={t('chatReports.title')}
    >
      <ChatReports />
    </AdminLayout>
  )
}
