import { useLogLookup } from '@/features/system-log/components/LogLookup'
import { PageHeader } from '@/components/ui/layout/page-header'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  logField,
  logFilters,
  logTable,
  LogSearch,
  LogState,
} from '@/features/system-log/components/LogControls'
import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { AdminLayout, systemLogViews } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { hasAnyPermission, useAuthStore } from '@/features/auth'
import { LogDates } from '@/features/system-log/components/LogDates'
import { logRange, type LogRange } from '@/features/system-log/logRange'
import { ActivityLogTab } from '@/features/system-log/components/ActivityLogTab'
import { AuthenticationLogTab } from '@/features/system-log/components/AuthenticationLogTab'
import { api, gatewayUrl } from '@/lib/api-client'

type AccessRow = {
  id: string
  actorUserId: string | null
  entityId: string
  service: string
  createdAt: string
  detail: {
    stage?: string
    disclosure?: string
    fileId?: string
    outcome?: string
    previewRevision?: string | null
  } | null
}

type Search = LogRange & {
  purpose: string
  entityId?: string
  actorUserId?: string
  alertId?: string
  page: number
}
type Page = {
  items: AccessRow[]
  page: number
  pageSize: number
  total: number
}

function disclosureFor(row: AccessRow) {
  const detail = row.detail
  if (!detail || row.service !== 'workflow' || detail.disclosure)
    return detail?.disclosure
  if (detail.outcome === 'OPEN_REDACTED_SUMMARY') return 'SUMMARY'
  if (detail.previewRevision || detail.outcome?.includes('IMAGE_PREVIEW'))
    return 'REDACTED'
  if (detail.fileId && detail.previewRevision === null) return 'ORIGINAL'
}

export default function SensitiveAuditPage() {
  const [params] = useSearchParams()
  const alertId = params.get('alert')
  const { t } = useTranslation('admin')
  const nav = useAdminNav()
  const user = useAuthStore((s) => s.user)
  const tabs = systemLogViews
    .filter(([, permission]) => hasAnyPermission(user, [permission]))
    .map(([tab]) => tab)
  const requested = alertId ? 'access' : params.get('view')
  const tab = tabs.find((id) => id === requested) ?? tabs[0]
  const title = t('systemLog.title')
  return (
    <AdminLayout
      {...nav}
      section="sensitiveAudit"
      activeView={tab}
      breadcrumb={title}
    >
      {tab && (
        <div>
          <PageHeader className="mb-5" title={t(`systemLog.tabs.${tab}`)} />
          {tab === 'authentication' && <AuthenticationLogTab />}
          {tab === 'activity' && <ActivityLogTab />}
          {tab === 'access' && <AuditSearch key={alertId} alertId={alertId} />}
        </div>
      )}
    </AdminLayout>
  )
}

function AuditSearch({ alertId }: { alertId: string | null }) {
  const { t, i18n } = useTranslation('admin')
  const [type, setType] = useState<'entityId' | 'actorUserId' | 'alertId'>(
    alertId ? 'alertId' : 'actorUserId'
  )
  const lookup = useLogLookup(
    type === 'actorUserId' ? 'account' : type === 'alertId' ? 'alert' : 'scope'
  )
  const selectedId = type === 'alertId' ? alertId : lookup.id
  const [purpose, setPurpose] = useState('')
  const search = useMutation({
    gcTime: 0,
    retry: false,
    mutationFn: async (params: Search) => {
      const endpoint = gatewayUrl('/api/v1/admin/audit-logs/sensitive')!
      const url = new URL(endpoint, window.location.origin).href
      const response = await api.get<{ data: Page }>(url, { params })
      return response.data
    },
  })
  const page = search.isSuccess ? search.data : undefined
  const accessLabel = (code: string) => {
    const key = `sensitiveAudit.values.${code}`
    const translated: unknown = i18n.getResource(
      i18n.resolvedLanguage ?? 'en',
      'admin',
      key
    )
    return typeof translated === 'string' ? translated : code
  }

  return (
    <>
      <form
        className={logFilters}
        onSubmit={(event) => {
          event.preventDefault()
          if (!selectedId || !purpose || search.isPending) return
          search.mutate({
            [type]: selectedId,
            page: 1,
            ...logRange(event.currentTarget),
            purpose,
          })
        }}
      >
        <CustomSelect
          className={logField}
          triggerClassName="h-11 bg-paper font-normal"
          label={t('sensitiveAudit.searchBy')}
          value={type}
          onChange={(next) => {
            lookup.clear()
            setType(next)
          }}
          options={[
            { value: 'entityId', label: t('sensitiveAudit.record') },
            { value: 'actorUserId', label: t('sensitiveAudit.actor') },
            ...(alertId
              ? [
                  {
                    value: 'alertId' as const,
                    label: t('sensitiveAudit.alert'),
                  },
                ]
              : []),
          ]}
        />
        {lookup.field}
        <LogDates />
        <CustomSelect
          className={logField}
          triggerClassName="h-11 bg-paper font-normal"
          label={t('authLog.purpose')}
          value={purpose}
          onChange={setPurpose}
          options={[
            { value: 'DISPUTE', label: t('authLog.dispute') },
            { value: 'ALERT', label: t('authLog.alert') },
            { value: 'ACCESS_REVIEW', label: t('authLog.review') },
          ]}
        />
        <LogSearch disabled={!selectedId || !purpose || search.isPending} />
      </form>
      {search.isIdle && (
        <LogState initial message={t('sensitiveAudit.start')} />
      )}
      {search.isPending && (
        <LogState loading message={t('sensitiveAudit.loading')} />
      )}
      {search.isError && (
        <LogState
          message={t('sensitiveAudit.unavailable')}
          retry={() => search.variables && search.mutate(search.variables)}
        />
      )}
      {page && page.items.length === 0 && (
        <LogState message={t('sensitiveAudit.empty')} />
      )}
      {page && page.items.length > 0 && (
        <div className="paper @container overflow-x-auto">
          <table className={logTable}>
            <thead>
              <tr>
                {(
                  ['time', 'actor', 'record', 'access', 'outcome'] as const
                ).map((column) => (
                  <th scope="col" key={column}>
                    {t(`sensitiveAudit.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.items.map((row) => {
                const disclosure = disclosureFor(row)
                return (
                  <tr key={row.id}>
                    <td>
                      {new Date(row.createdAt).toLocaleString(i18n.language)}
                    </td>
                    <td>{lookup.account(row.actorUserId, true)}</td>
                    <td>{lookup.record(row.entityId)}</td>
                    <td>
                      {row.detail?.stage ?? row.service}
                      {disclosure && <> · {accessLabel(disclosure)}</>}
                    </td>
                    <td>
                      {row.detail?.outcome
                        ? accessLabel(row.detail.outcome)
                        : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <Pagination
            page={page.page}
            pageSize={page.pageSize}
            total={page.total}
            onPageChange={(page) =>
              search.variables && search.mutate({ ...search.variables, page })
            }
          />
        </div>
      )}
    </>
  )
}
