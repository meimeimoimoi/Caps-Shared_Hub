import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { KnowledgeLayout } from '@/app/layouts/knowledge/KnowledgeLayout'
import { useKnowledgeNav } from '@/app/layouts/knowledge/useKnowledgeNav'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { useTranslation } from 'react-i18next'
import { ChatReports } from '@/features/chat-reports/components/ChatReports'

function AdminChatReportsShell({ breadcrumb }: { breadcrumb: string }) {
  const nav = useAdminNav()
  return (
    <AdminLayout {...nav} section="chatReports" breadcrumb={breadcrumb}>
      <ChatReports />
    </AdminLayout>
  )
}

function KnowledgeChatReportsShell({ breadcrumb }: { breadcrumb: string }) {
  const nav = useKnowledgeNav()
  return (
    <KnowledgeLayout {...nav} section="chatReports" breadcrumb={breadcrumb}>
      <ChatReports />
    </KnowledgeLayout>
  )
}

/** Users' reports about wrong AI chat answers (DisputeResolve or KnowledgeManage). */
export default function AdminChatReportsPage() {
  const user = useAuthStore((s) => s.user)
  const { t } = useTranslation('admin')
  const isKnowledgeOnly =
    hasAnyPermission(user, [Permission.KnowledgeManage]) &&
    !hasAnyPermission(user, [Permission.UserManage, Permission.DisputeResolve])

  if (isKnowledgeOnly) {
    return <KnowledgeChatReportsShell breadcrumb={t('chatReports.title')} />
  }
  return <AdminChatReportsShell breadcrumb={t('chatReports.title')} />
}
