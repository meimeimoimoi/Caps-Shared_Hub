import { Search, FilterX, RefreshCw, LoaderCircle } from 'lucide-react'
import { foldVietnamese } from '@/lib/utils'
import { StatusBadge } from '@/components/ui/display/status-badge'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { AdminLayout } from '@/app/layouts/admin/AdminLayout'
import { useAdminNav } from '@/app/layouts/admin/useAdminNav'
import { PageHeader } from '@/components/ui/layout/page-header'
import { CustomSelect } from '@/components/ui/forms/custom-select'
import { EmptyState } from '@/components/ui/feedback/empty-state'
import { LoadError } from '@/components/ui/feedback/load-error'
import { Toast } from '@/components/ui/feedback/toast'
import { useFormatters } from '@/hooks/useFormatters'
import { useAccount } from '@/features/auth'
import {
  getUsers,
  keepLock,
  setUserLocked,
} from '@/features/user-management/api/usersApi'
import { usersKeys } from '@/features/user-management/api/queryKeys'
import type { ManagedUser } from '@/features/user-management/types'

const MIN_MESSAGE = 10
type Filter = 'all' | 'waiting' | 'answered' | 'silent'
type Stage = Exclude<Filter, 'all'>

// An explanation waits until an admin unlocks or keeps the lock with an answer
const stageOf = (u: ManagedUser): Stage =>
  !u.appeal ? 'silent' : u.appealAnsweredAt ? 'answered' : 'waiting'
const ORDER: Record<Stage, number> = { waiting: 0, silent: 1, answered: 2 }

/**
 * Locked accounts with why they were locked and the owner's explanation. A System Admin decides here: unlock, or
 * keep the lock and answer. Both send the user an email and are kept with who decided and when (advisor 2026-11-28).
 */
export default function AdminLockedAccountsPage() {
  const nav = useAdminNav()
  const { t } = useTranslation('admin')
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const needle = foldVietnamese(search.trim())
  const filtered = !!search || filter !== 'all'
  const clearFilters = () => {
    setSearch('')
    setFilter('all')
  }
  const [toast, setToast] = useState<string | null>(null)
  const users = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
  })
  const locked = (users.data ?? [])
    .filter((u) => u.status === 'LOCKED')
    .filter((u) => filter === 'all' || stageOf(u) === filter)
    .filter(
      (u) => !needle || foldVietnamese(`${u.name} ${u.email}`).includes(needle)
    )
    .sort(
      (a, b) =>
        ORDER[stageOf(a)] - ORDER[stageOf(b)] ||
        (b.appealedAt ?? b.lockedAt ?? '').localeCompare(
          a.appealedAt ?? a.lockedAt ?? ''
        )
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
      <div className="mt-6 flex flex-wrap items-center gap-3">
        <label className="relative min-w-56 flex-1">
          <span className="sr-only">{t('listUi.searchUser')}</span>
          <Search
            size={18}
            aria-hidden="true"
            className="text-fg-muted pointer-events-none absolute top-1/2 left-3 -translate-y-1/2"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={t('listUi.searchUser')}
            className="ui-search-input ui-list-search border-border-subtle focus:border-fg-muted bg-paper rounded-control h-11 w-full border pr-3 pl-10 text-sm outline-none"
          />
        </label>
        <CustomSelect
          label={t('locked.filter')}
          value={filter}
          onChange={setFilter}
          options={(['all', 'waiting', 'answered', 'silent'] as const).map(
            (value) => ({ value, label: t(`locked.filters.${value}`) })
          )}
          className="w-full sm:w-64 [&>span]:sr-only"
          floating
        />
        {filtered && (
          <button
            type="button"
            onClick={clearFilters}
            aria-label={t('listUi.clear')}
            title={t('listUi.clear')}
            className="text-fg-muted hover:bg-accent-soft hover:text-accent-text grid size-11 place-items-center rounded-lg"
          >
            <FilterX size={19} aria-hidden="true" />
          </button>
        )}
      </div>
      {users.isError && users.data && (
        <p
          role="alert"
          className="bg-warning-soft text-warning mt-4 rounded-lg px-4 py-3 text-sm"
        >
          {t('listUi.stale')}
        </p>
      )}
      {users.error && !users.data ? (
        <LoadError className="paper mt-5 px-5 py-10" error={users.error} />
      ) : users.isLoading ? (
        <p
          role="status"
          className="paper text-fg-muted mt-5 flex min-h-56 items-center justify-center gap-2"
        >
          <LoaderCircle size={18} className="animate-spin" aria-hidden="true" />
          {t('locked.loading')}
        </p>
      ) : !locked.length ? (
        <section className="paper mt-5 py-8">
          <EmptyState
            title={t(filtered ? 'listUi.noAccounts' : 'locked.none')}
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
        </section>
      ) : (
        <ul className="mt-6 space-y-4" aria-label={t('locked.title')}>
          {locked.map((u) => (
            <LockedItem key={u.id} user={u} onDone={setToast} />
          ))}
        </ul>
      )}
      {toast && <Toast message={toast} onDone={() => setToast(null)} />}
    </AdminLayout>
  )
}

function LockedItem({
  user: u,
  onDone,
}: {
  user: ManagedUser
  onDone: (message: string) => void
}) {
  const { t } = useTranslation('admin')
  const format = useFormatters()
  const me = useAccount('admin')
  const client = useQueryClient()
  const id = useId()
  const stage = stageOf(u)
  const [message, setMessage] = useState('')
  const [tried, setTried] = useState(false)
  const decide = useMutation({
    mutationFn: (keep: boolean) =>
      keep
        ? keepLock(u.id, message.trim())
        : setUserLocked(u.id, false, message.trim(), me.email ?? ''),
    onSuccess: async (_, keep) => {
      await client.invalidateQueries({ queryKey: usersKeys.all })
      onDone(t(keep ? 'locked.kept' : 'locked.unlocked', { email: u.email }))
    },
  })
  const tooShort = tried && message.trim().length < MIN_MESSAGE
  const submit = (keep: boolean) => {
    setTried(true)
    if (message.trim().length >= MIN_MESSAGE && !decide.isPending)
      decide.mutate(keep)
  }
  const at = (iso?: string) =>
    iso
      ? format.timestamp(iso, 'Asia/Ho_Chi_Minh', {
          dateStyle: 'medium',
          timeStyle: 'short',
        })
      : '—'
  const label = {
    waiting: t('locked.appealed'),
    answered: t('locked.answered'),
    silent: t('locked.noAppeal'),
  }[stage]

  return (
    <li className="paper min-w-0 space-y-4 p-5 [overflow-wrap:anywhere] md:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-fg-strong text-base font-semibold">
          {u.name}{' '}
          <span className="text-fg-muted font-normal">· {u.email}</span>
        </h2>
        <StatusBadge
          showIndicator={false}
          status={{
            label,
            tone:
              stage === 'waiting'
                ? 'warning'
                : stage === 'answered'
                  ? 'neutral'
                  : 'info',
          }}
        />
      </div>
      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
        <dt className="text-fg-muted">{t('users.role.label')}</dt>
        <dd>
          {(u.roles ?? [u.role]).map((r) => t(`users.role.${r}`)).join(', ')}
        </dd>
        <dt className="text-fg-muted">{t('users.drawer.lockReason')}</dt>
        <dd className="text-fg-strong">{u.lockReason ?? '—'}</dd>
        <dt className="text-fg-muted">{t('locked.lockedAt')}</dt>
        <dd className="num">{at(u.lockedAt)}</dd>
        {u.appeal && (
          <>
            <dt className="text-fg-muted">{t('users.drawer.appeal')}</dt>
            <dd className="text-fg-strong whitespace-pre-wrap">{u.appeal}</dd>
            <dt className="text-fg-muted">{t('locked.appealedAt')}</dt>
            <dd className="num">{at(u.appealedAt)}</dd>
          </>
        )}
        {u.appealAnsweredAt && (
          <>
            <dt className="text-fg-muted">{t('locked.answer')}</dt>
            <dd className="text-fg-strong whitespace-pre-wrap">
              {u.appealReply}
            </dd>
            <dt className="text-fg-muted">{t('locked.answeredAt')}</dt>
            <dd className="num">{at(u.appealAnsweredAt)}</dd>
          </>
        )}
      </dl>
      <form
        noValidate
        className="border-border space-y-3 border-t pt-4"
        onSubmit={(e) => {
          e.preventDefault()
          submit(false)
        }}
      >
        <label
          htmlFor={`${id}-message`}
          className="text-fg-strong block font-semibold"
        >
          {t('locked.message')}
        </label>
        <textarea
          id={`${id}-message`}
          rows={2}
          maxLength={500}
          value={message}
          aria-invalid={tooShort}
          aria-describedby={
            tooShort || decide.error ? `${id}-error` : undefined
          }
          onChange={(e) => setMessage(e.target.value)}
          disabled={decide.isPending}
          className="border-border-subtle focus:border-fg-muted bg-paper min-h-24 w-full resize-none rounded-lg border px-3 py-3 text-sm outline-none"
        />
        {(tooShort || decide.error) && (
          <p id={`${id}-error`} role="alert" className="text-danger text-sm">
            {tooShort
              ? t('users.action.lockReasonMin', { count: MIN_MESSAGE })
              : t('listUi.actionFailed')}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={decide.isPending}
            className="btn btn-press btn-primary"
          >
            {decide.isPending && (
              <LoaderCircle
                size={16}
                className="animate-spin"
                aria-hidden="true"
              />
            )}
            {t('locked.unlock')}
          </button>
          {stage === 'waiting' && (
            <button
              type="button"
              disabled={decide.isPending}
              onClick={() => submit(true)}
              className="btn btn-secondary"
            >
              {t('locked.keepLock')}
            </button>
          )}
        </div>
      </form>
    </li>
  )
}
