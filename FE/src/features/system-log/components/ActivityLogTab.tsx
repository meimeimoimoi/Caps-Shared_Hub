import { useLogLookup } from '@/features/system-log/components/LogLookup'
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
import { LogDates } from './LogDates'
import { logRange, type LogRange } from '../logRange'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api, gatewayUrl } from '@/lib/api-client'

type Entry = {
  id: string
  service: string
  entityType: string
  entityId: string
  action: string
  actorUserId: string | null
  detail: Record<string, string | number | boolean | null> | null
  createdAt: string
}
type Page = { items: Entry[]; page: number; pageSize: number; total: number }
type Filter = LogRange & {
  action?: string
  entityId?: string
  actorUserId?: string
}

/** Actions across services (AuditLogRead); the server sends only codes, ids and versions of the detail. */
export function ActivityLogTab() {
  const { t, i18n } = useTranslation('admin')
  const [type, setType] = useState<'entityId' | 'actorUserId'>('actorUserId')
  const lookup = useLogLookup(type === 'actorUserId' ? 'account' : 'case')
  const [action, setAction] = useState('')
  const actions = t('logLookup.actions', { returnObjects: true }) as Record<
    string,
    string
  >
  const entities = t('logLookup.entities', { returnObjects: true }) as Record<
    string,
    string
  >
  const [filter, setFilter] = useState<Filter>({})
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['audit-logs', filter, page],
    queryFn: async () => {
      const url = new URL(
        gatewayUrl('/api/v1/admin/audit-logs')!,
        window.location.origin
      ).href
      return (
        await api.get<{ data: Page }>(url, { params: { ...filter, page } })
      ).data
    },
    gcTime: 0,
    retry: false,
  })
  const data = query.data

  return (
    <>
      <form
        className={logFilters}
        onSubmit={(event) => {
          event.preventDefault()
          if (lookup.invalid) return
          setFilter({
            ...logRange(event.currentTarget),
            [type]: lookup.id,
            action: action || undefined,
          })
          setPage(1)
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
            { value: 'entityId', label: t('logLookup.cases') },
            { value: 'actorUserId', label: t('activityLog.actor') },
          ]}
        />
        {lookup.field}
        <CustomSelect
          className={logField}
          triggerClassName="h-11 bg-paper font-normal"
          label={t('activityLog.action')}
          value={action}
          onChange={setAction}
          options={[
            { label: t('logLookup.all'), value: '' },
            ...Object.entries(actions).map(([value, label]) => ({
              value,
              label,
            })),
          ]}
        />
        <LogDates />
        <LogSearch disabled={lookup.invalid} />
      </form>
      {query.isPending && (
        <LogState loading message={t('sensitiveAudit.loading')} />
      )}
      {query.isError && (
        <LogState
          message={t('activityLog.unavailable')}
          retry={() => query.refetch()}
        />
      )}
      {data?.items.length === 0 && (
        <LogState message={t('activityLog.empty')} />
      )}
      {!!data?.items.length && (
        <div className="paper @container overflow-x-auto">
          <table className={logTable}>
            <thead>
              <tr>
                {(
                  [
                    'time',
                    'actor',
                    'entity',
                    'action',
                    'detail',
                    'service',
                  ] as const
                ).map((column) => (
                  <th scope="col" key={column}>
                    {t(`activityLog.${column}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    {new Date(row.createdAt).toLocaleString(i18n.language)}
                  </td>
                  <td>{lookup.account(row.actorUserId, true)}</td>
                  <td>
                    {row.entityType === 'REVIEW_CASE'
                      ? lookup.record(row.entityId)
                      : row.entityType === 'USER'
                        ? lookup.account(row.entityId)
                        : (entities[row.entityType] ??
                          t('logLookup.otherEntity'))}
                  </td>
                  <td>{actions[row.action] ?? t('logLookup.other')}</td>
                  <td>
                    {Object.entries(row.detail ?? {})
                      .filter(
                        ([key, item]) =>
                          !key.toLowerCase().endsWith('id') &&
                          !/[a-f0-9]{8}-[a-f0-9-]{27}|[a-f0-9]{32}/i.test(
                            String(item)
                          )
                      )
                      .map(([key, item]) => `${key}: ${item ?? '—'}`)
                      .join(' · ') || '—'}
                  </td>
                  <td>{row.service}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Pagination
            page={data.page}
            pageSize={data.pageSize}
            total={data.total}
            onPageChange={setPage}
          />
        </div>
      )}
    </>
  )
}
