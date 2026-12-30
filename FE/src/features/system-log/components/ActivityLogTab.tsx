import { Clock3, Search, UserRound } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { useLogLookup } from '@/features/system-log/components/LogLookup'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  logField,
  logFilters,
  logTable,
  LogHeader,
  LogTime,
  LogSearch,
  LogState,
} from '@/features/system-log/components/LogControls'
import { useState } from 'react'
import { LogDates } from './LogDates'
import { logRange, type LogRange } from '../logRange'
import { hashKey, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { api, gatewayUrl } from '@/lib/api-client'

function actionTone(action: string) {
  if (action === 'STAFF_PASSKEY_VERIFIED') return 'info'
  if (action.startsWith('STAFF_RECOVERY_')) return 'warning'
  if (action.endsWith('_REMOVED') || action.endsWith('_DELETED'))
    return 'danger'
  if (action.startsWith('AI_') || action.startsWith('CASE_')) return 'info'
  return 'accent'
}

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
  const [selected, select] = useState<Entry>()
  const watching = page === 1 && !selected
  const labels = t('activityLog', { returnObjects: true }) as Record<
    string,
    string
  >
  const roles = t('users.role', { returnObjects: true }) as Record<
    string,
    string
  >
  const actionName = (row: Entry) => actions[row.action] ?? t('logLookup.other')
  const result = (row: Entry) => {
    const code = row.detail?.result
    if (!code || typeof code !== 'string') return '—'
    return (
      <StatusBadge
        status={{
          label: labels[code] ?? labels.other,
          tone:
            code === 'SUCCESS'
              ? 'success'
              : ['REFUSED', 'FAILED', 'FAILURE'].includes(code)
                ? 'danger'
                : 'neutral',
        }}
      />
    )
  }
  const target = (row: Entry) => {
    if (row.entityType === 'USER')
      return row.actorUserId === row.entityId
        ? labels.self
        : lookup.account(row.entityId)
    if (row.entityType === 'REVIEW_CASE') return lookup.record(row.entityId)
    return entities[row.entityType] ?? t('logLookup.otherEntity')
  }
  const details = (row: Entry) =>
    Object.entries(row.detail ?? {}).flatMap(([key, value]) => {
      if (
        ![
          'actorRole',
          'answerStatus',
          'attachmentCount',
          'scanResult',
          'fromStatus',
          'toStatus',
          'gate',
          'reasonCode',
          'version',
          'versionType',
        ].includes(key) ||
        value == null
      )
        return []
      const code = String(value)
      const text =
        key === 'actorRole'
          ? roles[code]
          : ['attachmentCount', 'version'].includes(key) &&
              /^\d+(\.\d+)*$/.test(code)
            ? code
            : (labels[code] ??
              actions['APPLICATION_' + code] ??
              actions['CASE_' + code] ??
              actions['QUALIFICATION_' + code])
      return [[labels[key], text ?? labels.other]]
    })
  const query = useQuery({
    refetchInterval: watching ? 5000 : false,
    refetchOnWindowFocus: watching ? 'always' : false,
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
      <LogHeader
        tab="activity"
        busy={query.isFetching}
        refresh={() => void query.refetch()}
      />
      <form
        className={logFilters}
        onSubmit={(event) => {
          event.preventDefault()
          if (lookup.invalid) return
          const next: Filter = {
            ...logRange(event.currentTarget),
            [type]: lookup.id,
            action: action || undefined,
          }
          if (page === 1 && hashKey([next]) === hashKey([filter]))
            void query.refetch()
          setFilter(next)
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
                {[
                  labels.time,
                  labels.actor,
                  labels.action,
                  labels.result,
                  t('authLog.actions'),
                ].map((label) => (
                  <th scope="col" key={label}>
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    <LogTime value={row.createdAt} />
                  </td>
                  <td className="min-w-48 font-semibold">
                    {lookup.name(row.actorUserId)}
                  </td>
                  <td>
                    <StatusBadge
                      status={{
                        label: actionName(row),
                        tone: actionTone(row.action),
                      }}
                      showIndicator={false}
                      className="font-medium whitespace-normal"
                    />
                  </td>
                  <td>{result(row)}</td>
                  <td className="w-px">
                    <button
                      type="button"
                      className="bg-accent-soft text-accent-text hover:bg-accent hover:text-on-accent inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 font-semibold whitespace-nowrap transition-colors"
                      onClick={() => select(row)}
                    >
                      <Search size={16} />
                      {t('authLog.inspect')}
                    </button>
                  </td>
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

      {selected && (
        <Modal
          title={labels.title}
          onClose={() => select(undefined)}
          footer={
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => select(undefined)}
            >
              {t('authLog.close')}
            </button>
          }
        >
          <div className="border-border-subtle rounded-xl border p-4">
            <div className="flex items-center gap-3">
              <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-full">
                <UserRound size={20} />
              </span>
              <div className="min-w-0 wrap-anywhere">
                {lookup.account(selected.actorUserId)}
              </div>
            </div>
            <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
              <span className="font-semibold">{actionName(selected)}</span>
              {!!selected.detail?.result && result(selected)}
            </div>
          </div>
          <div className="text-fg-muted my-4 flex items-center gap-2 text-sm tabular-nums">
            <Clock3 size={16} />
            {new Date(selected.createdAt).toLocaleString(i18n.language)}
          </div>
          <dl className="divide-border-subtle divide-y text-sm">
            {[
              [labels.currentRoles, lookup.roles(selected.actorUserId) || '—'],
              [labels.entity, target(selected)],
              [labels.service, labels[selected.service] ?? labels.other],
              ...details(selected),
            ].map(([label, value]) => (
              <div
                key={String(label)}
                className="grid gap-1 py-3 sm:grid-cols-[40%_1fr]"
              >
                <dt className="text-fg-muted">{label}</dt>
                <dd className="min-w-0 font-medium wrap-anywhere">{value}</dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </>
  )
}
