import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { Toast } from '@/components/ui/feedback/toast'
import { LoadError } from '@/components/ui/feedback/load-error'
import { StaffPasskeyPolicy } from '@/features/auth/components/StaffPasskeyPolicy'
import { useAuthStore } from '@/features/auth/store/authStore'
import { api, ApiError } from '@/lib/api-client'

type Policy = { enabled: boolean; version: number }
const endpoint = '/api/v1/auth/staff-verification/policy'

export default function AdminPasskeyPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin', { keyPrefix: 'passkeyPolicy' })
  const client = useQueryClient()
  const session = useAuthStore((s) => s.sessionScope)
  const queryKey = ['private', 'staff-policy', session]
  const policy = useQuery({
    queryKey,
    queryFn: async ({ signal }) =>
      (await api.get<{ data: Policy }>(endpoint, { signal })).data,
    refetchInterval: 30000,
  })
  const update = useMutation({
    retry: false,
    mutationFn: (change: Policy & { reason: string }) =>
      api.post<void>(endpoint, change),
    onSuccess: async () => {
      await Promise.all([
        client.invalidateQueries({ queryKey }),
        client.invalidateQueries({ queryKey: ['private', 'staff-state'] }),
      ])
    },
    onError: (error) => {
      if (error instanceof ApiError && error.status === 409)
        void policy.refetch()
    },
  })
  const data = policy.data
  const conflict =
    update.error instanceof ApiError && update.error.status === 409
  const setup =
    update.error instanceof ApiError &&
    update.error.code === 'PASSKEY_SETUP_REQUIRED'
  return (
    <AdminLayout {...nav} section="passkeyPolicy" breadcrumb={t('title')}>
      <PageHeader className="mb-6" title={t('title')} help={t('help')} />
      {policy.isError ? (
        <LoadError error={policy.error} />
      ) : data ? (
        <StaffPasskeyPolicy
          key={data.version}
          enabled={data.enabled}
          initial={!data.enabled && data.version === 0}
          saving={update.isPending}
          error={
            update.isError && !conflict
              ? t(setup ? 'setup' : 'failed')
              : undefined
          }
          onConfirm={(enabled, reason) =>
            update.mutate({ enabled, version: data.version, reason })
          }
        />
      ) : (
        <div className="bg-sunken h-36 animate-pulse rounded-2xl" aria-busy />
      )}
      {conflict && (
        <Toast
          message={{ tone: 'error', text: t('conflict') }}
          onDone={update.reset}
        />
      )}
      {update.isSuccess &&
        data &&
        data.version === update.variables.version + 1 &&
        data.enabled === update.variables.enabled && (
          <Toast
            message={t(data.enabled ? 'enabledSaved' : 'disabledSaved')}
            onDone={update.reset}
          />
        )}
    </AdminLayout>
  )
}
