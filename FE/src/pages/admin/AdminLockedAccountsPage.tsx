import { RequiredMark } from '@/components/ui/forms/required-mark'
import { RowAction } from '@/components/ui/actions/row-action'
import { useEffect, useId, useState } from 'react'
import { HelpTip } from '@/components/ui/feedback/help-tip'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Download, FilterX, LoaderCircle, LockOpen, RefreshCw } from 'lucide-react'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import {
  ListFilter,
  ListSearchInput,
  ListToolbar,
} from '@/components/ui/forms/list-toolbar'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Modal } from '@/components/ui/feedback/modal'
import { Toast } from '@/components/ui/feedback/toast'
import { Pagination } from '@/components/ui/navigation/pagination'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { usePagination } from '@/hooks/usePagination'
import { useTableSort } from '@/hooks/useTableSort'
import { useFormatters } from '@/hooks/useFormatters'
import { foldVietnamese, formatDateTime } from '@/lib/utils'
import { useAccount } from '@/features/auth'
import {
  downloadExpertContractData,
  getUsers,
  keepLock,
  setUserLocked,
} from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import {
  ALL,
  USER_ROLES,
  USER_ROLE_BADGE_CLASS,
} from '@/features/user-management/constants'
import type { ManagedUser, UserRole } from '@/features/user-management/types'

const MIN_MESSAGE = 10
const MAX_MESSAGE = 500
const FILTERS = ['all', 'waiting', 'silent', 'answered'] as const
type Filter = (typeof FILTERS)[number]
type Stage = Exclude<Filter, 'all'>

const stageOf = (user: ManagedUser): Stage =>
  !user.appeal ? 'silent' : user.appealAnsweredAt ? 'answered' : 'waiting'
const ORDER: Record<Stage, number> = { waiting: 0, silent: 1, answered: 2 }
const TONE = {
  waiting: 'warning',
  silent: 'info',
  answered: 'neutral',
} as const
const rolesOf = (user: ManagedUser) =>
  user.roles?.length ? user.roles : [user.role]

function AppealBadge({ stage }: { stage: Stage }) {
  const { t } = useTranslation('admin')
  return (
    <StatusBadge
      showIndicator={false}
      status={{ label: t(`locked.filters.${stage}`), tone: TONE[stage] }}
    />
  )
}

function RoleBadges({ user }: { user: ManagedUser }) {
  const { t } = useTranslation('admin')
  return (
    <ul
      aria-label={t('users.role.label')}
      className="flex flex-wrap justify-center gap-1.5"
    >
      {rolesOf(user).map((role) => (
        <li
          key={role}
          className={`rounded-md border px-2 py-1 text-xs font-medium ${USER_ROLE_BADGE_CLASS[role]}`}
        >
          {t(`users.role.${role}`)}
        </li>
      ))}
    </ul>
  )
}

function StageAge({ user, now }: { user: ManagedUser; now: number }) {
  const f = useFormatters()
  const { t } = useTranslation('admin')
  const since = user.appealAnsweredAt ?? user.appealedAt ?? user.lockedAt
  if (!since) return '—'
  const minutes = Math.max(0, (now - Date.parse(since)) / 60_000)
  if (!Number.isFinite(minutes)) return '—'
  const event = user.appealAnsweredAt
    ? t('locked.repliedAt')
    : user.appealedAt
      ? t('locked.submittedAt')
      : t('locked.lockEvent')
  const ago =
    minutes < 60
      ? f.relativeTime(-Math.round(minutes), 'minute')
      : minutes < 1440
        ? f.relativeTime(-Math.round(minutes / 60), 'hour')
        : f.relativeTime(-Math.floor(minutes / 1440), 'day')
  return (
    <time
      dateTime={since}
      title={formatDateTime(since)}
      className="grid gap-1"
    >
      <span className="font-medium">{event}</span>
      <span className="text-fg-muted text-xs tabular-nums">{ago}</span>
    </time>
  )
}

export default function AdminLockedAccountsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  const [filter, setFilter] = useState<Filter>('all')
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])
  const [role, setRole] = useState<UserRole | typeof ALL>(ALL)
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const users = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
  })
  const locked = (users.data ?? []).filter((user) => user.status === 'LOCKED')
  const selected = locked.find((user) => user.id === selectedId)
  const needle = foldVietnamese(search.trim())
  const filtered = !!search || filter !== 'all' || role !== ALL
  const clearFilters = () => {
    setSearch('')
    setFilter('all')
    setRole(ALL)
  }
  const matching = locked.filter(
    (user) =>
      (role === ALL || rolesOf(user).includes(role)) &&
      (!needle || foldVietnamese(`${user.name} ${user.email}`).includes(needle))
  )
  const options = FILTERS.map((value) => {
    const count =
      value === 'all'
        ? matching.length
        : matching.filter((user) => stageOf(user) === value).length
    const label =
      value === 'all' ? t('users.status.all') : t(`locked.filters.${value}`)
    return { value, label: `${label} (${count})` }
  })
  // Keep the newest pending appeals first until the admin chooses a column.
  const rows = matching
    .filter((user) => filter === 'all' || stageOf(user) === filter)
    .sort(
      (a, b) =>
        ORDER[stageOf(a)] - ORDER[stageOf(b)] ||
        (b.appealedAt ?? b.lockedAt ?? '').localeCompare(
          a.appealedAt ?? a.lockedAt ?? ''
        )
    )
  const table = useTableSort(rows, {
    name: (user) => user.name,
    email: (user) => user.email,
    updated: (user) => Date.parse(user.appealAnsweredAt ?? user.appealedAt ?? user.lockedAt ?? ''),
    stage: (user) => ORDER[stageOf(user)],
  })
  const paged = usePagination(
    table.rows,
    JSON.stringify([filter, role, search, table.sort])
  )

  return (
    <AdminLayout
      {...nav}
      section="lockedAccounts"
      breadcrumb={t('locked.title')}
    >
      <PageHeader
        title={t('locked.title')}
        help={t('locked.help')}
        actions={
          <button
            type="button"
            onClick={() => void users.refetch()}
            disabled={users.isFetching}
            className="btn btn-primary btn-press"
          >
            <RefreshCw
              size={16}
              className={users.isFetching ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('listUi.refresh')}
          </button>
        }
      />
      <ListToolbar className="mt-6 mb-5">
        <ListSearchInput
          label={t('listUi.searchUser')}
          placeholder={t('listUi.searchUser')}
          className="min-w-56 flex-1"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
        />
        <ListFilter<UserRole | typeof ALL>
          className="sm:w-56"
          label={t('users.role.label')}
          value={role}
          onChange={setRole}
          options={[
            { value: ALL, label: t('users.role.all') },
            ...USER_ROLES.map((value) => ({
              value,
              label: t(`users.role.${value}`),
            })),
          ]}
        />
        <ListFilter<Filter>
          className="sm:w-64"
          label={t('users.status.label')}
          value={filter}
          onChange={setFilter}
          options={options}
        />
        {filtered && (
          <button
            type="button"
            onClick={clearFilters}
            aria-label={t('listUi.clear')}
            title={t('listUi.clear')}
            className="text-fg-muted action-hover grid size-11 place-items-center rounded-lg"
          >
            <FilterX size={19} aria-hidden="true" />
          </button>
        )}
      </ListToolbar>
      {users.isError && users.data && (
        <p
          role="alert"
          className="bg-warning-soft text-warning mb-4 rounded-lg px-4 py-3 text-sm"
        >
          {t('listUi.stale')}
        </p>
      )}
      <section className="paper overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full table-fixed text-left text-sm md:min-w-[1120px]">
            <caption className="sr-only">{t('locked.title')}</caption>
            <thead className="bg-sunken text-fg-muted max-md:sr-only">
              <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                <SortableTh
                  column="name"
                  sort={table.sort}
                  onSort={table.onSort}
                  className="w-[13%]"
                >
                  {t('users.col.name')}
                </SortableTh>
                <SortableTh
                  column="email"
                  sort={table.sort}
                  onSort={table.onSort}
                  className="w-[20%]"
                >
                  {t('users.col.email')}
                </SortableTh>
                <th scope="col" className="w-[15%] text-center">
                  {t('users.col.role')}
                </th>
                <th scope="col">{t('users.drawer.lockReason')}</th>
                <SortableTh
                  column="stage"
                  sort={table.sort}
                  onSort={table.onSort}
                  className="w-48"
                >
                  {t('users.col.status')}
                </SortableTh>
                <SortableTh column="updated" sort={table.sort} onSort={table.onSort} className="w-40">{t('locked.updated')}</SortableTh>
                <th
                  scope="col"
                  className="bg-sunken sticky right-0 w-28 text-right"
                >
                  {t('users.col.actions')}
                </th>
              </tr>
            </thead>
            <tbody>
              {users.isLoading && <SkeletonRows cols={7} />}
              {paged.rows.map((user) => (
                <tr
                  key={user.id}
                  className="group bg-paper border-border-subtle data-row focus-within:bg-row-hover cursor-pointer border-t max-md:grid max-md:grid-cols-[1fr_auto] max-md:items-center max-md:gap-2 max-md:p-4 md:[&>td]:px-4 md:[&>td]:py-4"
                  onClick={(event) => {
                    if (
                      event.defaultPrevented ||
                      event.ctrlKey ||
                      event.metaKey ||
                      event.shiftKey ||
                      event.altKey ||
                      window.getSelection()?.toString()
                    )
                      return
                    setSelectedId(user.id)
                  }}
                >
                  <td className="max-md:col-span-2">
                    <button
                      type="button"
                      className="text-fg-strong focus-visible:outline-accent block max-w-full cursor-pointer truncate text-left font-semibold"
                      title={user.name}
                      aria-haspopup="dialog"
                      onClick={() => setSelectedId(user.id)}
                    >
                      {user.name}
                    </button>
                  </td>
                  <td className="text-fg-muted max-md:col-span-2">
                    <span className="block [overflow-wrap:anywhere]">
                      {user.email}
                    </span>
                  </td>
                  <td className="text-center max-md:hidden">
                    <RoleBadges user={user} />
                  </td>
                  <td className="max-md:col-span-2">
                    {user.lockReason ? (
                      <span
                        className="line-clamp-2 [overflow-wrap:anywhere]"
                        title={user.lockReason}
                      >
                        {user.lockReason}
                      </span>
                    ) : (
                      <span className="text-fg-muted text-sm">
                        {t('users.drawer.notUpdated')}
                      </span>
                    )}
                  </td>
                  <td className="max-md:col-span-2">
                    <AppealBadge stage={stageOf(user)} />
                  </td>
                  <td>
                    <StageAge user={user} now={now} />
                  </td>
                  <td className="bg-inherit text-right md:sticky md:right-0">
                    <RowAction
                      label={t('listUi.details')}
                      aria-label={t('users.viewLabel', { name: user.name })}
                      aria-haspopup="dialog"
                      onClick={() => setSelectedId(user.id)}
                    />
                  </td>
                </tr>
              ))}
              {!users.isLoading && !paged.total && (
                <tr>
                  <td
                    colSpan={7}
                    className="border-border-subtle border-t px-4 py-10 text-center"
                  >
                    {users.error ? (
                      <LoadError error={users.error} />
                    ) : (
                      <EmptyState
                        appearance="accent"
                        title={t(
                          filtered ? 'listUi.noAccounts' : 'locked.none'
                        )}
                        actions={
                          filtered && (
                            <button
                              type="button"
                              className="btn btn-primary btn-press"
                              onClick={clearFilters}
                            >
                              {t('listUi.clear')}
                            </button>
                          )
                        }
                      />
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {paged.total > 0 && (
          <Pagination
            page={paged.page}
            total={paged.total}
            pageSize={paged.pageSize}
            onPageChange={paged.setPage}
            onPageSizeChange={paged.setPageSize}
          />
        )}
      </section>
      {selected && (
        <LockDecisionModal
          key={`${selected.id}-${stageOf(selected)}`}
          user={selected}
          onClose={() => setSelectedId(null)}
          onDone={(message) => {
            setSelectedId(null)
            setToast(message)
          }}
        />
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </AdminLayout>
  )
}

function LockDecisionModal({
  user,
  onClose,
  onDone,
}: {
  user: ManagedUser
  onClose: () => void
  onDone: (message: string) => void
}) {
  const { t } = useTranslation('admin')
  const me = useAccount('admin')
  const client = useQueryClient()
  const id = useId()
  const stage = stageOf(user)
  const [choice, setChoice] = useState<'keep' | 'unlock' | null>(
    stage === 'waiting' ? null : 'unlock'
  )
  const [message, setMessage] = useState('')
  const [tried, setTried] = useState(false)
  const decide = useMutation({
    mutationFn: (keep: boolean) =>
      keep
        ? keepLock(user.id, message.trim())
        : setUserLocked(user.id, false, message.trim(), me.email ?? ''),
    onSuccess: async (_, keep) => {
      await client.invalidateQueries({ queryKey: usersKeys.all })
      onDone(t(keep ? 'locked.kept' : 'locked.unlocked', { email: user.email }))
    },
  })
  // A locked expert cannot sign in to download their contracts, so the admin sends the file (Decree 248)
  const contracts = useMutation({
    mutationFn: () => downloadExpertContractData(user.id, user.email),
  })
  const tooShort = message.trim().length < MIN_MESSAGE
  const problem = !tried
    ? null
    : !choice
      ? t('locked.chooseDecision')
      : tooShort
        ? t('users.action.lockReasonMin', { count: MIN_MESSAGE })
        : null
  const submit = () => {
    setTried(true)
    if (choice && !tooShort && !decide.isPending)
      decide.mutate(choice === 'keep')
  }
  const initials = user.name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase()
  return (
    <Modal
      size="lg"
      onClose={onClose}
      onSubmit={submit}
      noValidate
      preventClose={decide.isPending}
      title={
        <span className="flex min-w-0 items-center gap-3">
          <span
            aria-hidden="true"
            className="bg-accent-soft text-accent-text flex size-11 shrink-0 items-center justify-center rounded-full text-base font-semibold"
          >
            {initials || 'U'}
          </span>
          <span className="min-w-0 [overflow-wrap:anywhere]">
            {user.name}
            <span className="text-fg-muted block text-sm font-normal">
              {user.email}
            </span>
          </span>
        </span>
      }
      footer={
        <>
          <span className="mr-auto flex items-center gap-1 max-sm:w-full">
            <button
              type="button"
              onClick={() => contracts.mutate()}
              disabled={contracts.isPending}
              aria-busy={contracts.isPending}
              className="action-solid min-h-10 text-sm outline-none! focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 disabled:opacity-50"
            >
              {contracts.isPending ? (
                <LoaderCircle
                  size={16}
                  className="animate-spin"
                  aria-hidden="true"
                />
              ) : (
                <Download size={16} aria-hidden="true" />
              )}
              {t('locked.contractData')}
            </button>
            <HelpTip label={t('locked.contractData')}>
              {t('locked.contractDataHint')}
            </HelpTip>
          </span>
          <button
            type="button"
            className="btn btn-press btn-secondary action-hover"
            disabled={decide.isPending}
            onClick={onClose}
          >
            {t('users.action.cancel')}
          </button>
          <button
            type="submit"
            className="btn btn-press btn-primary"
            disabled={decide.isPending}
          >
            {decide.isPending ? (
              <LoaderCircle
                size={16}
                className="animate-spin"
                aria-hidden="true"
              />
            ) : (
              choice === 'unlock' && <LockOpen size={16} aria-hidden="true" />
            )}
            {choice === 'keep'
              ? t('locked.keepLock')
              : choice === 'unlock'
                ? t('locked.unlock')
                : t('locked.confirm')}
          </button>
        </>
      }
    >
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 [&>ul]:justify-start">
        <RoleBadges user={user} />
        <AppealBadge stage={stage} />

      </div>
      {contracts.isError && (
        <p role="alert" className="text-danger text-sm">
          {t('locked.contractDataFailed')}
        </p>
      )}
      <div className="mt-4 mb-5 grid gap-3 [overflow-wrap:anywhere] sm:grid-cols-2">
        <Statement
          title={t('users.drawer.lockReason')}
          text={user.lockReason}
          at={user.lockedAt}
          empty={t('users.drawer.notUpdated')}
        />
        <Statement
          title={t('users.drawer.appeal')}
          text={user.appeal}
          at={user.appealedAt}
          empty={t('locked.noAppeal')}
        />
        {user.appealAnsweredAt && (
          <div className="sm:col-span-2">
            <Statement
              title={t('locked.answer')}
              text={user.appealReply}
              at={user.appealAnsweredAt}
              empty={t('users.drawer.notUpdated')}
            />
          </div>
        )}
      </div>
      {stage === 'waiting' && (
        <fieldset className="mb-4">
          <legend className="text-fg-strong text-sm font-semibold">
            {t('locked.decision')}
          </legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {(['keep', 'unlock'] as const).map((value) => (
              <label
                key={value}
                className={`rounded-control inline-flex cursor-pointer items-center gap-2 border px-4 py-2.5 text-sm font-semibold transition-colors ${choice === value ? 'border-accent bg-accent-soft text-accent-text' : 'border-border hover:bg-sunken'}`}
              >
                <input
                  type="radio"
                  name={`${id}-decision`}
                  checked={choice === value}
                  onChange={() => setChoice(value)}
                  disabled={decide.isPending}
                  className="accent-accent"
                />
                {t(value === 'keep' ? 'locked.keepLock' : 'locked.unlock')}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <div className="mb-2 flex items-baseline justify-between gap-4 text-sm">
        <label htmlFor={id} className="text-fg-strong font-semibold">
          {t('locked.message')}<RequiredMark />
        </label>
        <span className="num text-fg-muted text-xs" aria-hidden="true">
          {message.length}/{MAX_MESSAGE}
        </span>
      </div>
      <textarea
        id={id}
        rows={3}
        aria-required="true"
        maxLength={MAX_MESSAGE}
        value={message}
        placeholder={t('locked.minChars', { count: MIN_MESSAGE })}
        aria-invalid={tried && tooShort}
        aria-describedby={problem || decide.error ? `${id}-error` : undefined}
        onChange={(event) => setMessage(event.target.value)}
        disabled={decide.isPending}
        className="border-border focus:border-accent focus:ring-accent/15 bg-paper block min-h-24 w-full resize-y rounded-xl border p-3 text-sm outline-none! transition-colors focus:ring-2"
      />
      {(problem || decide.error) && (
        <p id={`${id}-error`} role="alert" className="text-danger text-sm">
          {problem ?? t('listUi.actionFailed')}
        </p>
      )}
    </Modal>
  )
}

/** One side of the story: what was said, and when. */
function Statement({
  title,
  text,
  at,
  empty = '—',
}: {
  title: string
  text?: string
  at?: string
  empty?: string
}) {
  return (
    <section className="bg-sunken flex min-w-0 flex-col rounded-xl p-4 text-sm">
      <h3 className="text-fg-strong font-semibold">{title}</h3>
      <p
        className={`mt-2 whitespace-pre-wrap ${text ? 'text-fg-strong' : 'text-fg-muted'}`}
      >
        {text ?? empty}
      </p>
      {at && <p className="num text-fg-muted mt-auto pt-3 text-xs">{formatDateTime(at)}</p>}
    </section>
  )
}
