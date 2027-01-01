import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useSortState } from '@/hooks/useTableSort'
import { RowAction } from '@/components/ui/actions/row-action'
import { useStaffPasskeyEnabled } from '@/features/auth/hooks/useStaffState'
import { Toast } from '@/components/ui/feedback/toast'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import {
  Clock3,
  FileText,
  UserRound,
  Fingerprint,
  FolderOpen,
  ShieldAlert,
  CalendarDays,
  FilterX,
} from 'lucide-react'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useLogLookup } from '@/features/system-log/components/LogLookup'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { Pagination } from '@/components/ui/navigation/pagination'
import {
  logField,
  logTable,
  LogHeader,
  LogTime,
  LogState,
} from '@/features/system-log/components/LogControls'
import { useRef, useState } from 'react'
import { Modal } from '@/components/ui/feedback/modal'
import { DEFAULT_PAGE_SIZE } from '@/lib/pagination'
import { useDebouncedValue } from '@/hooks/useDebouncedValue'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { AdminLayout, systemLogViews } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { hasAnyPermission, useAuthStore } from '@/features/auth'
import { LogDates } from '@/features/system-log/components/LogDates'
import { caseCode } from '@/features/review-case/mapper'
import type { LogRange } from '@/features/system-log/logRange'
import { ActivityLogTab } from '@/features/system-log/components/ActivityLogTab'
import { AuthenticationLogTab } from '@/features/system-log/components/AuthenticationLogTab'
import {
  api,
  ApiError,
  gatewayUrl,
  requiresStaffVerification,
} from '@/lib/api-client'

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

type AccessFilters = LogRange & {
  purpose: string
  entityId?: string
  actorUserId?: string
  oldestFirst?: boolean
  alertId?: string
  page: number
  pageSize: number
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
  const [revision, reset] = useState(0)
  const title = t('systemLog.title')
  return (
    <AdminLayout
      {...nav}
      section="sensitiveAudit"
      activeView={tab}
      breadcrumb={title}
    >
      {tab && (
        <div key={revision} onReset={() => reset(revision + 1)}>
          {tab === 'authentication' && <AuthenticationLogTab />}
          {tab === 'activity' && <ActivityLogTab />}
          {tab === 'access' && <AuditSearch key={alertId} alertId={alertId} />}
        </div>
      )}
    </AdminLayout>
  )
}

function verificationError(error: unknown) {
  return (
    requiresStaffVerification(error) ||
    (error instanceof ApiError &&
      error.code === 'STAFF_ACTION_VERIFICATION_REQUIRED')
  )
}

function VerificationNotice({
  retry,
  busy,
}: {
  retry: () => void
  busy: boolean
}) {
  const { t } = useTranslation('admin')
  return (
    <div
      role="status"
      className="paper flex flex-wrap items-center gap-4 rounded-2xl p-5"
    >
      <span className="bg-accent-soft text-accent-text grid size-11 shrink-0 place-items-center rounded-xl">
        <Fingerprint size={23} aria-hidden="true" />
      </span>
      <p className="min-w-48 flex-1 font-medium">
        {t('sensitiveAudit.verifyAccess')}
      </p>
      <button
        type="button"
        disabled={busy}
        onClick={retry}
        className="btn btn-primary btn-press h-11"
      >
        {t('sensitiveAudit.verifyAgain')}
      </button>
    </div>
  )
}

function AuditSearch({ alertId }: { alertId: string | null }) {
  const passkey = useStaffPasskeyEnabled()
  const needsVerification = (error: unknown) =>
    passkey && verificationError(error)
  const { t, i18n } = useTranslation('admin')
  const [type, setType] = useState<'entityId' | 'actorUserId' | 'alertId'>(
    alertId ? 'alertId' : 'entityId'
  )
  const session = useAuthStore((s) => s.sessionScope)
  const [pageNumber, setPageNumber] = useState(1)
  const ordering = useSortState({ key: 'time', direction: 'desc' })
  const sortTime = (key: string) => {
    ordering.onSort(key)
    setPageNumber(1)
  }
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE)
  const [selectedIdForDetail, select] = useState<string>()
  const lookup = useLogLookup(
    type === 'actorUserId' ? 'account' : type === 'alertId' ? 'alert' : 'scope',
    true,
    () => setPageNumber(1)
  )
  const [recordId, setRecordId] = useState('')
  const { cases, records } = lookup
  const selectedCase =
    records.length === 1
      ? records[0].id
      : records.find((row) => row.id === recordId)?.id
  const selectedId =
    type === 'entityId'
      ? selectedCase
      : type === 'alertId'
        ? alertId
        : lookup.id
  const denied = (error: unknown) =>
    error instanceof ApiError &&
    error.status === 403 &&
    !needsVerification(error)
  const [showRangeError, setShowRangeError] = useState(false)
  const [range, setRange] = useState<LogRange | null>({})
  const dateToggle = useRef<HTMLButtonElement>(null)
  const [datesOpen, setDatesOpen] = useState(false)
  const [purpose, setPurpose] = useState('')
  const settledRange = useDebouncedValue(range)
  const params: AccessFilters | undefined =
    selectedId && purpose && settledRange
      ? {
          [type]: selectedId,
          purpose,
          ...settledRange,
          oldestFirst: ordering.sort.direction === 'asc',
          page: pageNumber,
          pageSize,
        }
      : undefined
  const ready =
    !!params && range === settledRange && cases.isSuccess && records.length > 0
  const query = useQuery({
    queryKey: ['sensitive-audit', session, params],
    enabled: ready,
    // Each lookup is audited. Avoid background refreshes.
    refetchInterval: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    retry: false,
    queryFn: async ({ signal }) => {
      if (!params) throw new Error('Missing audit scope')
      const endpoint = gatewayUrl('/api/v1/admin/audit-logs/sensitive')!
      const url = new URL(endpoint, window.location.origin).href
      const response = await api.get<{ data: Page }>(url, { params, signal })
      return response.data
    },
  })
  const page = query.isSuccess ? query.data : undefined
  const selected = page?.items.find((row) => row.id === selectedIdForDetail)
  const disclosure = selected && disclosureFor(selected)
  const accessLabel = (code: string) => {
    const key = `sensitiveAudit.values.${code}`
    const translated: unknown = i18n.getResource(
      i18n.resolvedLanguage ?? 'en',
      'admin',
      key
    )
    return typeof translated === 'string' ? translated : code
  }

  const outcomeBadge = (outcome?: string) =>
    outcome ? (
      <StatusBadge
        className="whitespace-normal"
        status={{
          label: accessLabel(outcome),
          tone: /DENIED|DENY|FAILED/.test(outcome)
            ? 'danger'
            : outcome === 'PREPARED'
              ? 'info'
              : 'neutral',
        }}
      />
    ) : (
      '—'
    )

  const header = (
    <LogHeader
      tab="access"
      busy={query.isFetching || cases.isFetching}
      refresh={
        ready && !denied(query.error)
          ? () => void query.refetch()
          : () => void cases.refetch()
      }
    />
  )
  if (cases.isError && needsVerification(cases.error))
    return (
      <>
        {header}
        <VerificationNotice
          busy={cases.isFetching}
          retry={() => void cases.refetch()}
        />
      </>
    )
  if (!cases.isEnabled || cases.isError)
    return (
      <>
        {header}
        <LogState
          message={t(
            !cases.isEnabled || denied(cases.error)
              ? 'sensitiveAudit.denied'
              : 'sensitiveAudit.loadFailed'
          )}
        />
      </>
    )
  if (cases.isPending)
    return (
      <>
        {header}
        <LogState loading message={t('sensitiveAudit.loading')} />
      </>
    )
  if (!records.length)
    return (
      <>
        {header}
        <div className="paper flex flex-wrap items-center gap-4 p-6">
          <span className="bg-accent-soft text-accent-text grid size-11 place-items-center rounded-xl">
            <FolderOpen size={22} />
          </span>
          <p className="min-w-48 flex-1 font-medium">
            {t('sensitiveAudit.noneAssigned')}
          </p>
          <Link className="btn btn-primary" to="/admin/disputes">
            {t('sensitiveAudit.openDisputes')}
          </Link>
        </div>
      </>
    )
  const modes = [
    { value: 'entityId', label: t('sensitiveAudit.assigned') },
    { value: 'actorUserId', label: t('sensitiveAudit.actor') },
    ...(alertId
      ? [{ value: 'alertId', label: t('sensitiveAudit.alert') }]
      : []),
  ] as const
  return (
    <>
      {header}
      <form
        className="@container mb-5"
        onSubmit={(event) => event.preventDefault()}
      >
        <div className="grid items-end gap-3 @xl:grid-cols-2 @min-[44rem]:grid-cols-3 @min-[65rem]:grid-cols-[minmax(0,1fr)_minmax(0,1.55fr)_minmax(0,1.15fr)_auto]">
          <div className="grid min-w-0 gap-2">
            <div className="flex h-5 items-center gap-1 text-sm font-semibold">
              {t('sensitiveAudit.searchBy')}
              <HelpTip label={t('sensitiveAudit.title')}>
                {t('sensitiveAudit.scopeHint')}
              </HelpTip>
            </div>
            <CustomSelect
              className="[&>span:first-child]:sr-only"
              triggerClassName="h-11 bg-paper font-normal"
              label={t('sensitiveAudit.searchBy')}
              value={type}
              options={[...modes]}
              onChange={(value) => {
                lookup.clear()
                setPageNumber(1)
                setType(value as typeof type)
              }}
            />
          </div>
          {type === 'entityId' ? (
            <CustomSelect
              className={logField}
              triggerClassName="h-11 bg-paper font-normal"
              label={t('sensitiveAudit.chooseCase')}
              value={selectedCase ?? ''}
              options={records.map((row) => ({
                value: row.id,
                label: [caseCode(row.id), row.name || row.email]
                  .filter(Boolean)
                  .join(' · '),
              }))}
              onChange={(value) => {
                setRecordId(value)
                setPageNumber(1)
              }}
            />
          ) : (
            lookup.field
          )}
          <CustomSelect
            className={logField}
            triggerClassName="h-11 bg-paper font-normal"
            label={t('authLog.purpose')}
            value={purpose}
            onChange={(value) => {
              setPurpose(value)
              setPageNumber(1)
            }}
            options={[
              { value: 'ACCESS_REVIEW', label: t('authLog.review') },
              { value: 'DISPUTE', label: t('authLog.dispute') },
              { value: 'ALERT', label: t('authLog.alert') },
            ]}
          />
          <div className="flex flex-wrap items-center justify-end gap-2 @xl:col-span-2 @min-[44rem]:col-span-3 @min-[65rem]:col-span-1">
            <button
              type="button"
              ref={dateToggle}
              aria-expanded={datesOpen}
              aria-controls="access-dates"
              title={t('sensitiveAudit.dates')}
              aria-label={t('sensitiveAudit.dates')}
              className="bg-paper border-border-control text-fg-muted hover:border-accent hover:text-accent-text aria-expanded:border-accent aria-expanded:bg-accent-soft aria-expanded:text-accent-text relative grid size-11 cursor-pointer place-items-center rounded-lg border motion-safe:transition-all motion-safe:duration-200 motion-safe:active:scale-95"
              onClick={() => setDatesOpen(!datesOpen)}
            >
              <CalendarDays size={18} />
              {(range?.from || range?.to) && (
                <span className="bg-accent absolute top-1 right-1 size-2 rounded-full" />
              )}
            </button>
            <button
              type="reset"
              title={t('systemLog.reset')}
              aria-label={t('systemLog.reset')}
              className="bg-paper border-border-control text-fg-muted action-hover grid size-11 cursor-pointer place-items-center rounded-lg border transition-colors"
            >
              <FilterX size={18} />
            </button>
          </div>
        </div>
        <div
          id="access-dates"
          inert={!datesOpen}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && !event.defaultPrevented) {
              setDatesOpen(false)
              dateToggle.current?.focus()
            }
          }}
          className={
            datesOpen
              ? 'motion-disclosure grid grid-rows-[1fr] opacity-100'
              : 'motion-disclosure grid grid-rows-[0fr] opacity-0'
          }
        >
          <div className="min-h-0 overflow-hidden">
            <div className="bg-paper border-border-subtle mt-3 grid items-end gap-4 rounded-2xl border p-4 @2xl:grid-cols-2 @min-[64rem]:grid-cols-[1.2fr_1fr_1fr]">
              <LogDates
                quickRanges
                onRange={(next, invalidOrder) => {
                  setShowRangeError(!!invalidOrder)
                  setRange(next)
                  setPageNumber(1)
                }}
              />
            </div>
          </div>
        </div>
      </form>
      {showRangeError && (
        <Toast
          message={{ tone: 'error', text: t('logLookup.invalidRange') }}
          onDone={() => setShowRangeError(false)}
        />
      )}
      {(!selectedId || !purpose) && (
        <LogState message={t('sensitiveAudit.start')} />
      )}
      {query.isLoading && (
        <LogState loading message={t('sensitiveAudit.loading')} />
      )}
      {query.isError && needsVerification(query.error) && (
        <VerificationNotice
          busy={query.isFetching}
          retry={() => void query.refetch()}
        />
      )}
      {query.isError &&
        !needsVerification(query.error) &&
        (denied(query.error) ? (
          <div
            role="alert"
            className="paper flex flex-wrap items-center gap-4 p-5"
          >
            <span className="bg-accent-soft text-accent-text grid size-11 place-items-center rounded-xl">
              <ShieldAlert size={22} />
            </span>
            <p className="min-w-48 flex-1 font-medium">
              {t('sensitiveAudit.lookupDenied')}
            </p>
            <Link className="btn btn-secondary" to="/admin/disputes">
              {t('sensitiveAudit.openDisputes')}
            </Link>
          </div>
        ) : (
          <LogState
            message={t(
              query.error instanceof ApiError && query.error.status === 503
                ? 'sensitiveAudit.serviceUnavailable'
                : 'sensitiveAudit.unavailable'
            )}
            retry={() => query.refetch()}
          />
        ))}
      {page && page.items.length === 0 && (
        <EmptyState title={t('sensitiveAudit.empty')} />
      )}
      {page && page.items.length > 0 && (
        <div className="paper @container overflow-x-auto" inert={!ready}>
          <table className={logTable}>
            <thead>
              <tr>
                <SortableTh column="time" sort={ordering.sort} onSort={sortTime}>{t('sensitiveAudit.time')}</SortableTh>
                {(
                  [
                    'name',
                    'email',
                    'record',
                    'access',
                    'outcome',
                  ] as const
                ).map((column) => (
                  <th scope="col" key={column}>
                    {column === 'name' || column === 'email'
                      ? t(`systemLog.${column}`)
                      : t(`sensitiveAudit.${column}`)}
                  </th>
                ))}
                <th scope="col" className="text-right">{t('authLog.actions')}</th>
              </tr>
            </thead>
            <tbody>
              {page.items.map((row) => {
                const disclosure = disclosureFor(row)
                const outcome = row.detail?.outcome
                return (
                  <tr key={row.id}>
                    <td>
                      <LogTime value={row.createdAt} />
                    </td>
                    {lookup.cells(row.actorUserId)}
                    <td>{caseCode(row.entityId)}</td>
                    <td>
                      {disclosure
                        ? accessLabel(disclosure)
                        : (row.detail?.stage ?? '—')}
                    </td>
                    <td>{outcomeBadge(outcome)}</td>
                    <td className="w-px text-right">
                      <RowAction
                        label={t('authLog.inspect')}
                        onClick={() => select(row.id)}
                      />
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
            onPageChange={setPageNumber}
            onPageSizeChange={(size) => {
              setPageSize(size)
              setPageNumber(1)
            }}
          />
        </div>
      )}
      {selected && ready && (
        <Modal
          title={t('sensitiveAudit.details')}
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
          <div className="border-border-subtle mt-5 rounded-xl border p-4">
            <div className="flex items-center gap-3">
              <span className="bg-accent-soft text-accent-text grid size-10 shrink-0 place-items-center rounded-full">
                <UserRound size={20} aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1 text-sm [overflow-wrap:anywhere]">
                {lookup.account(selected.actorUserId)}
              </div>
            </div>
            <div className="border-border-subtle mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-sm">
              <time
                dateTime={selected.createdAt}
                className="text-fg-muted inline-flex items-center gap-2 tabular-nums"
              >
                <Clock3 size={16} aria-hidden="true" />
                {new Date(selected.createdAt).toLocaleString(i18n.language)}
              </time>
              <span className="sr-only">{t('sensitiveAudit.outcome')}</span>
              {outcomeBadge(selected.detail?.outcome)}
            </div>
          </div>
          <dl className="divide-border-subtle mt-3 divide-y text-sm">
            {(
              [
                [
                  FolderOpen,
                  t('sensitiveAudit.record'),
                  caseCode(selected.entityId),
                ],
                [
                  FileText,
                  t('sensitiveAudit.access'),
                  disclosure
                    ? accessLabel(disclosure)
                    : (selected.detail?.stage ?? '—'),
                ],
              ] as const
            ).map(([Icon, label, value]) => (
              <div
                key={label}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-3 last:pb-0"
              >
                <dt className="text-fg-muted flex items-center gap-2">
                  <Icon size={16} aria-hidden="true" />
                  {label}
                </dt>
                <dd className="font-semibold [overflow-wrap:anywhere]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </Modal>
      )}
    </>
  )
}
