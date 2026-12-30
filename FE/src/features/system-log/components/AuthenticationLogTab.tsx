import { useLogLookup } from './LogLookup'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Search, FilterX, ListFilter as FilterIcon } from 'lucide-react'
import { ListSearchInput, ListFilter } from '@/components/ui/forms/list-toolbar'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  logTable,
  LogHeader,
  LogTime,
  LogState,
} from '@/features/system-log/components/LogControls'
import { useState } from 'react'
import { LogDates } from './LogDates'
import type { LogRange } from '../logRange'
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

const EVENTS = [
  'LOGIN_SUCCEEDED',
  'LOGIN_FAILED',
  'PASSKEY_REGISTERED',
  'PASSKEY_VERIFIED',
  'PASSKEY_FAILED',
  'PASSKEY_REVOKED',
  'PASSKEY_RECOVERED',
  'BACKUP_ISSUED',
  'BACKUP_USED',
  'BACKUP_REPLACED',
  'LOGOUT',
  'SESSION_REVOKED',
] as const

/** Sign-ins, failures, sign-outs and revocations with masked addresses (AuthenticationLogRead). */
export function AuthenticationLogTab() {
  const { t } = useTranslation('admin')
  const user = useAuthStore((s) => s.user)
  const canInspect = hasAnyPermission(user, [
    Permission.AuthenticationLogInvestigate,
  ])
  const [selected, select] = useState<Entry>()
  const lookup = useLogLookup()
  const [eventType, setEventType] = useState('')
  const [text, setText] = useState('')
  const search = useDebouncedValue(text.trim(), 300)
  const [dateKey, resetDates] = useState(0)
  const [range, setRange] = useState<LogRange | null>({})
  const filter = {
    ...range,
    search: search || undefined,
    eventType: eventType || undefined,
  }
  const ready = range !== null && search === text.trim()
  const active = !!(text || eventType || !range || range.from || range.to)
  const [page, setPage] = useState(1)
  const watching = page === 1 && !selected
  const query = useQuery({
    enabled: ready,
    refetchInterval: watching ? 5000 : false,
    refetchOnWindowFocus: watching ? 'always' : false,
    queryKey: ['authentication-logs', filter, page],
    queryFn: async ({ signal }) =>
      (
        await api.get<{ data: Page }>(
          '/api/v1/admin/users/authentication-logs',
          {
            signal,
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
            : [
                  'LOGIN_SUCCEEDED',
                  'PASSKEY_REGISTERED',
                  'PASSKEY_VERIFIED',
                ].includes(row.eventType)
              ? 'success'
              : row.eventType === 'LOGOUT'
                ? 'neutral'
                : 'warning',
      }}
    />
  )
  const data = range ? query.data : undefined

  return (
    <>
      <LogHeader
        tab="authentication"
        busy={query.isFetching}
        refresh={ready ? () => void query.refetch() : undefined}
      />

      <div className="@container mb-5">
        <div className="grid items-end gap-3 @xl:grid-cols-2 @min-[64rem]:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <ListSearchInput
            className="w-full"
            placeholder={t('authLog.searchAccount')}
            maxLength={256}
            value={text}
            onChange={(e) => {
              setText(e.target.value)
              setPage(1)
            }}
          />
          <ListFilter
            className="min-w-0 sm:w-full"
            label={t('authLog.event')}
            triggerLeading={
              <FilterIcon size={14} className="text-text-muted" />
            }
            value={eventType}
            onChange={(next) => {
              setEventType(next)
              setPage(1)
            }}
            options={[
              { value: '', label: t('authLog.allEvents') },
              ...EVENTS.map((value) => ({
                value,
                label: label('events', value),
              })),
            ]}
          />

          <LogDates
            key={dateKey}
            onRange={(next) => {
              setRange(next)
              setPage(1)
            }}
          />
          {active && (
            <button
              type="button"
              title={t('systemLog.reset')}
              aria-label={t('systemLog.reset')}
              className="bg-paper border-border-control text-fg-muted hover:border-accent hover:bg-accent hover:text-white border focus-visible:ring-accent inline-flex size-11 cursor-pointer items-center justify-center justify-self-end rounded-lg transition-colors focus-visible:ring-2 focus-visible:ring-offset-2"
              onClick={() => {
                setText('')
                setEventType('')
                setPage(1)
                setRange({})
                resetDates((k) => k + 1)
              }}
            >
              <FilterX size={19} aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
      {!range && <LogState message={t('logLookup.invalidRange')} />}
      {!!range && query.isPending && (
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
                {(['time', 'name', 'email', 'event', 'reason'] as const).map(
                  (column) => (
                    <th scope="col" key={column}>
                      {column === 'name' || column === 'email'
                        ? t(`systemLog.${column}`)
                        : t(`authLog.${column}`)}
                    </th>
                  )
                )}
                {canInspect && <th scope="col">{t('authLog.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {data.items.map((row) => (
                <tr key={row.id}>
                  <td>
                    <LogTime value={row.occurredAt} />
                  </td>
                  {lookup.cells(row.userId)}
                  <td>{eventBadge(row)}</td>
                  <td>
                    {row.reasonCode ? label('reasons', row.reasonCode) : '—'}
                  </td>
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
          method={
            selected.authMethod ? label('methods', selected.authMethod) : null
          }
          account={lookup.account(selected.userId)}
          entry={selected}
          onClose={() => select(undefined)}
        />
      )}
    </>
  )
}
