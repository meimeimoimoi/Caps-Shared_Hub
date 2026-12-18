import { useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { api, gatewayUrl } from '@/lib/api-client'

type AccessRow = {
  id: string
  actorUserId: string | null
  entityId: string
  service: string
  createdAt: string
  detail: { stage?: string; disclosure?: string; fileId?: string; outcome?: string; previewRevision?: string | null } | null
}

type Search = { entityId?: string; actorUserId?: string; alertId?: string; page: number }
type Page = { items: AccessRow[]; page: number; pageSize: number; total: number }

function disclosureFor(row: AccessRow) {
  const detail = row.detail
  if (!detail || row.service !== 'workflow' || detail.disclosure) return detail?.disclosure
  if (detail.outcome === 'OPEN_REDACTED_SUMMARY') return 'SUMMARY'
  if (detail.previewRevision || detail.outcome?.includes('IMAGE_PREVIEW')) return 'REDACTED'
  if (detail.fileId && detail.previewRevision === null) return 'ORIGINAL'
}

export default function SensitiveAuditPage() {
  const [params] = useSearchParams()
  const alertId = params.get('alert')
  return <AuditSearch key={alertId} alertId={alertId} />
}

function AuditSearch({ alertId }: { alertId: string | null }) {
  const { t, i18n } = useTranslation('admin')
  const nav = useAdminNav()
  const [type, setType] = useState<'entityId' | 'actorUserId' | 'alertId'>(alertId ? 'alertId' : 'entityId')
  const [value, setValue] = useState(alertId ?? '')
  const search = useMutation({
    mutationFn: async (params: Search) => {
      const endpoint = gatewayUrl('/api/v1/admin/audit-logs/sensitive')!
      const url = new URL(endpoint, window.location.origin).href
      const response = await api.get<{ data: Page }>(url, { params })
      return response.data
    },
  })
  const title = t('sensitiveAudit.title')
  const page = search.isSuccess ? search.data : undefined
  const accessLabel = (code: string) => {
    const key = `sensitiveAudit.values.${code}`
    const translated: unknown = i18n.getResource(i18n.resolvedLanguage ?? 'en', 'admin', key)
    return typeof translated === 'string' ? translated : code
  }

  return (
    <AdminLayout {...nav} section="sensitiveAudit" breadcrumb={title}>
      <h1 className="text-2xl font-semibold">{title}</h1>
      <form
        className="my-4 flex flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault()
          search.mutate({ [type]: value.trim(), page: 1 })
        }}
      >
        <label className="grid gap-1">
          {t('sensitiveAudit.searchBy')}
          <select
            className="rounded-md border bg-background p-2"
            value={type}
            onChange={(event) => {
              const next = event.target.value
              setType(next === 'actorUserId' || next === 'alertId' ? next : 'entityId')
            }}
          >
            <option value="entityId">{t('sensitiveAudit.record')}</option>
            <option value="actorUserId">{t('sensitiveAudit.actor')}</option>
            <option value="alertId">{t('sensitiveAudit.alert')}</option>
          </select>
        </label>
        <label className="grid gap-1">
          {t('sensitiveAudit.identifier')}
          <input
            className="w-80 max-w-full rounded-md border p-2"
            required
            pattern="[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}"
            value={value}
            onChange={(event) => setValue(event.target.value)}
          />
        </label>
        <button className="rounded-md bg-primary px-4 py-2 text-primary-foreground" disabled={search.isPending}>
          {t('sensitiveAudit.search')}
        </button>
      </form>
      {search.isPending && <p role="status">{t('sensitiveAudit.loading')}</p>}
      {search.isError && <p role="alert">{t('sensitiveAudit.unavailable')}</p>}
      {page && page.items.length === 0 && <p role="status">{t('sensitiveAudit.empty')}</p>}
      {page && page.items.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead>
              <tr>
                {(['time', 'actor', 'record', 'access', 'outcome'] as const).map((column) => (
                  <th className="border-b p-2" scope="col" key={column}>{t(`sensitiveAudit.${column}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.items.map((row) => {
                const disclosure = disclosureFor(row)
                return (
                  <tr key={row.id}>
                    <td className="border-b p-2">{new Date(row.createdAt).toLocaleString(i18n.language)}</td>
                    <td className="border-b p-2">{row.actorUserId ?? '—'}</td>
                    <td className="border-b p-2">{row.entityId}</td>
                    <td className="border-b p-2">
                      {row.detail?.stage ?? row.service}
                      {disclosure && <> · {accessLabel(disclosure)}</>}
                      {row.detail?.fileId && <div>{row.detail.fileId}</div>}
                    </td>
                    <td className="border-b p-2">
                      {row.detail?.outcome ? accessLabel(row.detail.outcome) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
          <div className="mt-3 flex gap-3">
            {([[-1, 'previous'], [1, 'next']] as const).map(([offset, label]) => {
              const destination = page.page + offset
              return (
                <button
                  className="rounded-md border px-3 py-1 disabled:opacity-50"
                  key={label}
                  disabled={!search.variables || destination < 1 || (destination - 1) * page.pageSize >= page.total}
                  onClick={() => search.variables && search.mutate({ ...search.variables, page: destination })}
                >
                  {t(`sensitiveAudit.${label}`)}
                </button>
              )
            })}
          </div>
        </div>
      )}
    </AdminLayout>
  )
}
