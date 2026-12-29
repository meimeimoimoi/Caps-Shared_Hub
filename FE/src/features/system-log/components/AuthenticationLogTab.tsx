import { useLogLookup } from './LogLookup'
import { cn } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Search } from 'lucide-react'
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
import { api } from '@/lib/api-client'

import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { InvestigateEvent } from './InvestigateEvent'

type Entry = {
  id: string
  userId: string | null
  eventType: string
  occurredAt: string
  result: string
  authMethod: string | null
  reasonCode: string | null
  ipAddress: string | null
}
type Page = { items: Entry[]; page: number; pageSize: number; total: number }
type Filter = LogRange & { userId?: string; eventType?: string }

const EVENTS = [
  'LOGIN_SUCCEEDED',
  'LOGIN_FAILED',
  'LOGOUT',
  'SESSION_REVOKED',
] as const

/** Sign-ins, failures, sign-outs and revocations with masked addresses (AuthenticationLogRead). */
export function AuthenticationLogTab() {
  const { t, i18n } = useTranslation('admin')
  const user = useAuthStore((s) => s.user)
  const canInspect = hasAnyPermission(user, [
    Permission.AuthenticationLogInvestigate,
  ])
  const [selected, select] = useState<Entry>()
  const lookup = useLogLookup()
  const [eventType, setEventType] = useState('')
  const [filter, setFilter] = useState<Filter>({})
  const [page, setPage] = useState(1)
  const query = useQuery({
    queryKey: ['authentication-logs', filter, page],
    queryFn: async () =>
      (
        await api.get<{ data: Page }>(
          '/api/v1/admin/users/authentication-logs',
          {
            params: { ...filter, page },
          }
        )
      ).data,
    gcTime: 0,
    retry: false,
  })
  const label = (group: 'events' | 'reasons' | 'methods', code: string) =>
    t(`authLog.${group}.${code}` as never, { defaultValue: code }) as string
  const eventBadge = (row: Entry) => (
    <StatusBadge
      status={{
        label: label('events', row.eventType),
        tone:
          row.result === 'FAILURE'
            ? 'danger'
            : row.eventType === 'LOGIN_SUCCEEDED'
              ? 'success'
              : row.eventType === 'LOGOUT'
                ? 'neutral'
                : 'warning',
      }}
    />
  )
  const data = query.data

  return (
    <>
      <form
        className={cn(logFilters, '2xl:grid-cols-[1.3fr_1fr_1fr_1fr_auto]')}
        onSubmit={(event) => {
          event.preventDefault()
          if (lookup.invalid) return
          setFilter({
            ...logRange(event.currentTarget),
            userId: lookup.id,
            eventType: eventType || undefined,
          })
          setPage(1)
        }}
      >
        {lookup.field}
        <CustomSelect
          className={logField}
          triggerClassName="h-11 bg-paper font-normal"
          label={t('authLog.event')}
          value={eventType}
          onChange={setEventType}
          options={[
            { value: '', label: t('authLog.allEvents') },
            ...EVENTS.map((value) => ({
              value,
              label: label('events', value),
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
          message={t('authLog.unavailable')}
          retry={() => query.refetch()}
        />
      )}
      {data?.items.length === 0 && <LogState message={t('authLog.empty')} />}
      {!!data?.items.length && (
        <div className="paper @container overflow-x-auto">
          <table className={logTable}>
            <thead>
              <tr>
                {(
                  [
                    'time',
                    'account',
                    'event',
                    'method',
                    'reason',
                    'address',
                  ] as const
                ).map((column) => (
                  <th scope="col" key={column}>
                    {t(`authLog.${column}`)}
                  </th>
                ))}
                {canInspect && <th scope="col">{t('authLog.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    {new Date(row.occurredAt).toLocaleString(i18n.language)}
                  </td>
                  <td>{lookup.account(row.userId)}</td>
                  <td>{eventBadge(row)}</td>
                  <td>
                    {row.authMethod ? label('methods', row.authMethod) : '—'}
                  </td>
                  <td>
                    {row.reasonCode ? label('reasons', row.reasonCode) : '—'}
                  </td>
                  <td>{row.ipAddress ?? '—'}</td>
                  {canInspect && (
                    <td>
                      <button
                        className="bg-accent-soft text-accent-text hover:bg-accent hover:text-on-accent inline-flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 font-semibold whitespace-nowrap transition-colors"
                        onClick={() => select(row)}
                      >
                        <Search size={16} />
                        {t('authLog.inspect')}
                      </button>
                    </td>
                  )}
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
      {canInspect && selected && (
        <InvestigateEvent
          badge={eventBadge(selected)}
          account={lookup.account(selected.userId)}
          entry={selected}
          onClose={() => select(undefined)}
        />
      )}
    </>
  )
}
