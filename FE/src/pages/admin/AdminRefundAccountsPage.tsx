import { useTranslation } from 'react-i18next'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { BankAccountReviewTable } from '@/features/disputes-escrow/components/BankAccountReviewTable'

/** Bank accounts clients gave to get their case fee back, kept apart from the experts' payout accounts */
export default function AdminRefundAccountsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  return (
    <AdminLayout
      {...nav}
      section="refundAccounts"
      breadcrumb={t('bankReview.client.title')}
    >
      <PageHeader
        title={t('bankReview.client.title')}
        help={t('bankReview.client.help')}
      />
      <BankAccountReviewTable owner="CLIENT" asPage />
    </AdminLayout>
  )
}
