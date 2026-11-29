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
  const [toast, setToast] = useState<string | null>(null)
  const users = useQuery({
    queryKey: usersKeys.all,
    queryFn: ({ signal }) => getUsers(signal),
  })
  const locked = (users.data ?? [])
    .filter((u) => u.status === 'LOCKED')
    .filter((u) => filter === 'all' || stageOf(u) === filter)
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
      <PageHeader title={t('locked.title')} help={t('locked.help')} />
      <div className="mt-8 flex flex-wrap items-end gap-3">
        <CustomSelect
          label={t('locked.filter')}
          value={filter}
          onChange={setFilter}
          options={(['all', 'waiting', 'answered', 'silent'] as const).map(
            (value) => ({ value, label: t(`locked.filters.${value}`) })
          )}
          className="min-w-48 max-sm:w-full"
        />
      </div>
      {users.error ? (
        <LoadError className="mt-6" error={users.error} />
      ) : users.isLoading ? (
        <p role="status" className="text-fg-muted mt-6">
          {t('locked.loading')}
        </p>
      ) : !locked.length ? (
        <EmptyState title={t('locked.none')} />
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
    <li className="paper min-w-0 space-y-4 p-4 [overflow-wrap:anywhere]">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-fg-strong text-base font-semibold">
          {u.name}{' '}
          <span className="text-fg-muted font-normal">· {u.email}</span>
        </h2>
        <span
          className={
            stage === 'waiting'
              ? 'text-warning text-sm font-semibold'
              : 'text-fg-muted text-sm'
          }
        >
          {label}
        </span>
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
          className="border-border-control bg-paper w-full resize-y rounded-md border px-3 py-2"
        />
        {(tooShort || decide.error) && (
          <p id={`${id}-error`} role="alert" className="text-danger text-sm">
            {tooShort
              ? t('users.action.lockReasonMin', { count: MIN_MESSAGE })
              : decide.error?.message}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={decide.isPending}
            className="btn btn-press btn-primary"
          >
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
