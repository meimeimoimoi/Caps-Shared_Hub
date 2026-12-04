import { useTranslation } from 'react-i18next'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { BankAccountReviewTable } from '@/features/disputes-escrow/components/BankAccountReviewTable'

/** Experts' payout bank accounts waiting for staff to check the real holder name. */
export default function AdminBankAccountsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  return (
    <AdminLayout
      {...nav}
      section="bankAccounts"
      breadcrumb={t('bankReview.title')}
    >
      <PageHeader title={t('bankReview.title')} help={t('bankReview.help')} />
      <BankAccountReviewTable owner="EXPERT" asPage />
    </AdminLayout>
  )
}
