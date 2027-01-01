import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useSortState } from '@/hooks/useTableSort'
import { RowAction } from '@/components/ui/actions/row-action'
import { useLogLookup } from './LogLookup'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { ListFilter as FilterIcon } from 'lucide-react'
import { ListSearchInput, ListFilter } from '@/components/ui/forms/list-toolbar'
import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  logTable,
  LogHeader,
  LogToolbar,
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
  const session = useAuthStore((s) => s.sessionScope)
  const user = useAuthStore((s) => s.user)
  const canInspect = hasAnyPermission(user, [
    Permission.AuthenticationLogInvestigate,
  ])
  const [selected, select] = useState<Entry>()
  const lookup = useLogLookup()
  const canReadDirectory = hasAnyPermission(user, [Permission.UserManage])
  const [eventType, setEventType] = useState('')
  const [text, setText] = useState('')
  const search = useDebouncedValue(text.trim(), 300)
  const [dateKey, resetDates] = useState(0)
  const [range, setRange] = useState<LogRange | null>({})
  const invalidRange = useDebouncedValue(range === null, 500)
  const filter = {
    ...range,
    search: search || undefined,
    eventType: eventType || undefined,
  }
  const ready = range !== null && search === text.trim()
  const active = !!(text || eventType || !range || range.from || range.to)
  const [page, setPage] = useState(1)
  const ordering = useSortState({ key: 'time', direction: 'desc' })
  const activeSort = canReadDirectory || ordering.sort.key === 'time'
    ? ordering.sort
    : { key: 'time', direction: 'desc' as const }
  const onSort = (key: string) => {
    ordering.onSort(key)
    setPage(1)
  }
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const watching = page === 1 && !selected
  const query = useQuery<Page>({
    enabled: ready,
    refetchInterval: watching ? 5000 : false,
    refetchOnWindowFocus: watching ? 'always' : false,
    queryKey: [
      'authentication-logs',
      session,
      canInspect,
      range === null ? null : filter,
      page,
      pageSize,
      activeSort.key,
      activeSort.direction,
    ],
    placeholderData: (previous, source) =>
      source?.queryKey[1] === session && source.queryKey[2] === canInspect
        ? previous
        : undefined,
    queryFn: async ({ signal }) =>
      (
        await api.get<{ data: Page }>(
          '/api/v1/admin/users/authentication-logs',
          {
            signal,
            params: { ...filter, page, pageSize, sortBy: activeSort.key, oldestFirst: activeSort.direction === 'asc' },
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
  const data = query.data

  return (
    <>
      <LogHeader
        tab="authentication"
        busy={query.isFetching}
        refresh={ready ? () => void query.refetch() : undefined}
      />

      <LogToolbar
        active={active}
        onReset={() => {
          setText('')
          setEventType('')
          setPage(1)
          setRange({})
          resetDates((k) => k + 1)
        }}
      >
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
          triggerLeading={<FilterIcon size={14} className="text-text-muted" />}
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
      </LogToolbar>
      {!range && !data?.items.length && (
        <LogState message={t('logLookup.invalidRange')} />
      )}
      {!!range && query.isPending && (
        <LogState loading message={t('sensitiveAudit.loading')} />
      )}
      {query.isError && (
        <LogState
          message={t('authLog.unavailable')}
          retry={() => query.refetch()}
        />
      )}
      {range && data?.items.length === 0 && (
        <LogState message={t('authLog.empty')} />
      )}
      {!!data?.items.length && (
        <div className="relative">
          {!range && invalidRange && (
            <div
              role="alert"
              className="bg-paper text-danger border-border-subtle absolute inset-x-0 top-0 z-10 rounded-t-lg border p-3 text-center text-sm"
            >
              {t('logLookup.invalidRange')}
            </div>
          )}
          <div
            className="paper @container overflow-x-auto"
            aria-busy={query.isPlaceholderData}
            inert={!range || query.isPlaceholderData}
          >
            <table className={logTable}>
              <thead>
                <tr>
                  <SortableTh column="time" sort={activeSort} onSort={onSort}>{t('authLog.time')}</SortableTh>
                  {(['name', 'email', 'event', 'reason'] as const).map(
                    (column) => (
                      <SortableTh column={column} sort={activeSort} key={column}
                        onSort={canReadDirectory && (column === 'name' || column === 'email') ? onSort : undefined}>
                        {column === 'name' || column === 'email'
                          ? t(`systemLog.${column}`)
                          : t(`authLog.${column}`)}
                      </SortableTh>
                    )
                  )}
                  {canInspect && <th scope="col" className="text-right">{t('authLog.actions')}</th>}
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
                      <td className="w-px text-right">
                        <RowAction
                          label={t('authLog.inspect')}
                          onClick={() => select(row)}
                        />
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
              onPageSizeChange={(size) => {
                setPageSize(size)
                setPage(1)
              }}
            />
          </div>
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
