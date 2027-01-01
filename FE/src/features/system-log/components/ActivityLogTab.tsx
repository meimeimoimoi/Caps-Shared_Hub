import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useSortState } from '@/hooks/useTableSort'
import { RowAction } from '@/components/ui/actions/row-action'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { hasAnyPermission, Permission, useAuthStore } from '@/features/auth'
import { Clock3, UserRound } from 'lucide-react'
import { Modal } from '@/components/ui/feedback/modal'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { useLogLookup } from '@/features/system-log/components/LogLookup'
import { ListFilter } from '@/components/ui/forms/list-toolbar'
import { ListFilter as FilterIcon } from 'lucide-react'
import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  LogToolbar,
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
import { api, gatewayUrl } from '@/lib/api-client'

function actionTone(action: string) {
  switch (action) {
    case 'USER_LOCKED':
    case 'USER_LOCK_KEPT':
    case 'STAFF_RECOVERY_REJECTED':
    case 'EVIDENCE_UPLOAD_REFUSED':
    case 'IDENTITY_REMOVED':
    case 'AI_CONVERSATION_DELETED':
    case 'CASE_EXPERT_DECLINED':
    case 'CASE_CANCELLED_UNPAID':
    case 'CASE_TERMINATED':
    case 'APPLICATION_NOT_ELIGIBLE':
    case 'APPLICATION_REJECTED':
    case 'QUALIFICATION_SUSPENDED':
      return 'danger'
    case 'USER_UNLOCKED':
    case 'USER_LOCK_CANCELLED':
    case 'STAFF_RECOVERY_APPROVED':
    case 'STAFF_PASSKEY_VERIFIED':
    case 'AUTHENTICATION_LOG_HOLD_RELEASED':
    case 'IDENTITY_HOLD_RELEASED':
    case 'CASE_COMPLETED':
    case 'CASE_AUTO_CONFIRMED':
    case 'CASE_RESOLVED':
    case 'APPLICATION_ELIGIBLE':
    case 'APPLICATION_APPROVED':
    case 'QUALIFICATION_APPROVED_FOR_SERVICE':
      return 'success'
    case 'USER_LOCK_SCHEDULED':
    case 'AUTHENTICATION_LOG_HELD':
    case 'IDENTITY_HOLD_PLACED':
    case 'STAFF_RECOVERY_REQUESTED':
    case 'AI_ANSWER_REPORTED':
    case 'CASE_EXPERT_TIMEOUT':
    case 'CASE_DELIVERY_OVERDUE':
    case 'CASE_DISPUTED':
    case 'APPLICATION_NEED_MORE_INFORMATION':
    case 'QUALIFICATION_NEED_MORE_INFORMATION':
      return 'warning'
    case 'REVIEW_ASSIGN':
    case 'REVIEW_REASSIGN':
    case 'REVIEW_CLAIM':
    case 'REVIEW_RELEASE':
      return 'accent'
    case 'APPLICATION_DRAFT':
      return 'neutral'
    default:
      return 'info'
  }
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
  const [page, setPage] = useState(1)
  const ordering = useSortState({ key: 'time', direction: 'desc' })
  const sortTime = (key: string) => {
    ordering.onSort(key)
    setPage(1)
  }
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const lookup = useLogLookup(
    type === 'actorUserId' ? 'account' : 'case',
    false,
    () => setPage(1)
  )
  const session = useAuthStore((s) => s.sessionScope)
  const user = useAuthStore((s) => s.user)
  const canInvestigate = hasAnyPermission(user, [
    Permission.AuthenticationLogInvestigate,
  ])
  const [action, setAction] = useState('')
  const actions = t('logLookup.actions', { returnObjects: true }) as Record<
    string,
    string
  >
  const entities = t('logLookup.entities', { returnObjects: true }) as Record<
    string,
    string
  >
  const [range, setRange] = useState<LogRange | null>({})
  const invalidRange = useDebouncedValue(range === null, 500)
  const [dateKey, resetDates] = useState(0)
  const filter: Filter = {
    ...range,
    [type]: lookup.id,
    action: action || undefined,
  }
  const ready = !!range && !lookup.invalid
  const active = !!(
    lookup.id ||
    lookup.invalid ||
    action ||
    type !== 'actorUserId' ||
    !range ||
    range.from ||
    range.to
  )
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
  const query = useQuery<Page>({
    enabled: ready,
    refetchInterval: watching ? 5000 : false,
    refetchOnWindowFocus: watching ? 'always' : false,
    queryKey: [
      'audit-logs',
      session,
      canInvestigate,
      range === null ? null : filter,
      page,
      pageSize,
      ordering.sort.direction,
    ],
    placeholderData: (previous, source) =>
      source?.queryKey[1] === session && source.queryKey[2] === canInvestigate
        ? previous
        : undefined,
    queryFn: async ({ signal }) => {
      const url = new URL(
        gatewayUrl('/api/v1/admin/audit-logs')!,
        window.location.origin
      ).href
      return (
        await api.get<{ data: Page }>(url, {
          signal,
          params: { ...filter, page, pageSize, oldestFirst: ordering.sort.direction === 'asc' },
        })
      ).data
    },
    gcTime: 0,
    retry: false,
  })
  const data = lookup.invalid ? undefined : query.data

  return (
    <>
      <LogHeader
        tab="activity"
        busy={query.isFetching}
        refresh={ready ? () => void query.refetch() : undefined}
      />
      <LogToolbar
        activity
        active={active}
        onReset={() => {
          lookup.clear()
          setType('actorUserId')
          setAction('')
          setRange({})
          resetDates((k) => k + 1)
          setPage(1)
        }}
      >
        {lookup.field}
        <ListFilter
          className="min-w-0 sm:w-full"
          label={t('sensitiveAudit.searchBy')}
          value={type}
          onChange={(next) => {
            lookup.clear()
            setType(next)
            setPage(1)
          }}
          options={[
            { value: 'entityId', label: t('logLookup.cases') },
            { value: 'actorUserId', label: t('activityLog.actor') },
          ]}
        />
        <ListFilter
          className="min-w-0 sm:w-full"
          triggerLeading={<FilterIcon size={14} className="text-text-muted" />}
          label={t('activityLog.action')}
          value={action}
          onChange={(next) => {
            setAction(next)
            setPage(1)
          }}
          options={[
            { label: t('logLookup.all'), value: '' },
            ...Object.entries(actions)
              .filter(
                ([key]) =>
                  canInvestigate || !key.startsWith('AUTHENTICATION_LOG_')
              )
              .map(([value, label]) => ({
                value,
                label,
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
      {range && lookup.invalid && <LogState message={t('systemLog.choose')} />}
      {ready && query.isPending && (
        <LogState loading message={t('sensitiveAudit.loading')} />
      )}
      {ready && query.isError && (
        <LogState
          message={t('activityLog.unavailable')}
          retry={() => query.refetch()}
        />
      )}
      {range && data?.items.length === 0 && (
        <LogState message={t('activityLog.empty')} />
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
                  <SortableTh column="time" sort={ordering.sort} onSort={sortTime}>{labels.time}</SortableTh>
                  {[
                    labels.actor,
                    labels.action,
                    labels.result,
                    t('authLog.actions'),
                  ].map((label) => (
                    <th scope="col" key={label} className="last:text-right">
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
                          tone: actions[row.action] ? actionTone(row.action) : 'neutral',
                        }}
                        className="text-xs font-medium whitespace-normal"
                      />
                    </td>
                    <td>{result(row)}</td>
                    <td className="w-px text-right">
                      <RowAction
                        label={t('authLog.inspect')}
                        onClick={() => select(row)}
                      />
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
              onPageSizeChange={(size) => {
                setPageSize(size)
                setPage(1)
              }}
            />
          </div>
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
