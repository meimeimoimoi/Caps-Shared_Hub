import {
  ListSearchInput,
  ListFilter,
  ListToolbar,
} from '@/components/ui/forms/list-toolbar'
import { SortableTh } from '@/components/ui/navigation/sortable-th'
import { useCallback, useState } from 'react'
import { FilterX, ArrowRight, RefreshCw } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useTranslation } from 'react-i18next'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { SkeletonRows } from '@/components/ui/display/skeleton-rows'
import { Toast } from '@/components/ui/feedback/toast'
import { TablePager } from '@/components/ui/navigation/table-pager'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import {
  ALL,
  USER_ROLES,
  USER_ROLE_BADGE_CLASS,
  USER_STATUS,
} from '../../features/user-management/constants'
import { useUsers } from '../../features/user-management/hooks/useUsers'
import { UserDrawer } from '../../features/user-management/components/UserDrawer'
import { StaffInvite } from '../../features/user-management/components/StaffInvite'
import type { ManagedUser } from '../../features/user-management/types'
import { PageHeader } from '@/components/ui/layout/page-header'
import { LoadError } from '@/components/ui/feedback/load-error'
import { isMissingEndpoint } from '@/lib/api-client'
import { OperationsUnavailable } from '@/features/disputes-escrow/components/OperationsUnavailable'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { useQuery } from '@tanstack/react-query'
import { getExperts } from '@/features/expert-vetting/api/adminApi'
import { adminKeys } from '@/features/expert-vetting/api/queryKeys'

const filterClassName = 'w-full sm:w-56 [&>span]:sr-only'

/* User management for every role. Expert-only actions (turning a service on/off) stay on the experts page */
export default function AdminUsersPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  const users = useUsers()
  const { paged, selected } = users
  // The expert profile keeps its own professional name; show it next to the account name so the two are not confused
  const { data: experts = [] } = useQuery({
    queryKey: adminKeys.experts(),
    queryFn: ({ signal }) => getExperts(signal),
  })
  const expertNameByEmail = new Map(
    experts.map((e) => [e.email.toLowerCase(), e.name])
  )
  const filtered = !!users.query || users.role !== ALL || users.status !== ALL
  const clearFilters = () => {
    users.setQuery('')
    users.setRole(ALL)
    users.setStatus(ALL)
  }
  const notConnected = isMissingEndpoint(users.error)
  const [toast, setToast] = useState<string | null>(null)
  const clearToast = useCallback(() => setToast(null), [])
  const statusMeta = (s: ManagedUser['status']) => ({
    ...USER_STATUS[s],
    label: t(USER_STATUS[s].label),
  })

  return (
    <AdminLayout {...nav} section="users" breadcrumb={t('users.title')}>
      <PageHeader
        title={t('users.title')}
        help={t('users.description')}
        actions={
          <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void users.refetch()}
            disabled={users.isFetching}
            className="btn btn-press btn-secondary"
          >
            <RefreshCw
              size={16}
              className={users.isFetching ? 'animate-spin' : ''}
              aria-hidden="true"
            />
            {t('listUi.refresh')}
          </button>
          {import.meta.env.VITE_STAFF_VERIFICATION === 'true' && <StaffInvite onSent={() => {
            clearFilters()
            setToast(t('staffVerification.invited'))
            void users.refetch()
          }} />}
          </div>
        }
      />
      {notConnected ? (
        <OperationsUnavailable area="users" />
      ) : (
        <>
          <ListToolbar className="mt-6 mb-5">
            <ListSearchInput
              label={t('listUi.searchUser')}
              className="min-w-56 flex-1"
              value={users.query}
              onChange={(event) => users.setQuery(event.target.value)}
              placeholder={t('listUi.searchUser')}
            />
            <ListFilter
              label={t('users.role.label')}
              value={users.role}
              onChange={users.setRole}
              className={filterClassName}
              options={[
                { value: ALL, label: t('users.role.all') },
                ...USER_ROLES.map((value) => ({
                  value,
                  label: t(`users.role.${value}`),
                })),
              ]}
            />
            <ListFilter
              label={t('users.status.label')}
              value={users.status}
              onChange={users.setStatus}
              className={filterClassName}
              options={[
                { value: ALL, label: t('users.status.all') },
                ...(Object.keys(USER_STATUS) as ManagedUser['status'][]).map(
                  (value) => ({ value, label: t(USER_STATUS[value].label) })
                ),
              ]}
            />
            {filtered && (
              <button
                type="button"
                onClick={clearFilters}
                aria-label={t('listUi.clear')}
                title={t('listUi.clear')}
                className="text-fg-muted hover:text-accent-text hover:bg-accent-soft grid size-11 place-items-center rounded-lg"
              >
                <FilterX size={19} aria-hidden="true" />
              </button>
            )}
          </ListToolbar>
          {((users.isFetching && !users.isLoading) ||
            (users.error && paged.rows.length > 0)) && (
            <div
              role="status"
              className="text-fg-muted mb-3 flex items-center gap-2 text-sm"
            >
              {users.isFetching ? (
                <>
                  <RefreshCw
                    size={14}
                    className="animate-spin"
                    aria-hidden="true"
                  />
                  {t('listUi.updating')}
                </>
              ) : null}
              {users.error && paged.rows.length > 0 && (
                <span className="text-warning">{t('listUi.stale')}</span>
              )}
            </div>
          )}
          <section className="paper">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[960px] table-fixed text-sm">
                <caption className="sr-only">{t('users.title')}</caption>
                <colgroup>
                  <col className="w-[20%]" />
                  <col className="w-[26%]" />
                  <col className="w-[20%]" />
                  <col className="w-[19%]" />
                  <col className="w-[15%]" />
                </colgroup>

                <thead className="bg-sunken text-fg-muted">
                  <tr className="[&>th]:px-4 [&>th]:py-3 [&>th]:font-semibold [&>th]:whitespace-nowrap">
                    <SortableTh
                      className="text-left"
                      column="name"
                      sort={users.sort}
                      onSort={users.onSort}
                    >
                      {t('users.col.name')}
                    </SortableTh>
                    <SortableTh
                      className="text-left"
                      column="email"
                      sort={users.sort}
                      onSort={users.onSort}
                    >
                      {t('users.col.email')}
                    </SortableTh>
                    <th scope="col" className="text-center">
                      {t('users.col.role')}
                    </th>
                    <th scope="col" className="text-center">
                      {t('users.col.status')}
                    </th>
                    <th
                      scope="col"
                      className="bg-sunken sticky right-0 text-right"
                    >
                      {t('users.col.actions')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {users.isLoading && <SkeletonRows cols={5} wide={0} />}
                  {paged.rows.map((u) => (
                    <tr
                      key={u.id}
                      onClick={(event) => {
                        if (
                          event.defaultPrevented ||
                          event.button !== 0 ||
                          event.ctrlKey ||
                          event.metaKey ||
                          event.shiftKey ||
                          event.altKey
                        )
                          return
                        if (
                          event.target instanceof Element &&
                          event.target.closest('button, a, summary, input')
                        )
                          return
                        if (!window.getSelection()?.toString())
                          users.select(u.id)
                      }}
                      className={cn(
                        'border-border-subtle bg-paper group cursor-pointer border-t transition-colors [&>td]:px-4 [&>td]:py-4',
                        !selected && 'hover:bg-sunken focus-within:bg-sunken'
                      )}
                    >
                      <td>
                        <button
                          type="button"
                          onClick={() => users.select(u.id)}
                          aria-label={t('users.viewLabel', { name: u.name })}
                          title={u.name}
                          className="text-fg-strong focus-visible:outline-accent block max-w-full cursor-pointer truncate text-left font-semibold hover:underline focus-visible:rounded-sm focus-visible:outline-2 focus-visible:outline-offset-4"
                        >
                          {u.name}
                        </button>
                        {(() => {
                          const expertName = expertNameByEmail.get(
                            u.email.toLowerCase()
                          )
                          return expertName && expertName !== u.name ? (
                            <span
                              className="text-fg-muted block truncate text-xs"
                              title={expertName}
                            >
                              {t('users.expertName', { name: expertName })}
                            </span>
                          ) : null
                        })()}
                      </td>
                      <td className="text-fg-muted">
                        <span className="block truncate" title={u.email}>
                          {u.email}
                        </span>
                      </td>
                      <td className="text-center">
                        <ul className="flex flex-wrap justify-center gap-1.5">
                          {(u.roles?.length ? u.roles : [u.role]).map(
                            (role) => (
                              <li
                                key={role}
                                className={cn(
                                  'rounded-md border px-2 py-1 text-xs font-medium whitespace-nowrap',
                                  USER_ROLE_BADGE_CLASS[role]
                                )}
                              >
                                {t(`users.role.${role}`)}
                              </li>
                            )
                          )}
                        </ul>
                      </td>
                      <td className="text-center">
                        <StatusBadge
                          showIndicator={false}
                          status={statusMeta(u.status)}
                        />
                        {u.status === 'LOCKED' &&
                          u.appeal &&
                          !u.appealAnsweredAt && (
                            <span className="text-warning mt-1 block text-xs font-semibold">
                              {t('users.appealWaiting')}
                            </span>
                          )}
                      </td>
                      <td
                        className={cn(
                          'bg-paper sticky right-0 text-right transition-colors',
                          !selected &&
                            'group-hover:bg-sunken group-focus-within:bg-sunken'
                        )}
                      >
                        <button
                          type="button"
                          onClick={() => users.select(u.id)}
                          aria-label={t('users.viewLabel', { name: u.name })}
                          title={t('users.viewLabel', { name: u.name })}
                          className="text-accent-text hover:bg-accent-soft inline-flex min-h-11 items-center gap-2 rounded-lg py-0 pr-0 pl-3 font-semibold whitespace-nowrap"
                        >
                          {t('listUi.details')}
                          <ArrowRight size={16} aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                  {!users.isLoading && paged.rows.length === 0 && (
                    <tr className="border-border-subtle border-t">
                      <td
                        colSpan={5}
                        className="text-fg-muted px-4 py-10 text-center"
                      >
                        {users.error ? (
                          <LoadError error={users.error} />
                        ) : (
                          <EmptyState appearance="accent"
                            title={t(filtered ? 'users.empty' : 'users.none')}
                            actions={
                              filtered ? (
                                <button
                                  type="button"
                                  onClick={clearFilters}
                                  className="btn btn-primary btn-press"
                                >
                                  {t('listUi.clear')}
                                </button>
                              ) : undefined
                            }
                          />
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {!users.error && (
              <TablePager
                paged={paged}
                onPrev={users.prev}
                onNext={users.next}
                onPageChange={users.setPage}
                onPageSizeChange={users.setPageSize}
              />
            )}
          </section>
        </>
      )}

      {selected && (
        <UserDrawer
          key={selected.id}
          user={selected}
          isSelf={selected.email === users.myEmail}
          canLock={
            selected.role !== 'CLIENT' ||
            expertNameByEmail.has(selected.email.toLowerCase())
          }
          onClose={() => users.select(null)}
          onLock={(locked, reason, immediate) =>
            users
              .setLocked(selected.id, locked, reason, immediate)
              .then(() =>
                setToast(
                  t(
                    !locked
                      ? 'users.action.unlocked'
                      : immediate
                        ? 'users.action.locked'
                        : 'users.action.lockScheduled',
                    { name: selected.name }
                  )
                )
              )
          }
          onCancelLock={() =>
            users
              .cancelLock(selected.id)
              .then(() =>
                setToast(
                  t('users.action.lockCancelled', { name: selected.name })
                )
              )
          }
          onReset={(reason) =>
            users
              .sendReset(selected.id, reason)
              .then(() =>
                setToast(t('users.action.resetSent', { email: selected.email }))
              )
          }
        />
      )}
      {toast && <Toast message={toast} onDone={clearToast} />}
    </AdminLayout>
  )
}
